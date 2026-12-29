import {
  AlertCircle,
  ArrowUpRight,
  Check,
  Copy,
  Link2,
  Loader2,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ClipboardPermissionModal } from "./components/ClipboardPermissionModal.tsx";
import { ComebackCard } from "./components/ComebackCard.tsx";
import { ComfortResultView } from "./components/ComfortResultView.tsx";
import { ModelSettingsModal } from "./components/ModelSettingsModal.tsx";
import { OcrButton } from "./components/OcrButton.tsx";
import { PasteButton } from "./components/PasteButton.tsx";
import { VoiceInputButton } from "./components/VoiceInputButton.tsx";
import { COMFORT_STARTERS } from "./data/evidenceMethods.ts";
import { MEME_GALLERY } from "./data/memes.ts";
import {
  INTENSITY_LABELS,
  MODE_OPTIONS,
  RANDOM_PROMPTS,
  RELATIONSHIP_OPTIONS,
  SCENARIO_PRESETS,
  STYLE_OPTIONS,
  TONE_OPTIONS,
  getModeLabel,
  getRelationshipLabel,
  getStyleLabel,
  getToneLabel,
} from "./data/presets.ts";
import type {
  ComebackReply,
  ComebackResponse,
  ComebackStyle,
  ComfortResponse,
  RelationshipType,
  SavedComeback,
  ScenarioPreset,
  StudioMode,
  ToneMode,
  UrlDigest,
} from "./types.ts";
import {
  DEFAULT_PROVIDER_CONFIG,
  PROVIDER_PRESETS,
  getProviderPreset,
  type ProviderConfig,
  type ProviderId,
} from "./data/providers.ts";
import { copyToClipboard } from "./utils/clipboard.ts";
import { compressImageToBase64 } from "./utils/image.ts";

const STORAGE_KEY = "xie_guangkun_saved_v1";
const PROVIDER_STORAGE_KEY = "xie_guangkun_provider_v1";
const APP_VERSION = "V0.0.13";
const MAX_CONTEXT_CHARS = 12000;
const MAX_INPUT_CHARS = 3000;
const MAX_CORE_POINT_CHARS = 300;
const COURTYARD_URL = "/src/assets/images/courtyard_banner_1798507463661.jpg";

type SavedProviderMap = Partial<
  Record<ProviderId, { apiKey: string; model: string; baseUrl: string }>
>;

function loadSavedComebacks(): SavedComeback[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadSavedProviderState(): {
  config: ProviderConfig;
  keyMap: SavedProviderMap;
} {
  try {
    const raw = window.localStorage.getItem(PROVIDER_STORAGE_KEY);
    if (!raw) return { config: DEFAULT_PROVIDER_CONFIG, keyMap: {} };
    const parsed = JSON.parse(raw) as {
      active?: Partial<ProviderConfig>;
      keyMap?: SavedProviderMap;
    };
    const rawProvider = parsed?.active?.provider;
    const isValidProvider = PROVIDER_PRESETS.some((p) => p.id === rawProvider);
    const providerId = (
      isValidProvider ? rawProvider : DEFAULT_PROVIDER_CONFIG.provider
    ) as ProviderId;
    const preset = getProviderPreset(providerId);
    const keyMap = parsed?.keyMap && typeof parsed.keyMap === "object" ? parsed.keyMap : {};
    const config: ProviderConfig = {
      provider: providerId,
      apiKey:
        typeof parsed?.active?.apiKey === "string"
          ? parsed.active.apiKey
          : keyMap[providerId]?.apiKey || "",
      model:
        typeof parsed?.active?.model === "string" && parsed.active.model.trim()
          ? parsed.active.model
          : keyMap[providerId]?.model || preset.defaultModel,
      baseUrl:
        typeof parsed?.active?.baseUrl === "string"
          ? parsed.active.baseUrl
          : keyMap[providerId]?.baseUrl || preset.endpoint,
      persistLocal: parsed?.active?.persistLocal !== false,
    };
    return { config, keyMap };
  } catch {
    return { config: DEFAULT_PROVIDER_CONFIG, keyMap: {} };
  }
}

export default function App() {
  const [mode, setMode] = useState<StudioMode>("reply");
  const [input, setInput] = useState(
    "你这人怎么开不起玩笑呢，我说话直，你别往心里去。"
  );
  const [articleUrl, setArticleUrl] = useState("");
  const [contextText, setContextText] = useState("");
  const [corePoint, setCorePoint] = useState("");
  const [voiceInterim, setVoiceInterim] = useState("");
  const [urlDigest, setUrlDigest] = useState<UrlDigest | null>(null);
  const [isReadingUrl, setIsReadingUrl] = useState(false);
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [ocrTarget, setOcrTarget] = useState<"context" | "input" | null>(null);
  const [ocrNotice, setOcrNotice] = useState<string | null>(null);

  const [style, setStyle] = useState<ComebackStyle>("classic");
  const [tone, setTone] = useState<ToneMode>("sharp");
  const [relationship, setRelationship] = useState<RelationshipType>("friend");
  const [intensity, setIntensity] = useState<number>(2);

  const [isGenerating, setIsGenerating] = useState(false);
  const [copiedAll, setCopiedAll] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<ComebackResponse | null>(null);
  const [comfortInput, setComfortInput] = useState("");
  const [comfortInterim, setComfortInterim] = useState("");
  const [comfortResult, setComfortResult] = useState<ComfortResponse | null>(null);
  const [activePrompt, setActivePrompt] = useState<string>("");
  const [activeMeta, setActiveMeta] = useState<{
    mode: StudioMode;
    style: ComebackStyle;
    tone: ToneMode;
    intensity: number;
    relationship: RelationshipType;
    sourceTitle?: string;
    sourceUrl?: string;
    contextText?: string;
    corePoint?: string;
  }>({ mode: "reply", style: "classic", tone: "sharp", intensity: 2, relationship: "friend" });

  const [savedItems, setSavedItems] = useState<SavedComeback[]>(() =>
    loadSavedComebacks()
  );
  const [savedFilter, setSavedFilter] = useState<"all" | ComebackStyle>("all");

  const [initialProviderState] = useState(() => loadSavedProviderState());
  const [providerConfig, setProviderConfig] = useState<ProviderConfig>(
    initialProviderState.config
  );
  const [savedKeyMap, setSavedKeyMap] = useState<SavedProviderMap>(
    initialProviderState.keyMap
  );
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isClipboardModalOpen, setIsClipboardModalOpen] = useState(false);

  const [portraitFailed, setPortraitFailed] = useState(false);
  const [memeIndex, setMemeIndex] = useState<number>(() =>
    Math.floor(Math.random() * MEME_GALLERY.length)
  );
  const [bannerFailed, setBannerFailed] = useState(false);
  const [visitorCount, setVisitorCount] = useState<number | null>(null);

  const resultsSectionRef = useRef<HTMLElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const articleUrlInputRef = useRef<HTMLInputElement | null>(null);
  const contextTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const corePointTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const comfortTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const visitReportedRef = useRef(false);

  useEffect(() => {
    if (visitReportedRef.current) return;
    visitReportedRef.current = true;
    fetch("/api/visit", { method: "POST" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { total?: number } | null) => {
        if (typeof data?.total === "number" && Number.isFinite(data.total)) {
          setVisitorCount(data.total);
        }
      })
      .catch(() => {
        // Ignore transient network errors for visitor stats
      });
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(savedItems));
    } catch {
      // Ignore storage quota errors
    }
  }, [savedItems]);

  const handleSaveProviderConfig = (next: ProviderConfig) => {
    setProviderConfig(next);
    const updatedMap: SavedProviderMap = { ...savedKeyMap };
    if (next.persistLocal && next.apiKey) {
      updatedMap[next.provider] = {
        apiKey: next.apiKey,
        model: next.model,
        baseUrl: next.baseUrl,
      };
    } else {
      delete updatedMap[next.provider];
    }
    setSavedKeyMap(updatedMap);

    try {
      if (next.persistLocal) {
        window.localStorage.setItem(
          PROVIDER_STORAGE_KEY,
          JSON.stringify({ active: next, keyMap: updatedMap })
        );
      } else {
        window.localStorage.setItem(
          PROVIDER_STORAGE_KEY,
          JSON.stringify({
            active: {
              ...next,
              apiKey: "",
            },
            keyMap: updatedMap,
          })
        );
      }
    } catch {
      // Ignore storage quota errors
    }
  };

  const handleClearAllProviders = () => {
    setProviderConfig(DEFAULT_PROVIDER_CONFIG);
    setSavedKeyMap({});
    try {
      window.localStorage.removeItem(PROVIDER_STORAGE_KEY);
    } catch {
      // Ignore
    }
  };

  const fetchUrlDigest = async (rawUrl: string): Promise<UrlDigest | null> => {
    const trimmedUrl = rawUrl.trim();
    if (!trimmedUrl) {
      setErrorMsg("请先粘贴一条网页或新闻链接（以 http:// 或 https:// 开头）。");
      return null;
    }

    setErrorMsg(null);
    setIsReadingUrl(true);
    try {
      const requestHeaders: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (providerConfig.apiKey.trim()) {
        requestHeaders["x-custom-api-key"] = providerConfig.apiKey.trim();
      }
      const response = await fetch("/api/read-url", {
        method: "POST",
        headers: requestHeaders,
        body: JSON.stringify({
          url: trimmedUrl,
          provider: providerConfig.apiKey.trim() ? providerConfig.provider : "",
          model: providerConfig.model,
          baseUrl:
            providerConfig.provider === "custom" ? providerConfig.baseUrl : "",
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.summary) {
        throw new Error(data?.error || "暂时无法读取该网页，请直接粘贴新闻内容。");
      }

      const digest: UrlDigest = {
        url: data.url || trimmedUrl,
        title: data.title || "网页内容",
        summary: data.summary,
        keyPoints: Array.isArray(data.keyPoints) ? data.keyPoints : [],
        via: data.via,
        targetComment:
          typeof data.targetComment === "string" ? data.targetComment : undefined,
        note: typeof data.note === "string" ? data.note : undefined,
        sources: Array.isArray(data.sources) ? data.sources : [],
      };
      setUrlDigest(digest);
      setContextText(digest.summary.slice(0, MAX_CONTEXT_CHARS));
      if (digest.targetComment) {
        setInput(digest.targetComment.slice(0, MAX_INPUT_CHARS));
        if (mode !== "comment") {
          setMode("comment");
          setRelationship("netizen");
        }
      }
      return digest;
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "读取网页失败，请直接粘贴新闻内容。"
      );
      return null;
    } finally {
      setIsReadingUrl(false);
    }
  };

  const handleSummarizeContext = async () => {
    const raw = contextText.trim();
    if (!raw) {
      setErrorMsg("请先粘贴新闻正文或搜索结果，再点「AI 总结」。");
      contextTextareaRef.current?.focus();
      return;
    }
    if (!providerConfig.apiKey.trim()) {
      setErrorMsg("请先在「模型设置」中选择模型渠道并填入你的 API Key。");
      setIsSettingsOpen(true);
      return;
    }

    setErrorMsg(null);
    setIsSummarizing(true);
    try {
      const response = await fetch("/api/summarize-news", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-custom-api-key": providerConfig.apiKey.trim(),
        },
        body: JSON.stringify({
          title: urlDigest?.title || "",
          text: raw,
          provider: providerConfig.provider,
          model: providerConfig.model,
          baseUrl:
            providerConfig.provider === "custom" ? providerConfig.baseUrl : "",
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.summary) {
        throw new Error(data?.error || "AI 总结失败，请重试。");
      }
      setContextText(String(data.summary).slice(0, MAX_CONTEXT_CHARS));
      setUrlDigest((prev) => ({
        url: prev?.url || articleUrl.trim(),
        title: data.title || prev?.title || "新闻概要",
        summary: String(data.summary),
        keyPoints: Array.isArray(data.keyPoints) ? data.keyPoints : [],
        via: "url",
        note: `已用 ${getProviderPreset(providerConfig.provider).shortName} 提炼核心概要（原 ${raw.length} 字）。`,
        sources: prev?.sources || [],
      }));
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "AI 总结失败，请重试。");
    } finally {
      setIsSummarizing(false);
    }
  };

  const resolveOcrProvider = (): {
    provider: ProviderId;
    apiKey: string;
    model: string;
    baseUrl: string;
    fallbackUsed?: boolean;
  } | null => {
    const activeKey = providerConfig.apiKey.trim();
    if (activeKey && providerConfig.provider !== "deepseek") {
      return {
        provider: providerConfig.provider,
        apiKey: activeKey,
        model:
          providerConfig.provider === "aliyun" &&
          !providerConfig.model.toLowerCase().includes("vl") &&
          !providerConfig.model.toLowerCase().includes("omni")
            ? "qwen-vl-plus"
            : providerConfig.model,
        baseUrl:
          providerConfig.provider === "custom" ? providerConfig.baseUrl : "",
      };
    }

    // If user is currently on DeepSeek (text-only), automatically borrow a saved vision-capable key if present
    const visionOrder: ProviderId[] = ["gemini", "openai", "aliyun", "volcengine", "xai"];
    for (const candidate of visionOrder) {
      const saved = savedKeyMap[candidate];
      if (saved?.apiKey?.trim()) {
        return {
          provider: candidate,
          apiKey: saved.apiKey.trim(),
          model:
            candidate === "aliyun" &&
            !(saved.model || "").toLowerCase().includes("vl")
              ? "qwen-vl-plus"
              : saved.model || getProviderPreset(candidate).defaultModel,
          baseUrl: saved.baseUrl || getProviderPreset(candidate).endpoint,
          fallbackUsed: true,
        };
      }
    }

    return null;
  };

  const handleOcrFile = async (file: File, target: "context" | "input") => {
    const resolved = resolveOcrProvider();
    if (!resolved) {
      setErrorMsg(
        providerConfig.provider === "deepseek"
          ? "DeepSeek 文本模型暂不支持图片 OCR，请点「模型设置」切换到 Gemini、OpenAI、阿里云或火山引擎等支持识图的渠道并填入 Key。"
          : "请先在「模型设置」中配置一个支持识图的模型渠道（如 Gemini、OpenAI、阿里云或火山引擎）并填入 API Key。"
      );
      return;
    }

    setErrorMsg(null);
    setOcrNotice(null);
    setOcrTarget(target);
    try {
      const compressed = await compressImageToBase64(file);
      const response = await fetch("/api/ocr", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-custom-api-key": resolved.apiKey,
        },
        body: JSON.stringify({
          provider: resolved.provider,
          model: resolved.model,
          baseUrl: resolved.provider === "custom" ? resolved.baseUrl : "",
          mimeType: compressed.mimeType,
          base64: compressed.base64,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.text) {
        throw new Error(data?.error || "图片文字识别失败，请换一张清晰的截图。");
      }

      const extracted = String(data.text).trim();
      if (target === "context") {
        setContextText((prev) =>
          (prev.trim() ? `${prev.trim()}\n\n${extracted}` : extracted).slice(
            0,
            MAX_CONTEXT_CHARS
          )
        );
      } else {
        setInput((prev) =>
          (prev.trim() ? `${prev.trim()}\n${extracted}` : extracted).slice(
            0,
            MAX_INPUT_CHARS
          )
        );
      }

      const presetName = getProviderPreset(resolved.provider).shortName;
      setOcrNotice(
        resolved.fallbackUsed
          ? `已自动借用你本地保存的 ${presetName}（${resolved.model}）完成识图，识别了 ${extracted.length} 字。`
          : `已用 ${presetName} 完成识图，识别了 ${extracted.length} 字。`
      );
      window.setTimeout(() => setOcrNotice(null), 4500);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "识图失败，请稍后重试。"
      );
    } finally {
      setOcrTarget(null);
    }
  };

  const handleTextareaImagePaste = (
    e: React.ClipboardEvent<HTMLTextAreaElement>,
    target: "context" | "input"
  ) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imageItem = items.find((item) => item.type.startsWith("image/"));
    if (!imageItem) return;
    const file = imageItem.getAsFile();
    if (!file) return;
    e.preventDefault();
    void handleOcrFile(file, target);
  };

  const generateComeback = async (override?: {
    mode: StudioMode;
    input: string;
    context?: string;
    corePoint?: string;
    sourceTitle?: string;
    sourceUrl?: string;
    style: ComebackStyle;
    tone?: ToneMode;
    relationship: RelationshipType;
    intensity: number;
  }) => {
    const targetMode = override?.mode ?? mode;
    const targetInput = (override?.input ?? input).trim();
    let targetContext = (override?.context ?? contextText).trim();
    const targetCorePoint = (override?.corePoint ?? corePoint).trim();
    let targetTitle = override?.sourceTitle ?? urlDigest?.title ?? "";
    let targetUrl = override?.sourceUrl ?? urlDigest?.url ?? "";
    const targetStyle = override?.style ?? style;
    const targetTone = override?.tone ?? tone;
    const targetRelationship = override?.relationship ?? relationship;
    const targetIntensity = override?.intensity ?? intensity;

    if (
      !override &&
      (targetMode === "news" || targetMode === "comment") &&
      articleUrl.trim() &&
      !targetContext
    ) {
      const digest = await fetchUrlDigest(articleUrl);
      if (!digest) return;
      targetContext = digest.summary;
      targetTitle = digest.title;
      targetUrl = digest.url;
    }

    if (targetMode === "news") {
      if (!targetContext) {
        setErrorMsg("请先粘贴新闻链接并读取，或直接输入新闻标题与内容。");
        return;
      }
    } else if (targetMode === "comment") {
      if (!targetInput) {
        setErrorMsg("请先输入你要回复的那条网友评论。");
        textareaRef.current?.focus();
        return;
      }
    } else if (!targetInput) {
      setErrorMsg("请先输入对方说的话，广坤才能替你讲理。");
      textareaRef.current?.focus();
      return;
    }

    if (!providerConfig.apiKey.trim()) {
      setErrorMsg("请先在「模型设置」中选择模型渠道并填入你的 API Key。");
      setIsSettingsOpen(true);
      return;
    }

    setErrorMsg(null);
    setCopiedAll(false);
    setIsGenerating(true);

    try {
      const requestHeaders: Record<string, string> = {
        "Content-Type": "application/json",
        "x-custom-api-key": providerConfig.apiKey.trim(),
      };

      const response = await fetch("/api/comeback", {
        method: "POST",
        headers: requestHeaders,
        body: JSON.stringify({
          mode: targetMode,
          input: targetMode === "news" ? targetContext : targetInput,
          context: targetContext,
          corePoint: targetCorePoint,
          sourceTitle: targetTitle,
          style: targetStyle,
          tone: targetTone,
          relationship: targetRelationship,
          intensity: targetIntensity,
          provider: providerConfig.provider,
          model: providerConfig.model,
          baseUrl:
            providerConfig.provider === "custom" ? providerConfig.baseUrl : "",
        }),
      });

      const data = await response.json().catch(() => null);
      if (!response.ok || !data || !Array.isArray(data.replies)) {
        const fallbackError =
          response.status === 502 || response.status === 504
            ? "这次生成等待超时了，请再点一次重试。"
            : "生成失败，请稍后重试。";
        throw new Error(data?.error || fallbackError);
      }

      setResult({
        summary: data.summary || "",
        replies: data.replies,
      });
      setActivePrompt(
        targetMode === "news"
          ? targetTitle || targetContext.slice(0, 80)
          : targetInput
      );
      setActiveMeta({
        mode: targetMode,
        style: targetStyle,
        tone: targetTone,
        intensity: targetIntensity,
        relationship: targetRelationship,
        sourceTitle: targetTitle || undefined,
        sourceUrl: targetUrl || undefined,
        contextText: targetContext || undefined,
        corePoint: targetCorePoint || undefined,
      });

      window.setTimeout(() => {
        resultsSectionRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
        });
      }, 60);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "网络开小差了，请稍后再试。";
      setErrorMsg(message);
    } finally {
      setIsGenerating(false);
    }
  };

  const generateComfort = async (overrideText?: string) => {
    const targetText = (overrideText ?? comfortInput).trim();
    if (!targetText) {
      setErrorMsg("先跟广坤叔说说让你烦心或低落的事吧。");
      comfortTextareaRef.current?.focus();
      return;
    }

    setErrorMsg(null);
    setIsGenerating(true);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (providerConfig.apiKey.trim()) {
        headers["x-custom-api-key"] = providerConfig.apiKey.trim();
      }
      const response = await fetch("/api/comfort", {
        method: "POST",
        headers,
        body: JSON.stringify({
          input: targetText,
          provider: providerConfig.apiKey.trim() ? providerConfig.provider : "",
          model: providerConfig.model,
          baseUrl:
            providerConfig.provider === "custom" ? providerConfig.baseUrl : "",
        }),
      });
      const data = (await response.json().catch(() => null)) as
        | (ComfortResponse & { error?: string })
        | null;
      if (!response.ok || !data || !data.opening) {
        if (response.status === 400 && data?.error?.includes("模型设置")) {
          setIsSettingsOpen(true);
        }
        throw new Error(data?.error || "暂时没生成成功，请稍后再试。");
      }
      setComfortResult({
        isCrisis: Boolean(data.isCrisis),
        crisisType: data.crisisType || null,
        opening: data.opening,
        reframe: data.reframe || "",
        methods: Array.isArray(data.methods) ? data.methods : [],
      });
      window.setTimeout(() => {
        resultsSectionRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
        });
      }, 60);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : "网络开小差了，请稍后再试。"
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleModeChange = (nextMode: StudioMode) => {
    setMode(nextMode);
    setErrorMsg(null);
    if (nextMode === "news") {
      setRelationship("news_content");
    } else if (nextMode === "comment") {
      setRelationship("netizen");
    } else if (
      nextMode === "reply" &&
      (relationship === "netizen" || relationship === "news_content")
    ) {
      setRelationship("friend");
    }
  };

  const handleRandomFire = () => {
    const candidates = RANDOM_PROMPTS.filter(
      (item) => item.prompt !== input || item.context !== contextText
    );
    const chosen =
      candidates[Math.floor(Math.random() * candidates.length)] ||
      RANDOM_PROMPTS[0];
    setMode(chosen.mode);
    setInput(chosen.prompt);
    setContextText(chosen.context || "");
    setCorePoint("");
    setArticleUrl("");
    setUrlDigest(null);
    setStyle(chosen.style);
    setRelationship(chosen.relationship);
    setIntensity(chosen.intensity);
    window.scrollTo({ top: 0, behavior: "smooth" });
    void generateComeback({
      mode: chosen.mode,
      input: chosen.prompt,
      context: chosen.context || "",
      corePoint: "",
      sourceTitle: "",
      sourceUrl: "",
      style: chosen.style,
      relationship: chosen.relationship,
      intensity: chosen.intensity,
    });
  };

  const handleApplyScenario = (preset: ScenarioPreset) => {
    setMode(preset.mode);
    setInput(preset.prompt);
    setContextText(preset.context || "");
    setCorePoint("");
    setArticleUrl("");
    setUrlDigest(null);
    setStyle(preset.style);
    setRelationship(preset.relationship);
    setIntensity(preset.intensity);
    window.scrollTo({ top: 0, behavior: "smooth" });
    void generateComeback({
      mode: preset.mode,
      input: preset.prompt,
      context: preset.context || "",
      corePoint: "",
      sourceTitle: "",
      sourceUrl: "",
      style: preset.style,
      relationship: preset.relationship,
      intensity: preset.intensity,
    });
  };

  const handleCopyAll = async () => {
    if (!result || result.replies.length === 0) return;
    const text = result.replies
      .map((item, idx) => `${idx + 1}. 【${item.title}】\n${item.content}`)
      .join("\n\n");
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedAll(true);
      window.setTimeout(() => setCopiedAll(false), 2000);
    }
  };

  const isReplySaved = (content: string) =>
    savedItems.some((item) => item.content === content);

  const handleToggleSave = (reply: ComebackReply) => {
    setSavedItems((prev) => {
      const exists = prev.find((item) => item.content === reply.content);
      if (exists) {
        return prev.filter((item) => item.content !== reply.content);
      }
      const next: SavedComeback = {
        ...reply,
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        mode: activeMeta.mode,
        prompt: activePrompt,
        sourceTitle: activeMeta.sourceTitle,
        sourceUrl: activeMeta.sourceUrl,
        style: activeMeta.style,
        intensity: activeMeta.intensity,
        relationship: activeMeta.relationship,
        savedAt: new Date().toLocaleDateString("zh-CN", {
          month: "numeric",
          day: "numeric",
        }),
      };
      return [next, ...prev];
    });
  };

  const handleDeleteSaved = (id: string) => {
    setSavedItems((prev) => prev.filter((item) => item.id !== id));
  };

  const filteredSaved = useMemo(() => {
    if (savedFilter === "all") return savedItems;
    return savedItems.filter((item) => item.style === savedFilter);
  }, [savedItems, savedFilter]);

  return (
    <div className="min-h-screen bg-[#F7F6F2] text-[#181715]">
      <header className="sticky top-0 z-30 border-b border-[#E4E0D8] bg-[#F7F6F2]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-5 sm:px-8">
          <a
            href="#studio"
            className="inline-flex items-center gap-2.5 font-display text-xl font-black tracking-tight text-[#181715] whitespace-nowrap shrink-0"
          >
            <img
              src="/app-icon.jpg"
              alt="谢广坤回怼图标"
              className="h-8 w-8 rounded-lg object-cover border border-[#E4E0D8] shrink-0"
            />
            <span>谢广坤回怼</span>
          </a>

          <nav className="hidden items-center gap-7 text-sm font-medium text-[#5F5B53] md:flex">
            <a
              href="#studio"
              className="whitespace-nowrap shrink-0 transition-colors hover:text-[#181715] hover:underline underline-offset-4"
            >
              回怼工坊
            </a>
            <a
              href="#scenarios"
              className="whitespace-nowrap shrink-0 transition-colors hover:text-[#181715] hover:underline underline-offset-4"
            >
              经典场面
            </a>
            <a
              href="#favorites"
              className="whitespace-nowrap shrink-0 transition-colors hover:text-[#181715] hover:underline underline-offset-4"
            >
              我的收藏
            </a>
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              className="whitespace-nowrap shrink-0 transition-colors cursor-pointer hover:text-[#181715] hover:underline underline-offset-4"
            >
              模型设置
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleRandomFire}
              disabled={isGenerating}
              className="inline-flex min-h-[40px] items-center justify-center bg-[#C2352B] px-5 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors cursor-pointer hover:bg-[#9E261E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C2352B] disabled:opacity-60"
            >
              随机开炮
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 sm:px-8">
        <section
          id="studio"
          className="scroll-mt-20 grid grid-cols-1 items-stretch gap-8 py-10 lg:grid-cols-12 lg:gap-10 lg:py-14"
        >
          <div className="flex flex-col justify-between lg:col-span-7">
            <div>
              <p className="text-xs font-medium tracking-wider text-[#5F5B53]">
                象牙山语录工坊 · 理直气壮研究所
              </p>
              <h1 className="mt-3 font-display text-[clamp(2.25rem,4.5vw,3.5rem)] leading-[1.2] font-black tracking-tight text-[#181715]">
                <span className="inline-block whitespace-nowrap">被怼别忍着，</span>
                <span className="inline-block whitespace-nowrap">广坤替你讲理。</span>
              </h1>
              <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-[#5F5B53]">
                支持日常回怼、读取新闻网页写热评、以及结合热点回复评论区网友。可自定义主流大模型接口，一键复制即发。
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (mode === "comfort") {
                  void generateComfort();
                } else {
                  void generateComeback();
                }
              }}
              className="mt-8 bg-white border border-[#E4E0D8] p-6 sm:p-7"
            >
              <div className="mb-6 grid grid-cols-2 gap-1 bg-[#F2EFE9] p-1 sm:grid-cols-4">
                {MODE_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => handleModeChange(opt.key)}
                    className={`min-h-[40px] px-2 py-2 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer sm:text-sm ${
                      mode === opt.key
                        ? "bg-white text-[#181715] shadow-xs"
                        : "text-[#5F5B53] hover:text-[#181715]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {(mode === "news" || mode === "comment") && (
                <div className="mb-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="article-url"
                      className="text-sm font-semibold text-[#181715]"
                    >
                      {mode === "news" ? "网页 / 新闻链接" : "相关新闻链接（可选）"}
                    </label>
                    {articleUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setArticleUrl("");
                          setUrlDigest(null);
                          setErrorMsg(null);
                        }}
                        className="text-xs text-[#736E64] hover:text-[#C2352B] cursor-pointer"
                      >
                        清空
                      </button>
                    )}
                  </div>
                  <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                    <div className="relative flex-1">
                      <Link2
                        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8E887C]"
                        aria-hidden="true"
                      />
                      <input
                        id="article-url"
                        ref={articleUrlInputRef}
                        type="text"
                        inputMode="url"
                        value={articleUrl}
                        onChange={(e) => {
                          setArticleUrl(e.target.value);
                          if (errorMsg) setErrorMsg(null);
                        }}
                        placeholder="直接粘贴分享文案或链接，如：标题 https://..."
                        className="min-h-[44px] w-full border border-[#D8D3C9] bg-[#FBFBF9] pl-9 pr-3 py-2 text-sm text-[#181715] placeholder:text-[#9A9488] focus:border-[#C2352B] focus:bg-white focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <PasteButton
                        size="md"
                        onPaste={(text) => {
                          const trimmed = text.trim();
                          setArticleUrl(trimmed);
                          setErrorMsg(null);
                          if (/https?:\/\//i.test(trimmed)) {
                            void fetchUrlDigest(trimmed);
                          }
                        }}
                        onFallback={(msg) => {
                          setErrorMsg(msg);
                          articleUrlInputRef.current?.focus();
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => void fetchUrlDigest(articleUrl)}
                        disabled={isReadingUrl || !articleUrl.trim()}
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 border border-[#181715] bg-[#181715] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors cursor-pointer hover:bg-[#32302C] disabled:opacity-50 sm:flex-none"
                      >
                        {isReadingUrl ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            <span>读取中…</span>
                          </>
                        ) : (
                          <span>读取网页</span>
                        )}
                      </button>
                    </div>
                  </div>

                  {urlDigest && (
                    <div className="mt-3 border border-[#E4E0D8] bg-[#FBFBF9] px-4 py-3 text-xs leading-relaxed text-[#5F5B53]">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <a
                            href={urlDigest.url}
                            target="_blank"
                            rel="noreferrer"
                            className="font-semibold text-[#181715] hover:text-[#C2352B] hover:underline"
                          >
                            {urlDigest.via === "comment"
                              ? `已抓取盖楼评论 · 原文：${urlDigest.title}`
                              : urlDigest.via === "search"
                                ? `已检索到报道：${urlDigest.title}`
                                : urlDigest.via === "title"
                                  ? `已提取标题：${urlDigest.title}`
                                  : `已读取：${urlDigest.title}`}
                          </a>
                          {urlDigest.via === "search" && (
                            <span className="ml-2 text-[#736E64]">
                              （原链接受限，已自动搜索补全）
                            </span>
                          )}
                          {urlDigest.note && (
                            <p className="mt-1 text-[#736E64]">{urlDigest.note}</p>
                          )}
                          {!urlDigest.note && urlDigest.via === "title" && (
                            <span className="ml-2 text-[#736E64]">
                              （可在下方补充正文细节）
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setUrlDigest(null);
                            setArticleUrl("");
                            setContextText("");
                          }}
                          aria-label="清除已读取网页"
                          className="text-[#8E887C] hover:text-[#181715] cursor-pointer shrink-0"
                        >
                          <X className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                      {urlDigest.keyPoints.length > 0 && (
                        <p className="mt-1.5 text-[#6B665D]">
                          看点：{urlDigest.keyPoints.join(" · ")}
                        </p>
                      )}
                      {urlDigest.sources && urlDigest.sources.length > 0 && (
                        <p className="mt-1.5 text-[#736E64]">
                          参考来源：
                          {urlDigest.sources.map((src, i) => (
                            <span key={src.url}>
                              {i > 0 && " · "}
                              <a
                                href={src.url}
                                target="_blank"
                                rel="noreferrer"
                                className="underline underline-offset-2 hover:text-[#C2352B]"
                              >
                                {src.title || `来源 ${i + 1}`}
                              </a>
                            </span>
                          ))}
                        </p>
                      )}
                      {urlDigest.title && (
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[#EAE6DE] pt-2 text-[11px] text-[#6B665D]">
                          <span>查看平台 AI 总结：</span>
                          <a
                            href={`https://www.google.com/search?q=${encodeURIComponent(urlDigest.title)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="font-medium text-[#181715] underline underline-offset-2 hover:text-[#C2352B]"
                          >
                            Google AI 搜索
                          </a>
                          <a
                            href={`https://www.baidu.com/s?wd=${encodeURIComponent(urlDigest.title)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="font-medium text-[#181715] underline underline-offset-2 hover:text-[#C2352B]"
                          >
                            百度 AI 总结
                          </a>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="mt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="news-context"
                        className="text-xs font-medium text-[#5F5B53]"
                      >
                        {mode === "news"
                          ? "新闻摘要 / 正文（读取后自动总结，也可贴入长文或 AI 搜索结果）"
                          : "新闻或帖子背景（可选，回复更精准）"}
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        {contextText && (
                          <button
                            type="button"
                            onClick={() => setContextText("")}
                            className="text-xs text-[#736E64] hover:text-[#C2352B] cursor-pointer"
                          >
                            清空
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleSummarizeContext()}
                          disabled={isSummarizing || !contextText.trim()}
                          className="inline-flex min-h-[30px] items-center gap-1 border border-[#D8D3C9] bg-white px-2.5 py-1 text-xs font-medium text-[#181715] whitespace-nowrap cursor-pointer hover:bg-[#F2EFE9] disabled:opacity-50"
                        >
                          {isSummarizing ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              <span>总结中…</span>
                            </>
                          ) : (
                            <>
                              <Sparkles className="h-3.5 w-3.5 text-[#C2352B]" aria-hidden="true" />
                              <span>AI 总结</span>
                            </>
                          )}
                        </button>
                        <OcrButton
                          loading={ocrTarget === "context"}
                          disabled={ocrTarget !== null && ocrTarget !== "context"}
                          onSelectFile={(file) => void handleOcrFile(file, "context")}
                        />
                        <PasteButton
                          onPaste={(text) => {
                            setContextText(text.trim().slice(0, MAX_CONTEXT_CHARS));
                            setErrorMsg(null);
                          }}
                          onFallback={(msg) => {
                            setErrorMsg(msg);
                            contextTextareaRef.current?.focus();
                          }}
                        />
                        <span className="text-xs text-[#736E64] tabular-nums">
                          {contextText.length} / {MAX_CONTEXT_CHARS}
                        </span>
                      </div>
                    </div>
                    <textarea
                      id="news-context"
                      ref={contextTextareaRef}
                      value={contextText}
                      onChange={(e) => {
                        setContextText(e.target.value.slice(0, MAX_CONTEXT_CHARS));
                        if (errorMsg) setErrorMsg(null);
                      }}
                      onPaste={(e) => handleTextareaImagePaste(e, "context")}
                      rows={mode === "news" ? 5 : 2}
                      placeholder={
                        mode === "news"
                          ? "读取网页后自动提取并总结；也可直接粘贴长新闻正文或 Ctrl+V 粘贴截图识图（最多 12000 字）。"
                          : "粘贴新闻标题、正文或截图识图（最多 12000 字），让广坤知道你们在争什么……"
                      }
                      className="mt-2 w-full resize-y border border-[#D8D3C9] bg-[#FBFBF9] px-4 py-3 text-sm leading-relaxed text-[#181715] placeholder:text-[#9A9488] focus:border-[#C2352B] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {mode === "comfort" && (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="comfort-input"
                      className="text-sm font-semibold text-[#181715]"
                    >
                      说说让你烦心或低落的事
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      {comfortInput && (
                        <button
                          type="button"
                          onClick={() => setComfortInput("")}
                          className="text-xs text-[#736E64] hover:text-[#C2352B] cursor-pointer"
                        >
                          清空
                        </button>
                      )}
                      <VoiceInputButton
                        onTranscript={(text) => {
                          setErrorMsg(null);
                          setComfortInput((prev) => {
                            const base = prev.trim();
                            const next = base ? `${base}，${text}` : text;
                            return next.slice(0, MAX_INPUT_CHARS);
                          });
                        }}
                        onInterim={(text) => setComfortInterim(text)}
                        onError={(msg) => setErrorMsg(msg)}
                        onFallbackFocus={() => comfortTextareaRef.current?.focus()}
                      />
                      <span className="text-xs text-[#736E64] tabular-nums">
                        {comfortInput.length} / {MAX_INPUT_CHARS}
                      </span>
                    </div>
                  </div>
                  <textarea
                    id="comfort-input"
                    ref={comfortTextareaRef}
                    value={comfortInput}
                    onChange={(e) => {
                      setComfortInput(e.target.value.slice(0, MAX_INPUT_CHARS));
                      if (errorMsg) setErrorMsg(null);
                    }}
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                        e.preventDefault();
                        void generateComfort();
                      }
                    }}
                    rows={4}
                    placeholder="工作压力、和人闹别扭、心里堵得慌都可以随便唠，也支持点「语音输入」直接说……"
                    className="mt-3 w-full resize-none border border-[#D8D3C9] bg-[#FBFBF9] px-4 py-3 text-[15px] leading-relaxed text-[#181715] placeholder:text-[#9A9488] focus:border-[#C2352B] focus:bg-white focus:outline-none"
                  />
                  {comfortInterim && (
                    <p className="mt-1.5 text-xs text-[#C2352B]">
                      正在识别：{comfortInterim}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#6B665D]">
                    <span>快捷说说：</span>
                    {COMFORT_STARTERS.map((starter) => (
                      <button
                        key={starter.label}
                        type="button"
                        onClick={() => {
                          setComfortInput(starter.text);
                          setErrorMsg(null);
                        }}
                        className="underline underline-offset-4 hover:text-[#C2352B] cursor-pointer"
                      >
                        {starter.label}
                      </button>
                    ))}
                  </div>
                  <p className="mt-4 border-t border-[#EFECE6] pt-3.5 text-xs leading-relaxed text-[#736E64]">
                    仅给出 WHO / NHS / APA / 国家卫健委等权威机构公开的循证调适方法，严禁编造出处或给出有害建议；本功能不能替代专业医疗诊断，如有需要可免费拨打心理援助热线{" "}
                    <strong className="text-[#181715] tabular-nums">12356</strong>。
                  </p>
                </div>
              )}

              {mode !== "news" && mode !== "comfort" && (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="opponent-input"
                      className="text-sm font-semibold text-[#181715]"
                    >
                      {mode === "comment"
                        ? "要回复的那条网友评论"
                        : "对方刚才说了什么"}
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      {input && (
                        <button
                          type="button"
                          onClick={() => setInput("")}
                          className="text-xs text-[#736E64] hover:text-[#C2352B] cursor-pointer"
                        >
                          清空
                        </button>
                      )}
                      <OcrButton
                        loading={ocrTarget === "input"}
                        disabled={ocrTarget !== null && ocrTarget !== "input"}
                        onSelectFile={(file) => void handleOcrFile(file, "input")}
                      />
                      <PasteButton
                        onPaste={(text) => {
                          setInput(text.trim().slice(0, MAX_INPUT_CHARS));
                          setErrorMsg(null);
                        }}
                        onFallback={(msg) => {
                          setErrorMsg(msg);
                          textareaRef.current?.focus();
                        }}
                      />
                      <span className="text-xs text-[#736E64] tabular-nums">
                        {input.length} / {MAX_INPUT_CHARS}
                      </span>
                    </div>
                  </div>

                  <textarea
                    id="opponent-input"
                    ref={textareaRef}
                    value={input}
                    onChange={(e) => {
                      setInput(e.target.value.slice(0, MAX_INPUT_CHARS));
                      if (errorMsg) setErrorMsg(null);
                    }}
                    onPaste={(e) => handleTextareaImagePaste(e, "input")}
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                        e.preventDefault();
                        void generateComeback();
                      }
                    }}
                    rows={3}
                    placeholder={
                      mode === "comment"
                        ? "粘贴评论文字，或点「识图 OCR」/ 直接粘贴评论截图……"
                        : "例如：你都这么大岁数了还不找对象？也可直接贴聊天截图识图……"
                    }
                    className="mt-3 w-full resize-none border border-[#D8D3C9] bg-[#FBFBF9] px-4 py-3 text-[15px] leading-relaxed text-[#181715] placeholder:text-[#9A9488] focus:border-[#C2352B] focus:bg-white focus:outline-none"
                  />
                </div>
              )}

              {mode !== "comfort" && (
                <>
                  <div className="mt-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="core-point-input"
                        className="text-xs font-medium text-[#5F5B53]"
                      >
                        我想表达的核心点（可选，留空则常规生成）
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        {corePoint && (
                          <button
                            type="button"
                            onClick={() => setCorePoint("")}
                            className="text-xs text-[#736E64] hover:text-[#C2352B] cursor-pointer"
                          >
                            清空
                          </button>
                        )}
                        <VoiceInputButton
                          onTranscript={(text) => {
                            setErrorMsg(null);
                            setCorePoint((prev) => {
                              const base = prev.trim();
                              const next = base ? `${base}，${text}` : text;
                              return next.slice(0, MAX_CORE_POINT_CHARS);
                            });
                          }}
                          onInterim={(text) => setVoiceInterim(text)}
                          onError={(msg) => setErrorMsg(msg)}
                          onFallbackFocus={() => corePointTextareaRef.current?.focus()}
                        />
                        <span className="text-xs text-[#736E64] tabular-nums">
                          {corePoint.length} / {MAX_CORE_POINT_CHARS}
                        </span>
                      </div>
                    </div>
                    <textarea
                      id="core-point-input"
                      ref={corePointTextareaRef}
                      value={corePoint}
                      onChange={(e) => {
                        setCorePoint(e.target.value.slice(0, MAX_CORE_POINT_CHARS));
                        if (errorMsg) setErrorMsg(null);
                      }}
                      onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                          e.preventDefault();
                          void generateComeback();
                        }
                      }}
                      rows={2}
                      placeholder={
                        mode === "news"
                          ? "可点「语音输入」说话转文字，或直接打字；留空则常规生成……"
                          : "可点「语音输入」说话转文字，例如：强调我不是开不起玩笑，是对方没分寸……"
                      }
                      className="mt-2 w-full resize-none border border-[#D8D3C9] bg-[#FBFBF9] px-4 py-2.5 text-sm leading-relaxed text-[#181715] placeholder:text-[#9A9488] focus:border-[#C2352B] focus:bg-white focus:outline-none"
                    />
                    {voiceInterim && (
                      <p className="mt-1.5 text-xs text-[#C2352B]">
                        正在识别：{voiceInterim}
                      </p>
                    )}
                  </div>

                  <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2">
                    <div>
                      <span className="block text-xs font-medium text-[#5F5B53]">
                        回怼流派
                      </span>
                      <div className="mt-2 grid grid-cols-3 gap-1 bg-[#F2EFE9] p-1">
                        {STYLE_OPTIONS.map((opt) => (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => setStyle(opt.key)}
                            className={`min-h-[38px] px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                              style === opt.key
                                ? "bg-white text-[#181715] shadow-xs"
                                : "text-[#5F5B53] hover:text-[#181715]"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="relationship-select"
                        className="block text-xs font-medium text-[#5F5B53]"
                      >
                        对方身份
                      </label>
                      <select
                        id="relationship-select"
                        value={relationship}
                        onChange={(e) =>
                          setRelationship(e.target.value as RelationshipType)
                        }
                        className="mt-2 min-h-[46px] w-full border border-[#D8D3C9] bg-white px-3.5 py-2 text-sm text-[#181715] focus:border-[#C2352B] focus:outline-none cursor-pointer"
                      >
                        {RELATIONSHIP_OPTIONS.map((opt) => (
                          <option key={opt.key} value={opt.key}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="mt-5">
                    <div className="flex items-baseline justify-between gap-4">
                      <span className="text-xs font-medium text-[#5F5B53]">
                        急眼程度
                      </span>
                      <span className="text-xs text-[#C2352B] font-medium">
                        {INTENSITY_LABELS[intensity].label} ·{" "}
                        <span className="font-normal text-[#6B665D]">
                          {INTENSITY_LABELS[intensity].desc}
                        </span>
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-2">
                      {[1, 2, 3].map((level) => (
                        <button
                          key={level}
                          type="button"
                          onClick={() => setIntensity(level)}
                          className={`min-h-[40px] border px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                            intensity === level
                              ? "border-[#C2352B] bg-[#C2352B]/6 text-[#9E261E]"
                              : "border-[#E4E0D8] bg-white text-[#5F5B53] hover:border-[#C8C2B5] hover:text-[#181715]"
                          }`}
                        >
                          {level}档 · {INTENSITY_LABELS[level].label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="mt-5">
                    <div className="flex items-baseline justify-between gap-4">
                      <span className="text-xs font-medium text-[#5F5B53]">
                        表达尺度
                      </span>
                      <span className="text-xs text-[#6B665D]">
                        {TONE_OPTIONS.find((item) => item.key === tone)?.hint}
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-1 bg-[#F2EFE9] p-1">
                      {TONE_OPTIONS.map((opt) => (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => setTone(opt.key)}
                          className={`min-h-[38px] px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                            tone === opt.key
                              ? "bg-white text-[#181715] shadow-xs"
                              : "text-[#5F5B53] hover:text-[#181715]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {ocrNotice && (
                <div className="mt-4 flex items-center gap-2 border border-[#B9DBC4] bg-[#F2F9F4] px-4 py-2.5 text-xs text-[#1E6B3A]">
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{ocrNotice}</span>
                </div>
              )}

              {errorMsg && (
                <div
                  role="alert"
                  className="mt-5 flex flex-wrap items-start justify-between gap-2.5 border border-[#E5B8B4] bg-[#FDF3F2] px-4 py-3 text-sm text-[#9E261E]"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{errorMsg}</span>
                  </div>
                  {errorMsg.includes("剪贴板") && (
                    <button
                      type="button"
                      onClick={() => setIsClipboardModalOpen(true)}
                      className="text-xs font-semibold text-[#9E261E] underline underline-offset-4 hover:text-[#181715] whitespace-nowrap cursor-pointer"
                    >
                      打开剪贴板授权
                    </button>
                  )}
                  {(errorMsg.includes("审查") || errorMsg.includes("拦截")) && (
                    <div className="flex items-center gap-3 shrink-0">
                      {tone !== "clean" && (
                        <button
                          type="button"
                          onClick={() => {
                            setTone("clean");
                            setErrorMsg(null);
                          }}
                          className="text-xs font-semibold text-[#9E261E] underline underline-offset-4 hover:text-[#181715] whitespace-nowrap cursor-pointer"
                        >
                          切到清洁锐评
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setIsSettingsOpen(true)}
                        className="text-xs font-semibold text-[#9E261E] underline underline-offset-4 hover:text-[#181715] whitespace-nowrap cursor-pointer"
                      >
                        切换模型渠道
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="mt-6 flex flex-col gap-3.5 border-t border-[#EFECE6] pt-5">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-[#736E64]">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <button
                      type="button"
                      onClick={() => setIsSettingsOpen(true)}
                      className={`font-medium underline underline-offset-4 hover:text-[#C2352B] cursor-pointer ${
                        providerConfig.apiKey.trim()
                          ? "text-[#181715]"
                          : "text-[#C2352B]"
                      }`}
                    >
                      {providerConfig.apiKey.trim()
                        ? `当前渠道：${getProviderPreset(providerConfig.provider).shortName}${
                            providerConfig.model ? ` · ${providerConfig.model}` : ""
                          }`
                        : "未配置 API Key（点击设置）"}
                    </button>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => setIsClipboardModalOpen(true)}
                      className="font-medium text-[#5F5B53] underline underline-offset-4 hover:text-[#181715] cursor-pointer"
                    >
                      剪贴板授权
                    </button>
                  </div>
                  <span className="hidden sm:inline">Ctrl / ⌘ + Enter 快速生成</span>
                </div>
                <button
                  type="submit"
                  disabled={isGenerating || isReadingUrl}
                  className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 bg-[#C2352B] px-8 py-3 text-base font-bold tracking-wider text-white whitespace-nowrap transition-colors cursor-pointer hover:bg-[#9E261E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C2352B] disabled:opacity-60"
                >
                  {isGenerating || isReadingUrl ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                      <span>
                        {isReadingUrl
                          ? "正在读取网页…"
                          : mode === "comfort"
                            ? "广坤叔正在泡茶想词儿…"
                            : "正在憋大招…"}
                      </span>
                    </>
                  ) : (
                    <span>
                      {mode === "comfort"
                        ? "让广坤开解开解"
                        : tone === "praise"
                          ? mode === "news"
                            ? "生成夸夸热评"
                            : mode === "comment"
                              ? "生成夸夸回复"
                              : "夸就完了"
                          : mode === "news"
                            ? "生成新闻评论"
                            : mode === "comment"
                              ? "生成评论回复"
                              : "给我怼"}
                    </span>
                  )}
                </button>
              </div>
            </form>
          </div>

          <div className="flex flex-col lg:col-span-5">
            <figure className="flex h-full flex-col bg-white border border-[#E4E0D8] p-4 sm:p-5">
              <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-[#F7F6F2] p-4 min-h-[340px]">
                {portraitFailed ? (
                  <div className="flex h-full w-full flex-col items-center justify-center bg-[#EFECE6] p-8 text-center">
                    <span className="seal-stamp px-3 py-1.5 text-lg font-bold">
                      讲理
                    </span>
                    <p className="mt-4 font-display text-xl font-bold text-[#181715]">
                      象牙山辩论代表
                    </p>
                    <p className="mt-2 text-xs text-[#6B665D]">
                      叉腰拍腿，从不认输
                    </p>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setPortraitFailed(false);
                      setMemeIndex((prev) => {
                        if (MEME_GALLERY.length <= 1) return prev;
                        let next = prev;
                        while (next === prev) {
                          next = Math.floor(Math.random() * MEME_GALLERY.length);
                        }
                        return next;
                      });
                    }}
                    title={`点击随机切换谢广坤表情（共 ${MEME_GALLERY.length} 张）`}
                    className="flex h-full w-full items-center justify-center cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C2352B]"
                  >
                    <img
                      src={MEME_GALLERY[memeIndex].src}
                      alt={MEME_GALLERY[memeIndex].caption}
                      onError={() => setPortraitFailed(true)}
                      className="max-h-[460px] w-full object-contain"
                    />
                  </button>
                )}
              </div>
              <figcaption className="mt-3.5 flex items-baseline justify-between gap-4 border-t border-[#EFECE6] pt-3">
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-1 text-xs text-[#5F5B53]">
                  <span className="truncate">{MEME_GALLERY[memeIndex].caption}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setPortraitFailed(false);
                      setMemeIndex((prev) => {
                        if (MEME_GALLERY.length <= 1) return prev;
                        let next = prev;
                        while (next === prev) {
                          next = Math.floor(Math.random() * MEME_GALLERY.length);
                        }
                        return next;
                      });
                    }}
                    title={`随机切换（共 ${MEME_GALLERY.length} 张）`}
                    className="shrink-0 text-[#736E64] underline underline-offset-4 hover:text-[#C2352B] cursor-pointer"
                  >
                    换一张
                  </button>
                </div>
                <span className="seal-stamp px-2 py-0.5 text-[11px] font-bold shrink-0">
                  {MEME_GALLERY[memeIndex].stamp}
                </span>
              </figcaption>
            </figure>
          </div>
        </section>

        {mode === "comfort" && (isGenerating || comfortResult) && (
          <section
            ref={resultsSectionRef}
            className="border-t border-[#E4E0D8] py-12"
          >
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs text-[#6B665D]">
                  {isGenerating ? "正在倾听与匹配权威指南" : "广坤开解 · 循证情绪支持"}
                </p>
                <h2 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-[#181715] sm:text-3xl">
                  {isGenerating ? "先坐稳喘口气，广坤叔马上来…" : "给你的开解与实在法子"}
                </h2>
              </div>
              {!isGenerating && comfortResult && (
                <button
                  type="button"
                  onClick={() => void generateComfort()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#D8D3C9] bg-white px-4 py-2 text-xs font-medium text-[#181715] whitespace-nowrap shrink-0 transition-colors cursor-pointer hover:bg-[#F2EFE9]"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>再唠一遍</span>
                </button>
              )}
            </div>

            {isGenerating ? (
              <div className="mt-8 space-y-6">
                <div className="h-32 bg-white border border-[#E4E0D8] p-6 animate-pulse">
                  <div className="h-4 w-1/4 bg-[#EFECE6]" />
                  <div className="mt-4 h-4 w-full bg-[#F2EFE9]" />
                  <div className="mt-2 h-4 w-2/3 bg-[#F2EFE9]" />
                </div>
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  {[0, 1].map((idx) => (
                    <div
                      key={idx}
                      className="h-56 bg-white border border-[#E4E0D8] p-6 animate-pulse"
                    >
                      <div className="h-5 w-2/3 bg-[#EFECE6]" />
                      <div className="mt-5 space-y-2.5">
                        <div className="h-4 w-full bg-[#F2EFE9]" />
                        <div className="h-4 w-11/12 bg-[#F2EFE9]" />
                        <div className="h-4 w-4/5 bg-[#F2EFE9]" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              comfortResult && <ComfortResultView comfort={comfortResult} />
            )}
          </section>
        )}

        {mode !== "comfort" && (isGenerating || result) && (
          <section
            ref={resultsSectionRef}
            className="border-t border-[#E4E0D8] py-12"
          >
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs text-[#6B665D]">
                  {isGenerating
                    ? "正在组织语言"
                    : `${getModeLabel(activeMeta.mode)} · ${getStyleLabel(activeMeta.style)} · ${getToneLabel(activeMeta.tone)} · ${getRelationshipLabel(activeMeta.relationship)} · ${INTENSITY_LABELS[activeMeta.intensity].label}`}
                </p>
                <h2 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-[#181715] sm:text-3xl">
                  {isGenerating
                    ? "广坤正在清嗓子叉腰……"
                    : activeMeta.tone === "praise"
                      ? activeMeta.mode === "news"
                        ? "三条夸夸热评"
                        : activeMeta.mode === "comment"
                          ? "三条夸夸回复"
                          : "三条夸夸方案"
                      : activeMeta.mode === "news"
                        ? "三条热评方案"
                        : activeMeta.mode === "comment"
                          ? "三条回复方案"
                          : "三条回怼方案"}
                </h2>
                {!isGenerating && activeMeta.sourceTitle && (
                  <p className="mt-2 text-xs text-[#6B665D]">
                    文章来源：
                    {activeMeta.sourceUrl ? (
                      <a
                        href={activeMeta.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[#181715] underline underline-offset-2 hover:text-[#C2352B]"
                      >
                        {activeMeta.sourceTitle}
                      </a>
                    ) : (
                      <span className="text-[#181715]">{activeMeta.sourceTitle}</span>
                    )}
                  </p>
                )}
                {!isGenerating && activeMeta.corePoint && (
                  <p className="mt-1.5 max-w-2xl text-xs text-[#736E64]">
                    核心依据：{activeMeta.corePoint}
                  </p>
                )}
                {!isGenerating && result?.summary && (
                  <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#5F5B53]">
                    策略点评：{result.summary}
                  </p>
                )}
              </div>

              {!isGenerating && result && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyAll()}
                    className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#D8D3C9] bg-white px-4 py-2 text-xs font-medium text-[#181715] whitespace-nowrap shrink-0 transition-colors cursor-pointer hover:bg-[#F2EFE9]"
                  >
                    {copiedAll ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#1E6B3A]" aria-hidden="true" />
                        <span className="text-[#1E6B3A]">已复制全部</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>复制全部</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void generateComeback({
                        mode: activeMeta.mode,
                        input:
                          activeMeta.mode === "news"
                            ? activeMeta.contextText || ""
                            : activePrompt,
                        context: activeMeta.contextText || "",
                        corePoint: activeMeta.corePoint || "",
                        sourceTitle: activeMeta.sourceTitle || "",
                        sourceUrl: activeMeta.sourceUrl || "",
                        style: activeMeta.style,
                        tone: activeMeta.tone,
                        relationship: activeMeta.relationship,
                        intensity: activeMeta.intensity,
                      })
                    }
                    className="inline-flex min-h-[40px] items-center gap-1.5 border border-[#D8D3C9] bg-white px-4 py-2 text-xs font-medium text-[#181715] whitespace-nowrap shrink-0 transition-colors cursor-pointer hover:bg-[#F2EFE9]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>换一批</span>
                  </button>
                </div>
              )}
            </div>

            {isGenerating ? (
              <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-3">
                {[0, 1, 2].map((skeletonIdx) => (
                  <div
                    key={skeletonIdx}
                    className="h-64 bg-white border border-[#E4E0D8] p-6 animate-pulse"
                  >
                    <div className="h-5 w-1/2 bg-[#EFECE6]" />
                    <div className="mt-6 space-y-3">
                      <div className="h-4 w-full bg-[#F2EFE9]" />
                      <div className="h-4 w-11/12 bg-[#F2EFE9]" />
                      <div className="h-4 w-3/4 bg-[#F2EFE9]" />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              result && (
                <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-3">
                  {result.replies.map((reply, idx) => {
                    const cardId = `result_${idx}_${reply.title}`;
                    return (
                      <ComebackCard
                        key={cardId}
                        index={idx}
                        reply={reply}
                        isSaved={isReplySaved(reply.content)}
                        onToggleSave={() => handleToggleSave(reply)}
                      />
                    );
                  })}
                </div>
              )
            )}
          </section>
        )}

        <section
          id="scenarios"
          className="scroll-mt-20 border-t border-[#E4E0D8] py-14"
        >
          <div className="relative overflow-hidden border border-[#E4E0D8] bg-[#2B2622]">
            {bannerFailed ? (
              <div className="h-56 w-full bg-gradient-to-br from-[#3A312B] to-[#1D1916]" />
            ) : (
              <img
                src={COURTYARD_URL}
                alt="插画：秋季阳光下的东北红砖农家小院与挂满屋檐的金黄玉米"
                referrerPolicy="no-referrer"
                onError={() => setBannerFailed(true)}
                className="h-60 w-full object-cover object-center sm:h-72"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 p-6 sm:p-10">
              <p className="text-xs font-medium tracking-wider text-white/80">
                高频开战现场 · 点击即刻代发
              </p>
              <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
                象牙山经典场面
              </h2>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-white/85">
                遇到不知道怎么接的话，直接从下面挑一个最像你眼下处境的开场，点一下就能让广坤立刻上阵。
              </p>
            </div>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {SCENARIO_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleApplyScenario(preset)}
                disabled={isGenerating}
                className="group flex h-full flex-col justify-between border border-[#E4E0D8] bg-white p-6 text-left transition-colors cursor-pointer hover:border-[#C2352B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C2352B] disabled:opacity-60"
              >
                <div>
                  <div className="flex items-center justify-between gap-3 text-xs text-[#6B665D]">
                    <span>
                      {preset.category} · {getStyleLabel(preset.style)}
                    </span>
                    <ArrowUpRight
                      className="h-4 w-4 text-[#9A9488] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#C2352B]"
                      aria-hidden="true"
                    />
                  </div>
                  <h3 className="mt-3 font-display text-lg font-bold text-[#181715]">
                    {preset.title}
                  </h3>
                  <p className="mt-2.5 text-sm leading-relaxed text-[#5F5B53]">
                    “{preset.mode === "news" ? preset.context : preset.prompt}”
                  </p>
                </div>
                <span className="mt-5 text-xs font-medium text-[#C2352B]">
                  {preset.mode === "news"
                    ? "用这条写热评"
                    : preset.mode === "comment"
                      ? "用这条回网友"
                      : "用这句开炮"}
                </span>
              </button>
            ))}
          </div>
        </section>

        <section
          id="favorites"
          className="scroll-mt-20 border-t border-[#E4E0D8] py-14"
        >
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs text-[#6B665D] tabular-nums">
                共收藏 {savedItems.length} 条金句
              </p>
              <h2 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-[#181715] sm:text-3xl">
                我的回怼语录本
              </h2>
            </div>

            {savedItems.length > 0 && (
              <div className="flex items-center gap-1 bg-[#EAE6DE] p-1">
                <button
                  type="button"
                  onClick={() => setSavedFilter("all")}
                  className={`min-h-[34px] px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    savedFilter === "all"
                      ? "bg-white text-[#181715] shadow-xs"
                      : "text-[#5F5B53] hover:text-[#181715]"
                  }`}
                >
                  全部
                </button>
                {STYLE_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setSavedFilter(opt.key)}
                    className={`min-h-[34px] px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      savedFilter === opt.key
                        ? "bg-white text-[#181715] shadow-xs"
                        : "text-[#5F5B53] hover:text-[#181715]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {filteredSaved.length === 0 ? (
            <div className="mt-8 border border-[#E4E0D8] bg-white px-6 py-12 text-center">
              <p className="font-display text-lg font-bold text-[#181715]">
                {savedItems.length === 0
                  ? "语录本暂时还空着"
                  : "该流派下暂无收藏"}
              </p>
              <p className="mt-2 text-sm text-[#6B665D]">
                生成让你拍案叫绝的回怼后，点击卡片右下角的“收藏”，方便随时拿出来救场。
              </p>
            </div>
          ) : (
            <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-3">
              {filteredSaved.map((item) => (
                <ComebackCard
                  key={item.id}
                  reply={item}
                  metaLine={`${item.mode ? `${getModeLabel(item.mode)} · ` : ""}${getStyleLabel(item.style)} · ${getRelationshipLabel(item.relationship)} · 收藏于 ${item.savedAt}`}
                  promptQuote={item.prompt}
                  isSaved={true}
                  onToggleSave={() => handleDeleteSaved(item.id)}
                  onDelete={() => handleDeleteSaved(item.id)}
                />
              ))}
            </div>
          )}
        </section>
      </main>

      <footer className="border-t border-[#E4E0D8] bg-[#F2EFE9]">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-3 px-5 py-8 text-xs text-[#6B665D] sm:flex-row sm:items-center sm:px-8">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <span className="font-display text-sm font-bold text-[#181715]">
              谢广坤回怼
            </span>
            <span className="font-sans text-xs font-normal text-[#736E64] tabular-nums">
              {APP_VERSION}
            </span>
            {visitorCount !== null && (
              <>
                <span aria-hidden="true" className="text-[#C8C2B5]">·</span>
                <span className="font-sans text-xs font-normal text-[#736E64] tabular-nums">
                  累计访客 {visitorCount.toLocaleString("zh-CN")}
                </span>
              </>
            )}
          </div>
          <p>本站不记录用户的 API Key 与对话内容 · 访客 IP 仅做单向哈希去重，不保存原地址。</p>
        </div>
      </footer>

      <ModelSettingsModal
        open={isSettingsOpen}
        config={providerConfig}
        savedKeyMap={savedKeyMap}
        onClose={() => setIsSettingsOpen(false)}
        onSave={handleSaveProviderConfig}
        onClearAll={handleClearAllProviders}
      />

      <ClipboardPermissionModal
        open={isClipboardModalOpen}
        onClose={() => setIsClipboardModalOpen(false)}
      />
    </div>
  );
}
