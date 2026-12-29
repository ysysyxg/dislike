import { Mic, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

interface VoiceInputButtonProps {
  disabled?: boolean;
  onTranscript: (text: string) => void;
  onInterim?: (text: string) => void;
  onError: (message: string) => void;
  onFallbackFocus?: () => void;
  label?: string;
}

export function VoiceInputButton({
  disabled = false,
  onTranscript,
  onInterim,
  onError,
  onFallbackFocus,
  label = "语音输入",
}: VoiceInputButtonProps) {
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const finalBufferRef = useRef("");
  const lastInterimRef = useRef("");
  const committedRef = useRef(false);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore cleanup errors
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  const stopListening = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        setIsListening(false);
      }
    }
  };

  const startListening = () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      onFallbackFocus?.();
      onError(
        "当前浏览器暂不支持网页语音识别（如部分 App 内置浏览器），已为你聚焦输入框，可直接点击手机输入法上的「麦克风」键语音转文字。"
      );
      return;
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
    }

    finalBufferRef.current = "";
    lastInterimRef.current = "";
    committedRef.current = false;

    const recognition = new Ctor();
    recognition.lang = "zh-CN";
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      setIsListening(true);
    };

    recognition.onresult = (event) => {
      let finalText = "";
      let interimText = "";
      for (let i = 0; i < event.results.length; i++) {
        const result = event.results[i];
        const piece = result?.[0]?.transcript || "";
        if (result?.isFinal) {
          finalText += piece;
        } else {
          interimText += piece;
        }
      }
      finalBufferRef.current = finalText;
      lastInterimRef.current = interimText;
      onInterim?.(`${finalText}${interimText}`.trim());
    };

    recognition.onerror = (event) => {
      const code = event?.error || "";
      if (code === "aborted") return;
      if (code === "no-speech") {
        onError("未检测到说话声音，请靠近麦克风后再试一次。");
      } else if (code === "not-allowed" || code === "service-not-allowed") {
        onFallbackFocus?.();
        onError(
          "未获得麦克风权限或被浏览器拦截，请允许权限后重试，或直接点手机输入法自带的「麦克风」键。"
        );
      } else if (code === "audio-capture") {
        onError("未检测到可用的麦克风设备，请检查设备权限设置。");
      } else if (code === "network") {
        onFallbackFocus?.();
        onError(
          "语音识别连接超时或网络受限，可重试或直接点手机输入法自带的「麦克风」键。"
        );
      } else {
        onError("语音识别暂不可用，请直接点手机输入法自带的「麦克风」键。");
      }
    };

    recognition.onend = () => {
      setIsListening(false);
      onInterim?.("");
      const combined = (finalBufferRef.current || lastInterimRef.current).trim();
      if (combined && !committedRef.current) {
        committedRef.current = true;
        onTranscript(combined);
      }
      recognitionRef.current = null;
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setIsListening(false);
      onFallbackFocus?.();
      onError(
        "未能启动语音识别，请重试或直接点击手机输入法自带的「麦克风」键转文字。"
      );
    }
  };

  const handleClick = () => {
    if (isListening) {
      stopListening();
    } else {
      startListening();
    }
  };

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={handleClick}
      aria-pressed={isListening}
      className={`inline-flex min-h-[30px] items-center justify-center gap-1 border px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C2352B] disabled:opacity-55 ${
        isListening
          ? "border-[#C2352B] bg-[#C2352B] text-white hover:bg-[#9E261E]"
          : "border-[#D8D3C9] bg-white text-[#181715] hover:bg-[#F2EFE9]"
      }`}
    >
      {isListening ? (
        <>
          <Square className="h-3 w-3 fill-current" aria-hidden="true" />
          <span>停止</span>
        </>
      ) : (
        <>
          <Mic className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{label}</span>
        </>
      )}
    </button>
  );
}
