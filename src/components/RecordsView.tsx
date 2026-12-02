import { ArrowRight, FileText, Search, X } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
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

type RecordFilterKind = 'all' | 'dialogue' | 'article';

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
  const [filterKind, setFilterKind] = useState<RecordFilterKind>('all');
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Desktop quick search shortcut: Cmd/Ctrl + K or "/"
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInputFocused =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === '/' && !isInputFocused) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape' && document.activeElement === searchInputRef.current) {
        if (query) setQuery('');
        searchInputRef.current?.blur();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [query]);

  const counts = useMemo(() => {
    let article = 0;
    let dialogue = 0;
    for (const r of records) {
      if (r.kind === 'article') article += 1;
      else dialogue += 1;
    }
    return { all: records.length, dialogue, article };
  }, [records]);

  const filteredRecords = useMemo(() => {
    const q = query.trim().toLowerCase();
    return records.filter((r) => {
      if (filterKind === 'article' && r.kind !== 'article') return false;
      if (filterKind === 'dialogue' && r.kind === 'article') return false;
      if (!q) return true;
      return (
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
    });
  }, [records, query, filterKind]);

  const hasDraft = Boolean(
    draft && (draft.messages.length > 0 || draft.inputDraft.trim().length > 0)
  );

  const filterTabs: Array<{ id: RecordFilterKind; label: string; count: number }> = [
    { id: 'all', label: '全部', count: counts.all },
    { id: 'dialogue', label: '灵感对话', count: counts.dialogue },
    { id: 'article', label: '文章拆解', count: counts.article },
  ];

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-8 pt-6 sm:pt-11 pb-40 md:pb-20">
      {/* Editorial Masthead */}
      <header className="pb-6 border-b border-[#181715]/[0.08]">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="font-editorial text-[26px] sm:text-[32px] font-semibold tracking-[-0.02em] text-[#181715] text-balance leading-tight">
              记录列表
            </h1>
            <p className="mt-1.5 text-[13.5px] text-[#7A766E] tabular-nums">
              共 {records.length} 条思维归档，按时间倒序沉淀
            </p>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-[#969188] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="检索标题、观点或标签…"
              aria-label="检索历史灵感记录"
              className="w-full h-[42px] pl-10 pr-14 rounded-xl bg-[#FCFBF8] border border-[#181715]/[0.09] text-[14px] text-[#181715] placeholder:text-[#A09B92] shadow-[0_1px_2px_rgba(24,23,21,0.025)] focus:outline-none focus:border-[#181715]/45 focus:bg-white transition-all"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="清除搜索"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-[#848078] hover:text-[#181715] hover:bg-[#EFECE4] transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : (
              <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-md bg-[#F0EDE5] text-[#848078] font-mono text-[11px] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none select-none">
                ⌘K
              </kbd>
            )}
          </div>
        </div>

        {/* Interactive Source Filter Segmented Control */}
        {records.length > 0 && (
          <div className="mt-5 flex items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#EAE6DC]/80 border border-[#181715]/[0.05]">
              {filterTabs.map((tab) => {
                const isActive = filterKind === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterKind(tab.id)}
                    className={`relative min-h-[34px] px-3.5 py-1 rounded-lg text-[13px] transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                      isActive
                        ? 'text-[#181715] font-medium'
                        : 'text-[#6D6960] hover:text-[#181715]'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="records-kind-filter"
                        transition={{ type: 'spring', stiffness: 460, damping: 35 }}
                        className="absolute inset-0 rounded-lg bg-[#FCFBF8] shadow-[0_1px_3px_rgba(24,23,21,0.08)] ring-1 ring-[#181715]/[0.04]"
                      />
                    )}
                    <span className="relative z-10">
                      {tab.label}{' '}
                      <span className={isActive ? 'text-[#848078]' : 'text-[#9E9990]'}>
                        {tab.count}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </header>

      {/* Draft Resume Banner */}
      {hasDraft && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="mt-5 bg-[#EDE9DF] border border-[#DFD9CC] rounded-2xl px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3"
        >
          <div className="min-w-0">
            <p className="text-[13.5px] font-medium text-[#181715] truncate">
              有未归档的灵感草稿
            </p>
            <p className="text-[12.5px] text-[#666259] truncate mt-0.5">
              {draft?.messages[draft.messages.length - 1]?.text || draft?.inputDraft}
            </p>
          </div>
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={onResumeDraft}
            className="btn-ink shrink-0 min-h-[38px] px-3.5 py-1.5 rounded-xl text-[13px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <span>继续对话</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </motion.button>
        </motion.div>
      )}

      {/* Feed Content */}
      {records.length === 0 ? (
        <div className="mt-14 surface-card rounded-3xl text-center max-w-lg mx-auto px-6 py-12">
          <p className="font-editorial text-[21px] font-semibold text-[#181715]">
            还没有归档的灵感
          </p>
          <p className="mt-2.5 text-[14px] leading-[1.75] text-[#6D6960]">
            记下一个零散的念头，和 AI 做几轮简短犀利的对话，或拆解一篇启发你的长文章收进这里。
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={onNewInspiration}
              className="btn-ink min-h-[44px] px-5 py-2.5 rounded-xl text-[14px] font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              写下第一条灵感
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={onDeconstructArticle}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-white border border-[#181715]/[0.12] text-[#181715] text-[14px] font-medium hover:border-[#181715]/35 transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <FileText className="w-4 h-4 text-[#3D5A4C]" />
              <span>拆解文章/观点</span>
            </motion.button>
          </div>
        </div>
      ) : filteredRecords.length === 0 ? (
        <div className="mt-14 text-center py-12">
          <p className="text-[15px] text-[#5C5850]">
            {query ? `没有找到与“${query}”相关的记录` : '该分类下暂时还没有记录'}
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setFilterKind('all');
            }}
            className="mt-3 text-[13.5px] text-[#181715] underline underline-offset-4 hover:opacity-75 cursor-pointer"
          >
            重置筛选条件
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
