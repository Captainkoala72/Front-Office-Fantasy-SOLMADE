import { ApiError } from "./errors.js";

const DEFAULT_TIMEOUT_MS = 12 * 60 * 1000;

export interface ProviderFetchResult {
  response: Response;
  cleanup: () => void;
}

function providerErrorMessage(payload: unknown, fallback: string): string {
  if (payload && typeof payload === "object") {
    const raw = payload as Record<string, unknown>;
    const nested = raw.error && typeof raw.error === "object" ? (raw.error as Record<string, unknown>) : raw;
    for (const key of ["message", "detail", "error_description"]) {
      if (typeof nested[key] === "string") return nested[key].slice(0, 500);
    }
  }
  return fallback.slice(0, 500);
}

function mappedStatus(status: number): number {
  if (status === 429) return 429;
  if (status === 402) return 402;
  if (status === 408 || status === 504) return 504;
  return 502;
}

export async function providerFetch(
  provider: string,
  url: string,
  init: RequestInit,
  signal?: AbortSignal,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<ProviderFetchResult> {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(new DOMException("Provider timeout", "AbortError")),
    timeoutMs,
  );
  const onAbort = () => controller.abort(signal?.reason);
  signal?.addEventListener("abort", onAbort, { once: true });
  const cleanup = () => {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", onAbort);
  };

  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    if (!response.ok) {
      const fallback = (await response.text()).slice(0, 4_000);
      let payload: unknown;
      try {
        payload = JSON.parse(fallback);
      } catch {
        payload = undefined;
      }
      cleanup();
      const message = providerErrorMessage(payload, fallback || response.statusText);
      const code =
        response.status === 401 || response.status === 403
          ? "provider_auth_error"
          : response.status === 429
            ? "provider_rate_limit"
            : response.status === 402
              ? "provider_quota_error"
              : "provider_request_failed";
      throw new ApiError(
        mappedStatus(response.status),
        code,
        `${provider} API error (${response.status}): ${message}`,
      );
    }
    return { response, cleanup };
  } catch (error) {
    cleanup();
    if (error instanceof ApiError) throw error;
    if (controller.signal.aborted) {
      throw new ApiError(504, "provider_timeout", `${provider} did not complete the request in time.`);
    }
    throw new ApiError(
      502,
      "provider_unreachable",
      `${provider} could not be reached: ${error instanceof Error ? error.message : "network error"}`,
    );
  }
}

export async function providerJson<T>(
  provider: string,
  url: string,
  init: RequestInit,
  signal?: AbortSignal,
  timeoutMs?: number,
): Promise<T> {
  const { response, cleanup } = await providerFetch(provider, url, init, signal, timeoutMs);
  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError(502, "invalid_provider_response", `${provider} returned invalid JSON.`);
  } finally {
    cleanup();
  }
}

export function jsonPostHeaders(apiKey: string): Record<string, string> {
  return {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
  };
}

