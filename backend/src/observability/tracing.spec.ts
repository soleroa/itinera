import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base';
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node';
import { ChatService } from '../chat/chat.service';
import { GroqClient } from '../chat/groq.client';
import { startTracing } from './tracing';

describe('tracing', () => {
  it('stays off without both Langfuse keys', () => {
    assert.equal(startTracing({}), false);
    assert.equal(startTracing({ LANGFUSE_PUBLIC_KEY: 'pk' }), false);
  });

  it('records a message as one trace with its model calls and searches', async (t) => {
    const exporter = new InMemorySpanExporter();
    new NodeTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] }).register();
    const answers = [
      { content: null, tool_calls: [{ id: '1', type: 'function', function: { name: 'compare', arguments: '{}' } }] },
      { content: 'Lisbon.' },
    ];
    t.mock.method(globalThis, 'fetch', async () =>
      Response.json({ choices: [{ message: answers.shift() }], usage: { prompt_tokens: 7, completion_tokens: 3 } }),
    );
    const tools = { run: async () => ({ result: 'found', card: undefined }) };

    await new ChatService(new GroqClient('key'), tools as never).reply([{ role: 'user', content: 'europe' }], () => {});

    const spans = exporter.getFinishedSpans();
    const root = spans.find((s) => s.name === 'chat')!;
    assert.deepEqual(spans.map((s) => s.name), ['groq', 'compare', 'groq', 'chat']);
    assert.ok(spans.every((s) => s.spanContext().traceId === root.spanContext().traceId));
    assert.equal(root.attributes['langfuse.observation.output'], 'Lisbon.');
    assert.equal(spans[0].attributes['langfuse.observation.type'], 'generation');
    assert.equal(spans[0].attributes['langfuse.observation.usage_details'], '{"input":7,"output":3}');
  });
});
