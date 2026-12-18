import { startActiveObservation } from '@langfuse/tracing';
import { fetchWithTimeout } from '../common/http';

/** The slice of Groq's OpenAI-compatible API the chat uses. */
export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export type ModelMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

export interface ToolDefinition {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface ModelReply {
  content: string | null;
  toolCalls: ToolCall[];
}

/** The model behind the chat, so tests can stand in for Groq. */
export interface ChatModel {
  complete(messages: ModelMessage[], tools: ToolDefinition[]): Promise<ModelReply>;
}

export const CHAT_MODEL = Symbol('CHAT_MODEL');

export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b';
const URL = 'https://api.groq.com/openai/v1/chat/completions';
const TIMEOUT_MS = 60_000;
/** A rate limit that clears within this long is waited out; a longer one is reported. */
const MAX_WAIT_S = 30;

export class RateLimitedError extends Error {
  /** How long until the limit clears; the free plan's daily one takes many minutes. */
  readonly minutes: number;
  constructor(waitSeconds: number) {
    super('Groq rate limit reached.');
    this.minutes = Math.max(1, Math.ceil((Number.isFinite(waitSeconds) ? waitSeconds : 0) / 60));
  }
}

export class GroqClient implements ChatModel {
  constructor(
    private readonly apiKey: string,
    private readonly model = process.env.GROQ_MODEL || DEFAULT_GROQ_MODEL,
    private readonly sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
  ) {}

  complete(messages: ModelMessage[], tools: ToolDefinition[]): Promise<ModelReply> {
    return startActiveObservation(
      'groq',
      async (generation) => {
        generation.update({ model: this.model, input: { messages, tools } });
        const { reply, usage } = await this.request(messages, tools);
        generation.update({
          output: reply,
          ...(usage ? { usageDetails: { input: usage.prompt_tokens, output: usage.completion_tokens } } : {}),
        });
        return reply;
      },
      { asType: 'generation' },
    );
  }

  private async request(messages: ModelMessage[], tools: ToolDefinition[]) {
    // One retry for a short rate limit; two for a tool call the model wrote badly, which happens more.
    for (let attempt = 0; ; attempt++) {
      const res = await fetchWithTimeout(
        URL,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.apiKey}` },
          body: JSON.stringify({
            model: this.model,
            messages,
            tools,
            // Picking a tool needs little reasoning; these only exist on the gpt-oss models.
            ...(this.model.includes('gpt-oss') ? { reasoning_effort: 'low', include_reasoning: false } : {}),
          }),
        },
        TIMEOUT_MS,
      );

      if (res.ok) {
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string | null; tool_calls?: ToolCall[] } }>;
          usage?: { prompt_tokens: number; completion_tokens: number };
        };
        const message = data.choices?.[0]?.message;
        if (!message) throw new Error('Groq returned no message.');
        const reply: ModelReply = { content: message.content ?? null, toolCalls: message.tool_calls ?? [] };
        return { reply, usage: data.usage };
      }

      const body = await res.text();
      if (res.status === 429) {
        const wait = Number(res.headers.get('retry-after') ?? Number.NaN);
        if (attempt === 0 && wait <= MAX_WAIT_S) {
          await this.sleep(wait * 1000);
          continue;
        }
        throw new RateLimitedError(wait);
      }
      if (attempt < 2 && res.status === 400 && body.includes('tool_use_failed')) continue;
      throw new Error(`Groq responded ${res.status}: ${body.slice(0, 300)}`);
    }
  }
}
