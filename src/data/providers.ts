export type ProviderId =
  | "deepseek"
  | "volcengine"
  | "aliyun"
  | "openai"
  | "gemini"
  | "xai"
  | "custom";

export interface ProviderPreset {
  id: ProviderId;
  name: string;
  shortName: string;
  endpoint: string;
  defaultModel: string;
  modelPlaceholder: string;
  keyPlaceholder: string;
  helperText: string;
  isCustom?: boolean;
  suggestedModels?: string[];
}

export interface ProviderConfig {
  provider: ProviderId;
  apiKey: string;
  model: string;
  baseUrl: string;
  persistLocal: boolean;
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: "deepseek",
    name: "DeepSeek",
    shortName: "DeepSeek",
    endpoint: "https://api.deepseek.com/chat/completions",
    defaultModel: "deepseek-chat",
    modelPlaceholder: "deepseek-chat",
    keyPlaceholder: "sk-...",
    helperText: "支持 deepseek-chat、deepseek-reasoner。",
    suggestedModels: ["deepseek-chat", "deepseek-reasoner"],
  },
  {
    id: "volcengine",
    name: "火山引擎（方舟）",
    shortName: "火山引擎",
    endpoint: "https://ark.cn-beijing.volces.com/api/v3/chat/completions",
    defaultModel: "doubao-seed-1-6-250615",
    modelPlaceholder: "输入模型名或接入点 ID（ep-...）",
    keyPlaceholder: "填入火山方舟 API Key",
    helperText: "填写你在火山方舟开通的模型名或推理接入点 ID（如 ep-xxxxxxxx）。",
    suggestedModels: ["doubao-seed-1-6-250615", "doubao-1-5-pro-32k-250115"],
  },
  {
    id: "aliyun",
    name: "阿里云（百炼）",
    shortName: "阿里云",
    endpoint: "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
    defaultModel: "qwen-plus",
    modelPlaceholder: "qwen-plus / qwen-turbo / qwen-max",
    keyPlaceholder: "sk-...",
    helperText: "兼容阿里云百炼（通义千问）OpenAI 模式 API Key。",
    suggestedModels: ["qwen-plus", "qwen-turbo", "qwen-max"],
  },
  {
    id: "openai",
    name: "OpenAI",
    shortName: "OpenAI",
    endpoint: "https://api.openai.com/v1/chat/completions",
    defaultModel: "gpt-4o-mini",
    modelPlaceholder: "gpt-4o-mini / gpt-4.1-mini",
    keyPlaceholder: "sk-...",
    helperText: "使用官方 OpenAI API Key。",
    suggestedModels: ["gpt-4o-mini", "gpt-4.1-mini", "gpt-4o"],
  },
  {
    id: "gemini",
    name: "Google Gemini",
    shortName: "Gemini",
    endpoint: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    defaultModel: "gemini-3.5-flash-lite",
    modelPlaceholder: "gemini-3.5-flash-lite / gemini-helium",
    keyPlaceholder: "AIza...",
    helperText: "填入你自己的 Google AI Studio Gemini API Key。",
    suggestedModels: ["gemini-3.5-flash-lite", "gemini-helium", "gemini-4-neon"],
  },
  {
    id: "xai",
    name: "xAI（Grok）",
    shortName: "xAI",
    endpoint: "https://api.x.ai/v1/chat/completions",
    defaultModel: "grok-3-mini",
    modelPlaceholder: "grok-3-mini / grok-3",
    keyPlaceholder: "xai-...",
    helperText: "使用 xAI 平台（Grok）官方 API Key。",
    suggestedModels: ["grok-3-mini", "grok-3"],
  },
  {
    id: "custom",
    name: "自定义接口",
    shortName: "自定义",
    endpoint: "",
    defaultModel: "",
    modelPlaceholder: "填写模型名称",
    keyPlaceholder: "填入 API Key",
    helperText: "支持任意 OpenAI 兼容格式（HTTPS）的 /chat/completions 接口地址。",
    isCustom: true,
  },
];

export const DEFAULT_PROVIDER_CONFIG: ProviderConfig = {
  provider: "deepseek",
  apiKey: "",
  model: "deepseek-chat",
  baseUrl: "https://api.deepseek.com/chat/completions",
  persistLocal: true,
};

export function getProviderPreset(id: ProviderId): ProviderPreset {
  return PROVIDER_PRESETS.find((p) => p.id === id) || PROVIDER_PRESETS[0];
}
