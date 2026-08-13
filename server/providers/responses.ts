import { MODEL_CATALOG } from "../catalog.js";
import type { CanonicalContext } from "../context.js";
import { ApiError } from "../errors.js";
import { jsonPostHeaders, providerFetch, providerJson } from "../http.js";
import { parseSse, parseSseJson } from "../sse.js";
import type {
  ChatRequest,
  EventSink,
  NormalizedUsage,
  ProviderRunResult,
  RosterExtractRequest,
} from "../types.js";
import {
  containsObjectType,
  emitSources,
  extractResponseText,
  getApiKey,
  normalizeUsage,
} from "./common.js";

interface ResponsesEndpoint {
  url: string;
  providerLabel: string;
}

function endpoint(provider: ChatRequest["provider"]): ResponsesEndpoint {
  if (provider === "openai") {
    return { url: "https://api.openai.com/v1/responses", providerLabel: "OpenAI" };
  }
  if (provider === "xai") {
    return { url: "https://api.x.ai/v1/responses", providerLabel: "xAI" };
  }
  if (provider === "deepseek") {
    return { url: "https://api.deepseek.com/responses", providerLabel: "DeepSeek" };
  }
  throw new ApiError(500, "routing_error", `Responses routing is not available for ${provider}.`);
}

function bodyFor(request: ChatRequest, context: CanonicalContext, stream: boolean): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: request.apiModel,
    instructions: context.system,
    input: context.messages.map((message) => ({ role: message.role, content: message.content })),
    tools: [{ type: "web_search" }],
    tool_choice: "required",
    reasoning: { effort: request.reasoningEffort },
    max_output_tokens: 65_536,
    stream,
    store: false,
  };
  if (request.chatId && request.provider === "xai") body.prompt_cache_key = request.chatId;
  if (request.provider === "openai") {
    body.tools = [{
      type: "web_search",
      external_web_access: true,
      search_context_size: "high",
      return_token_budget: "unlimited",
    }];
    body.include = ["web_search_call.action.sources"];
    body.max_tool_calls = 24;
    body.reasoning = { effort: request.reasoningEffort, summary: "auto" };
  }
  if (request.provider === "deepseek") {
    // DeepSeek's Responses implementation exposes the user-facing off/low/high/max
    // control through the same reasoning object while keeping its own search tool.
    body.reasoning =
      request.reasoningEffort === "off"
        ? { effort: "none" }
        : { effort: request.reasoningEffort };
    body.tool_choice = { type: "web_search" };
  }
  if (request.provider === "xai") {
    body.tools = [{ type: "web_search", enable_image_understanding: true }];
    body.max_turns = 10;
  }
  return body;
}

function eventType(payload: Record<string, unknown>, fallback?: string): string {
  return typeof payload.type === "string" ? payload.type : fallback ?? "";
}

function emitResponseEvent(
  payload: Record<string, unknown>,
  fallbackType: string | undefined,
  sink: EventSink,
  sources: Set<string>,
): { deltaChars: number; usage?: NormalizedUsage; responseId?: string; finishReason?: string } {
  const type = eventType(payload, fallbackType);
  let deltaChars = 0;
  let usage: NormalizedUsage | undefined;
  let responseId: string | undefined;
  let finishReason: string | undefined;

  if (type === "response.created" || type === "response.in_progress") {
    const response = payload.response as Record<string, unknown> | undefined;
    responseId = typeof response?.id === "string" ? response.id : undefined;
    sink.send("status", { stage: "researching", message: "Preparing provider-native research…" });
  } else if (
    type.includes("web_search_call") ||
    (payload.item &&
      typeof payload.item === "object" &&
      (payload.item as Record<string, unknown>).type === "web_search_call")
  ) {
    if (type.endsWith("searching") || type.endsWith("in_progress") || type.endsWith("added")) {
      sink.send("status", { stage: "searching", message: "Searching the web…" });
    }
    emitSources(payload, sink, sources);
  } else if (type === "response.output_text.delta" && typeof payload.delta === "string") {
    deltaChars += payload.delta.length;
    sink.send("delta", { text: payload.delta });
  } else if (
    (type === "response.reasoning_text.delta" ||
      type === "response.reasoning_summary_text.delta") &&
    typeof payload.delta === "string"
  ) {
    sink.send("reasoning", { summary: payload.delta });
  } else if (type === "response.refusal.delta" && typeof payload.delta === "string") {
    deltaChars += payload.delta.length;
    sink.send("delta", { text: payload.delta });
  } else if (type === "response.completed" || type === "response.incomplete") {
    const response = payload.response as Record<string, unknown> | undefined;
    responseId = typeof response?.id === "string" ? response.id : undefined;
    usage = normalizeUsage(response?.usage);
    finishReason = type === "response.incomplete" ? "incomplete" : "completed";
    emitSources(response, sink, sources);
  } else if (type === "response.failed" || type === "error") {
    const error = (payload.response as Record<string, unknown> | undefined)?.error ?? payload.error;
    let message = "The provider failed while generating its response.";
    if (error && typeof error === "object" && typeof (error as Record<string, unknown>).message === "string") {
      message = (error as Record<string, unknown>).message as string;
    }
    throw new ApiError(502, "provider_generation_failed", message);
  }
  if (type.endsWith(".done") || type.endsWith(".completed")) emitSources(payload, sink, sources);
  return { deltaChars, usage, responseId, finishReason };
}

export async function runResponsesProvider(
  request: ChatRequest,
  context: CanonicalContext,
  sink: EventSink,
  signal?: AbortSignal,
): Promise<ProviderRunResult> {
  const target = endpoint(request.provider);
  const key = getApiKey(request.provider);
  const definition = MODEL_CATALOG[request.model as keyof typeof MODEL_CATALOG];
  const stream = definition.upstreamStreaming;
  const body = bodyFor(request, context, stream);
  const sources = new Set<string>();

  if (!stream) {
    sink.send("status", {
      stage: "researching",
      message: "This model completes its full research pass before returning text…",
    });
    const result = await providerJson<Record<string, unknown>>(
      target.providerLabel,
      target.url,
      { method: "POST", headers: jsonPostHeaders(key), body: JSON.stringify(body) },
      signal,
    );
    const text = extractResponseText(result);
    if (!text) throw new ApiError(502, "empty_provider_response", `${target.providerLabel} returned no text.`);
    if (!containsObjectType(result, "web_search_call")) {
      throw new ApiError(
        502,
        "native_search_not_completed",
        `${target.providerLabel} did not complete its required native web search. No fallback was used.`,
      );
    }
    emitSources(result, sink, sources);
    sink.send("delta", { text });
    const usage = normalizeUsage(result.usage);
    if (usage) sink.send("usage", usage);
    return {
      responseId: typeof result.id === "string" ? result.id : undefined,
      finishReason: typeof result.status === "string" ? result.status : "completed",
      usage,
    };
  }

  const { response, cleanup } = await providerFetch(
    target.providerLabel,
    target.url,
    { method: "POST", headers: jsonPostHeaders(key), body: JSON.stringify(body) },
    signal,
  );
  let deltaChars = 0;
  let responseId: string | undefined;
  let finishReason: string | undefined;
  let usage: NormalizedUsage | undefined;
  let searchSucceeded = false;
  try {
    for await (const event of parseSse(response.body)) {
      if (sink.isClosed()) break;
      const parsed = parseSseJson(event);
      if (parsed === "[DONE]") break;
      if (!parsed || typeof parsed !== "object") continue;
      const payload = parsed as Record<string, unknown>;
      if (containsObjectType(payload, "web_search_call") || eventType(payload, event.event).includes("web_search_call")) {
        searchSucceeded = true;
      }
      const emitted = emitResponseEvent(payload, event.event, sink, sources);
      deltaChars += emitted.deltaChars;
      responseId = emitted.responseId ?? responseId;
      finishReason = emitted.finishReason ?? finishReason;
      if (emitted.usage) {
        usage = emitted.usage;
        sink.send("usage", usage);
      }
      if (
        deltaChars === 0 &&
        (eventType(payload, event.event) === "response.completed" ||
          eventType(payload, event.event) === "response.incomplete")
      ) {
        const text = extractResponseText(payload.response);
        if (text) {
          deltaChars += text.length;
          sink.send("delta", { text });
        }
      }
    }
  } finally {
    cleanup();
  }
  if (!searchSucceeded && !sink.isClosed()) {
    throw new ApiError(
      502,
      "native_search_not_completed",
      `${target.providerLabel} did not complete its required native web search. No fallback was used.`,
    );
  }
  if (deltaChars === 0 && !sink.isClosed()) {
    throw new ApiError(502, "empty_provider_response", `${target.providerLabel} returned no answer text.`);
  }
  return { responseId, finishReason: finishReason ?? "completed", usage };
}

export async function extractRosterWithResponses(
  request: RosterExtractRequest,
  prompt: string,
  schema: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<unknown> {
  if (request.provider !== "openai" && request.provider !== "xai") {
    throw new ApiError(500, "routing_error", "Roster extraction was routed to the wrong provider.");
  }
  const target = endpoint(request.provider);
  const key = getApiKey(request.provider);
  const body: Record<string, unknown> = {
    model: request.apiModel,
    input: [
      {
        role: "user",
        content: [
          { type: "input_text", text: prompt },
          {
            type: "input_image",
            image_url: request.image.dataUrl,
            detail: request.provider === "openai" ? "original" : "high",
          },
        ],
      },
    ],
    text: {
      format: {
        type: "json_schema",
        name: "fantasy_roster",
        strict: true,
        schema,
      },
    },
    store: false,
  };
  if (request.provider === "openai") body.reasoning = { effort: "high" };
  const result = await providerJson<Record<string, unknown>>(
    target.providerLabel,
    target.url,
    { method: "POST", headers: jsonPostHeaders(key), body: JSON.stringify(body) },
    signal,
  );
  return { text: extractResponseText(result), raw: result };
}
