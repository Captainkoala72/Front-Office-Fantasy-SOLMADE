import type { ProviderId, ReasoningEffort } from "./types.js";

export interface ModelDefinition {
  id: string;
  apiModel: string;
  provider: ProviderId;
  efforts: readonly ReasoningEffort[];
  defaultEffort: ReasoningEffort;
  vision: boolean;
  upstreamStreaming: boolean;
}

export const MODEL_CATALOG = {
  "fable-5": {
    id: "fable-5",
    apiModel: "claude-fable-5",
    provider: "anthropic",
    efforts: ["medium", "high", "max"],
    defaultEffort: "high",
    vision: true,
    upstreamStreaming: true,
  },
  "opus-5": {
    id: "opus-5",
    apiModel: "claude-opus-5",
    provider: "anthropic",
    efforts: ["medium", "high", "max"],
    defaultEffort: "high",
    vision: true,
    upstreamStreaming: true,
  },
  "gpt-5.6-sol": {
    id: "gpt-5.6-sol",
    apiModel: "gpt-5.6-sol",
    provider: "openai",
    efforts: ["none", "low", "medium", "high", "xhigh", "max"],
    defaultEffort: "medium",
    vision: true,
    upstreamStreaming: true,
  },
  "gpt-5.6-terra": {
    id: "gpt-5.6-terra",
    apiModel: "gpt-5.6-terra",
    provider: "openai",
    efforts: ["none", "low", "medium", "high", "xhigh", "max"],
    defaultEffort: "medium",
    vision: true,
    upstreamStreaming: true,
  },
  "gpt-5.6-luna": {
    id: "gpt-5.6-luna",
    apiModel: "gpt-5.6-luna",
    provider: "openai",
    efforts: ["none", "low", "medium", "high", "xhigh", "max"],
    defaultEffort: "medium",
    vision: true,
    upstreamStreaming: true,
  },
  "gpt-5.5-pro": {
    id: "gpt-5.5-pro",
    apiModel: "gpt-5.5-pro",
    provider: "openai",
    efforts: ["medium", "high", "xhigh"],
    defaultEffort: "high",
    vision: true,
    // OpenAI exposes this model through Responses but does not stream it.
    upstreamStreaming: false,
  },
  "gpt-5.5": {
    id: "gpt-5.5",
    apiModel: "gpt-5.5",
    provider: "openai",
    efforts: ["none", "low", "medium", "high", "xhigh"],
    defaultEffort: "medium",
    vision: true,
    upstreamStreaming: true,
  },
  "grok-4.6": {
    id: "grok-4.6",
    apiModel: "grok-4.6",
    provider: "xai",
    efforts: ["low", "medium", "high", "xhigh"],
    defaultEffort: "high",
    vision: true,
    upstreamStreaming: true,
  },
  "grok-4.5": {
    id: "grok-4.5",
    apiModel: "grok-4.5",
    provider: "xai",
    efforts: ["low", "medium", "high"],
    defaultEffort: "high",
    vision: true,
    upstreamStreaming: true,
  },
  "gemini-3.7-flash": {
    id: "gemini-3.7-flash",
    apiModel: "gemini-3.7-flash",
    provider: "gemini",
    efforts: ["low", "medium", "high"],
    defaultEffort: "medium",
    vision: true,
    upstreamStreaming: true,
  },
  "gemini-3.1-pro": {
    id: "gemini-3.1-pro",
    apiModel: "gemini-3.1-pro-preview",
    provider: "gemini",
    efforts: ["low", "medium", "high"],
    defaultEffort: "high",
    vision: true,
    upstreamStreaming: true,
  },
  "kimi-k3": {
    id: "kimi-k3",
    apiModel: "kimi-k3",
    provider: "moonshot",
    efforts: ["low", "high", "max"],
    defaultEffort: "max",
    vision: true,
    upstreamStreaming: true,
  },
  "deepseek-v4-flash": {
    id: "deepseek-v4-flash",
    apiModel: "deepseek-v4-flash",
    provider: "deepseek",
    efforts: ["off", "low", "high", "max"],
    defaultEffort: "high",
    vision: false,
    upstreamStreaming: true,
  },
  "deepseek-v4-pro": {
    id: "deepseek-v4-pro",
    apiModel: "deepseek-v4-pro",
    provider: "deepseek",
    efforts: ["off", "low", "high", "max"],
    defaultEffort: "high",
    vision: false,
    upstreamStreaming: true,
  },
} as const satisfies Record<string, ModelDefinition>;

export type ModelId = keyof typeof MODEL_CATALOG;

export const API_KEY_ENV: Record<ProviderId, string> = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  xai: "XAI_API_KEY",
  gemini: "GEMINI_API_KEY",
  moonshot: "MOONSHOT_API_KEY",
  deepseek: "DEEPSEEK_API_KEY",
};

export function isModelId(value: string): value is ModelId {
  return Object.prototype.hasOwnProperty.call(MODEL_CATALOG, value);
}

export function modelsForProvider(provider: ProviderId): ModelDefinition[] {
  return Object.values(MODEL_CATALOG).filter((model) => model.provider === provider);
}
