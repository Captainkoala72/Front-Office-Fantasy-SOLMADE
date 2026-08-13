export type ProviderId =
  | "anthropic"
  | "openai"
  | "xai"
  | "gemini"
  | "moonshot"
  | "deepseek";

export type ReasoningEffort = "off" | "none" | "low" | "medium" | "high" | "xhigh" | "max";

export type ScoringFormat = "PPR" | "Half-PPR" | "Standard";
export type LeagueType = "Redraft" | "Keeper" | "Dynasty" | "Best Ball";
export type LeagueFormat =
  | "1QB"
  | "Superflex"
  | "2QB"
  | "TE Premium"
  | "IDP"
  | "Custom";

export interface RosterPlayer {
  id: string;
  name: string;
  position: string;
  nflTeam: string;
  slot: string;
  status?: string;
  confidence?: number;
}

export interface LeagueRoster {
  imageDataUrl: string;
  imageName: string;
  players: RosterPlayer[];
  rawText?: string;
  extractedAt?: string;
  confirmedAt?: string;
}

export interface League {
  id: string;
  name: string;
  teamName: string;
  teamCount: number;
  scoring: ScoringFormat;
  leagueType: LeagueType;
  format: LeagueFormat;
  specialInstructions: string;
  seasonEnabled: boolean;
  season?: number;
  week?: number;
  roster?: LeagueRoster;
  createdAt: string;
  updatedAt: string;
}

export interface SourceLink {
  title: string;
  url: string;
  snippet?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  modelId?: string;
  modelName?: string;
  provider?: ProviderId;
  effort?: ReasoningEffort;
  sources?: SourceLink[];
  searchedWeb?: boolean;
  streaming?: boolean;
  error?: boolean;
}

export interface Chat {
  id: string;
  leagueId: string;
  title: string;
  messages: ChatMessage[];
  selectedModelId: string;
  effort: ReasoningEffort;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AppSettings {
  systemPrompt: string;
  defaultModelId: string;
  defaultEffort: ReasoningEffort;
  extractionModelId: string;
}

export interface AppData {
  version: 1;
  leagues: League[];
  chats: Chat[];
  settings: AppSettings;
  activeLeagueId?: string;
  activeChatId?: string;
}

export interface ProviderConnection {
  configured: boolean;
  message?: string;
}

export type ProviderConnections = Record<ProviderId, ProviderConnection>;
