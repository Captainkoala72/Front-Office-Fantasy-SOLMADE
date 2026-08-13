import type { CanonicalContext } from "../context.js";
import { ApiError } from "../errors.js";
import { jsonPostHeaders, providerJson } from "../http.js";
import type {
  ChatRequest,
  EventSink,
  NormalizedUsage,
  ProviderRunResult,
  RosterExtractRequest,
} from "../types.js";
import { extractResponseText, getApiKey, normalizeUsage } from "./common.js";

const BASE_URL = "https://api.moonshot.ai/v1";
const CHAT_URL = `${BASE_URL}/chat/completions`;
const FORMULA_URI = "moonshot/web-search:latest";
const FORMULA_PATH = "moonshot/web-search:latest";

interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

interface CompletionMessage {
  role?: string;
  content?: string | null;
  reasoning_content?: string | null;
  tool_calls?: ToolCall[];
}

interface CompletionResponse {
  id?: string;
  choices?: Array<{
    message?: CompletionMessage;
    finish_reason?: string;
  }>;
  usage?: Record<string, unknown>;
}

function assertToolCall(value: unknown): ToolCall {
  if (!value || typeof value !== "object") {
    throw new ApiError(502, "invalid_tool_call", "Kimi returned an invalid web-search call.");
  }
  const raw = value as Record<string, unknown>;
  const fn = raw.function as Record<string, unknown> | undefined;
  if (
    typeof raw.id !== "string" ||
    !fn ||
    fn.name !== "web_search" ||
    typeof fn.arguments !== "string"
  ) {
    throw new ApiError(502, "invalid_tool_call", "Kimi returned an unsupported tool call.");
  }
  try {
    const args = JSON.parse(fn.arguments) as Record<string, unknown>;
    if (typeof args.query !== "string" || !args.query.trim()) throw new Error("query missing");
  } catch {
    throw new ApiError(502, "invalid_tool_call", "Kimi returned invalid web-search arguments.");
  }
  return {
    id: raw.id,
    type: "function",
    function: { name: "web_search", arguments: fn.arguments },
  };
}

function mergeUsage(current: NormalizedUsage | undefined, next: NormalizedUsage | undefined) {
  if (!next) return current;
  if (!current) return next;
  return {
    inputTokens: (current.inputTokens ?? 0) + (next.inputTokens ?? 0),
    outputTokens: (current.outputTokens ?? 0) + (next.outputTokens ?? 0),
    totalTokens: (current.totalTokens ?? 0) + (next.totalTokens ?? 0),
    reasoningTokens: (current.reasoningTokens ?? 0) + (next.reasoningTokens ?? 0),
    cachedTokens: (current.cachedTokens ?? 0) + (next.cachedTokens ?? 0),
    searchCalls: (current.searchCalls ?? 0) + (next.searchCalls ?? 0),
  };
}

export async function runMoonshot(
  request: ChatRequest,
  context: CanonicalContext,
  sink: EventSink,
  signal?: AbortSignal,
): Promise<ProviderRunResult> {
  const apiKey = getApiKey("moonshot");
  const authHeaders = jsonPostHeaders(apiKey);
  sink.send("status", { stage: "researching", message: "Loading Kimi's official web-search tool…" });
  const toolList = await providerJson<Record<string, unknown>>(
    "Moonshot",
    `${BASE_URL}/formulas/${FORMULA_PATH}/tools`,
    { method: "GET", headers: { Authorization: `Bearer ${apiKey}` } },
    signal,
  );
  if (!Array.isArray(toolList.tools) || toolList.tools.length === 0) {
    throw new ApiError(502, "native_search_unavailable", "Moonshot did not return its native search tool.");
  }

  const messages: Array<Record<string, unknown>> = [
    { role: "system", content: context.system },
    ...context.messages.map((message) => ({ role: message.role, content: message.content })),
  ];
  let usage: NormalizedUsage | undefined;
  let responseId: string | undefined;
  let finishReason = "completed";
  let searchCalls = 0;
  let finalText = "";

  for (let round = 0; round < 8; round += 1) {
    const completion = await providerJson<CompletionResponse>(
      "Moonshot",
      CHAT_URL,
      {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          model: request.apiModel,
          messages,
          tools: toolList.tools,
          tool_choice: round === 0 ? "required" : "auto",
          reasoning_effort: request.reasoningEffort,
          max_completion_tokens: 65_536,
          stream: false,
        }),
      },
      signal,
    );
    responseId = completion.id ?? responseId;
    usage = mergeUsage(usage, normalizeUsage(completion.usage));
    const choice = completion.choices?.[0];
    const message = choice?.message;
    if (!message) throw new ApiError(502, "empty_provider_response", "Kimi returned no message.");
    finishReason = choice?.finish_reason ?? finishReason;
    if (typeof message.reasoning_content === "string" && message.reasoning_content) {
      sink.send("reasoning", { summary: message.reasoning_content });
    }
    const calls = Array.isArray(message.tool_calls) ? message.tool_calls.map(assertToolCall) : [];
    if (calls.length === 0) {
      finalText = typeof message.content === "string" ? message.content : "";
      break;
    }
    messages.push({ role: "assistant", content: message.content ?? null, tool_calls: calls });
    for (const call of calls) {
      const args = JSON.parse(call.function.arguments) as { query: string };
      sink.send("status", {
        stage: "searching",
        message: `Searching: ${args.query.slice(0, 160)}`,
      });
      const fiber = await providerJson<Record<string, unknown>>(
        "Moonshot",
        `${BASE_URL}/formulas/${FORMULA_PATH}/fibers`,
        {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({
            name: call.function.name,
            arguments: call.function.arguments,
          }),
        },
        signal,
      );
      if (fiber.status !== "succeeded") {
        throw new ApiError(502, "native_search_failed", "Moonshot's native web search failed.");
      }
      const formula = typeof fiber.formula === "string" ? fiber.formula : FORMULA_URI;
      if (formula !== FORMULA_URI) {
        throw new ApiError(502, "native_search_failed", "Moonshot returned an unexpected search tool result.");
      }
      const contextResult = fiber.context as Record<string, unknown> | undefined;
      const result = contextResult?.output ?? contextResult?.encrypted_output;
      if (typeof result !== "string" || !result) {
        throw new ApiError(502, "native_search_failed", "Moonshot's web search returned no result.");
      }
      searchCalls += 1;
      messages.push({ role: "tool", tool_call_id: call.id, content: result });
    }
  }

  if (searchCalls === 0) {
    throw new ApiError(
      502,
      "native_search_not_completed",
      "Kimi did not complete its required native web search. No fallback was used.",
    );
  }
  if (!finalText) throw new ApiError(502, "empty_provider_response", "Kimi returned no answer text.");
  // Kimi's verified K3 Formula flow is unary. We still normalize the complete
  // result into the same browser SSE protocol after the research loop finishes.
  sink.send("delta", { text: finalText });
  usage = { ...usage, searchCalls };
  sink.send("usage", usage);
  return { responseId, finishReason, usage };
}

export async function extractRosterWithMoonshot(
  request: RosterExtractRequest,
  prompt: string,
  schema: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<unknown> {
  const apiKey = getApiKey("moonshot");
  const result = await providerJson<Record<string, unknown>>(
    "Moonshot",
    CHAT_URL,
    {
      method: "POST",
      headers: jsonPostHeaders(apiKey),
      body: JSON.stringify({
        model: request.apiModel,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              { type: "image_url", image_url: { url: request.image.dataUrl } },
            ],
          },
        ],
        reasoning_effort: "high",
        response_format: {
          type: "json_schema",
          json_schema: { name: "fantasy_roster", strict: true, schema },
        },
        max_completion_tokens: 8_192,
        stream: false,
      }),
    },
    signal,
  );
  return { text: extractResponseText(result), raw: result };
}
