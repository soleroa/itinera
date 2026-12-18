import { Logger, Module, OnApplicationShutdown } from '@nestjs/common';
import { LangfuseSpanProcessor } from '@langfuse/otel';
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node';

let provider: NodeTracerProvider | undefined;

/**
 * Sends the model calls to Langfuse. Optional, like the chat itself: without both keys nothing is
 * registered and the `@langfuse/tracing` calls around the app do nothing.
 */
export function startTracing(env = process.env): boolean {
  if (provider) return true;
  if (!env.LANGFUSE_PUBLIC_KEY || !env.LANGFUSE_SECRET_KEY) return false;
  provider = new NodeTracerProvider({ spanProcessors: [new LangfuseSpanProcessor()] });
  provider.register();
  return true;
}

/** Traces are sent in batches: what is pending goes out before the process ends. */
export async function stopTracing(): Promise<void> {
  const running = provider;
  provider = undefined;
  await running?.shutdown().catch((error) => Logger.warn(`Traces not sent: ${error}`, 'Tracing'));
}

@Module({})
export class TracingModule implements OnApplicationShutdown {
  onApplicationShutdown() {
    return stopTracing();
  }
}
