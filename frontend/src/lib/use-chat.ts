import { useEffect, useRef, useState } from 'react';
import { track } from './analytics';
import { chatAvailable, ChatError, streamChat, type ChatTurn } from './chat-client';
import type { ChatCard } from '../types';

export type ChatEntry =
  | { kind: 'user'; text: string }
  | { kind: 'assistant'; text: string; memo?: string }
  | { kind: 'card'; card: ChatCard }
  | { kind: 'error'; text: string };

/** The longest text the server accepts back in the history. */
const MAX_HISTORY_REPLY = 4000;

/** What goes back to the server: the words of both sides (cards are summarized in each reply's memo). */
function history(entries: ChatEntry[]): ChatTurn[] {
  return entries.flatMap((entry): ChatTurn[] => {
    if (entry.kind === 'user') return [{ role: 'user', content: entry.text }];
    if (entry.kind !== 'assistant') return [];
    return [{ role: 'assistant', content: entry.text.slice(0, MAX_HISTORY_REPLY), ...(entry.memo ? { memo: entry.memo } : {}) }];
  });
}

/** The conversation. It lives above the screens, so looking at a trip does not lose it. */
export function useChat() {
  const [available, setAvailable] = useState(false);
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const busy = status !== null;

  useEffect(() => {
    let cancelled = false;
    chatAvailable().then((ok) => !cancelled && setAvailable(ok));
    return () => {
      cancelled = true;
    };
  }, []);

  const send = async (text: string) => {
    const message = text.trim();
    if (!message || abort.current) return;
    const controller = new AbortController();
    abort.current = controller;
    const sent: ChatEntry[] = [...entries, { kind: 'user', text: message }];
    setEntries(sent);
    setStatus('Thinking…');
    track('chat_message_sent');
    const add = (entry: ChatEntry) => setEntries((prev) => [...prev, entry]);
    try {
      await streamChat(
        history(sent),
        (event) => {
          if (controller.signal.aborted) return;
          if (event.type === 'status') setStatus(event.text);
          else if (event.type === 'card') add({ kind: 'card', card: event.card });
          else if (event.type === 'message') add({ kind: 'assistant', text: event.text, memo: event.memo });
          else add({ kind: 'error', text: event.message });
        },
        controller.signal,
      );
    } catch (error) {
      if (!controller.signal.aborted) {
        add({ kind: 'error', text: error instanceof ChatError ? error.message : 'Could not reach the backend.' });
      }
    } finally {
      if (abort.current === controller) {
        abort.current = null;
        setStatus(null);
      }
    }
  };

  /** Stops the answer in progress; the server drops the searches still to run. */
  const stop = () => {
    abort.current?.abort();
    abort.current = null;
    setStatus(null);
  };

  return { available, entries, status, busy, send, stop };
}

export type Chat = ReturnType<typeof useChat>;
