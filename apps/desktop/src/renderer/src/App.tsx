import type { ClientMessage, ServerMessage } from "@jarvis/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type ChatRole = "user" | "assistant";

type ChatMessage = {
  id: string;
  role: ChatRole;
  text: string;
};

const API_WS = "ws://127.0.0.1:3847/ws";

function randomId() {
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function getOrCreateSessionId(): string {
  const key = "jarvis.sessionId";
  const existing = localStorage.getItem(key);
  if (existing) return existing;
  const id = crypto.randomUUID();
  localStorage.setItem(key, id);
  return id;
}

export function App() {
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState<string>("Idle");
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [listening, setListening] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const assistantDraftRef = useRef<Map<string, string>>(new Map());
  const currentRunIdRef = useRef<string | null>(null);

  const timezone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);
  const locale = useMemo(() => navigator.language || "en-US", []);
  const sessionId = useMemo(() => getOrCreateSessionId(), []);

  const appendMessage = useCallback((msg: ChatMessage) => {
    setMessages((prev) => [...prev, msg]);
  }, []);

  const patchLastAssistant = useCallback((runId: string, chunk: string) => {
    const prevMap = assistantDraftRef.current;
    const nextText = (prevMap.get(runId) ?? "") + chunk;
    prevMap.set(runId, nextText);

    setMessages((prev) => {
      const next = [...prev];
      for (let i = next.length - 1; i >= 0; i -= 1) {
        const m = next[i];
        if (m?.role === "assistant" && m.id === `run:${runId}`) {
          next[i] = { ...m, text: nextText };
          return next;
        }
      }
      next.push({ id: `run:${runId}`, role: "assistant", text: nextText });
      return next;
    });
  }, []);

  const ensureAssistantBubble = useCallback((runId: string) => {
    setMessages((prev) => {
      if (prev.some((m) => m.role === "assistant" && m.id === `run:${runId}`)) return prev;
      return [...prev, { id: `run:${runId}`, role: "assistant", text: "" }];
    });
  }, []);

  useEffect(() => {
    const ws = new WebSocket(API_WS);
    wsRef.current = ws;

    ws.addEventListener("open", () => {
      setConnected(true);
      const hello: ClientMessage = {
        type: "hello",
        sessionId,
        timezone,
        locale,
      };
      ws.send(JSON.stringify(hello));
    });

    ws.addEventListener("close", () => {
      setConnected(false);
      setStatus("Disconnected");
    });

    ws.addEventListener("error", () => {
      setStatus("WebSocket error (is the API running on :3847?)");
    });

    ws.addEventListener("message", async (ev) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(ev.data)) as ServerMessage;
      } catch {
        return;
      }

      if (msg.type === "ready") {
        setStatus("Ready");
        return;
      }

      if (msg.type === "run_started") {
        currentRunIdRef.current = msg.runId;
        assistantDraftRef.current.set(msg.runId, "");
        ensureAssistantBubble(msg.runId);
        setStatus("Thinking…");
        return;
      }

      if (msg.type === "token") {
        setStatus("Speaking…");
        patchLastAssistant(msg.runId, msg.text);
        return;
      }

      if (msg.type === "tool_call") {
        setStatus(`Tool: ${msg.name}`);
        return;
      }

      if (msg.type === "tool_result") {
        setStatus(msg.ok ? `Tool ok: ${msg.name}` : `Tool error: ${msg.name}`);
        return;
      }

      if (msg.type === "open_url_prompt") {
        setStatus("Waiting for URL approval…");
        const approved = await window.jarvis.confirmOpenUrl({ url: msg.url, reason: msg.reason });
        const resp: ClientMessage = { type: "open_url_response", correlationId: msg.correlationId, approved };
        ws.send(JSON.stringify(resp));
        return;
      }

      if (msg.type === "open_url_do") {
        await window.jarvis.openExternal(msg.url);
        return;
      }

      if (msg.type === "run_finished") {
        setStatus("Idle");
        currentRunIdRef.current = null;
        const text = assistantDraftRef.current.get(msg.runId) ?? "";
        assistantDraftRef.current.delete(msg.runId);
        if (text.trim()) {
          const utterance = new SpeechSynthesisUtterance(text);
          utterance.rate = 1;
          speechSynthesis.cancel();
          speechSynthesis.speak(utterance);
        }
        return;
      }

      if (msg.type === "error") {
        setStatus(`Error: ${msg.message}`);
      }
    });

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [ensureAssistantBubble, locale, patchLastAssistant, sessionId, timezone]);

  const sendText = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;

      appendMessage({ id: randomId(), role: "user", text: trimmed });
      const payload: ClientMessage = { type: "user_message", text: trimmed };
      ws.send(JSON.stringify(payload));
      setInput("");
    },
    [appendMessage],
  );

  const stopSpeaking = useCallback(() => {
    speechSynthesis.cancel();
    const ws = wsRef.current;
    const runId = currentRunIdRef.current;
    if (ws && ws.readyState === WebSocket.OPEN && runId) {
      ws.send(JSON.stringify({ type: "cancel", runId } satisfies ClientMessage));
    }
    setStatus("Stopped");
  }, []);

  const startVoice = useCallback(() => {
    const Rec = (window as unknown as { SpeechRecognition?: new () => SpeechRecognition }).SpeechRecognition;
    const WebkitRec = (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognition })
      .webkitSpeechRecognition;
    const Ctor = Rec ?? WebkitRec;
    if (!Ctor) {
      setStatus("Speech recognition not available in this build.");
      return;
    }

    const rec = new Ctor();
    rec.lang = locale;
    rec.interimResults = true;
    rec.continuous = false;

    rec.onstart = () => {
      setListening(true);
      setStatus("Listening…");
    };
    rec.onend = () => {
      setListening(false);
      setStatus("Idle");
    };
    rec.onerror = () => {
      setListening(false);
      setStatus("Voice error");
    };
    rec.onresult = (event: Event) => {
      const e = event as unknown as {
        resultIndex: number;
        results: ArrayLike<{ 0?: { transcript?: string }; isFinal?: boolean }>;
      };
      let text = "";
      for (let i = e.resultIndex; i < e.results.length; i += 1) {
        text += e.results[i]?.[0]?.transcript ?? "";
      }
      setInput(text);
      const isFinal = e.results[e.results.length - 1]?.isFinal;
      if (isFinal) sendText(text);
    };

    rec.start();
  }, [locale, sendText]);

  return (
    <div className="app">
      <header className="header">
        <div className="brand">
          <div className="logo" />
          <div>
            <div className="title">Jarvis</div>
            <div className="subtitle">Local desktop assistant</div>
          </div>
        </div>
        <div className="headerRight">
          <div className={`pill ${connected ? "ok" : "bad"}`}>{connected ? "API connected" : "API offline"}</div>
          <div className="pill subtle">{timezone}</div>
        </div>
      </header>

      <main className="main">
        <section className="chat">
          {messages.length === 0 ? (
            <div className="empty">
              <div className="emptyTitle">Ask anything</div>
              <div className="emptyBody">
                Try: “What time is it?”, “Weather in Seattle”, “Remember that I prefer dark mode”, or “Look up
                Wikipedia for…”
              </div>
            </div>
          ) : (
            <div className="messages">
              {messages.map((m) => (
                <div key={m.id} className={`bubble ${m.role}`}>
                  <div className="meta">{m.role}</div>
                  <div className="text">{m.text}</div>
                </div>
              ))}
            </div>
          )}
        </section>

        <footer className="composer">
          <div className="statusRow">
            <span className="status">{status}</span>
            {listening ? <span className="dot" /> : null}
          </div>
          <div className="row">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Type a message…"
              rows={3}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  sendText(input);
                }
              }}
            />
            <div className="buttons">
              <button
                className="secondary"
                type="button"
                aria-label="Start voice dictation"
                onClick={startVoice}
                disabled={!connected || listening}
              >
                Voice
              </button>
              <button className="secondary" type="button" aria-label="Stop speech and cancel reply" onClick={stopSpeaking}>
                Stop
              </button>
              <button
                className="primary"
                type="button"
                aria-label="Send message"
                onClick={() => sendText(input)}
                disabled={!connected}
              >
                Send
              </button>
            </div>
          </div>
        </footer>
      </main>
    </div>
  );
}

interface SpeechRecognition extends EventTarget {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((ev: Event) => void) | null;
  onresult: ((ev: Event) => void) | null;
}
