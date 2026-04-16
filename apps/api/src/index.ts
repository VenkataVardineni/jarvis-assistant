import "dotenv/config";
import cors from "@fastify/cors";
import fastifyWebsocket from "@fastify/websocket";
import type { ClientMessage } from "@jarvis/core";
import { JARVIS_VERSION } from "@jarvis/core";
import Fastify from "fastify";
import OpenAI from "openai";
import type { WebSocket } from "ws";
import { resolveOpenUrlResponse, runAgentTurn } from "./runAgent.js";

const port = Number(process.env.JARVIS_API_PORT ?? "3847");
const model = process.env.JARVIS_LLM_MODEL ?? "gpt-4o-mini";

const openaiApiKey = process.env.OPENAI_API_KEY;
if (!openaiApiKey) {
  console.warn("Warning: OPENAI_API_KEY is not set. Chat runs will fail until it is configured.");
}

const openai = new OpenAI({ apiKey: openaiApiKey ?? "missing" });

const app = Fastify({ logger: true });
await app.register(cors, { origin: true });
await app.register(fastifyWebsocket);

type ConnState = {
  sessionId: string;
  timezone: string;
  locale: string;
  abort?: AbortController;
};

function connState(socket: WebSocket): ConnState {
  const s = socket as unknown as { jarvisConn?: ConnState };
  if (!s.jarvisConn) s.jarvisConn = { sessionId: "default", timezone: "UTC", locale: "en-US" };
  return s.jarvisConn;
}

app.get("/health", async () => ({ ok: true, version: JARVIS_VERSION }));

app.get("/ws", { websocket: true }, (socket) => {
  const ws = socket as WebSocket;

  ws.on("message", async (raw: Buffer | string) => {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(String(raw)) as ClientMessage;
    } catch {
      return;
    }

    if (msg.type === "hello") {
      const st = connState(ws);
      st.sessionId = msg.sessionId || "default";
      st.timezone = msg.timezone || "UTC";
      st.locale = msg.locale || "en-US";
      ws.send(JSON.stringify({ type: "ready", sessionId: st.sessionId }));
      return;
    }

    if (msg.type === "open_url_response") {
      resolveOpenUrlResponse(ws, msg.correlationId, msg.approved);
      return;
    }

    if (msg.type === "cancel") {
      connState(ws).abort?.abort();
      return;
    }

    if (msg.type === "user_message") {
      const st = connState(ws);
      st.abort?.abort();
      const abort = new AbortController();
      st.abort = abort;

      const text = msg.text.trim();
      if (!text) return;

      await runAgentTurn(
        {
          openai,
          model,
          socket: ws,
          sessionId: st.sessionId,
          timezone: st.timezone,
          locale: st.locale,
          signal: abort.signal,
        },
        text,
      );
    }
  });
});

await app.listen({ port, host: "127.0.0.1" });
