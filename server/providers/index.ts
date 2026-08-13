import type { CanonicalContext } from "../context.js";
import { ApiError } from "../errors.js";
import type { ChatRequest, EventSink, ProviderRunResult, RosterExtractRequest } from "../types.js";
import { extractRosterWithAnthropic, runAnthropic } from "./anthropic.js";
import { extractRosterWithGemini, runGemini } from "./gemini.js";
import { extractRosterWithMoonshot, runMoonshot } from "./moonshot.js";
import { extractRosterWithResponses, runResponsesProvider } from "./responses.js";

export async function runProviderChat(
  request: ChatRequest,
  context: CanonicalContext,
  sink: EventSink,
  signal?: AbortSignal,
): Promise<ProviderRunResult> {
  switch (request.provider) {
    case "anthropic":
      return runAnthropic(request, context, sink, signal);
    case "openai":
    case "xai":
    case "deepseek":
      return runResponsesProvider(request, context, sink, signal);
    case "gemini":
      return runGemini(request, context, sink, signal);
    case "moonshot":
      return runMoonshot(request, context, sink, signal);
  }
}

export async function runRosterExtraction(
  request: RosterExtractRequest,
  prompt: string,
  schema: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<unknown> {
  switch (request.provider) {
    case "anthropic":
      return extractRosterWithAnthropic(request, prompt, schema, signal);
    case "openai":
    case "xai":
      return extractRosterWithResponses(request, prompt, schema, signal);
    case "gemini":
      return extractRosterWithGemini(request, prompt, schema, signal);
    case "moonshot":
      return extractRosterWithMoonshot(request, prompt, schema, signal);
    default:
      throw new ApiError(400, "vision_not_supported", "This provider does not support roster images.");
  }
}

