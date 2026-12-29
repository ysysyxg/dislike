import { ExternalLink, HeartHandshake, PhoneCall, ShieldAlert } from "lucide-react";
import { CRISIS_HOTLINES } from "../data/evidenceMethods.ts";
import type { ComfortResponse } from "../types.ts";

interface ComfortResultViewProps {
  comfort: ComfortResponse;
}

export function ComfortResultView({ comfort }: ComfortResultViewProps) {
  return (
    <div className="mt-8 space-y-6">
      {comfort.isCrisis && (
        <div
          role="alert"
          className="border border-[#C2352B]/40 bg-[#FDF3F2] p-5 sm:p-6"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert
              className="mt-0.5 h-5 w-5 shrink-0 text-[#C2352B]"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <h3 className="font-display text-lg font-bold text-[#9E261E]">
                {comfort.crisisType === "harm_others"
                  ? "先停下来喘口气，安全永远排第一位"
                  : "此刻先别一个人扛着，随时有专业的人愿意听你说"}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#4F2D2B]">
                {comfort.opening}
              </p>
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {CRISIS_HOTLINES.map((line) => (
                  <div
                    key={line.number}
                    className="border border-[#E5B8B4] bg-white px-4 py-3"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-semibold text-[#181715]">
                        {line.name}
                      </span>
                      <span className="font-display text-lg font-black text-[#C2352B] tabular-nums">
                        {line.number}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#6B665D]">
                      {line.desc}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {!comfort.isCrisis && (
        <div className="border border-[#E4E0D8] bg-white p-6 sm:p-7">
          <div className="flex items-start gap-3">
            <HeartHandshake
              className="mt-1 h-5 w-5 shrink-0 text-[#C2352B]"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="text-xs font-medium text-[#736E64]">
                赛博广坤叔先陪你唠两句
              </p>
              <p className="mt-2 text-[15px] leading-relaxed font-medium text-[#181715]">
                {comfort.opening}
              </p>
              {comfort.reframe && (
                <p className="mt-3 border-t border-[#EFECE6] pt-3 text-sm leading-relaxed text-[#5F5B53]">
                  换个角度看：{comfort.reframe}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {comfort.methods.length > 0 && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {comfort.methods.map((method, idx) => (
            <article
              key={method.id}
              className="flex h-full flex-col justify-between border border-[#E4E0D8] bg-white p-6"
            >
              <div>
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-[#6B665D]">
                  <span className="font-medium text-[#181715]">
                    方法 {idx + 1} · {method.institution}
                  </span>
                  <a
                    href={method.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[#736E64] underline underline-offset-4 hover:text-[#C2352B] whitespace-nowrap"
                  >
                    <span>查看出处</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </div>
                <h3 className="mt-2.5 font-display text-lg font-bold text-[#181715]">
                  {method.title}
                </h3>
                <p className="mt-1 text-xs text-[#736E64]">
                  来源：{method.sourceTitle}
                </p>
                <ol className="mt-4 space-y-2 text-sm leading-relaxed text-[#3E3B35]">
                  {method.steps.map((step, sIdx) => (
                    <li key={sIdx} className="flex gap-2.5">
                      <span className="font-medium text-[#C2352B] tabular-nums shrink-0">
                        {sIdx + 1}.
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </div>

              {method.tip && (
                <div className="mt-5 border-t border-[#EFECE6] pt-3.5 text-xs leading-relaxed text-[#5F5B53]">
                  <span className="font-semibold text-[#181715]">
                    广坤叔实在建议：
                  </span>
                  {method.tip}
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border border-[#E4E0D8] bg-[#F2EFE9] px-5 py-3.5 text-xs leading-relaxed text-[#5F5B53]">
        <div className="flex items-start gap-2">
          <PhoneCall
            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#C2352B]"
            aria-hidden="true"
          />
          <span>
            方法均取自 WHO / NHS / APA / 国家卫健委等权威公开指南，不由模型编造出处；仅作情绪陪伴与科普参考，不能替代专业医疗诊断。如有需要可免费拨打国家卫健委心理援助热线{" "}
            <strong className="text-[#181715] tabular-nums">12356</strong>。
          </span>
        </div>
      </div>
    </div>
  );
}
