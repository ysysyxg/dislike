import { Loader2, ScanText } from "lucide-react";
import { useRef } from "react";

interface OcrButtonProps {
  loading?: boolean;
  disabled?: boolean;
  onSelectFile: (file: File) => void;
  label?: string;
}

export function OcrButton({
  loading = false,
  disabled = false,
  onSelectFile,
  label = "识图 OCR",
}: OcrButtonProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          // Reset value so picking the same image again still triggers onChange
          e.target.value = "";
          if (file) {
            onSelectFile(file);
          }
        }}
      />
      <button
        type="button"
        disabled={disabled || loading}
        onClick={() => inputRef.current?.click()}
        className="inline-flex min-h-[30px] items-center justify-center gap-1 border border-[#D8D3C9] bg-white px-2.5 py-1 text-xs font-medium text-[#181715] whitespace-nowrap shrink-0 transition-colors cursor-pointer hover:bg-[#F2EFE9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C2352B] disabled:opacity-55"
      >
        {loading ? (
          <>
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#C2352B]" aria-hidden="true" />
            <span>识图中…</span>
          </>
        ) : (
          <>
            <ScanText className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{label}</span>
          </>
        )}
      </button>
    </>
  );
}
