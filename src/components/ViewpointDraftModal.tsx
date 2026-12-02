import { Check, Loader2, RefreshCw, X } from 'lucide-react';
import { useState } from 'react';
import { LibrarySynthesizeResult, ViewpointSourceRef } from '../types';
import { ViewpointFrameworkBody } from './ViewpointFrameworkBody';

interface ViewpointDraftModalProps {
  draft: LibrarySynthesizeResult;
  targetVersion: number;
  isEvolving: boolean;
  addedRecords: ViewpointSourceRef[];
  addedNote?: string;
  isRegenerating: boolean;
  error: string | null;
  onRegenerate: (tweakInstruction: string) => void;
  onApprove: () => void;
  onDiscard: () => void;
}

export function ViewpointDraftModal({
  draft,
  targetVersion,
  isEvolving,
  addedRecords,
  addedNote,
  isRegenerating,
  error,
  onRegenerate,
  onApprove,
  onDiscard,
}: ViewpointDraftModalProps) {
  const [tweakText, setTweakText] = useState('');

  const handleRegenerateClick = () => {
    if (isRegenerating) return;
    onRegenerate(tweakText.trim());
    setTweakText('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="待审核观点草稿"
      className="fixed inset-0 z-[60] editorial-canvas flex flex-col"
    >
      {/* Top Bar */}
      <header className="shrink-0 pt-safe bg-[#FCFBF8]/92 backdrop-blur-xl border-b border-[#181715]/[0.07]">
        <div className="h-[54px] px-3 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onDiscard}
              disabled={isRegenerating}
              className="min-h-[40px] px-2.5 -ml-1 rounded-xl text-[13.5px] text-[#666259] hover:text-[#181715] hover:bg-[#EFECE4] inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              <X className="w-4 h-4 shrink-0" />
              <span>放弃草稿</span>
            </button>
          </div>

          <div className="flex items-center gap-2 text-[12.5px] text-[#8C6223] whitespace-nowrap tabular-nums">
            <span>待审核草稿</span>
            <span aria-hidden="true" className="text-[#CFC9BD]">
              ·
            </span>
            <span>{isEvolving ? `拟升级为 V${targetVersion}` : `拟存为 V${targetVersion}`}</span>
          </div>
        </div>
      </header>

      {/* Main Scrollable Review Area */}
      <main className="flex-1 overflow-y-auto">
        <div className="max-w-3xl mx-auto px-4 sm:px-8 pt-6 pb-12">
          {/* Quiet Draft Notice */}
          <div className="mb-6 rounded-2xl bg-[#FAF6EE] border border-[#E7DCC4] px-4 py-3 text-[13px] leading-relaxed text-[#6E5222]">
            当前内容尚未写入正式版本库。你可以通读这份逻辑框架，不满意直接输入微调要求重新生成或放弃，只有点击下方「{isEvolving ? '认可并存为新版本' : '认可并存为正式版本'}」才会正式保存。
          </div>

          {/* Document Header */}
          <header className="pb-6 border-b border-[#E6E6E2]">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] text-[#5E6B63] mb-2">
              <span className="font-mono font-semibold text-[#1C1C1A] tabular-nums">
                V{targetVersion} 草稿
              </span>
              {draft.tags.length > 0 && (
                <>
                  <span aria-hidden="true" className="text-[#C8C8C0]">
                    ·
                  </span>
                  {draft.tags.map((tag) => (
                    <span key={tag}>#{tag}</span>
                  ))}
                </>
              )}
            </div>

            <h1 className="font-editorial text-[22px] sm:text-[26px] font-semibold text-[#1C1C1A] leading-snug text-balance">
              {draft.title}
            </h1>

            {draft.changeSummary && (
              <p className="mt-2.5 text-[13.5px] leading-relaxed text-[#5E6B63]">
                {isEvolving ? `本次演进：${draft.changeSummary}` : draft.changeSummary}
              </p>
            )}

            {(addedRecords.length > 0 || addedNote) && (
              <div className="mt-3 text-[12.5px] text-[#787872] leading-relaxed">
                {addedRecords.length > 0 && (
                  <span>
                    {isEvolving ? '本次追加观点' : '串联来源观点'}（{addedRecords.length} 条）：
                    {addedRecords.map((r) => `「${r.title}」`).join('、')}
                  </span>
                )}
                {addedNote && (
                  <p className="mt-1 text-[#595954]">
                    手动追加思考：{addedNote}
                  </p>
                )}
              </div>
            )}
          </header>

          {/* Framework Content */}
          <div className={`mt-7 transition-opacity ${isRegenerating ? 'opacity-45 pointer-events-none' : ''}`}>
            <ViewpointFrameworkBody content={draft} />
          </div>

          {/* Optional Tweak Input */}
          <section className="mt-8 pt-6 border-t border-[#E6E6E2]">
            <label
              htmlFor="draft-tweak-input"
              className="block text-[13px] font-medium text-[#595954] mb-2"
            >
              需要微调？（可选）
            </label>
            <textarea
              id="draft-tweak-input"
              value={tweakText}
              onChange={(e) => setTweakText(e.target.value)}
              disabled={isRegenerating}
              rows={2}
              placeholder="例如：把核心命题写得更尖锐一些 / 合并第 2 和第 3 步推演 / 保留我提到的某某反例……（留空则直接换个角度重新生成）"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E4E4DF] focus:border-[#1C1C1A] focus:outline-none text-[14px] leading-relaxed text-[#1C1C1A] placeholder:text-[#A3A39B] resize-y min-h-[64px]"
            />
          </section>

          {error && (
            <p role="alert" className="mt-3 text-[13px] text-[#8F2D24]">
              {error}
            </p>
          )}
        </div>
      </main>

      {/* Sticky Bottom Approval Bar */}
      <footer className="shrink-0 bg-[#FBFBF9]/95 backdrop-blur-md border-t border-[#E6E6E2] pb-safe">
        <div className="max-w-3xl mx-auto px-4 sm:px-8 py-3 flex flex-wrap items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={handleRegenerateClick}
            disabled={isRegenerating}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-white border border-[#D8D8D2] text-[#1C1C1A] text-[13.5px] font-medium inline-flex items-center justify-center gap-1.5 hover:border-[#1C1C1A] disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap"
          >
            {isRegenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>重新串联中…</span>
              </>
            ) : (
              <>
                <RefreshCw className="w-3.5 h-3.5" />
                <span>重新生成 / 微调</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onApprove}
            disabled={isRegenerating}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-[#1C1C1A] text-[#FBFBF9] text-[14px] font-medium inline-flex items-center justify-center gap-1.5 hover:bg-[#32322E] disabled:opacity-45 active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
          >
            <Check className="w-4 h-4 shrink-0" strokeWidth={2.2} />
            <span>
              {isEvolving
                ? `认可并存为新版本 (V${targetVersion})`
                : `认可并存为正式版本 (V${targetVersion})`}
            </span>
          </button>
        </div>
      </footer>
    </div>
  );
}
