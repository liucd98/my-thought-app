import { ArrowRight, FileText, Search, X } from 'lucide-react';
import { motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { DraftSession, ThoughtRecord } from '../types';
import { RecordCard } from './RecordCard';

interface RecordsViewProps {
  records: ThoughtRecord[];
  highlightedId: string | null;
  draft: DraftSession | null;
  onOpenRecord: (record: ThoughtRecord) => void;
  onSelectTag: (tag: string) => void;
  onNewInspiration: () => void;
  onDeconstructArticle: () => void;
  onResumeDraft: () => void;
}

export function RecordsView({
  records,
  highlightedId,
  draft,
  onOpenRecord,
  onSelectTag,
  onNewInspiration,
  onDeconstructArticle,
  onResumeDraft,
}: RecordsViewProps) {
  const [query, setQuery] = useState('');

  const filteredRecords = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return records;
    return records.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.summary.toLowerCase().includes(q) ||
        r.tags.some((t) => t.toLowerCase().includes(q)) ||
        r.messages.some((m) => m.text.toLowerCase().includes(q)) ||
        (r.points?.some(
          (p) =>
            p.claim.toLowerCase().includes(q) ||
            p.context.toLowerCase().includes(q) ||
            (p.theme?.toLowerCase().includes(q) ?? false)
        ) ??
          false) ||
        (r.articleMeta?.structuredContent.toLowerCase().includes(q) ?? false)
    );
  }, [records, query]);

  const hasDraft = Boolean(draft && (draft.messages.length > 0 || draft.inputDraft.trim().length > 0));

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-8 pt-5 sm:pt-10 pb-36 md:pb-16">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#E8E8E4]">
        <div>
          <h1 className="font-editorial text-[24px] sm:text-[28px] font-semibold tracking-tight text-[#1C1C1A] text-balance">
            记录列表
          </h1>
          <p className="mt-1 text-[13.5px] text-[#787872] tabular-nums">
            共 {records.length} 条归档灵感，按时间倒序排列
          </p>
        </div>

        <div className="flex items-center gap-2.5 w-full sm:w-auto">
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-[#9A9A92] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="检索标题、观点、标签或片段..."
              aria-label="检索历史灵感记录"
              className="w-full h-[42px] pl-10 pr-9 rounded-xl bg-white border border-[#E6E6E2] text-[14px] text-[#1C1C1A] placeholder:text-[#A3A39B] focus:outline-none focus:border-[#1C1C1A] transition-colors"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="清除搜索"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-[#8A8A82] hover:text-[#1C1C1A] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </header>

      {hasDraft && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="mt-5 bg-[#EFEFEC] border border-[#E3E3DE] rounded-2xl px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3"
        >
          <div className="min-w-0">
            <p className="text-[13.5px] font-medium text-[#1C1C1A] truncate">
              有未归档的灵感草稿
            </p>
            <p className="text-[12.5px] text-[#6E6E68] truncate mt-0.5">
              {draft?.messages[draft.messages.length - 1]?.text || draft?.inputDraft}
            </p>
          </div>
          <button
            type="button"
            onClick={onResumeDraft}
            className="shrink-0 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#1C1C1A] text-white text-[13px] font-medium flex items-center gap-1.5 hover:bg-[#32322E] active:scale-[0.97] transition-all cursor-pointer whitespace-nowrap"
          >
            <span>继续对话</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </motion.div>
      )}

      {records.length === 0 ? (
        <div className="mt-16 text-center max-w-sm mx-auto py-10">
          <p className="font-editorial text-[19px] font-medium text-[#1C1C1A]">
            还没有归档的灵感
          </p>
          <p className="mt-2.5 text-[14px] leading-relaxed text-[#787872]">
            记下一个零散的念头，和 AI 做几轮简短犀利的对话，或拆解一篇启发你的长文章收进这里。
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={onNewInspiration}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#1C1C1A] text-white text-[14px] font-medium hover:bg-[#32322E] active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
            >
              写下第一条灵感
            </button>
            <button
              type="button"
              onClick={onDeconstructArticle}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-white border border-[#DCDCD6] text-[#1C1C1A] text-[14px] font-medium hover:border-[#1C1C1A] active:scale-[0.98] transition-all inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <FileText className="w-4 h-4" />
              <span>拆解文章/观点</span>
            </button>
          </div>
        </div>
      ) : filteredRecords.length === 0 ? (
        <div className="mt-16 text-center py-10">
          <p className="text-[15px] text-[#595954]">没有找到与“{query}”相关的记录</p>
          <button
            type="button"
            onClick={() => setQuery('')}
            className="mt-3 text-[13.5px] text-[#1C1C1A] underline underline-offset-4 hover:opacity-75 cursor-pointer"
          >
            清空筛选条件
          </button>
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
          {filteredRecords.map((record, index) => (
            <RecordCard
              key={record.id}
              record={record}
              index={index}
              isHighlighted={highlightedId === record.id}
              onOpen={onOpenRecord}
              onTagClick={onSelectTag}
            />
          ))}
        </div>
      )}
    </div>
  );
}
