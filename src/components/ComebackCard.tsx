import { Bookmark, Check, Copy, Trash2 } from "lucide-react";
import { useState } from "react";
import type { ComebackReply } from "../types.ts";
import { copyToClipboard } from "../utils/clipboard.ts";

interface ComebackCardProps {
  index?: number;
  reply: ComebackReply;
  metaLine?: string;
  promptQuote?: string;
  isSaved: boolean;
  onToggleSave: () => void;
  onDelete?: () => void;
}

export function ComebackCard({
  index,
  reply,
  metaLine,
  promptQuote,
  isSaved,
  onToggleSave,
  onDelete,
}: ComebackCardProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const ok = await copyToClipboard(reply.content);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <article className="flex h-full flex-col justify-between bg-white border border-[#E4E0D8] p-6 sm:p-7 transition-colors duration-200 hover:border-[#C8C2B5]">
      <div>
        <div className="flex items-baseline justify-between gap-4 border-b border-[#EFECE6] pb-3.5">
          <div className="flex items-baseline gap-2.5 min-w-0">
            {typeof index === "number" && (
              <span className="font-display text-sm font-bold text-[#C2352B] tabular-nums shrink-0">
                0{index + 1}.
              </span>
            )}
            <h3 className="font-display text-lg font-bold tracking-tight text-[#181715] truncate">
              {reply.title}
            </h3>
          </div>
          <span className="text-xs text-[#6B665D] whitespace-nowrap shrink-0">
            {reply.tag}
          </span>
        </div>

        {metaLine && <p className="mt-3 text-xs text-[#736E64]">{metaLine}</p>}

        {promptQuote && (
          <p className="mt-3 text-xs leading-relaxed text-[#6B665D]">
            原话：“{promptQuote}”
          </p>
        )}

        <blockquote className="mt-4 font-display text-[17px] leading-[1.85] font-semibold text-[#181715] sm:text-[18px]">
          “{reply.content}”
        </blockquote>

        <p className="mt-4 text-xs leading-relaxed text-[#6B665D]">
          动作提示：{reply.action}
        </p>
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#EFECE6] pt-4">
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex min-h-[38px] items-center gap-1.5 border border-[#D8D3C9] px-4 py-2 text-xs font-medium text-[#181715] whitespace-nowrap shrink-0 transition-colors cursor-pointer hover:bg-[#F7F6F2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C2352B]"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-[#1E6B3A]" aria-hidden="true" />
              <span className="text-[#1E6B3A]">已复制</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>一键复制</span>
            </>
          )}
        </button>

        <div className="flex items-center gap-2">
          {onDelete ? (
            <button
              type="button"
              onClick={onDelete}
              aria-label="删除收藏"
              className="inline-flex min-h-[38px] items-center gap-1 px-2.5 py-2 text-xs font-medium text-[#6B665D] whitespace-nowrap shrink-0 transition-colors cursor-pointer hover:text-[#C2352B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C2352B]"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>删除</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onToggleSave}
              className={`inline-flex min-h-[38px] items-center gap-1 px-2.5 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C2352B] ${
                isSaved ? "text-[#C2352B]" : "text-[#6B665D] hover:text-[#181715]"
              }`}
            >
              <Bookmark
                className={`h-3.5 w-3.5 ${isSaved ? "fill-current" : ""}`}
                aria-hidden="true"
              />
              <span>{isSaved ? "已收藏" : "收藏"}</span>
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
