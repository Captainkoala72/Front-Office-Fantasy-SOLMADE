import { API_KEY_ENV } from "../catalog.js";
import { ApiError } from "../errors.js";
import type { EventSink, NormalizedUsage, ProviderId } from "../types.js";

export function getApiKey(provider: ProviderId): string {
  const envName = API_KEY_ENV[provider];
  const value = process.env[envName]?.trim();
  if (!value) {
    throw new ApiError(
      503,
      "provider_not_configured",
      `${provider} is not configured. Add ${envName} to the deployment environment.`,
    );
  }
  return value;
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function normalizeUsage(value: unknown): NormalizedUsage | undefined {
  if (!value || typeof value !== "object") return undefined;
  const usage = value as Record<string, unknown>;
  const inputTokens = finiteNumber(
    usage.input_tokens ?? usage.prompt_tokens ?? usage.total_input_tokens,
  );
  const outputTokens = finiteNumber(
    usage.output_tokens ?? usage.completion_tokens ?? usage.total_output_tokens,
  );
  const reasoningDetails =
    usage.output_tokens_details && typeof usage.output_tokens_details === "object"
      ? (usage.output_tokens_details as Record<string, unknown>)
      : usage.completion_tokens_details && typeof usage.completion_tokens_details === "object"
        ? (usage.completion_tokens_details as Record<string, unknown>)
        : undefined;
  const serverTools =
    usage.server_tool_use && typeof usage.server_tool_use === "object"
      ? (usage.server_tool_use as Record<string, unknown>)
      : undefined;
  const inputDetails =
    usage.input_tokens_details && typeof usage.input_tokens_details === "object"
      ? (usage.input_tokens_details as Record<string, unknown>)
      : usage.prompt_tokens_details && typeof usage.prompt_tokens_details === "object"
        ? (usage.prompt_tokens_details as Record<string, unknown>)
        : undefined;
  const normalized: NormalizedUsage = {
    inputTokens,
    outputTokens,
    totalTokens:
      finiteNumber(usage.total_tokens) ??
      (inputTokens !== undefined && outputTokens !== undefined ? inputTokens + outputTokens : undefined),
    reasoningTokens:
      finiteNumber(reasoningDetails?.reasoning_tokens) ?? finiteNumber(usage.total_thought_tokens),
    cachedTokens:
      finiteNumber(inputDetails?.cached_tokens) ?? finiteNumber(usage.total_cached_tokens),
    searchCalls:
      finiteNumber(serverTools?.web_search_requests) ??
      finiteNumber(usage.web_search_requests) ??
      finiteNumber(usage.search_calls),
    estimatedCostUsd:
      finiteNumber(usage.estimated_cost_usd) ?? finiteNumber(usage.cost_in_usd),
  };
  if (Object.values(normalized).every((entry) => entry === undefined)) return undefined;
  return normalized;
}

function sourceCandidate(value: Record<string, unknown>): { url: string; title?: string } | undefined {
  const url = value.url ?? value.uri ?? value.document_uri;
  if (typeof url !== "string" || !/^https?:\/\//i.test(url)) return undefined;
  const title = value.title ?? value.name ?? value.file_name;
  return { url, title: typeof title === "string" ? title : undefined };
}

export function emitSources(
  value: unknown,
  sink: EventSink,
  emitted = new Set<string>(),
  depth = 0,
): Set<string> {
  if (depth > 12 || value === null || value === undefined) return emitted;
  if (Array.isArray(value)) {
    for (const item of value) emitSources(item, sink, emitted, depth + 1);
    return emitted;
  }
  if (typeof value !== "object") return emitted;
  const record = value as Record<string, unknown>;
  const candidate = sourceCandidate(record);
  if (candidate && !emitted.has(candidate.url)) {
    emitted.add(candidate.url);
    // `sources` keeps this compatible with clients that consume source batches,
    // while the named normalized event remains singular `source`.
    sink.send("source", { ...candidate, sources: [candidate] });
  }
  for (const [key, child] of Object.entries(record)) {
    if (
      key === "encrypted_content" ||
      key === "signature" ||
      key === "data" ||
      key === "image" ||
      key === "audio"
    ) {
      continue;
    }
    emitSources(child, sink, emitted, depth + 1);
  }
  return emitted;
}

export function containsObjectType(value: unknown, expected: string, depth = 0): boolean {
  if (depth > 12 || value === null || value === undefined) return false;
  if (Array.isArray(value)) {
    return value.some((item) => containsObjectType(item, expected, depth + 1));
  }
  if (typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  if (record.type === expected) return true;
  return Object.entries(record).some(
    ([key, child]) =>
      !["encrypted_content", "signature", "data"].includes(key) &&
      containsObjectType(child, expected, depth + 1),
  );
}

export function extractResponseText(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  const raw = value as Record<string, unknown>;
  if (typeof raw.output_text === "string") return raw.output_text;
  if (Array.isArray(raw.content)) {
    return raw.content
      .filter((block) => block && typeof block === "object")
      .map((block) => {
        const content = block as Record<string, unknown>;
        return content.type === "text" && typeof content.text === "string" ? content.text : "";
      })
      .join("");
  }
  if (Array.isArray(raw.output)) {
    return raw.output
      .map((item) => extractResponseText(item))
      .filter(Boolean)
      .join("");
  }
  if (Array.isArray(raw.steps)) {
    return raw.steps
      .filter(
        (step) =>
          step && typeof step === "object" && (step as Record<string, unknown>).type === "model_output",
      )
      .map((step) => extractResponseText(step))
      .join("");
  }
  if (Array.isArray(raw.choices)) {
    return raw.choices
      .map((choice) => {
        if (!choice || typeof choice !== "object") return "";
        const message = (choice as Record<string, unknown>).message;
        if (message && typeof message === "object") {
          const content = (message as Record<string, unknown>).content;
          return typeof content === "string" ? content : "";
        }
        return "";
      })
      .join("");
  }
  return "";
}

export function cleanJsonText(text: string): string {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced ? fenced[1].trim() : trimmed;
}
