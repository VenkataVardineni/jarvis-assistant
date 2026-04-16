# Deployment notes

This repository ships as source. For a production deployment you would typically:

1. Build `@jarvis/core`, `@jarvis/api`, and `@jarvis/desktop`.
2. Run the API as a supervised Node process with `OPENAI_API_KEY` provided via your secret manager.
3. Package Electron with `electron-builder` or your preferred notarization pipeline (not wired in this MVP).

Keep the WebSocket endpoint on a private interface unless you add authentication suitable for your threat model.
