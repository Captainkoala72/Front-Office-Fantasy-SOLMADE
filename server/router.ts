import express, { type NextFunction, type Request, type Response, type Router } from "express";
import { API_KEY_ENV, MODEL_CATALOG } from "./catalog.js";
import { buildCanonicalContext } from "./context.js";
import { ApiError, normalizeError, safeMessage } from "./errors.js";
import { extractRoster } from "./roster.js";
import { clientAbortSignal, SseWriter } from "./sse.js";
import { runProviderChat } from "./providers/index.js";
import { validateChatRequest, validateRosterExtractRequest } from "./validation.js";

const JSON_LIMIT = "7mb";

export function createApiRouter(): Router {
  const router = express.Router();
  router.use(express.json({ limit: JSON_LIMIT, strict: true }));

  router.get("/status", (_request, response) => {
    const configured = Object.fromEntries(
      Object.entries(API_KEY_ENV).map(([provider, envName]) => [provider, Boolean(process.env[envName]?.trim())]),
    );
    response.setHeader("Cache-Control", "no-store");
    response.json({
      ok: true,
      service: "fantasy-football-ai-hub",
      configured,
      models: Object.values(MODEL_CATALOG).map((model) => ({
        id: model.id,
        provider: model.provider,
        efforts: model.efforts,
        defaultEffort: model.defaultEffort,
        vision: model.vision,
      })),
      limits: { screenshotBytes: 5 * 1024 * 1024 },
    });
  });

  router.post("/chat", async (request, response) => {
    let parsed;
    try {
      parsed = validateChatRequest(request.body);
    } catch (error) {
      return sendJsonError(response, error);
    }
    const writer = new SseWriter(response);
    const abort = clientAbortSignal(request, response);
    writer.send("meta", {
      provider: parsed.provider,
      model: parsed.model,
      apiModel: parsed.apiModel,
      reasoningEffort: parsed.reasoningEffort,
      nativeWebSearch: true,
      chatId: parsed.chatId,
    });
    writer.send("status", { stage: "connecting", message: "Connecting to the selected provider…" });
    try {
      const context = buildCanonicalContext(parsed);
      const result = await runProviderChat(parsed, context, writer, abort.signal);
      if (!writer.isClosed()) {
        writer.send("done", {
          responseId: result.responseId,
          finishReason: result.finishReason ?? "completed",
          searchedWeb: true,
        });
      }
    } catch (error) {
      if (!writer.isClosed()) {
        const normalized = normalizeError(error);
        writer.send("error", {
          code: normalized.code,
          message: safeMessage(normalized),
          retryable: normalized.status === 429 || normalized.status >= 500,
        });
      }
    } finally {
      abort.cleanup();
      writer.end();
    }
  });

  router.post("/roster/extract", async (request, response) => {
    let parsed;
    try {
      parsed = validateRosterExtractRequest(request.body);
    } catch (error) {
      return sendJsonError(response, error);
    }
    const abort = clientAbortSignal(request, response);
    try {
      const roster = await extractRoster(parsed, abort.signal);
      response.setHeader("Cache-Control", "no-store");
      response.json({
        roster,
        model: parsed.model,
        provider: parsed.provider,
        confirmed: false,
        requiresConfirmation: true,
      });
    } catch (error) {
      sendJsonError(response, error);
    } finally {
      abort.cleanup();
    }
  });

  router.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
    if (error && typeof error === "object" && "type" in error && error.type === "entity.too.large") {
      return sendJsonError(response, new ApiError(413, "payload_too_large", "Request body is too large."));
    }
    if (error instanceof SyntaxError) {
      return sendJsonError(response, new ApiError(400, "invalid_json", "Request body must be valid JSON."));
    }
    return sendJsonError(response, error);
  });

  return router;
}

function sendJsonError(response: Response, error: unknown): void {
  const normalized = normalizeError(error);
  if (response.headersSent) return;
  response.status(normalized.status).json({
    error: {
      code: normalized.code,
      message: safeMessage(normalized),
    },
  });
}
