import { ApiError } from "./errors.js";
import type { FantasyRoster, RosterExtractRequest } from "./types.js";
import { validateFantasyRoster } from "./validation.js";
import { cleanJsonText } from "./providers/common.js";
import { runRosterExtraction } from "./providers/index.js";

export const ROSTER_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  properties: {
    teamName: { type: ["string", "null"] },
    platform: { type: ["string", "null"] },
    players: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          name: { type: "string" },
          position: { type: "string" },
          nflTeam: { type: ["string", "null"] },
          rosterSlot: { type: ["string", "null"] },
          status: { type: ["string", "null"] },
          confidence: { type: "number", minimum: 0, maximum: 1 },
        },
        required: ["name", "position", "nflTeam", "rosterSlot", "status", "confidence"],
      },
    },
    notes: { type: "array", items: { type: "string" } },
    warnings: { type: "array", items: { type: "string" } },
  },
  required: ["teamName", "platform", "players", "notes", "warnings"],
};

export const ROSTER_EXTRACTION_PROMPT = `Extract the user's fantasy-football roster from this screenshot.

Return ONLY one JSON object matching the supplied schema. Do not use web search. Read every visible roster row carefully, including starters, bench, IR, and taxi-squad players. Preserve the human-readable player name. Normalize position labels to QB, RB, WR, TE, K, DST, DL, LB, DB, IDP, or UNKNOWN when possible. nflTeam is the NFL abbreviation shown or null. rosterSlot is the fantasy slot shown (including FLEX, SUPERFLEX, BE, IR, TAXI) or null. status is injury/status text shown or null. confidence is 0 to 1 for that row. Use warnings for cropped, blurry, duplicated, ambiguous, or unreadable rows. Never invent a player that is not visible. The user will review and confirm this structured data before it becomes persistent context.`;

function extractionText(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  const raw = value as Record<string, unknown>;
  return typeof raw.text === "string" ? raw.text : "";
}

export async function extractRoster(
  request: RosterExtractRequest,
  signal?: AbortSignal,
): Promise<FantasyRoster> {
  const providerResult = await runRosterExtraction(
    request,
    ROSTER_EXTRACTION_PROMPT,
    ROSTER_SCHEMA,
    signal,
  );
  const text = cleanJsonText(extractionText(providerResult));
  if (!text) {
    throw new ApiError(502, "empty_extraction", "The vision model returned no roster data.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ApiError(502, "invalid_extraction", "The vision model returned invalid roster JSON.");
  }
  const roster = validateFantasyRoster(parsed);
  if (roster.players.length === 0 && roster.warnings.length === 0) {
    roster.warnings.push("No player rows were confidently readable in this screenshot.");
  }
  return roster;
}

