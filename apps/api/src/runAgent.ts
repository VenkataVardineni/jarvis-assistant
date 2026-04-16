import { randomUUID } from "node:crypto";
import { buildSystemPrompt, executeTool, toolDefinitions, type ServerMessage, type ToolExecuteContext } from "@jarvis/core";
import OpenAI from "openai";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import type { WebSocket } from "ws";
import { appendMessages, loadRecentMessages, recallFacts, rememberFact } from "./memory.js";

export type RunAgentDeps = {
  openai: OpenAI;
  model: string;
  socket: WebSocket;
  sessionId: string;
  timezone: string;
  locale: string;
  signal: AbortSignal;
};

type SocketJarvisState = {
  pendingOpenUrl: Map<string, (approved: boolean) => void>;
};

function jarvisState(socket: WebSocket): SocketJarvisState {
  const s = socket as unknown as { jarvisState?: SocketJarvisState };
  if (!s.jarvisState) s.jarvisState = { pendingOpenUrl: new Map() };
  return s.jarvisState;
}

export function resolveOpenUrlResponse(socket: WebSocket, correlationId: string, approved: boolean) {
  const pending = jarvisState(socket).pendingOpenUrl;
  const fn = pending.get(correlationId);
  if (!fn) return;
  pending.delete(correlationId);
  fn(approved);
}

function send(socket: WebSocket, msg: ServerMessage) {
  if (socket.readyState === 1) socket.send(JSON.stringify(msg));
}

type ToolCallState = {
  id: string;
  name: string;
  arguments: string;
};

function accumulateToolCalls(
  toolCalls: ToolCallState[] | undefined,
  deltaToolCalls: Array<{
    index?: number;
    id?: string;
    function?: { name?: string; arguments?: string };
  }> | undefined,
): ToolCallState[] {
  const out = toolCalls ? [...toolCalls] : [];
  if (!deltaToolCalls) return out;
  for (const d of deltaToolCalls) {
    const idx = d.index ?? 0;
    if (!out[idx]) out[idx] = { id: "", name: "", arguments: "" };
    if (d.id) out[idx].id = d.id;
    if (d.function?.name) out[idx].name += d.function.name;
    if (d.function?.arguments) out[idx].arguments += d.function.arguments;
  }
  return out;
}

export async function runAgentTurn(deps: RunAgentDeps, userText: string): Promise<void> {
  const { openai, model, socket, sessionId, timezone, locale, signal } = deps;
  const runId = randomUUID();

  const waitForOpenUrlApproval = (input: { url: string; reason: string }): Promise<{ approved: boolean }> => {
    return new Promise((resolve) => {
      const correlationId = randomUUID();
      jarvisState(socket).pendingOpenUrl.set(correlationId, (approved) => resolve({ approved }));
      send(socket, {
        type: "open_url_prompt",
        runId,
        correlationId,
        url: input.url,
        reason: input.reason,
      });
    });
  };

  send(socket, { type: "run_started", runId });

  const toolCtx: ToolExecuteContext = {
    timezone,
    locale,
    sessionId,
    remember: (fact) => rememberFact(sessionId, fact),
    recall: (query) => recallFacts(sessionId, query),
    openUrlRequest: (input) => waitForOpenUrlApproval(input),
    openUrl: (url) => send(socket, { type: "open_url_do", runId, url }),
  };

  const history = await loadRecentMessages(sessionId, 40);
  const chat: ChatCompletionMessageParam[] = [
    { role: "system", content: buildSystemPrompt({ timezone, locale, sessionId }) },
    ...history,
    { role: "user", content: userText },
  ];

  const maxIterations = 8;

  try {
    for (let iteration = 0; iteration < maxIterations; iteration += 1) {
      if (signal.aborted) throw new Error("aborted");

      const stream = await openai.chat.completions.create(
        {
          model,
          messages: chat,
          tools: toolDefinitions,
          tool_choice: "auto",
          stream: true,
        },
        { signal },
      );

      let assistantText = "";
      let toolCalls: ToolCallState[] | undefined;

      for await (const chunk of stream) {
        if (signal.aborted) throw new Error("aborted");
        const delta = chunk.choices[0]?.delta;
        if (delta?.content) {
          assistantText += delta.content;
          send(socket, { type: "token", runId, text: delta.content });
        }
        if (delta?.tool_calls) {
          toolCalls = accumulateToolCalls(toolCalls, delta.tool_calls);
        }
      }

      const finishedCalls = (toolCalls ?? []).filter((t) => t.id && t.name);
      if (!finishedCalls.length) {
        chat.push({ role: "assistant", content: assistantText });
        await appendMessages(sessionId, chat.slice(1 + history.length));
        break;
      }

      chat.push({
        role: "assistant",
        content: assistantText || null,
        tool_calls: finishedCalls.map((t) => ({
          id: t.id,
          type: "function" as const,
          function: { name: t.name, arguments: t.arguments || "{}" },
        })),
      });

      for (const t of finishedCalls) {
        send(socket, { type: "tool_call", runId, name: t.name, argumentsJson: t.arguments || "{}" });
        let parsed: unknown = {};
        try {
          parsed = JSON.parse(t.arguments || "{}") as unknown;
        } catch {
          parsed = {};
        }

        const result = await executeTool(t.name, parsed, toolCtx);
        send(socket, {
          type: "tool_result",
          runId,
          name: t.name,
          ok: result.ok,
          content: result.content,
        });

        chat.push({
          role: "tool",
          tool_call_id: t.id,
          content: result.content,
        });
      }
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (message !== "aborted") send(socket, { type: "error", runId, message });
  } finally {
    send(socket, { type: "run_finished", runId });
  }
}
