import {
  AlertCircle,
  Check,
  ClipboardCheck,
  ExternalLink,
  Loader2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  getClipboardReadPermission,
  isEmbeddedIframe,
  requestClipboardPermission,
  type ClipboardPermissionStatus,
} from "../utils/clipboard.ts";

interface ClipboardPermissionModalProps {
  open: boolean;
  onClose: () => void;
}

const STATUS_LABELS: Record<
  ClipboardPermissionStatus,
  { label: string; tone: "ok" | "warn" | "err" }
> = {
  granted: { label: "已授权读取剪贴板", tone: "ok" },
  prompt: { label: "待授权（可弹起浏览器提问弹窗）", tone: "warn" },
  denied: { label: "浏览器已禁止读取", tone: "err" },
  iframe_blocked: { label: "当前嵌入预览窗口受限", tone: "err" },
  insecure: { label: "非 HTTPS 安全连接", tone: "err" },
  unsupported: { label: "当前浏览器不支持主动读取", tone: "warn" },
};

export function ClipboardPermissionModal({
  open,
  onClose,
}: ClipboardPermissionModalProps) {
  const [status, setStatus] = useState<ClipboardPermissionStatus>("prompt");
  const [isRequesting, setIsRequesting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [inIframe, setInIframe] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFeedback(null);
    setInIframe(isEmbeddedIframe());
    void getClipboardReadPermission().then((next) => {
      setStatus(next);
    });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleTriggerPrompt = async () => {
    setIsRequesting(true);
    setFeedback(null);
    try {
      // Keep requestClipboardPermission directly in click call stack
      // so the browser recognizes transient user activation.
      const res = await requestClipboardPermission();
      setStatus(res.status);
      setFeedback({
        type: res.status === "granted" ? "success" : "error",
        text: res.message,
      });
    } finally {
      setIsRequesting(false);
    }
  };

  const info = STATUS_LABELS[status];
  const currentUrl = typeof window !== "undefined" ? window.location.href : "";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="clipboard-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto border border-[#D8D3C9] bg-[#F7F6F2] p-6 sm:p-7">
        <div className="flex items-start justify-between gap-4 border-b border-[#E4E0D8] pb-4">
          <div>
            <h2
              id="clipboard-modal-title"
              className="font-display text-2xl font-bold tracking-tight text-[#181715]"
            >
              剪贴板权限修复
            </h2>
            <p className="mt-1 text-xs text-[#6B665D]">
              点击下方按钮触发浏览器原生授权提问弹窗，开启所有输入框一键粘贴。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭窗口"
            className="p-1.5 text-[#6B665D] hover:text-[#181715] cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 border border-[#E4E0D8] bg-white p-5">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-[#6B665D]">当前权限状态</span>
            <span
              className={`text-xs font-semibold ${
                info.tone === "ok"
                  ? "text-[#1E6B3A]"
                  : info.tone === "err"
                    ? "text-[#9E261E]"
                    : "text-[#8C5B00]"
              }`}
            >
              {info.label}
            </span>
          </div>

          <button
            type="button"
            onClick={() => void handleTriggerPrompt()}
            disabled={isRequesting}
            className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 bg-[#C2352B] px-5 py-2.5 text-sm font-semibold text-white cursor-pointer hover:bg-[#9E261E] disabled:opacity-60"
          >
            {isRequesting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>正在请求浏览器授权…</span>
              </>
            ) : (
              <>
                <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                <span>立即弹起授权弹窗并测试</span>
              </>
            )}
          </button>

          {feedback && (
            <div
              role="alert"
              className={`mt-4 flex items-start gap-2 border px-3.5 py-3 text-xs leading-relaxed ${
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
        </div>

        {(inIframe || status === "iframe_blocked") && currentUrl && (
          <div className="mt-4 border border-[#E4E0D8] bg-white px-4 py-3.5 text-xs leading-relaxed text-[#5F5B53]">
            <p className="font-semibold text-[#181715]">在独立标签页中打开以弹出授权</p>
            <p className="mt-1">
              若当前处于嵌入预览窗口，浏览器会拦截剪贴板权限弹窗。点击下方链接在新标签页打开本应用后，再点「立即弹起授权弹窗」即可正常弹出。
            </p>
            <a
              href={currentUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-2.5 inline-flex items-center gap-1 font-semibold text-[#C2352B] underline underline-offset-4 hover:text-[#9E261E]"
            >
              <span>在新标签页打开本应用</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        )}

        <div className="mt-4 border border-[#E4E0D8] bg-white px-4 py-3.5 text-xs leading-relaxed text-[#5F5B53]">
          <p className="font-semibold text-[#181715]">若浏览器曾点过「禁止」，怎么恢复弹窗？</p>
          <ol className="mt-1.5 list-decimal space-y-1 pl-4">
            <li>点击浏览器地址栏左侧的锁形或网站设置图标。</li>
            <li>找到「剪贴板」选项，将其改为「询问」或「允许」。</li>
            <li>回到本窗口再次点击「立即弹起授权弹窗并测试」。</li>
          </ol>
        </div>

        <div className="mt-5 flex justify-end border-t border-[#E4E0D8] pt-4">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[38px] items-center justify-center border border-[#D8D3C9] bg-white px-5 py-1.5 text-xs font-medium text-[#181715] cursor-pointer hover:bg-[#F2EFE9]"
          >
            知道了
          </button>
        </div>
      </div>
    </div>
  );
}
