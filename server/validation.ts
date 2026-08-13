import { MODEL_CATALOG, isModelId } from "./catalog.js";
import { ApiError } from "./errors.js";
import type {
  ChatMessage,
  ChatRequest,
  ConfirmedRoster,
  FantasyRoster,
  LeagueContext,
  LeagueType,
  ProviderId,
  ReasoningEffort,
  RosterExtractRequest,
  RosterPlayer,
  ScoringType,
} from "./types.js";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_TOTAL_MESSAGE_CHARS = 2_000_000;
const IMAGE_MIMES = ["image/png", "image/jpeg", "image/webp"] as const;
const SCORING_TYPES = ["ppr", "half-ppr", "no-ppr"] as const;
const LEAGUE_TYPES = ["redraft", "keeper", "dynasty", "best-ball"] as const;

function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ApiError(400, "invalid_payload", `${label} must be an object.`);
  }
  return value as Record<string, unknown>;
}

function string(
  value: unknown,
  label: string,
  options: { min?: number; max?: number; optional?: boolean } = {},
): string | undefined {
  if (value === undefined || value === null) {
    if (options.optional) return undefined;
    throw new ApiError(400, "invalid_payload", `${label} is required.`);
  }
  if (typeof value !== "string") {
    throw new ApiError(400, "invalid_payload", `${label} must be a string.`);
  }
  const cleaned = value.trim();
  if (options.optional && cleaned.length === 0) return undefined;
  const min = options.min ?? 1;
  const max = options.max ?? 10_000;
  if (cleaned.length < min || cleaned.length > max) {
    throw new ApiError(
      400,
      "invalid_payload",
      `${label} must contain between ${min} and ${max} characters.`,
    );
  }
  return cleaned;
}

function integer(
  value: unknown,
  label: string,
  min: number,
  max: number,
  optional = false,
): number | undefined {
  if (value === undefined || value === null || value === "") {
    if (optional) return undefined;
    throw new ApiError(400, "invalid_payload", `${label} is required.`);
  }
  const parsed = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  if (!Number.isInteger(parsed) || (parsed as number) < min || (parsed as number) > max) {
    throw new ApiError(
      400,
      "invalid_payload",
      `${label} must be an integer between ${min} and ${max}.`,
    );
  }
  return parsed as number;
}

function enumValue<T extends string>(
  value: unknown,
  label: string,
  allowed: readonly T[],
): T {
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw new ApiError(
      400,
      "invalid_payload",
      `${label} must be one of: ${allowed.join(", ")}.`,
    );
  }
  return value as T;
}

function normalizeScoring(value: unknown): ScoringType {
  const aliases: Record<string, ScoringType> = {
    ppr: "ppr",
    "full-ppr": "ppr",
    half: "half-ppr",
    "half-ppr": "half-ppr",
    standard: "no-ppr",
    none: "no-ppr",
    "no-ppr": "no-ppr",
  };
  if (typeof value === "string" && aliases[value.toLowerCase()]) {
    return aliases[value.toLowerCase()];
  }
  return enumValue(value, "league.scoring", SCORING_TYPES);
}

function normalizeLeagueType(value: unknown): LeagueType {
  if (typeof value === "string") {
    const normalized = value.toLowerCase().replace(/\s+/g, "-");
    if (LEAGUE_TYPES.includes(normalized as LeagueType)) return normalized as LeagueType;
  }
  return enumValue(value, "league.leagueType", LEAGUE_TYPES);
}

function validateLeague(value: unknown): LeagueContext {
  const raw = object(value, "league");
  const teamCount = raw.teamCount ?? raw.numberOfTeams ?? raw.teams;
  const leagueType = raw.leagueType ?? raw.type;
  const format = raw.format ?? raw.leagueFormat;
  return {
    id: string(raw.id, "league.id", { optional: true, min: 1, max: 120 }),
    name: string(raw.name, "league.name", { min: 1, max: 120 })!,
    teamName: string(raw.teamName, "league.teamName", {
      optional: true,
      min: 1,
      max: 120,
    }),
    teamCount: integer(teamCount, "league.teamCount", 2, 32)!,
    scoring: normalizeScoring(raw.scoring),
    leagueType: normalizeLeagueType(leagueType),
    format: string(format, "league.format", { min: 1, max: 500 })!,
    specialInstructions: string(raw.specialInstructions, "league.specialInstructions", {
      optional: true,
      min: 1,
      max: 20_000,
    }),
    season: integer(raw.season, "league.season", 2000, 2100, true),
    week: string(raw.week === undefined || raw.week === null ? raw.week : String(raw.week), "league.week", {
      optional: true,
      min: 1,
      max: 80,
    }),
  };
}

function validateMessages(value: unknown): ChatMessage[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 300) {
    throw new ApiError(
      400,
      "invalid_payload",
      "messages must contain between 1 and 300 visible chat messages.",
    );
  }
  let total = 0;
  const messages = value.map((entry, index) => {
    const raw = object(entry, `messages[${index}]`);
    const role = enumValue(raw.role, `messages[${index}].role`, ["user", "assistant"] as const);
    const content = string(raw.content, `messages[${index}].content`, {
      min: 1,
      max: 100_000,
    })!;
    total += content.length;
    return { role, content };
  });
  if (total > MAX_TOTAL_MESSAGE_CHARS) {
    throw new ApiError(413, "context_too_large", "Visible chat history is too large to send safely.");
  }
  if (messages[messages.length - 1]?.role !== "user") {
    throw new ApiError(400, "invalid_payload", "The last visible message must be from the user.");
  }
  return messages;
}

function nullableString(value: unknown, label: string, max = 200): string | null {
  if (value === null || value === undefined || value === "") return null;
  return string(value, label, { min: 1, max })!;
}

function validatePlayer(value: unknown, index: number): RosterPlayer {
  const raw = object(value, `roster.players[${index}]`);
  const confidenceValue = raw.confidence ?? 1;
  if (
    typeof confidenceValue !== "number" ||
    !Number.isFinite(confidenceValue) ||
    confidenceValue < 0 ||
    confidenceValue > 1
  ) {
    throw new ApiError(
      400,
      "invalid_payload",
      `roster.players[${index}].confidence must be between 0 and 1.`,
    );
  }
  return {
    name: string(raw.name, `roster.players[${index}].name`, { min: 1, max: 160 })!,
    position: string(raw.position ?? "UNKNOWN", `roster.players[${index}].position`, {
      min: 1,
      max: 40,
    })!,
    nflTeam: nullableString(raw.nflTeam ?? raw.team, `roster.players[${index}].nflTeam`, 80),
    rosterSlot: nullableString(raw.rosterSlot ?? raw.slot, `roster.players[${index}].rosterSlot`, 80),
    status: nullableString(raw.status, `roster.players[${index}].status`, 120),
    confidence: confidenceValue,
  };
}

function stringArray(value: unknown, label: string): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > 100) {
    throw new ApiError(400, "invalid_payload", `${label} must be an array with at most 100 entries.`);
  }
  return value.map((entry, index) => string(entry, `${label}[${index}]`, { min: 1, max: 500 })!);
}

export function validateFantasyRoster(value: unknown): FantasyRoster {
  const raw = object(value, "roster");
  if (!Array.isArray(raw.players) || raw.players.length > 100) {
    throw new ApiError(400, "invalid_payload", "roster.players must be an array with at most 100 players.");
  }
  return {
    teamName: nullableString(raw.teamName, "roster.teamName", 160),
    platform: nullableString(raw.platform, "roster.platform", 100),
    players: raw.players.map(validatePlayer),
    notes: stringArray(raw.notes, "roster.notes"),
    warnings: stringArray(raw.warnings, "roster.warnings"),
  };
}

function validateConfirmedRoster(value: unknown): ConfirmedRoster | undefined {
  if (value === undefined || value === null) return undefined;
  const raw = object(value, "roster");
  if ("data" in raw || "confirmed" in raw) {
    if (raw.confirmed !== true) return undefined;
    return { confirmed: true, data: validateFantasyRoster(raw.data) };
  }
  // The saved-league UI sends a raw roster shape with a confirmation timestamp.
  // Never place an unreviewed extraction into model context.
  if (typeof raw.confirmedAt !== "string" || !raw.confirmedAt.trim()) return undefined;
  return { confirmed: true, data: validateFantasyRoster(raw) };
}

function resolveModel(raw: Record<string, unknown>) {
  const model = string(raw.model, "model", { min: 1, max: 80 })!;
  if (!isModelId(model)) {
    throw new ApiError(400, "unsupported_model", `Unsupported model: ${model}.`);
  }
  const definition = MODEL_CATALOG[model];
  if (raw.provider !== undefined && raw.provider !== definition.provider) {
    throw new ApiError(
      400,
      "provider_model_mismatch",
      `${model} belongs to ${definition.provider}, not ${String(raw.provider)}.`,
    );
  }
  const requestedEffort = raw.reasoningEffort ?? raw.effort ?? definition.defaultEffort;
  if (
    typeof requestedEffort !== "string" ||
    !(definition.efforts as readonly string[]).includes(requestedEffort)
  ) {
    throw new ApiError(
      400,
      "unsupported_effort",
      `${model} supports reasoning effort: ${definition.efforts.join(", ")}.`,
    );
  }
  return {
    model,
    definition,
    reasoningEffort: requestedEffort as ReasoningEffort,
  };
}

export function validateChatRequest(value: unknown): ChatRequest {
  const raw = object(value, "request body");
  const { model, definition, reasoningEffort } = resolveModel(raw);
  return {
    provider: definition.provider,
    model,
    apiModel: definition.apiModel,
    reasoningEffort,
    systemPrompt: string(raw.systemPrompt, "systemPrompt", { min: 1, max: 40_000 })!,
    league: validateLeague(raw.league),
    roster: validateConfirmedRoster(raw.roster),
    messages: validateMessages(raw.messages ?? raw.history),
    chatId: string(raw.chatId, "chatId", { optional: true, min: 1, max: 160 }),
  };
}

function validateMagic(bytes: Buffer, mimeType: (typeof IMAGE_MIMES)[number]): boolean {
  if (mimeType === "image/png") {
    return bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  }
  if (mimeType === "image/jpeg") {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  return (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP"
  );
}

export function validateRosterExtractRequest(value: unknown): RosterExtractRequest {
  const raw = object(value, "request body");
  const extractionInput = {
    ...raw,
    // Extraction has no user-selectable reasoning control. Use the model's
    // documented default even if a chat-oriented UI sends an effort field.
    reasoningEffort: undefined,
    effort: undefined,
  };
  const { model, definition } = resolveModel(extractionInput);
  if (definition.provider === "deepseek" || !definition.vision) {
    throw new ApiError(
      400,
      "vision_not_supported",
      `${model} cannot be used for roster screenshot extraction.`,
    );
  }
  let dataUrl: unknown = raw.imageDataUrl;
  if (!dataUrl && typeof raw.image === "string") dataUrl = raw.image;
  if (!dataUrl && raw.image && typeof raw.image === "object") {
    const image = raw.image as Record<string, unknown>;
    if (typeof image.dataUrl === "string") dataUrl = image.dataUrl;
    if (!dataUrl && typeof image.base64 === "string" && typeof image.mimeType === "string") {
      dataUrl = `data:${image.mimeType};base64,${image.base64}`;
    }
  }
  if (typeof dataUrl !== "string") {
    throw new ApiError(400, "invalid_image", "imageDataUrl is required.");
  }
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match) {
    throw new ApiError(400, "invalid_image", "Upload a PNG, JPEG, or WebP screenshot as a data URL.");
  }
  const mimeType = match[1] as (typeof IMAGE_MIMES)[number];
  const base64 = match[2];
  const bytes = Buffer.from(base64, "base64");
  if (bytes.length < 32 || bytes.length > MAX_IMAGE_BYTES) {
    throw new ApiError(
      413,
      "image_too_large",
      `Roster screenshots must be no larger than ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`,
    );
  }
  if (!validateMagic(bytes, mimeType)) {
    throw new ApiError(400, "invalid_image", "The image contents do not match the declared file type.");
  }
  return {
    provider: definition.provider as Exclude<ProviderId, "deepseek">,
    model,
    apiModel: definition.apiModel,
    image: { mimeType, base64, dataUrl, byteLength: bytes.length },
  };
}

export const UPLOAD_LIMIT_BYTES = MAX_IMAGE_BYTES;
