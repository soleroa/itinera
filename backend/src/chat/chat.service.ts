import { BadRequestException, Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { asObject } from '../common/validation';
import { ChatCard, ChatTools, TOOL_DEFINITIONS, ToolContext, ToolInputError } from './chat.tools';
import { CHAT_MODEL, ChatModel, ModelMessage, RateLimitedError, ToolCall } from './groq.client';

/** A past turn as the browser keeps it. */
export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
  /** What an assistant turn's searches returned, so follow-ups like "the second one" work. */
  memo?: string;
}

export type ChatEvent =
  | { type: 'status'; text: string }
  | { type: 'card'; card: ChatCard }
  | { type: 'message'; text: string; memo?: string }
  | { type: 'error'; message: string };

export const MAX_MESSAGE = 1000;
const MAX_REPLY = 4000;
const MAX_MEMO = 1500;
/** Older turns are dropped: each one costs tokens on every call. */
const MAX_TURNS = 10;
const MAX_STEPS = 5;
const MAX_SEARCHES = 30;

const systemPrompt = (today: string) => `You are Itinera's trip assistant. Today is ${today}. Reply in the traveler's language, briefly and in plain text.

You find flights with the tools. Before searching you need: where they fly from, how many travelers, and either exact dates or a month plus the number of nights. Ask for everything missing in one short question; never assume it. A month with no year means the next one to come.

The traveler already sees each search result as a table with prices and links, so do not repeat the list: say which option stands out and suggest a next step. Never state a price, airline or time that is not in a tool result. A comparison only covers the cities and dates tried: say so.

You cannot book, and you cannot search hotels or plan the days yet: for that, the traveler presses "Plan this trip" on a result.`;

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    @Inject(CHAT_MODEL) private readonly model: ChatModel | null,
    private readonly tools: ChatTools,
  ) {}

  get enabled(): boolean {
    return this.model !== null;
  }

  validate(input: unknown): ChatTurn[] {
    if (!this.model) throw new ServiceUnavailableException('The chat is not configured on this server.');
    const { messages } = asObject<{ messages: unknown }>(input);
    if (!Array.isArray(messages) || messages.length === 0) {
      throw new BadRequestException('messages must be a non-empty list.');
    }
    const turns = messages.slice(-MAX_TURNS).map((raw): ChatTurn => {
      const { role, content, memo } = (raw ?? {}) as Partial<ChatTurn>;
      const max = role === 'user' ? MAX_MESSAGE : MAX_REPLY;
      if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string' || !content.trim() || content.length > max) {
        throw new BadRequestException(`Each message needs a role and a text of at most ${max} characters.`);
      }
      return {
        role,
        content,
        ...(role === 'assistant' && typeof memo === 'string' && memo ? { memo: memo.slice(0, MAX_MEMO) } : {}),
      };
    });
    if (turns[turns.length - 1].role !== 'user') {
      throw new BadRequestException('The last message must be from the user.');
    }
    return turns;
  }

  /** Lets the model call tools until it answers in words, reporting everything through `emit`. */
  async reply(
    turns: ChatTurn[],
    emit: (event: ChatEvent) => void,
    signal: AbortSignal = new AbortController().signal,
    today = new Date().toISOString().slice(0, 10),
  ): Promise<void> {
    const messages: ModelMessage[] = [
      { role: 'system', content: systemPrompt(today) },
      ...turns.map(
        (turn): ModelMessage => ({
          role: turn.role,
          content: turn.memo ? `${turn.content}\n\n[Search results shown: ${turn.memo}]` : turn.content,
        }),
      ),
    ];
    const context: ToolContext = {
      today,
      signal,
      progress: (text) => emit({ type: 'status', text }),
      budget: { searches: MAX_SEARCHES },
    };
    const memo: string[] = [];

    try {
      for (let step = 0; step < MAX_STEPS && !signal.aborted; step++) {
        const reply = await this.model!.complete(messages, TOOL_DEFINITIONS);
        if (reply.toolCalls.length === 0) {
          const text = reply.content?.trim();
          if (!text) break;
          emit({ type: 'message', text, ...(memo.length ? { memo: memo.join('\n').slice(0, MAX_MEMO) } : {}) });
          return;
        }
        messages.push({ role: 'assistant', content: reply.content, tool_calls: reply.toolCalls });
        for (const call of reply.toolCalls) {
          const { result, card } = await this.runTool(call, context);
          if (card) {
            emit({ type: 'card', card });
            memo.push(result);
          }
          messages.push({ role: 'tool', tool_call_id: call.id, content: result });
        }
      }
      if (!signal.aborted) emit({ type: 'error', message: "I couldn't finish that one. Try asking in another way." });
    } catch (error) {
      this.logger.warn(`Chat failed: ${error instanceof Error ? error.message : error}`);
      emit({
        type: 'error',
        message:
          error instanceof RateLimitedError
            ? 'The assistant is at its usage limit. Wait a minute and try again.'
            : 'The assistant is unavailable right now. You can still use the form.',
      });
    }
  }

  /** A failed tool is reported to the model, which can fix its call or tell the traveler. */
  private async runTool(call: ToolCall, context: ToolContext) {
    try {
      const args: unknown = JSON.parse(call.function.arguments || '{}');
      if (typeof args !== 'object' || args === null) throw new ToolInputError('Arguments must be an object.');
      return await this.tools.run(call.function.name, args as Record<string, unknown>, context);
    } catch (error) {
      if (error instanceof ToolInputError) return { result: `Error: ${error.message}`, card: undefined };
      this.logger.warn(`Tool ${call.function.name} failed: ${error instanceof Error ? error.message : error}`);
      return { result: 'Error: the search failed. Tell the traveler to try again.', card: undefined };
    }
  }
}
