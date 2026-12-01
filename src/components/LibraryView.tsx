import {
  ArrowUpRight,
  BookOpen,
  Check,
  History,
  Loader2,
  Sparkles,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { synthesizeLibraryViewpoint } from '../api';
import { formatRecordDate, generateId } from '../storage';
import {
  LibrarySynthesizeResult,
  MatureViewpointDoc,
  ThoughtRecord,
  ViewpointSourceRef,
} from '../types';
import { ViewpointDocModal } from './ViewpointDocModal';
import { ViewpointDraftModal } from './ViewpointDraftModal';

interface LibraryViewProps {
  records: ThoughtRecord[];
  viewpointDocs: MatureViewpointDoc[];
  selectedTag: string | null;
  onSelectTag: (tag: string | null) => void;
  onOpenRecord: (record: ThoughtRecord) => void;
  onCreateViewpointDoc: (doc: MatureViewpointDoc) => void;
  onUpdateViewpointDoc: (doc: MatureViewpointDoc) => void;
  onDeleteViewpointDoc: (docId: string) => void;
  onNewInspiration: () => void;
  onNotify: (message: string) => void;
  onSelectionBarChange?: (visible: boolean) => void;
}

export function LibraryView({
  records,
  viewpointDocs,
  selectedTag,
  onSelectTag,
  onOpenRecord,
  onCreateViewpointDoc,
  onUpdateViewpointDoc,
  onDeleteViewpointDoc,
  onNewInspiration,
  onNotify,
  onSelectionBarChange,
}: LibraryViewProps) {
  const [selectedRecordIds, setSelectedRecordIds] = useState<string[]>([]);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [synthError, setSynthError] = useState<string | null>(null);

  // Pending V1 draft state (never saved until user explicitly clicks Approve)
  const [pendingV1Draft, setPendingV1Draft] = useState<{
    result: LibrarySynthesizeResult;
    recordsUsed: ThoughtRecord[];
    refs: ViewpointSourceRef[];
  } | null>(null);
  const [isRegeneratingDraft, setIsRegeneratingDraft] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);

  // Active opened mature viewpoint document ID
  const [openDocId, setOpenDocId] = useState<string | null>(null);

  const openDoc = useMemo(
    () => (openDocId ? viewpointDocs.find((d) => d.id === openDocId) ?? null : null),
    [openDocId, viewpointDocs]
  );

  // Keep selectedRecordIds clean if any record is deleted
  useEffect(() => {
    const existing = new Set(records.map((r) => r.id));
    setSelectedRecordIds((prev) => {
      const next = prev.filter((id) => existing.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [records]);

  useEffect(() => {
    onSelectionBarChange?.(selectedRecordIds.length > 0 || Boolean(openDoc) || Boolean(pendingV1Draft));
    return () => onSelectionBarChange?.(false);
  }, [selectedRecordIds.length, openDoc, pendingV1Draft, onSelectionBarChange]);

  const tagStats = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of records) {
      for (const tag of r.tags) {
        map.set(tag, (map.get(tag) ?? 0) + 1);
      }
    }
    return Array.from(map.entries()).sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN')
    );
  }, [records]);

  const activeTag = selectedTag && tagStats.some(([t]) => t === selectedTag) ? selectedTag : null;

  const filteredRecords = useMemo(() => {
    if (!activeTag) return records;
    return records.filter((r) => r.tags.includes(activeTag));
  }, [records, activeTag]);

  const filteredDocs = useMemo(() => {
    if (!activeTag) return viewpointDocs;
    return viewpointDocs.filter((doc) => doc.versions[0]?.content.tags.includes(activeTag));
  }, [viewpointDocs, activeTag]);

  const recordMap = useMemo(() => {
    const map = new Map<string, ThoughtRecord>();
    for (const r of records) map.set(r.id, r);
    return map;
  }, [records]);

  const toggleSelectRecord = (id: string) => {
    setSelectedRecordIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
    if (synthError) setSynthError(null);
  };

  const allFilteredSelected =
    filteredRecords.length > 0 &&
    filteredRecords.every((r) => selectedRecordIds.includes(r.id));

  const handleToggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      const filteredSet = new Set(filteredRecords.map((r) => r.id));
      setSelectedRecordIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      const nextSet = new Set(selectedRecordIds);
      for (const r of filteredRecords) nextSet.add(r.id);
      setSelectedRecordIds(Array.from(nextSet));
    }
    if (synthError) setSynthError(null);
  };

  const handleStartSynthesizeV1 = async () => {
    if (selectedRecordIds.length === 0 || isSynthesizing) return;

    const chosenRecords = selectedRecordIds
      .map((id) => recordMap.get(id))
      .filter((r): r is ThoughtRecord => Boolean(r));
    if (chosenRecords.length === 0) return;

    setIsSynthesizing(true);
    setSynthError(null);

    try {
      const result = await synthesizeLibraryViewpoint({
        mode: 'create',
        records: chosenRecords,
      });

      setPendingV1Draft({
        result,
        recordsUsed: chosenRecords,
        refs: chosenRecords.map((r) => ({ recordId: r.id, title: r.title })),
      });
      setDraftError(null);
    } catch (err) {
      setSynthError(err instanceof Error ? err.message : '串联逻辑失败，请稍后重试。');
    } finally {
      setIsSynthesizing(false);
    }
  };

  const handleRegenerateV1Draft = async (tweakInstruction: string) => {
    if (!pendingV1Draft || isRegeneratingDraft) return;
    setIsRegeneratingDraft(true);
    setDraftError(null);

    try {
      const result = await synthesizeLibraryViewpoint({
        mode: 'create',
        records: pendingV1Draft.recordsUsed,
        tweakInstruction: tweakInstruction || undefined,
      });
      setPendingV1Draft((prev) => (prev ? { ...prev, result } : null));
    } catch (err) {
      setDraftError(err instanceof Error ? err.message : '重新生成失败，请重试。');
    } finally {
      setIsRegeneratingDraft(false);
    }
  };

  const handleApproveV1 = () => {
    if (!pendingV1Draft) return;
    const now = Date.now();
    const newDoc: MatureViewpointDoc = {
      id: generateId(),
      currentVersion: 1,
      versions: [
        {
          version: 1,
          savedAt: now,
          content: {
            title: pendingV1Draft.result.title,
            tags: pendingV1Draft.result.tags,
            coreProposition: pendingV1Draft.result.coreProposition,
            reasoningChain: pendingV1Draft.result.reasoningChain,
            gapsAndEvolution: pendingV1Draft.result.gapsAndEvolution,
          },
          addedRecords: pendingV1Draft.refs,
          changeSummary:
            pendingV1Draft.result.changeSummary ||
            `由 ${pendingV1Draft.refs.length} 条记录初次串联成形`,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    onCreateViewpointDoc(newDoc);
    setPendingV1Draft(null);
    setSelectedRecordIds([]);
    setOpenDocId(newDoc.id);
    onNotify(`已认可并保存成熟观点文档「${newDoc.versions[0].content.title}」(V1)`);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-8 pt-5 sm:pt-10 pb-36 md:pb-24">
      <header className="pb-6 border-b border-[#E8E8E4]">
        <h1 className="font-editorial text-[24px] sm:text-[28px] font-semibold tracking-tight text-[#1C1C1A]">
          想法库
        </h1>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[13.5px] text-[#787872] tabular-nums">
          <span>{viewpointDocs.length} 份成熟观点文档</span>
          <span aria-hidden="true">·</span>
          <span>{records.length} 条历史记录</span>
          <span aria-hidden="true">·</span>
          <span>{tagStats.length} 个主题标签</span>
        </div>
      </header>

      {records.length === 0 && viewpointDocs.length === 0 ? (
        <div className="mt-16 text-center max-w-sm mx-auto py-10">
          <p className="font-editorial text-[19px] font-medium text-[#1C1C1A]">
            想法库尚为空白
          </p>
          <p className="mt-2.5 text-[14px] leading-relaxed text-[#787872]">
            当你积累了几条零散灵感或文章拆解记录后，可以在这里勾选它们，串联成一份可持续迭代的成熟观点文档。
          </p>
          <button
            type="button"
            onClick={onNewInspiration}
            className="mt-6 min-h-[44px] px-6 py-2.5 rounded-xl bg-[#1C1C1A] text-white text-[14px] font-medium hover:bg-[#32322E] transition-colors cursor-pointer"
          >
            开始新对话
          </button>
        </div>
      ) : (
        <>
          {/* Top Tag Filter Bar */}
          {tagStats.length > 0 && (
            <section className="mt-6" aria-label="按标签筛选">
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                <button
                  type="button"
                  onClick={() => onSelectTag(null)}
                  className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-[13.5px] transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                    activeTag === null
                      ? 'bg-[#1C1C1A] text-white font-medium'
                      : 'bg-white text-[#595954] border border-[#E6E6E2] hover:border-[#C2C2BA] hover:text-[#1C1C1A]'
                  }`}
                >
                  全部 {records.length}
                </button>

                {tagStats.map(([tag, count]) => {
                  const isSelected = activeTag === tag;
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => onSelectTag(isSelected ? null : tag)}
                      className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-[13.5px] transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                        isSelected
                          ? 'bg-[#1C1C1A] text-white font-medium'
                          : 'bg-white text-[#595954] border border-[#E6E6E2] hover:border-[#C2C2BA] hover:text-[#1C1C1A]'
                      }`}
                    >
                      #{tag}{' '}
                      <span className={isSelected ? 'text-white/70' : 'text-[#9A9A92]'}>
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Section 1: Mature Viewpoint Documents */}
          <section className="mt-7" aria-label="成熟观点文档">
            <div className="flex items-baseline justify-between gap-3 mb-3.5">
              <div className="flex items-baseline gap-2">
                <h2 className="text-[14.5px] font-semibold text-[#1C1C1A]">成熟观点文档</h2>
                <span className="text-[12.5px] text-[#8A8A82] tabular-nums">
                  {filteredDocs.length} 份已认可版本
                </span>
              </div>
            </div>

            {filteredDocs.length === 0 ? (
              <div className="rounded-2xl bg-[#EFEFEC]/70 border border-dashed border-[#D8D8D1] p-5 sm:p-6">
                <div className="flex items-start gap-3">
                  <BookOpen className="w-5 h-5 text-[#787872] shrink-0 mt-0.5" strokeWidth={1.7} />
                  <div>
                    <p className="text-[14.5px] font-medium text-[#1C1C1A]">
                      {activeTag
                        ? `「#${activeTag}」下还没有成熟观点文档`
                        : '还没有正式沉淀的成熟观点文档'}
                    </p>
                    <p className="mt-1 text-[13.5px] leading-relaxed text-[#6E6E68]">
                      在下方勾选 2 条及以上零散记录，点击「串联完整逻辑」生成待审核草稿；只有你亲自点击「认可」后，才会存为 V1 正式文档，并支持后续不断追加迭代。
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {filteredDocs.map((doc) => {
                  const latest = doc.versions[0];
                  const linkedCount = new Set(
                    doc.versions.flatMap((v) => v.addedRecords.map((r) => r.recordId || r.title))
                  ).size;

                  return (
                    <article
                      key={doc.id}
                      onClick={() => setOpenDocId(doc.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setOpenDocId(doc.id);
                        }
                      }}
                      className="group rounded-2xl bg-white border border-[#E4E4DF] hover:border-[#1C1C1A] p-5 transition-colors cursor-pointer flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 text-[12px] text-[#787872] tabular-nums">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono font-semibold text-[#1C1C1A]">
                              V{doc.currentVersion}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{formatRecordDate(doc.updatedAt)}</span>
                          </div>
                          <span className="inline-flex items-center gap-1 text-[#5E6B63] shrink-0 whitespace-nowrap">
                            <History className="w-3 h-3" />
                            <span>{doc.versions.length} 个版本</span>
                          </span>
                        </div>

                        <h3 className="mt-2 font-editorial text-[17.5px] font-semibold text-[#1C1C1A] leading-snug group-hover:text-black text-balance">
                          {latest.content.title}
                        </h3>

                        <p className="mt-2 text-[13.5px] leading-[1.7] text-[#595954] line-clamp-2">
                          {latest.content.coreProposition}
                        </p>
                      </div>

                      <div className="mt-4 pt-3 border-t border-[#F1F1ED] flex items-center justify-between gap-2 text-[12px]">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[#5E6B63] min-w-0">
                          {latest.content.tags.map((t) => (
                            <span key={t}>#{t}</span>
                          ))}
                          {linkedCount > 0 && (
                            <span className="text-[#9A9A92] tabular-nums">
                              · 关联 {linkedCount} 条记录
                            </span>
                          )}
                        </div>
                        <span className="inline-flex items-center gap-0.5 text-[#1C1C1A] font-medium shrink-0 whitespace-nowrap group-hover:translate-x-0.5 transition-transform">
                          <span>打开</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Section 2: Select Scattered Records & Synthesize */}
          {records.length > 0 && (
            <section className="mt-10 pt-8 border-t border-[#E8E8E4]" aria-label="勾选历史记录串联逻辑">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-[14.5px] font-semibold text-[#1C1C1A]">
                    勾选零散记录 · 串联完整逻辑
                  </h2>
                  <p className="mt-0.5 text-[12.5px] text-[#787872]">
                    点击卡片勾选多条记录，AI 将打破原本顺序，提炼核心命题、推导链条与逻辑缺口。
                  </p>
                </div>

                <div className="flex items-center gap-3 text-[13px] shrink-0">
                  <button
                    type="button"
                    onClick={handleToggleSelectAllFiltered}
                    className="text-[#595954] hover:text-[#1C1C1A] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {allFilteredSelected ? '取消全选当前' : '全选当前'}
                  </button>
                  {selectedRecordIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedRecordIds([])}
                      className="text-[#8A8A82] hover:text-[#1C1C1A] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      清空已选 ({selectedRecordIds.length})
                    </button>
                  )}
                </div>
              </div>

              {synthError && (
                <div
                  role="alert"
                  className="mb-4 rounded-xl bg-[#FDF4F3] border border-[#ECCACA] px-4 py-3 text-[13px] text-[#8F2D24]"
                >
                  {synthError}
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 sm:gap-4">
                {filteredRecords.map((record) => {
                  const isChecked = selectedRecordIds.includes(record.id);

                  return (
                    <article
                      key={record.id}
                      onClick={() => toggleSelectRecord(record.id)}
                      role="checkbox"
                      aria-checked={isChecked}
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          toggleSelectRecord(record.id);
                        }
                      }}
                      className={`rounded-2xl border p-4 sm:p-5 transition-all cursor-pointer flex items-start gap-3.5 ${
                        isChecked
                          ? 'bg-white border-[#1C1C1A] shadow-[0_2px_12px_rgba(28,28,26,0.06)]'
                          : 'bg-white border-[#E6E6E2] hover:border-[#C5C5BD]'
                      }`}
                    >
                      {/* Tactile Checkbox */}
                      <span
                        className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                          isChecked
                            ? 'bg-[#1C1C1A] border-[#1C1C1A] text-white'
                            : 'bg-[#FBFBF9] border-[#CFCFC7]'
                        }`}
                      >
                        {isChecked && <Check className="w-3.5 h-3.5" strokeWidth={2.5} />}
                      </span>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-editorial text-[16px] font-semibold text-[#1C1C1A] leading-snug">
                            {record.title}
                          </h3>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenRecord(record);
                            }}
                            className="shrink-0 text-[12px] text-[#8A8A82] hover:text-[#1C1C1A] px-1.5 py-0.5 rounded-md hover:bg-[#F2F2EE] transition-colors cursor-pointer whitespace-nowrap"
                          >
                            详情
                          </button>
                        </div>

                        <p className="mt-1.5 text-[13.5px] leading-[1.68] text-[#595954] line-clamp-2">
                          {record.summary}
                        </p>

                        <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[#8A8A82] tabular-nums">
                          <span>{formatRecordDate(record.createdAt)}</span>
                          {record.tags.length > 0 && <span aria-hidden="true">·</span>}
                          {record.tags.map((tag) => (
                            <span key={tag} className="text-[#5E6B63]">
                              #{tag}
                            </span>
                          ))}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}

      {/* Floating Bottom Selection Action Bar */}
      {selectedRecordIds.length > 0 && (
        <div className="fixed bottom-[64px] md:bottom-6 left-0 md:left-60 right-0 z-30 px-4 pointer-events-none">
          <div className="max-w-3xl mx-auto pointer-events-auto rounded-2xl bg-[#1C1C1A] text-[#FBFBF9] shadow-[0_12px_32px_rgba(28,28,26,0.22)] px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0 text-[13.5px] tabular-nums">
              <span className="font-medium truncate">
                已勾选 {selectedRecordIds.length} 条记录
              </span>
              <button
                type="button"
                onClick={() => setSelectedRecordIds([])}
                disabled={isSynthesizing}
                className="text-[12.5px] text-white/65 hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                清空
              </button>
            </div>

            <button
              type="button"
              onClick={handleStartSynthesizeV1}
              disabled={isSynthesizing}
              className="shrink-0 min-h-[40px] px-4 py-2 rounded-xl bg-[#FBFBF9] text-[#1C1C1A] text-[13.5px] font-medium inline-flex items-center gap-1.5 hover:bg-[#EFEFEC] disabled:opacity-60 active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
            >
              {isSynthesizing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>正在串联逻辑…</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>串联完整逻辑</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Pending V1 Draft Review Modal */}
      {pendingV1Draft && (
        <ViewpointDraftModal
          draft={pendingV1Draft.result}
          targetVersion={1}
          isEvolving={false}
          addedRecords={pendingV1Draft.refs}
          isRegenerating={isRegeneratingDraft}
          error={draftError}
          onRegenerate={handleRegenerateV1Draft}
          onApprove={handleApproveV1}
          onDiscard={() => {
            setPendingV1Draft(null);
            setDraftError(null);
          }}
        />
      )}

      {/* Opened Mature Viewpoint Document Modal */}
      {openDoc && (
        <ViewpointDocModal
          doc={openDoc}
          allRecords={records}
          onClose={() => setOpenDocId(null)}
          onUpdateDoc={onUpdateViewpointDoc}
          onDeleteDoc={(docId) => {
            onDeleteViewpointDoc(docId);
            setOpenDocId(null);
          }}
          onOpenRecord={onOpenRecord}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
