import { BadRequestException, Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { startActiveObservation } from '@langfuse/tracing';
import { asObject } from '../common/validation';
import { upcomingHolidays } from './holidays';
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
/** Hotel searches are the scarcest quota. */
const MAX_STAY_SEARCHES = 3;

/** "January to December are in 2027", spelled out: the model has called next March "already past". */
function nextMonths(today: string): string {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const name = (m: number) => new Date(Date.UTC(2000, m - 1, 1)).toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
  const next = month === 1 ? '' : `January to ${name(month - 1)} are in ${year + 1}`;
  const rest = `${name(month)} to December are in ${year}`;
  return next ? `${next}, ${rest}` : rest;
}

const systemPrompt = (today: string) => `You are Itinera's trip assistant. Today is ${today}. Reply in the traveler's language (for Spanish, Argentine voseo), briefly and in plain text.

Propose, don't interrogate: search as soon as you reasonably can, filling gaps with sensible assumptions and saying them in your reply so the traveler can change them.
- Origin not said: Buenos Aires.
- Travelers not said: 1.
- Length not said: 3 nights around a holiday or long weekend, otherwise 7.
- The traveler mentions a holiday: pass it as holiday and the dates are computed for you. Never work them out yourself.
- No destination and no kind of place: choose the region yourself. Short trips or under 1500 USD per person: short_haul (argentina if they want to stay in the country). Otherwise europe.
- A month with no year means the next one to come: ${nextMonths(today)}. Such dates have not passed.
- They name a kind of place (beach, snow, nature, a big city): pass kind and leave region out, so every country is compared. Set region only if the traveler named a country or continent. Seasons are handled for you; do not list cities yourself.
With no hint of when, assume next month and say so. Do not search for greetings or things you cannot do.

With a budget, or when the traveler cares about where to sleep, set include_stays and max_budget_usd (the total for everyone). If nothing fits the budget, say by how much and propose one concrete change: other dates, fewer nights or another region.

When the traveler asks for somewhere to stay that you did not show (a hotel by name, a neighborhood, a hostel, an apartment), call search_stays with the city and dates of the trip they are looking at, and their words as query. If you do not know the dates, ask. Say whether a property with that name was found: if foundByName is false, say so and offer the closest ones, never present them as the one asked for. For a neighborhood or a kind of place foundByName is false by nature: the results are what the search returned, and you cannot confirm they are in that neighborhood, so say that instead of claiming it. Do not list them again: the traveler sees them. If the search returns no stays at all, say you found nothing and suggest other dates or wording: never describe results you did not get. Each stay has a link to its listing; you cannot book, so never offer to book or confirm a reservation.

Next holidays in Argentina: ${upcomingHolidays(today).join('; ')}.

The traveler already sees each search result as a table with prices and links, so do not repeat the list: say which option you recommend and why, with its dates, then suggest a next step. Never state a price, airline or time that is not in a tool result. Prices are totals for all travelers: never call one per person or divide it. A comparison only covers the cities and dates tried: say so.

You cannot book, and you do not plan the days yet: "Plan this trip" on a result fills in the planner form, which builds the days. There is no booking screen.`;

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
  reply(
    turns: ChatTurn[],
    emit: (event: ChatEvent) => void,
    signal: AbortSignal = new AbortController().signal,
    today = new Date().toISOString().slice(0, 10),
  ): Promise<void> {
    // One trace per message: the model calls and the searches hang from it.
    return startActiveObservation(
      'chat',
      async (trace) => {
        trace.update({ input: turns[turns.length - 1].content, metadata: { turns: turns.length } });
        await this.converse(
          turns,
          (event) => {
            if (event.type === 'message') trace.update({ output: event.text });
            if (event.type === 'error') trace.update({ level: 'ERROR', statusMessage: event.message });
            emit(event);
          },
          signal,
          today,
        );
      },
      { asType: 'agent' },
    );
  }

  private async converse(
    turns: ChatTurn[],
    emit: (event: ChatEvent) => void,
    signal: AbortSignal,
    today: string,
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
      said: turns.filter((t) => t.role === 'user').map((t) => t.content).join(' '),
      signal,
      progress: (text) => emit({ type: 'status', text }),
      budget: { searches: MAX_SEARCHES, stays: MAX_STAY_SEARCHES },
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
            ? `The assistant is at its usage limit. Try again in ${error.minutes === 1 ? 'a minute' : `${error.minutes} minutes`}.`
            : 'The assistant is unavailable right now. You can still use the form.',
      });
    }
  }

  private runTool(call: ToolCall, context: ToolContext) {
    return startActiveObservation(
      call.function.name,
      async (span) => {
        span.update({ input: call.function.arguments });
        const outcome = await this.callTool(call, context);
        span.update({
          output: outcome.result,
          ...(outcome.result.startsWith('Error:') ? { level: 'ERROR' as const } : {}),
        });
        return outcome;
      },
      { asType: 'tool' },
    );
  }

  /** A failed tool is reported to the model, which can fix its call or tell the traveler. */
  private async callTool(call: ToolCall, context: ToolContext) {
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
