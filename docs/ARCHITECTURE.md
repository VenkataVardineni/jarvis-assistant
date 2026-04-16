# Architecture

```mermaid
flowchart LR
  subgraph Desktop
    R[React renderer]
    P[Preload bridge]
    M[Electron main]
  end
  subgraph API
    W[WebSocket /ws]
    O[OpenAI client]
    T[Tool executor]
    S[Session store JSON]
  end
  R <-->|WS JSON| W
  R --> P --> M
  W --> O
  W --> T
  T --> S
```

The renderer never holds provider secrets. Tool calls that need OS integration (opening a URL) round-trip through the preload IPC surface with explicit user approval.
