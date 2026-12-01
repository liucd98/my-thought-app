import { ViewpointDocumentContent } from '../types';

interface ViewpointFrameworkBodyProps {
  content: ViewpointDocumentContent;
}

export function ViewpointFrameworkBody({ content }: ViewpointFrameworkBodyProps) {
  return (
    <div className="space-y-8">
      {/* 1. 核心命题 */}
      <section aria-label="核心命题">
        <div className="flex items-baseline gap-2 mb-3">
          <span className="font-mono text-[12px] text-[#9A9A92] tabular-nums">01</span>
          <h2 className="text-[13px] font-medium tracking-wider text-[#5E6B63]">核心命题</h2>
        </div>
        <div className="rounded-2xl bg-[#F2F1EC] border border-[#E4E3DC] p-5 sm:p-6">
          <p className="font-editorial text-[16.5px] sm:text-[18px] leading-[1.75] text-[#1C1C1A] whitespace-pre-line">
            {content.coreProposition}
          </p>
        </div>
      </section>

      {/* 2. 完整推导链条 */}
      <section aria-label="完整推导链条">
        <div className="flex items-baseline justify-between gap-2 mb-4">
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-[12px] text-[#9A9A92] tabular-nums">02</span>
            <h2 className="text-[13px] font-medium tracking-wider text-[#5E6B63]">
              完整推导链条
            </h2>
          </div>
          <span className="text-[12px] text-[#9A9A92] whitespace-nowrap">
            前提 / 观察 → 推演 → 结论
          </span>
        </div>

        <ol className="relative space-y-4">
          {content.reasoningChain.map((step, idx) => {
            const isLast = idx === content.reasoningChain.length - 1;
            const stageAccent =
              step.stage === 'conclusion'
                ? 'text-[#284534]'
                : step.stage === 'premise'
                  ? 'text-[#6E6E68]'
                  : 'text-[#5E6B63]';

            return (
              <li key={`${step.title}-${idx}`} className="relative flex gap-3.5 sm:gap-4">
                {/* Vertical connector rail */}
                <div className="flex flex-col items-center shrink-0 pt-1">
                  <span
                    className={`w-6 h-6 rounded-full border text-[11px] font-mono tabular-nums flex items-center justify-center shrink-0 ${
                      step.stage === 'conclusion'
                        ? 'bg-[#1C1C1A] border-[#1C1C1A] text-[#FBFBF9]'
                        : 'bg-white border-[#D6D6CE] text-[#595954]'
                    }`}
                  >
                    {idx + 1}
                  </span>
                  {!isLast && <span className="w-px flex-1 bg-[#E2E2DC] my-1.5" aria-hidden="true" />}
                </div>

                <div className="flex-1 min-w-0 rounded-2xl bg-white border border-[#E6E6E2] p-4 sm:p-5">
                  <p className={`text-[12px] font-medium tracking-wide mb-1 ${stageAccent}`}>
                    {step.label}
                  </p>
                  <h3 className="text-[15.5px] sm:text-[16px] font-medium leading-[1.55] text-[#1C1C1A]">
                    {step.title}
                  </h3>
                  {step.detail && (
                    <p className="mt-2 text-[14px] leading-[1.8] text-[#52524D] whitespace-pre-line">
                      {step.detail}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {/* 3. 逻辑缺口与演进 */}
      {content.gapsAndEvolution.length > 0 && (
        <section aria-label="逻辑缺口与演进">
          <div className="flex items-baseline gap-2 mb-3">
            <span className="font-mono text-[12px] text-[#9A9A92] tabular-nums">03</span>
            <h2 className="text-[13px] font-medium tracking-wider text-[#5E6B63]">
              逻辑缺口与演进
            </h2>
          </div>

          <div className="rounded-2xl bg-[#FAF8F4] border border-[#E8E2D5] p-4 sm:p-5">
            <ul className="space-y-3">
              {content.gapsAndEvolution.map((gap, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2.5 text-[14px] leading-[1.75] text-[#3B3934]"
                >
                  <span className="font-mono text-[12px] text-[#8A7D65] tabular-nums pt-0.5 shrink-0 select-none">
                    {String(idx + 1).padStart(2, '0')}.
                  </span>
                  <span className="flex-1 min-w-0 whitespace-pre-line">{gap}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}
    </div>
  );
}
