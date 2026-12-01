import { Injectable } from "@nestjs/common";
import { LlmDecision, LlmMessage, LlmProvider } from "../agent/llm-provider";
import { ToolDefinition } from "../common/tool.interface";
import { fetchWithTimeout } from "../common/http";

// Local models are slow (minutes per turn on modest hardware), so this ceiling is generous.
const OLLAMA_TIMEOUT_MS = Number(process.env.OLLAMA_TIMEOUT_MS ?? 300_000);

interface OllamaToolCall {
  function: {
    name: string;
    arguments: unknown;
  };
}

interface OllamaChatResponse {
  message: {
    content: string;
    tool_calls?: OllamaToolCall[];
  };
}

@Injectable()
export class OllamaProvider extends LlmProvider {
  private readonly baseUrl =
    process.env.OLLAMA_BASE_URL ?? "http://localhost:11434";
  private readonly model = process.env.OLLAMA_MODEL ?? "qwen3:8b";

  /** Passes tool calls in Ollama's native format, not as text. */
  private toOllamaMessage(message: LlmMessage) {
    if (message.toolCall) {
      return {
        role: "assistant",
        content: message.content,
        tool_calls: [
          {
            function: {
              name: message.toolCall.toolName,
              arguments: message.toolCall.input,
            },
          },
        ],
      };
    }
    if (message.role === "tool") {
      return {
        role: "tool",
        content: message.content,
        tool_name: message.toolName,
      };
    }
    return { role: message.role, content: message.content };
  }

  async decide(
    messages: LlmMessage[],
    tools: ToolDefinition[],
  ): Promise<LlmDecision> {
    const response = await fetchWithTimeout(`${this.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: this.model,
        stream: false,
        // qwen3 reasons out loud by default: at ~10 tokens/s each turn took minutes.
        think: false,
        // The default (4096) is too small for the tools' results.
        options: { num_ctx: 8192 },
        messages: messages.map((message) => this.toOllamaMessage(message)),
        tools: tools.map((tool) => ({
          type: "function",
          function: {
            name: tool.name,
            description: tool.description,
            parameters: tool.inputSchema,
          },
        })),
      }),
    }, OLLAMA_TIMEOUT_MS);

    if (!response.ok) {
      throw new Error(
        `Ollama responded ${response.status}: ${await response.text()}`,
      );
    }

    const data = (await response.json()) as OllamaChatResponse;
    const toolCall = data.message.tool_calls?.[0];

    if (toolCall) {
      return {
        type: "tool_call",
        toolCall: {
          toolName: toolCall.function.name,
          input: toolCall.function.arguments,
        },
      };
    }

    return { type: "final_answer", content: data.message.content };
  }
}
