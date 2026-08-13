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

const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";

function headers(apiKey: string): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "x-goog-api-key": apiKey,
  };
}

function fullHistoryInput(context: CanonicalContext): string {
  return `Complete visible conversation (chronological):\n\n${context.transcript}\n\nAnswer the final USER turn.`;
}

export async function runGemini(
  request: ChatRequest,
  context: CanonicalContext,
  sink: EventSink,
  signal?: AbortSignal,
): Promise<ProviderRunResult> {
  const apiKey = getApiKey("gemini");
  const body = {
    model: request.apiModel,
    system_instruction: context.system,
    input: fullHistoryInput(context),
    tools: [{ type: "google_search", search_types: ["web_search"] }],
    generation_config: {
      thinking_level: request.reasoningEffort,
      thinking_summaries: "auto",
      tool_choice: "any",
      max_output_tokens: 65_536,
    },
    stream: true,
    store: false,
  };
  const { response, cleanup } = await providerFetch(
    "Gemini",
    GEMINI_URL,
    { method: "POST", headers: headers(apiKey), body: JSON.stringify(body) },
    signal,
  );
  const sources = new Set<string>();
  let answerChars = 0;
  let searchSucceeded = false;
  let usage: NormalizedUsage | undefined;
  let responseId: string | undefined;
  let finishReason = "completed";
  try {
    for await (const event of parseSse(response.body)) {
      if (sink.isClosed()) break;
      const parsed = parseSseJson(event);
      if (parsed === "[DONE]" || !parsed || typeof parsed !== "object") continue;
      const payload = parsed as Record<string, unknown>;
      const type =
        typeof payload.event_type === "string"
          ? payload.event_type
          : typeof payload.type === "string"
            ? payload.type
            : event.event;
      if (type === "interaction.created" || type === "interaction.in_progress") {
        const interaction = payload.interaction as Record<string, unknown> | undefined;
        responseId = typeof interaction?.id === "string" ? interaction.id : responseId;
        sink.send("status", { stage: "researching", message: "Preparing Google Search research…" });
      } else if (type === "step.start") {
        const step = payload.step as Record<string, unknown> | undefined;
        if (step?.type === "google_search_call") {
          sink.send("status", { stage: "searching", message: "Searching with Google…" });
        } else if (step?.type === "google_search_result") {
          searchSucceeded = step.is_error !== true;
          emitSources(step, sink, sources);
        } else if (step?.type === "thought") {
          sink.send("status", { stage: "reasoning", message: "Reasoning over search results…" });
        } else if (step?.type === "model_output" && Array.isArray(step.content)) {
          for (const content of step.content) {
            if (!content || typeof content !== "object") continue;
            const block = content as Record<string, unknown>;
            if (block.type === "text" && typeof block.text === "string") {
              answerChars += block.text.length;
              sink.send("delta", { text: block.text });
            }
            emitSources(block, sink, sources);
          }
        }
      } else if (type === "step.delta") {
        const delta = payload.delta as Record<string, unknown> | undefined;
        if (delta?.type === "text" && typeof delta.text === "string") {
          answerChars += delta.text.length;
          sink.send("delta", { text: delta.text });
        } else if (delta?.type === "thought_summary") {
          const content = delta.content as Record<string, unknown> | undefined;
          if (typeof content?.text === "string") sink.send("reasoning", { summary: content.text });
        } else if (delta?.type === "google_search_call") {
          sink.send("status", { stage: "searching", message: "Searching with Google…" });
        } else if (delta?.type === "google_search_result") {
          searchSucceeded = delta.is_error !== true;
        }
        emitSources(delta, sink, sources);
      } else if (type === "step.stop") {
        const step = payload.step as Record<string, unknown> | undefined;
        if (step?.type === "google_search_result") searchSucceeded = step.is_error !== true;
        emitSources(step, sink, sources);
      } else if (type === "interaction.completed") {
        const interaction = payload.interaction as Record<string, unknown> | undefined;
        responseId = typeof interaction?.id === "string" ? interaction.id : responseId;
        finishReason = typeof interaction?.status === "string" ? interaction.status : "completed";
        usage = normalizeUsage(interaction?.usage);
        const toolCounts = interaction?.usage && typeof interaction.usage === "object"
          ? (interaction.usage as Record<string, unknown>).grounding_tool_count
          : undefined;
        if (toolCounts) searchSucceeded = true;
        emitSources(interaction, sink, sources);
      } else if (type === "error") {
        const error = payload.error as Record<string, unknown> | undefined;
        throw new ApiError(
          502,
          "provider_generation_failed",
          typeof error?.message === "string" ? error.message : "Gemini interaction failed.",
        );
      }
    }
  } finally {
    cleanup();
  }
  if (!searchSucceeded) {
    throw new ApiError(
      502,
      "native_search_not_completed",
      "Gemini did not complete its required native Google Search. No fallback was used.",
    );
  }
  if (answerChars === 0) {
    throw new ApiError(502, "empty_provider_response", "Gemini returned no answer text.");
  }
  if (usage) sink.send("usage", usage);
  return { responseId, finishReason, usage };
}

export async function extractRosterWithGemini(
  request: RosterExtractRequest,
  prompt: string,
  schema: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<unknown> {
  const apiKey = getApiKey("gemini");
  const result = await providerJson<Record<string, unknown>>(
    "Gemini",
    GEMINI_URL,
    {
      method: "POST",
      headers: headers(apiKey),
      body: JSON.stringify({
        model: request.apiModel,
        input: [
          { type: "image", mime_type: request.image.mimeType, data: request.image.base64 },
          { type: "text", text: prompt },
        ],
        generation_config: { thinking_level: "medium", max_output_tokens: 8_192 },
        response_format: { type: "text", mime_type: "application/json", schema },
        store: false,
      }),
    },
    signal,
  );
  return { text: extractResponseText(result), raw: result };
}
