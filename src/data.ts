import { getModel, normalizeEffort } from "./models";
import type { AppData, Chat, League, RosterPlayer } from "./types";

export const DEFAULT_SYSTEM_PROMPT = `You are The Front Office AI, an elite fantasy football research assistant. Give decisive, evidence-driven advice tailored to the user's exact league, team, roster, scoring, format, season, and week context supplied with every request.

Always use the selected provider's native web-search tool before answering time-sensitive questions. Prioritize current injury reports, official team news, depth charts, usage trends, betting context, and reputable beat reporting. Clearly distinguish confirmed facts from projections, mention meaningful uncertainty, and cite the sources you used.

For start/sit questions, make a clear recommendation first, then explain the matchup, role, floor, ceiling, and relevant alternatives. For waivers, trades, drafts, and dynasty questions, account for roster construction and league settings. Never invent news, statistics, player availability, or sources. Be concise enough to act on, but thorough enough to justify the call.`;

export const createDefaultData = (): AppData => ({
  version: 1,
  leagues: [],
  chats: [],
  settings: {
    systemPrompt: DEFAULT_SYSTEM_PROMPT,
    defaultModelId: "gpt-5.6-sol",
    defaultEffort: "high",
    extractionModelId: "gemini-3.7-flash",
  },
});

export const makeId = (prefix: string) => {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${random}`;
};

export const createLeague = (): League => {
  const now = new Date().toISOString();
  return {
    id: makeId("league"),
    name: "",
    teamName: "",
    teamCount: 12,
    scoring: "PPR",
    leagueType: "Redraft",
    format: "1QB",
    specialInstructions: "",
    seasonEnabled: false,
    season: new Date().getFullYear(),
    week: undefined,
    createdAt: now,
    updatedAt: now,
  };
};

export const createChat = (leagueId: string, modelId: string, effort: AppData["settings"]["defaultEffort"]): Chat => {
  const now = new Date().toISOString();
  return {
    id: makeId("chat"),
    leagueId,
    title: "New conversation",
    messages: [],
    selectedModelId: modelId,
    effort: normalizeEffort(modelId, effort),
    archived: false,
    createdAt: now,
    updatedAt: now,
  };
};

export const makeAutomaticTitle = (message: string) => {
  const cleaned = message.replace(/\s+/g, " ").trim().replace(/[?.!]+$/, "");
  if (!cleaned) return "New conversation";
  const words = cleaned.split(" ");
  const title = words.slice(0, 7).join(" ");
  return title.length > 48 ? `${title.slice(0, 47).trim()}…` : `${title}${words.length > 7 ? "…" : ""}`;
};

export const normalizeAppData = (input: unknown): AppData => {
  const defaults = createDefaultData();
  if (!input || typeof input !== "object") return defaults;
  const candidate = input as Partial<AppData>;
  const settings = { ...defaults.settings, ...(candidate.settings ?? {}) };
  const model = getModel(settings.defaultModelId);
  settings.defaultModelId = model.id;
  settings.defaultEffort = normalizeEffort(model.id, settings.defaultEffort);
  if (!getModel(settings.extractionModelId).supportsVision) settings.extractionModelId = defaults.settings.extractionModelId;

  const leagues = Array.isArray(candidate.leagues) ? candidate.leagues.filter((item): item is League => Boolean(item?.id)) : [];
  const chats = Array.isArray(candidate.chats)
    ? candidate.chats
        .filter((item): item is Chat => Boolean(item?.id && item?.leagueId))
        .map((chat) => ({
          ...chat,
          messages: Array.isArray(chat.messages) ? chat.messages : [],
          archived: Boolean(chat.archived),
          selectedModelId: getModel(chat.selectedModelId).id,
          effort: normalizeEffort(chat.selectedModelId, chat.effort),
        }))
    : [];

  const activeLeagueId = leagues.some((league) => league.id === candidate.activeLeagueId)
    ? candidate.activeLeagueId
    : leagues[0]?.id;
  const activeChatId = chats.some((chat) => chat.id === candidate.activeChatId && chat.leagueId === activeLeagueId)
    ? candidate.activeChatId
    : chats.find((chat) => chat.leagueId === activeLeagueId && !chat.archived)?.id;

  return { version: 1, leagues, chats, settings, activeLeagueId, activeChatId };
};

export const normalizeRosterPlayers = (input: unknown): RosterPlayer[] => {
  if (!Array.isArray(input)) return [];
  return input.map((value, index) => {
    const item = value && typeof value === "object" ? value as Record<string, unknown> : {};
    return {
      id: String(item.id || makeId(`player-${index}`)),
      name: String(item.name || item.player || item.playerName || "Unknown player"),
      position: String(item.position || item.pos || ""),
      nflTeam: String(item.nflTeam || item.team || item.proTeam || ""),
      slot: String(item.slot || item.rosterSlot || item.lineupSlot || "Bench"),
      status: item.status ? String(item.status) : undefined,
      confidence: typeof item.confidence === "number" ? item.confidence : undefined,
    };
  });
};

export const formatRelativeDate = (value: string) => {
  const date = new Date(value);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
};
