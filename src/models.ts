import type { ProviderId, ReasoningEffort } from "./types";

export interface ModelDefinition {
  id: string;
  apiModelId: string;
  displayName: string;
  shortName: string;
  provider: ProviderId;
  efforts: ReasoningEffort[];
  supportsVision: boolean;
}

export const PROVIDERS: Array<{
  id: ProviderId;
  name: string;
  envName: string;
  accent: string;
}> = [
  { id: "anthropic", name: "Anthropic", envName: "ANTHROPIC_API_KEY", accent: "#d97757" },
  { id: "openai", name: "OpenAI", envName: "OPENAI_API_KEY", accent: "#10a37f" },
  { id: "xai", name: "xAI", envName: "XAI_API_KEY", accent: "#8d8d92" },
  { id: "gemini", name: "Gemini", envName: "GEMINI_API_KEY", accent: "#4285f4" },
  { id: "moonshot", name: "Moonshot", envName: "MOONSHOT_API_KEY", accent: "#7257df" },
  { id: "deepseek", name: "DeepSeek", envName: "DEEPSEEK_API_KEY", accent: "#4d6bfe" },
];

export const MODELS: ModelDefinition[] = [
  {
    id: "fable-5",
    apiModelId: "claude-fable-5",
    displayName: "Fable 5",
    shortName: "Fable 5",
    provider: "anthropic",
    efforts: ["medium", "high", "max"],
    supportsVision: true,
  },
  {
    id: "opus-5",
    apiModelId: "claude-opus-5",
    displayName: "Opus 5",
    shortName: "Opus 5",
    provider: "anthropic",
    efforts: ["medium", "high", "max"],
    supportsVision: true,
  },
  {
    id: "gpt-5.6-sol",
    apiModelId: "gpt-5.6-sol",
    displayName: "GPT-5.6 Sol",
    shortName: "5.6 Sol",
    provider: "openai",
    efforts: ["none", "low", "medium", "high", "xhigh", "max"],
    supportsVision: true,
  },
  {
    id: "gpt-5.6-terra",
    apiModelId: "gpt-5.6-terra",
    displayName: "GPT-5.6 Terra",
    shortName: "5.6 Terra",
    provider: "openai",
    efforts: ["none", "low", "medium", "high", "xhigh", "max"],
    supportsVision: true,
  },
  {
    id: "gpt-5.6-luna",
    apiModelId: "gpt-5.6-luna",
    displayName: "GPT-5.6 Luna",
    shortName: "5.6 Luna",
    provider: "openai",
    efforts: ["none", "low", "medium", "high", "xhigh", "max"],
    supportsVision: true,
  },
  {
    id: "gpt-5.5-pro",
    apiModelId: "gpt-5.5-pro",
    displayName: "GPT-5.5 Pro",
    shortName: "5.5 Pro",
    provider: "openai",
    efforts: ["medium", "high", "xhigh"],
    supportsVision: true,
  },
  {
    id: "gpt-5.5",
    apiModelId: "gpt-5.5",
    displayName: "GPT-5.5",
    shortName: "GPT-5.5",
    provider: "openai",
    efforts: ["none", "low", "medium", "high", "xhigh"],
    supportsVision: true,
  },
  {
    id: "grok-4.6",
    apiModelId: "grok-4.6",
    displayName: "Grok 4.6",
    shortName: "Grok 4.6",
    provider: "xai",
    efforts: ["low", "medium", "high", "xhigh"],
    supportsVision: true,
  },
  {
    id: "grok-4.5",
    apiModelId: "grok-4.5",
    displayName: "Grok 4.5",
    shortName: "Grok 4.5",
    provider: "xai",
    efforts: ["low", "medium", "high"],
    supportsVision: true,
  },
  {
    id: "gemini-3.7-flash",
    apiModelId: "gemini-3.7-flash",
    displayName: "Gemini 3.7 Flash",
    shortName: "3.7 Flash",
    provider: "gemini",
    efforts: ["low", "medium", "high"],
    supportsVision: true,
  },
  {
    id: "gemini-3.1-pro",
    apiModelId: "gemini-3.1-pro-preview",
    displayName: "Gemini 3.1 Pro",
    shortName: "3.1 Pro",
    provider: "gemini",
    efforts: ["low", "medium", "high"],
    supportsVision: true,
  },
  {
    id: "kimi-k3",
    apiModelId: "kimi-k3",
    displayName: "Kimi K3",
    shortName: "Kimi K3",
    provider: "moonshot",
    efforts: ["low", "high", "max"],
    supportsVision: true,
  },
  {
    id: "deepseek-v4-flash",
    apiModelId: "deepseek-v4-flash",
    displayName: "DeepSeek V4 Flash",
    shortName: "V4 Flash",
    provider: "deepseek",
    efforts: ["off", "low", "high", "max"],
    supportsVision: false,
  },
  {
    id: "deepseek-v4-pro",
    apiModelId: "deepseek-v4-pro",
    displayName: "DeepSeek V4 Pro",
    shortName: "V4 Pro",
    provider: "deepseek",
    efforts: ["off", "low", "high", "max"],
    supportsVision: false,
  },
];

export const getModel = (id: string) => MODELS.find((model) => model.id === id) ?? MODELS[2];

export const getProvider = (id: ProviderId) =>
  PROVIDERS.find((provider) => provider.id === id) ?? PROVIDERS[1];

export const normalizeEffort = (modelId: string, effort: ReasoningEffort): ReasoningEffort => {
  const model = getModel(modelId);
  return model.efforts.includes(effort) ? effort : model.efforts[0];
};
