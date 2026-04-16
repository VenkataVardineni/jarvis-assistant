# Jarvis

Voice-aware desktop assistant built with **Electron + React** on the client and **Fastify + WebSockets** on the server. The assistant streams replies from OpenAI, calls first-party tools (time, weather, memory, web lookup, safe URL opening), and persists chat context under `apps/api/data/`.

## Features

- Natural chat with streaming tokens and tool transparency (tool call / result events).
- Optional **voice input** (Web Speech API) and **spoken replies** (speech synthesis) in the desktop app.
- **Interrupts**: stop TTS and cancel the in-flight model run from the UI.
- **Session memory**: rolling transcript plus simple “remember / recall facts” storage per session id.
- **Safe browsing**: opening a URL requires native confirmation and uses the OS browser.

## Prerequisites

- **Node.js 20+** (see `.nvmrc`).
- An **OpenAI API key** with access to the model you configure (default `gpt-4o-mini`).

## Quick start

```bash
cp .env.example .env
# Set OPENAI_API_KEY in .env

npm install
npm run dev
```

`npm run dev` builds `@jarvis/core`, starts the API on `http://127.0.0.1:3847`, and launches Electron. The renderer connects to `ws://127.0.0.1:3847/ws`.

### Production-style builds

```bash
npm run build
npm run start:api
# In another terminal, launch the packaged Electron output produced by electron-vite (see apps/desktop/out).
```

## Monorepo layout

| Path | Role |
|------|------|
| `packages/core` | Shared protocol types, system prompt, tool schemas, and tool execution helpers. |
| `apps/api` | Fastify server, WebSocket orchestration, OpenAI streaming loop, JSON persistence. |
| `apps/desktop` | Electron shell, preload bridge, React UI. |

## Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `OPENAI_API_KEY` | _(required)_ | OpenAI credential for chat completions. |
| `JARVIS_API_PORT` | `3847` | HTTP + WebSocket bind port. |
| `JARVIS_LLM_MODEL` | `gpt-4o-mini` | Model id passed to OpenAI. |

## Security notes

- Never commit `.env`. The API holds provider keys **server-side**; the Electron renderer talks only to your local WebSocket.
- `open_url` always prompts the user before `shell.openExternal` runs.
- Review `SECURITY.md` for reporting issues.

## Troubleshooting

- **“API offline” in the UI** — ensure `npm run dev` (or `npm run start:api`) is running and port `3847` is free.
- **Chat errors immediately** — confirm `OPENAI_API_KEY` is set; run `node scripts/check-env.mjs` for a quick check.
- **Voice button does nothing** — Chromium may require microphone permission; some macOS builds also need Privacy > Microphone access for your terminal/Electron app.

## License

MIT — see `LICENSE`.

## CI

GitHub Actions runs `npm ci`, `npm run build`, and `npm run lint` on every push (see `.github/workflows/ci.yml`).

## Build status

![CI](https://github.com/VenkataVardineni/jarvis-assistant/actions/workflows/ci.yml/badge.svg)
