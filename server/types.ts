export const PROVIDERS = [
  "anthropic",
  "openai",
  "xai",
  "gemini",
  "moonshot",
  "deepseek",
] as const;

export type ProviderId = (typeof PROVIDERS)[number];

export type ReasoningEffort =
  | "off"
  | "none"
  | "low"
  | "medium"
  | "high"
  | "xhigh"
  | "max";

export type ChatRole = "user" | "assistant";

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export type ScoringType = "ppr" | "half-ppr" | "no-ppr";
export type LeagueType = "redraft" | "keeper" | "dynasty" | "best-ball";

export interface LeagueContext {
  id?: string;
  name: string;
  teamName?: string;
  teamCount: number;
  scoring: ScoringType;
  leagueType: LeagueType;
  format: string;
  specialInstructions?: string;
  season?: number;
  week?: string;
}

export interface RosterPlayer {
  name: string;
  position: string;
  nflTeam: string | null;
  rosterSlot: string | null;
  status: string | null;
  confidence: number;
}

export interface FantasyRoster {
  teamName: string | null;
  platform: string | null;
  players: RosterPlayer[];
  notes: string[];
  warnings: string[];
}

export interface ConfirmedRoster {
  confirmed: boolean;
  data: FantasyRoster;
}

export interface ChatRequest {
  provider: ProviderId;
  model: string;
  apiModel: string;
  reasoningEffort: ReasoningEffort;
  systemPrompt: string;
  league: LeagueContext;
  roster?: ConfirmedRoster;
  messages: ChatMessage[];
  chatId?: string;
}

export interface RosterExtractRequest {
  provider: Exclude<ProviderId, "deepseek">;
  model: string;
  apiModel: string;
  image: {
    mimeType: "image/png" | "image/jpeg" | "image/webp";
    base64: string;
    dataUrl: string;
    byteLength: number;
  };
}

export type NormalizedEventName =
  | "meta"
  | "status"
  | "delta"
  | "reasoning"
  | "source"
  | "usage"
  | "done"
  | "error";

export interface EventSink {
  send(event: NormalizedEventName, data: unknown): void;
  isClosed(): boolean;
}

export interface ProviderRunResult {
  responseId?: string;
  finishReason?: string;
  usage?: NormalizedUsage;
}

export interface NormalizedUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  reasoningTokens?: number;
  cachedTokens?: number;
  searchCalls?: number;
  estimatedCostUsd?: number;
}
