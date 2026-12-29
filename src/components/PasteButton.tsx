import { Check, ClipboardPaste } from "lucide-react";
import { useState } from "react";
import {
  getClipboardFailureMessage,
  readFromClipboard,
} from "../utils/clipboard.ts";

interface PasteButtonProps {
  onPaste: (text: string) => void;
  onFallback: (message: string) => void;
  onPermissionIssue?: () => void;
  size?: "sm" | "md";
  label?: string;
}

export function PasteButton({
  onPaste,
  onFallback,
  size = "sm",
  label = "一键粘贴",
}: PasteButtonProps) {
  const [status, setStatus] = useState<"idle" | "pasted" | "retry">("idle");

  const handleClick = async () => {
    // Call readFromClipboard synchronously inside click handler to preserve
    // transient user activation so the browser displays its permission popup.
    const res = await readFromClipboard();
    if (!res.ok) {
      onFallback(getClipboardFailureMessage(res.reason));
      if (res.reason === "dismissed" || res.reason === "denied" || res.reason === "iframe_blocked") {
        setStatus("retry");
        window.setTimeout(() => setStatus("idle"), 2600);
      }
      return;
    }

    onPaste(res.text);
    setStatus("pasted");
    window.setTimeout(() => setStatus("idle"), 1600);
  };

  const sizeClasses =
    size === "md"
      ? "min-h-[44px] px-4 py-2 text-xs"
      : "min-h-[30px] px-2.5 py-1 text-xs";

  return (
    <button
      type="button"
      onClick={() => void handleClick()}
      className={`inline-flex items-center justify-center gap-1 border bg-white font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer hover:bg-[#F2EFE9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C2352B] ${
        status === "retry"
          ? "border-[#C2352B] text-[#9E261E]"
          : "border-[#D8D3C9] text-[#181715]"
      } ${sizeClasses}`}
    >
      {status === "pasted" ? (
        <>
          <Check className="h-3.5 w-3.5 text-[#1E6B3A]" aria-hidden="true" />
          <span className="text-[#1E6B3A]">已粘贴</span>
        </>
      ) : (
        <>
          <ClipboardPaste className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{status === "retry" ? "重试授权" : label}</span>
        </>
      )}
    </button>
  );
}
