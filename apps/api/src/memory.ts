import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";

const DATA_DIR = path.join(process.cwd(), "data", "sessions");

const locks = new Map<string, Promise<void>>();

async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((r) => {
    release = r;
  });
  locks.set(
    key,
    prev.then(() => next),
  );
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (locks.get(key) === next) locks.delete(key);
  }
}

type PersistedMessage = ChatCompletionMessageParam;

type SessionFile = {
  facts: string[];
  messages: PersistedMessage[];
};

async function readSession(sessionId: string): Promise<SessionFile> {
  await mkdir(DATA_DIR, { recursive: true });
  const file = path.join(DATA_DIR, `${encodeURIComponent(sessionId)}.json`);
  try {
    const raw = await readFile(file, "utf8");
    const parsed = JSON.parse(raw) as SessionFile;
    return {
      facts: Array.isArray(parsed.facts) ? parsed.facts : [],
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
    };
  } catch {
    return { facts: [], messages: [] };
  }
}

async function writeSession(sessionId: string, data: SessionFile): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  const file = path.join(DATA_DIR, `${encodeURIComponent(sessionId)}.json`);
  await writeFile(file, JSON.stringify(data, null, 2), "utf8");
}

export async function loadRecentMessages(sessionId: string, limit: number): Promise<PersistedMessage[]> {
  return withLock(sessionId, async () => {
    const s = await readSession(sessionId);
    return s.messages.slice(-limit);
  });
}

export async function appendMessages(sessionId: string, messages: PersistedMessage[]): Promise<void> {
  if (!messages.length) return;
  return withLock(sessionId, async () => {
    const s = await readSession(sessionId);
    s.messages.push(...messages);
    const max = 200;
    if (s.messages.length > max) s.messages = s.messages.slice(-max);
    await writeSession(sessionId, s);
  });
}

export async function rememberFact(sessionId: string, fact: string): Promise<void> {
  const trimmed = fact.trim();
  if (!trimmed) return;
  return withLock(sessionId, async () => {
    const s = await readSession(sessionId);
    s.facts.push(trimmed);
    const max = 500;
    if (s.facts.length > max) s.facts = s.facts.slice(-max);
    await writeSession(sessionId, s);
  });
}

export async function recallFacts(sessionId: string, query: string): Promise<string[]> {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const tokens = q.split(/\s+/).filter((t) => t.length > 2);
  return withLock(sessionId, async () => {
    const s = await readSession(sessionId);
    return s.facts.filter((fact) => {
      const f = fact.toLowerCase();
      if (tokens.length === 0) return f.includes(q);
      return tokens.some((t) => f.includes(t));
    });
  });
}
