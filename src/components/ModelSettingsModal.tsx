import {
  AlertCircle,
  Check,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  DEFAULT_PROVIDER_CONFIG,
  PROVIDER_PRESETS,
  getProviderPreset,
  type ProviderConfig,
  type ProviderId,
} from "../data/providers.ts";
import { PasteButton } from "./PasteButton.tsx";

interface ModelSettingsModalProps {
  open: boolean;
  config: ProviderConfig;
  savedKeyMap: Partial<Record<ProviderId, { apiKey: string; model: string; baseUrl: string }>>;
  onClose: () => void;
  onSave: (next: ProviderConfig) => void;
  onClearAll: () => void;
}

export function ModelSettingsModal({
  open,
  config,
  savedKeyMap,
  onClose,
  onSave,
  onClearAll,
}: ModelSettingsModalProps) {
  const [provider, setProvider] = useState<ProviderId>(config.provider);
  const [apiKey, setApiKey] = useState(config.apiKey);
  const [model, setModel] = useState(config.model);
  const [baseUrl, setBaseUrl] = useState(config.baseUrl);
  const [persistLocal, setPersistLocal] = useState(config.persistLocal);
  const [showKey, setShowKey] = useState(false);

  const [isTesting, setIsTesting] = useState(false);
  const [isFetchingModels, setIsFetchingModels] = useState(false);
  const [fetchedModelsMap, setFetchedModelsMap] = useState<
    Partial<Record<ProviderId, string[]>>
  >({});
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const keyInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setProvider(config.provider);
    setApiKey(config.apiKey);
    setModel(config.model);
    setBaseUrl(config.baseUrl);
    setPersistLocal(config.persistLocal);
    setFeedback(null);
    setShowKey(false);
  }, [open, config]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const preset = getProviderPreset(provider);

  const handleSelectProvider = (nextId: ProviderId) => {
    setProvider(nextId);
    setFeedback(null);
    const nextPreset = getProviderPreset(nextId);
    const cached = savedKeyMap[nextId];
    setApiKey(cached?.apiKey || "");
    setModel(cached?.model || nextPreset.defaultModel);
    setBaseUrl(cached?.baseUrl || nextPreset.endpoint);
  };

  const handleFetchModels = async () => {
    if (!apiKey.trim()) {
      setFeedback({ type: "error", text: "请先填入该渠道的 API Key 再拉取模型。" });
      keyInputRef.current?.focus();
      return;
    }
    if (provider === "custom" && !/^https:\/\//i.test(baseUrl.trim())) {
      setFeedback({ type: "error", text: "请先填写以 https:// 开头的自定义接口地址。" });
      return;
    }

    setIsFetchingModels(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/list-models", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-custom-api-key": apiKey.trim(),
        },
        body: JSON.stringify({
          provider,
          baseUrl: provider === "custom" ? baseUrl.trim() : "",
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(data?.models) || data.models.length === 0) {
        throw new Error(data?.error || "拉取模型列表失败，请检查 Key 或接口地址。");
      }
      const list = data.models as string[];
      setFetchedModelsMap((prev) => ({ ...prev, [provider]: list }));
      if (!model.trim() || (provider === "custom" && !list.includes(model.trim()))) {
        setModel(list[0]);
      }
      setFeedback({
        type: "success",
        text: `已拉取到 ${list.length} 个可用模型，请在下方列表选择或直接输入模型名。`,
      });
    } catch (err: unknown) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "拉取模型失败，请稍后再试。",
      });
    } finally {
      setIsFetchingModels(false);
    }
  };

  const handleTest = async () => {
    if (!apiKey.trim()) {
      setFeedback({ type: "error", text: "请先填入该渠道的 API Key 再测试连通性。" });
      keyInputRef.current?.focus();
      return;
    }
    if (provider === "custom" && !baseUrl.trim()) {
      setFeedback({ type: "error", text: "请先填写自定义接口地址（HTTPS）。" });
      return;
    }

    setIsTesting(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/test-provider", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-custom-api-key": apiKey.trim(),
        },
        body: JSON.stringify({
          provider,
          model: model.trim() || preset.defaultModel,
          baseUrl: provider === "custom" ? baseUrl.trim() : "",
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(data?.error || "连接测试失败，请检查 Key 或模型名称。");
      }
      setFeedback({
        type: "success",
        text: data?.message || "连接成功，可以正常生成！",
      });
    } catch (err: unknown) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "连接测试失败，请稍后再试。",
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKey.trim()) {
      setFeedback({ type: "error", text: "请先填入 API Key。" });
      keyInputRef.current?.focus();
      return;
    }
    if (provider === "custom" && !/^https:\/\//i.test(baseUrl.trim())) {
      setFeedback({ type: "error", text: "自定义接口地址必须以 https:// 开头。" });
      return;
    }
    if (!model.trim()) {
      setFeedback({ type: "error", text: "请填写要调用的模型名称。" });
      return;
    }

    onSave({
      provider,
      apiKey: apiKey.trim(),
      model: model.trim() || preset.defaultModel,
      baseUrl: provider === "custom" ? baseUrl.trim() : preset.endpoint,
      persistLocal,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="model-settings-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto border border-[#D8D3C9] bg-[#F7F6F2] p-6 sm:p-7">
        <div className="flex items-start justify-between gap-4 border-b border-[#E4E0D8] pb-4">
          <div>
            <h2
              id="model-settings-title"
              className="font-display text-2xl font-bold tracking-tight text-[#181715]"
            >
              大模型自定义接口设置
            </h2>
            <p className="mt-1 text-xs text-[#6B665D]">
              选择常用大模型渠道，只需填入自己的 API Key 即可使用。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭设置"
            className="p-1.5 text-[#6B665D] hover:text-[#181715] cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 flex items-start gap-3 border border-[#D8D3C9] bg-white px-4 py-3.5 text-xs leading-relaxed text-[#4F4B44]">
          <ShieldCheck
            className="mt-0.5 h-4 w-4 shrink-0 text-[#1E6B3A]"
            aria-hidden="true"
          />
          <div>
            <p className="font-semibold text-[#181715]">
              隐私与安全声明：本站不记录、不保存您的 API Key 与对话数据
            </p>
            <p className="mt-1">
              您的 Key 仅在您勾选本地缓存时存放在当前浏览器的{" "}
              <span className="font-medium text-[#181715]">localStorage</span>{" "}
              中，发起请求时仅作为当次转发凭证，服务端不落盘、不留日志。请仅在您个人信任的设备上保存，可随时一键清除。
            </p>
          </div>
        </div>

        <form onSubmit={handleSave} className="mt-6">
          <div>
            <span className="block text-xs font-semibold text-[#181715]">
              选择模型渠道
            </span>
            <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {PROVIDER_PRESETS.map((item) => {
                const active = provider === item.id;
                const hasCachedKey = Boolean(savedKeyMap[item.id]?.apiKey);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectProvider(item.id)}
                    className={`min-h-[46px] border px-3 py-2 text-left transition-colors cursor-pointer ${
                      item.isCustom ? "col-span-2" : ""
                    } ${
                      active
                        ? "border-[#C2352B] bg-white text-[#9E261E]"
                        : "border-[#E4E0D8] bg-white text-[#181715] hover:border-[#C8C2B5]"
                    }`}
                  >
                    <div className="text-xs font-semibold whitespace-nowrap truncate">
                      {item.shortName}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#736E64] whitespace-nowrap truncate">
                      {hasCachedKey ? "已存本地" : "待填 Key"}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-6 space-y-4 bg-white border border-[#E4E0D8] p-5">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="provider-api-key"
                    className="text-xs font-semibold text-[#181715]"
                  >
                    {preset.name} API Key
                  </label>
                  <div className="flex items-center gap-2">
                    <PasteButton
                      onPaste={(text) => {
                        setApiKey(text.trim());
                        setFeedback(null);
                      }}
                      onFallback={(msg) => {
                        setFeedback({ type: "error", text: msg });
                        keyInputRef.current?.focus();
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((v) => !v)}
                      className="inline-flex min-h-[30px] items-center gap-1 border border-[#D8D3C9] bg-white px-2.5 py-1 text-xs text-[#5F5B53] hover:text-[#181715] cursor-pointer"
                    >
                      {showKey ? (
                        <>
                          <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>隐藏</span>
                        </>
                      ) : (
                        <>
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>显示</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
                <input
                  id="provider-api-key"
                  ref={keyInputRef}
                  type={showKey ? "text" : "password"}
                  autoComplete="off"
                  spellCheck={false}
                  value={apiKey}
                  onChange={(e) => {
                    setApiKey(e.target.value);
                    if (feedback) setFeedback(null);
                  }}
                  placeholder={preset.keyPlaceholder}
                  className="mt-2 min-h-[42px] w-full border border-[#D8D3C9] bg-[#FBFBF9] px-3.5 py-2 text-sm text-[#181715] placeholder:text-[#9A9488] focus:border-[#C2352B] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="provider-model"
                    className="text-xs font-semibold text-[#181715]"
                  >
                    模型名称
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleFetchModels()}
                      disabled={isFetchingModels || isTesting}
                      className="inline-flex min-h-[32px] items-center gap-1.5 border border-[#D8D3C9] bg-white px-3 py-1 text-xs font-medium text-[#181715] whitespace-nowrap cursor-pointer hover:bg-[#F2EFE9] disabled:opacity-60"
                    >
                      {isFetchingModels ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          <span>拉取中…</span>
                        </>
                      ) : (
                        <>
                          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>拉取模型</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleTest()}
                      disabled={isTesting || isFetchingModels}
                      className="inline-flex min-h-[32px] items-center gap-1.5 border border-[#181715] bg-[#181715] px-3 py-1 text-xs font-medium text-white whitespace-nowrap cursor-pointer hover:bg-[#32302C] disabled:opacity-60"
                    >
                      {isTesting ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          <span>测试中…</span>
                        </>
                      ) : (
                        <span>测试连通性</span>
                      )}
                    </button>
                  </div>
                </div>

                {fetchedModelsMap[provider] && fetchedModelsMap[provider]!.length > 0 && (
                  <div className="mt-2">
                    <select
                      aria-label="从已拉取的模型中选择"
                      value={
                        fetchedModelsMap[provider]!.includes(model) ? model : ""
                      }
                      onChange={(e) => {
                        if (e.target.value) {
                          setModel(e.target.value);
                          setFeedback(null);
                        }
                      }}
                      className="min-h-[40px] w-full border border-[#D8D3C9] bg-white px-3 py-1.5 text-sm text-[#181715] focus:border-[#C2352B] focus:outline-none cursor-pointer"
                    >
                      <option value="">
                        已拉取 {fetchedModelsMap[provider]!.length} 个可用模型，点击选择…
                      </option>
                      {fetchedModelsMap[provider]!.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <input
                  id="provider-model"
                  type="text"
                  value={model}
                  onChange={(e) => {
                    setModel(e.target.value);
                    if (feedback) setFeedback(null);
                  }}
                  placeholder={preset.modelPlaceholder}
                  className="mt-2 min-h-[42px] w-full border border-[#D8D3C9] bg-[#FBFBF9] px-3.5 py-2 text-sm text-[#181715] placeholder:text-[#9A9488] focus:border-[#C2352B] focus:bg-white focus:outline-none"
                />
                {preset.suggestedModels && preset.suggestedModels.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[#6B665D]">
                    <span>常用：</span>
                    {preset.suggestedModels.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setModel(m)}
                        className="underline underline-offset-2 hover:text-[#C2352B] cursor-pointer"
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                )}
                <p className="mt-1.5 text-xs text-[#736E64]">
                  {preset.helperText}
                </p>
              </div>

              {preset.isCustom ? (
                <div>
                  <label
                    htmlFor="provider-base-url"
                    className="block text-xs font-semibold text-[#181715]"
                  >
                    接口地址（需为完整的 HTTPS chat/completions 地址）
                  </label>
                  <input
                    id="provider-base-url"
                    type="text"
                    inputMode="url"
                    value={baseUrl}
                    onChange={(e) => {
                      setBaseUrl(e.target.value);
                      if (feedback) setFeedback(null);
                    }}
                    placeholder="https://your-endpoint.example/v1/chat/completions"
                    className="mt-2 min-h-[42px] w-full border border-[#D8D3C9] bg-[#FBFBF9] px-3.5 py-2 text-sm text-[#181715] placeholder:text-[#9A9488] focus:border-[#C2352B] focus:bg-white focus:outline-none"
                  />
                </div>
              ) : (
                <p className="text-xs text-[#736E64] break-all">
                  预置接口：{preset.endpoint}
                </p>
              )}

              <label className="flex items-start gap-2.5 pt-1 text-xs text-[#4F4B44] cursor-pointer">
                <input
                  type="checkbox"
                  checked={persistLocal}
                  onChange={(e) => setPersistLocal(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#C2352B]"
                />
                <span>
                  在当前浏览器本地缓存此 API Key（关闭后仅本次页面会话有效，刷新即清空）
                </span>
              </label>
          </div>

          {feedback && (
            <div
              role="alert"
              className={`mt-4 flex items-start gap-2 border px-4 py-3 text-xs leading-relaxed ${
                feedback.type === "success"
                  ? "border-[#B9DBC4] bg-[#F2F9F4] text-[#1E6B3A]"
                  : "border-[#E5B8B4] bg-[#FDF3F2] text-[#9E261E]"
              }`}
            >
              {feedback.type === "success" ? (
                <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#E4E0D8] pt-5">
            <button
              type="button"
              onClick={() => {
                onClearAll();
                setProvider(DEFAULT_PROVIDER_CONFIG.provider);
                setApiKey("");
                setModel(DEFAULT_PROVIDER_CONFIG.model);
                setBaseUrl(DEFAULT_PROVIDER_CONFIG.baseUrl);
                setFetchedModelsMap({});
                setFeedback({ type: "success", text: "已清除本地缓存的全部 API Key。" });
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#6B665D] hover:text-[#C2352B] cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>清除本地密钥</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-[40px] items-center justify-center border border-[#D8D3C9] bg-white px-4 py-2 text-xs font-medium text-[#5F5B53] whitespace-nowrap cursor-pointer hover:text-[#181715]"
              >
                取消
              </button>

              <button
                type="submit"
                className="inline-flex min-h-[40px] items-center justify-center bg-[#C2352B] px-6 py-2 text-xs font-semibold text-white whitespace-nowrap cursor-pointer hover:bg-[#9E261E]"
              >
                保存设置
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
