# `@jarvis/api`

Fastify server exposing `GET /health` and `GET /ws`. The WebSocket carries JSON messages defined in `@jarvis/core` and streams LLM tokens while executing tools.

Session transcripts and remembered facts are stored under `data/sessions/` relative to the API working directory.
