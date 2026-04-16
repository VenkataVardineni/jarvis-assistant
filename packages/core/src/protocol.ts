export type ClientHello = {
  type: "hello";
  sessionId: string;
  timezone: string;
  locale: string;
};

export type ClientUserMessage = {
  type: "user_message";
  text: string;
  cancelRunId?: string;
};

export type ClientCancel = {
  type: "cancel";
  runId: string;
};

export type ClientOpenUrlResponse = {
  type: "open_url_response";
  correlationId: string;
  approved: boolean;
};

export type ClientMessage = ClientHello | ClientUserMessage | ClientCancel | ClientOpenUrlResponse;

export type ServerReady = {
  type: "ready";
  sessionId: string;
};

export type ServerRunStarted = {
  type: "run_started";
  runId: string;
};

export type ServerToken = {
  type: "token";
  runId: string;
  text: string;
};

export type ServerToolCall = {
  type: "tool_call";
  runId: string;
  name: string;
  argumentsJson: string;
};

export type ServerToolResult = {
  type: "tool_result";
  runId: string;
  name: string;
  ok: boolean;
  content: string;
};

export type ServerRunFinished = {
  type: "run_finished";
  runId: string;
};

export type ServerError = {
  type: "error";
  message: string;
  runId?: string;
};

export type ServerOpenUrlPrompt = {
  type: "open_url_prompt";
  runId: string;
  correlationId: string;
  url: string;
  reason: string;
};

export type ServerOpenUrlDo = {
  type: "open_url_do";
  runId: string;
  url: string;
};

export type ServerMessage =
  | ServerReady
  | ServerRunStarted
  | ServerToken
  | ServerToolCall
  | ServerToolResult
  | ServerRunFinished
  | ServerError
  | ServerOpenUrlPrompt
  | ServerOpenUrlDo;
