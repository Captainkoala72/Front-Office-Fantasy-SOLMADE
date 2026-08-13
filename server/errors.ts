export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

const SECRET_PATTERN = /(sk-[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{12,}|Bearer\s+[^\s"']+)/gi;

export function safeMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : "Unexpected server error";
  return raw.replace(SECRET_PATTERN, "[redacted]").slice(0, 600);
}

export function normalizeError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof DOMException && error.name === "AbortError") {
    return new ApiError(504, "provider_timeout", "The provider request timed out.");
  }
  return new ApiError(500, "server_error", safeMessage(error));
}

