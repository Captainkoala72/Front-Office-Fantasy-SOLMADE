import type { CanonicalContext } from "../context.js";
import { ApiError } from "../errors.js";
import { providerFetch, providerJson } from "../http.js";
import { parseSse, parseSseJson } from "../sse.js";
import type {
  ChatRequest,
  EventSink,
  NormalizedUsage,
  ProviderRunResult,
  RosterExtractRequest,
} from "../types.js";
import { emitSources, extractResponseText, getApiKey, normalizeUsage } from "./common.js";

const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";

function headers(apiKey: string): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "x-api-key": apiKey,
    "anthropic-version": "2023-06-01",
  };
}

function webResultSucceeded(block: Record<string, unknown>): boolean {
  if (block.type !== "web_search_tool_result") return false;
  const content = block.content;
  if (content && typeof content === "object" && !Array.isArray(content)) {
    const type = (content as Record<string, unknown>).type;
    if (typeof type === "string" && type.includes("error")) return false;
  }
  return true;
}

function applyDelta(block: Record<string, unknown>, delta: Record<string, unknown>): void {
  if (delta.type === "text_delta" && typeof delta.text === "string") {
    block.text = `${typeof block.text === "string" ? block.text : ""}${delta.text}`;
  } else if (delta.type === "thinking_delta" && typeof delta.thinking === "string") {
    block.thinking = `${typeof block.thinking === "string" ? block.thinking : ""}${delta.thinking}`;
  } else if (delta.type === "signature_delta" && typeof delta.signature === "string") {
    block.signature = `${typeof block.signature === "string" ? block.signature : ""}${delta.signature}`;
  } else if (delta.type === "input_json_delta" && typeof delta.partial_json === "string") {
    block.__partialJson = `${typeof block.__partialJson === "string" ? block.__partialJson : ""}${delta.partial_json}`;
  }
}

function finalBlock(block: Record<string, unknown>): Record<string, unknown> {
  const copy = { ...block };
  if (typeof copy.__partialJson === "string") {
    try {
      copy.input = JSON.parse(copy.__partialJson);
    } catch {
      copy.input = {};
    }
    delete copy.__partialJson;
  }
  return copy;
}

export async function runAnthropic(
  request: ChatRequest,
  context: CanonicalContext,
  sink: EventSink,
  signal?: AbortSignal,
): Promise<ProviderRunResult> {
  const apiKey = getApiKey("anthropic");
  const messages: Array<Record<string, unknown>> = context.messages.map((message) => ({
    role: message.role,
    content: message.content,
  }));
  const emittedSources = new Set<string>();
  let usage: NormalizedUsage | undefined;
  let responseId: string | undefined;
  let finishReason = "completed";
  let searchSucceeded = false;
  let answerChars = 0;

  for (let continuation = 0; continuation < 3; continuation += 1) {
    const body = {
      model: request.apiModel,
      system: context.system,
      messages,
      max_tokens: 65_536,
      thinking: { type: "adaptive", display: "summarized" },
      output_config: { effort: request.reasoningEffort },
      tools: [
        {
          type: "web_search_20260318",
          name: "web_search",
          max_uses: 12,
        },
      ],
      tool_choice: continuation === 0 ? { type: "any" } : { type: "auto" },
      stream: true,
    };
    const { response, cleanup } = await providerFetch(
      "Anthropic",
      ANTHROPIC_MESSAGES_URL,
      { method: "POST", headers: headers(apiKey), body: JSON.stringify(body) },
      signal,
    );
    const blocks = new Map<number, Record<string, unknown>>();
    let stoppedForPause = false;
    try {
      for await (const event of parseSse(response.body)) {
        if (sink.isClosed()) break;
        const parsed = parseSseJson(event);
        if (parsed === "[DONE]" || !parsed || typeof parsed !== "object") continue;
        const payload = parsed as Record<string, unknown>;
        const type = typeof payload.type === "string" ? payload.type : event.event;
        if (type === "message_start") {
          const message = payload.message as Record<string, unknown> | undefined;
          responseId = typeof message?.id === "string" ? message.id : responseId;
          const nextUsage = normalizeUsage(message?.usage);
          if (nextUsage) usage = { ...usage, ...nextUsage };
          sink.send("status", { stage: "researching", message: "Preparing native web research…" });
        } else if (type === "content_block_start") {
          const index = typeof payload.index === "number" ? payload.index : blocks.size;
          const block =
            payload.content_block && typeof payload.content_block === "object"
              ? { ...(payload.content_block as Record<string, unknown>) }
              : {};
          blocks.set(index, block);
          if (block.type === "server_tool_use" && block.name === "web_search") {
            sink.send("status", { stage: "searching", message: "Searching the web…" });
          } else if (block.type === "web_search_tool_result") {
            searchSucceeded = searchSucceeded || webResultSucceeded(block);
            emitSources(block, sink, emittedSources);
          } else if (block.type === "text" && typeof block.text === "string" && block.text) {
            answerChars += block.text.length;
            sink.send("delta", { text: block.text });
          } else if (block.type === "thinking") {
            sink.send("status", { stage: "reasoning", message: "Reasoning over the research…" });
          }
        } else if (type === "content_block_delta") {
          const index = typeof payload.index === "number" ? payload.index : -1;
          const block = blocks.get(index);
          const delta =
            payload.delta && typeof payload.delta === "object"
              ? (payload.delta as Record<string, unknown>)
              : undefined;
          if (!delta) continue;
          if (block) applyDelta(block, delta);
          if (delta.type === "text_delta" && typeof delta.text === "string") {
            answerChars += delta.text.length;
            sink.send("delta", { text: delta.text });
          } else if (delta.type === "thinking_delta" && typeof delta.thinking === "string") {
            sink.send("reasoning", { summary: delta.thinking });
          } else if (delta.type === "citations_delta") {
            emitSources(delta, sink, emittedSources);
          }
        } else if (type === "content_block_stop") {
          const index = typeof payload.index === "number" ? payload.index : -1;
          const block = blocks.get(index);
          if (block?.type === "server_tool_use" && typeof block.__partialJson === "string") {
            try {
              const args = JSON.parse(block.__partialJson) as Record<string, unknown>;
              if (typeof args.query === "string") {
                sink.send("status", {
                  stage: "searching",
                  message: `Searching: ${args.query.slice(0, 160)}`,
                });
              }
            } catch {
              // The provider still executes the native tool; a progress label is optional.
            }
          }
        } else if (type === "message_delta") {
          const delta = payload.delta as Record<string, unknown> | undefined;
          if (typeof delta?.stop_reason === "string") {
            finishReason = delta.stop_reason;
            stoppedForPause = delta.stop_reason === "pause_turn";
          }
          const nextUsage = normalizeUsage(payload.usage);
          if (nextUsage) usage = { ...usage, ...nextUsage };
        } else if (type === "error") {
          const error = payload.error as Record<string, unknown> | undefined;
          throw new ApiError(
            502,
            "provider_generation_failed",
            typeof error?.message === "string" ? error.message : "Anthropic streaming request failed.",
          );
        }
      }
    } finally {
      cleanup();
    }
    if (usage?.searchCalls && usage.searchCalls > 0) searchSucceeded = true;
    if (!stoppedForPause) break;
    const content = [...blocks.entries()]
      .sort(([left], [right]) => left - right)
      .map(([, block]) => finalBlock(block));
    if (content.length === 0) {
      throw new ApiError(502, "provider_pause_error", "Anthropic paused without resumable content.");
    }
    messages.push({ role: "assistant", content });
    sink.send("status", { stage: "researching", message: "Continuing the research pass…" });
  }

  if (!searchSucceeded) {
    throw new ApiError(
      502,
      "native_search_not_completed",
      "Anthropic did not complete its required native web search. No fallback was used.",
    );
  }
  if (answerChars === 0) {
    throw new ApiError(502, "empty_provider_response", "Anthropic returned no answer text.");
  }
  if (usage) sink.send("usage", usage);
  return { responseId, finishReason, usage };
}

export async function extractRosterWithAnthropic(
  request: RosterExtractRequest,
  prompt: string,
  schema: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<unknown> {
  const apiKey = getApiKey("anthropic");
  const result = await providerJson<Record<string, unknown>>(
    "Anthropic",
    ANTHROPIC_MESSAGES_URL,
    {
      method: "POST",
      headers: headers(apiKey),
      body: JSON.stringify({
        model: request.apiModel,
        max_tokens: 8_192,
        output_config: {
          effort: "medium",
          format: { type: "json_schema", schema },
        },
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: {
                  type: "base64",
                  media_type: request.image.mimeType,
                  data: request.image.base64,
                },
              },
              { type: "text", text: prompt },
            ],
          },
        ],
      }),
    },
    signal,
  );
  return { text: extractResponseText(result), raw: result };
}
