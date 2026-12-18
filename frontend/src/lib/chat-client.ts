import { analyticsHeaders } from './analytics';
import type { ChatEvent } from '../types';

const BASE_URL = import.meta.env.VITE_TRIPS_BASE_URL ?? '/trips';

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
  memo?: string;
}

export class ChatError extends Error {}

/** Whether the server can chat. Anything that goes wrong means "no". */
export async function chatAvailable(): Promise<boolean> {
  try {
    const res = await fetch(`${BASE_URL}/chat`);
    return res.ok && ((await res.json()) as { enabled?: boolean }).enabled === true;
  } catch {
    return false;
  }
}

/** Sends the conversation and reports each JSON line of the answer as it arrives. */
export async function streamChat(messages: ChatTurn[], onEvent: (event: ChatEvent) => void, signal?: AbortSignal) {
  const res = await fetch(`${BASE_URL}/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...analyticsHeaders() },
    body: JSON.stringify({ messages }),
    signal,
  });
  if (!res.ok || !res.body) {
    throw new ChatError(
      res.status === 429 ? 'Too many messages: wait a minute and try again.' : `The backend responded ${res.status}`,
    );
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  for (;;) {
    const { done, value } = await reader.read();
    pending += done ? decoder.decode() + '\n' : decoder.decode(value, { stream: true });
    const lines = pending.split('\n');
    pending = lines.pop()!;
    for (const line of lines) {
      if (line.trim()) onEvent(JSON.parse(line) as ChatEvent);
    }
    if (done) return;
  }
}
