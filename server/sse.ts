import type { Request, Response } from "express";
import type { EventSink, NormalizedEventName } from "./types.js";

export interface ParsedSseEvent {
  event?: string;
  data: string;
  id?: string;
}

/**
 * Incrementally parses standards-compliant SSE, including CRLF, split UTF-8
 * characters, comments, named events, ids, and multi-line data fields.
 */
export async function* parseSse(
  body: ReadableStream<Uint8Array> | null,
): AsyncGenerator<ParsedSseEvent> {
  if (!body) throw new Error("The provider returned an empty stream.");
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let firstChunk = true;
  let eventName: string | undefined;
  let eventId: string | undefined;
  let dataLines: string[] = [];

  const flush = (): ParsedSseEvent | undefined => {
    if (dataLines.length === 0) {
      eventName = undefined;
      return undefined;
    }
    const parsed = { event: eventName, data: dataLines.join("\n"), id: eventId };
    eventName = undefined;
    dataLines = [];
    return parsed;
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      let decoded = decoder.decode(value, { stream: true });
      if (firstChunk) {
        decoded = decoded.replace(/^\uFEFF/, "");
        firstChunk = false;
      }
      buffer += decoded;

      let newline = buffer.indexOf("\n");
      while (newline !== -1) {
        let line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        if (line.endsWith("\r")) line = line.slice(0, -1);
        if (line === "") {
          const parsed = flush();
          if (parsed) yield parsed;
        } else if (!line.startsWith(":")) {
          const colon = line.indexOf(":");
          const field = colon === -1 ? line : line.slice(0, colon);
          let fieldValue = colon === -1 ? "" : line.slice(colon + 1);
          if (fieldValue.startsWith(" ")) fieldValue = fieldValue.slice(1);
          if (field === "event") eventName = fieldValue;
          else if (field === "data") dataLines.push(fieldValue);
          else if (field === "id" && !fieldValue.includes("\0")) eventId = fieldValue;
        }
        newline = buffer.indexOf("\n");
      }
    }

    buffer += decoder.decode();
    if (buffer) {
      let line = buffer.endsWith("\r") ? buffer.slice(0, -1) : buffer;
      if (line.startsWith("data:")) {
        line = line.slice(5);
        if (line.startsWith(" ")) line = line.slice(1);
        dataLines.push(line);
      }
    }
    const final = flush();
    if (final) yield final;
  } finally {
    reader.releaseLock();
  }
}

export function parseSseJson(event: ParsedSseEvent): unknown {
  if (event.data === "[DONE]") return "[DONE]";
  try {
    return JSON.parse(event.data);
  } catch {
    throw new Error(`Provider returned malformed streaming JSON for ${event.event ?? "message"}.`);
  }
}

export class SseWriter implements EventSink {
  private closed = false;

  constructor(private readonly response: Response) {
    response.status(200);
    response.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    response.setHeader("Cache-Control", "no-cache, no-transform");
    response.setHeader("Connection", "keep-alive");
    response.setHeader("X-Accel-Buffering", "no");
    response.flushHeaders?.();
    response.on("close", () => {
      this.closed = true;
    });
  }

  send(event: NormalizedEventName, data: unknown): void {
    if (this.closed || this.response.writableEnded || this.response.destroyed) return;
    const json = JSON.stringify(data).replace(/[\u2028\u2029]/g, (character) =>
      character === "\u2028" ? "\\u2028" : "\\u2029",
    );
    this.response.write(`event: ${event}\ndata: ${json}\n\n`);
  }

  isClosed(): boolean {
    return this.closed || this.response.writableEnded || this.response.destroyed;
  }

  end(): void {
    if (!this.isClosed()) this.response.end();
    this.closed = true;
  }
}

export function clientAbortSignal(request: Request, response: Response): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const abort = () => {
    if (!controller.signal.aborted) controller.abort(new DOMException("Client disconnected", "AbortError"));
  };
  request.once("aborted", abort);
  response.once("close", abort);
  return {
    signal: controller.signal,
    cleanup: () => {
      request.off("aborted", abort);
      response.off("close", abort);
    },
  };
}

