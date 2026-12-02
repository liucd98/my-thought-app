import {
  ArrowUpRight,
  BookOpen,
  Check,
  History,
  Loader2,
  Sparkles,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { synthesizeLibraryViewpoint } from '../api';
import { extractLibraryViewpoints, formatRecordDate, generateId } from '../storage';
import {
  LibrarySynthesizeResult,
  LibraryViewpointItem,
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
  const [selectedViewpointIds, setSelectedViewpointIds] = useState<string[]>([]);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [synthError, setSynthError] = useState<string | null>(null);

  // Pending V1 draft state (never saved until user explicitly clicks Approve)
  const [pendingV1Draft, setPendingV1Draft] = useState<{
    result: LibrarySynthesizeResult;
    viewpointsUsed: LibraryViewpointItem[];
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

  // Flatten all records into individual selectable viewpoints
  const allViewpoints = useMemo(() => extractLibraryViewpoints(records), [records]);

  const viewpointMap = useMemo(() => {
    const map = new Map<string, LibraryViewpointItem>();
    for (const vp of allViewpoints) map.set(vp.id, vp);
    return map;
  }, [allViewpoints]);

  const recordMap = useMemo(() => {
    const map = new Map<string, ThoughtRecord>();
    for (const r of records) map.set(r.id, r);
    return map;
  }, [records]);

  // Keep selectedViewpointIds clean if any record/viewpoint is removed
  useEffect(() => {
    const existing = new Set(allViewpoints.map((vp) => vp.id));
    setSelectedViewpointIds((prev) => {
      const next = prev.filter((id) => existing.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [allViewpoints]);

  useEffect(() => {
    onSelectionBarChange?.(
      selectedViewpointIds.length > 0 || Boolean(openDoc) || Boolean(pendingV1Draft)
    );
    return () => onSelectionBarChange?.(false);
  }, [selectedViewpointIds.length, openDoc, pendingV1Draft, onSelectionBarChange]);

  const tagStats = useMemo(() => {
    const map = new Map<string, number>();
    for (const vp of allViewpoints) {
      for (const tag of vp.tags) {
        map.set(tag, (map.get(tag) ?? 0) + 1);
      }
    }
    return Array.from(map.entries()).sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN')
    );
  }, [allViewpoints]);

  const activeTag = selectedTag && tagStats.some(([t]) => t === selectedTag) ? selectedTag : null;

  const filteredViewpoints = useMemo(() => {
    if (!activeTag) return allViewpoints;
    return allViewpoints.filter((vp) => vp.tags.includes(activeTag));
  }, [allViewpoints, activeTag]);

  const filteredDocs = useMemo(() => {
    if (!activeTag) return viewpointDocs;
    return viewpointDocs.filter((doc) => doc.versions[0]?.content.tags.includes(activeTag));
  }, [viewpointDocs, activeTag]);

  const toggleSelectViewpoint = (id: string) => {
    setSelectedViewpointIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
    if (synthError) setSynthError(null);
  };

  const allFilteredSelected =
    filteredViewpoints.length > 0 &&
    filteredViewpoints.every((vp) => selectedViewpointIds.includes(vp.id));

  const handleToggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      const filteredSet = new Set(filteredViewpoints.map((vp) => vp.id));
      setSelectedViewpointIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      const nextSet = new Set(selectedViewpointIds);
      for (const vp of filteredViewpoints) nextSet.add(vp.id);
      setSelectedViewpointIds(Array.from(nextSet));
    }
    if (synthError) setSynthError(null);
  };

  const handleStartSynthesizeV1 = async () => {
    if (selectedViewpointIds.length === 0 || isSynthesizing) return;

    const chosenViewpoints = selectedViewpointIds
      .map((id) => viewpointMap.get(id))
      .filter((vp): vp is LibraryViewpointItem => Boolean(vp));
    if (chosenViewpoints.length === 0) return;

    setIsSynthesizing(true);
    setSynthError(null);

    try {
      const result = await synthesizeLibraryViewpoint({
        mode: 'create',
        viewpoints: chosenViewpoints,
      });

      setPendingV1Draft({
        result,
        viewpointsUsed: chosenViewpoints,
        refs: chosenViewpoints.map((vp) => ({
          recordId: vp.recordId,
          pointId: vp.id,
          title: vp.theme ? `${vp.theme}：${vp.claim}` : vp.claim,
        })),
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
        viewpoints: pendingV1Draft.viewpointsUsed,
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
            `由 ${pendingV1Draft.refs.length} 条观点初次串联成形`,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    onCreateViewpointDoc(newDoc);
    setPendingV1Draft(null);
    setSelectedViewpointIds([]);
    setOpenDocId(newDoc.id);
    onNotify(`已认可并保存成熟观点文档「${newDoc.versions[0].content.title}」(V1)`);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-8 pt-6 sm:pt-11 pb-44 md:pb-24">
      <header className="pb-6 border-b border-[#181715]/[0.08]">
        <h1 className="font-editorial text-[26px] sm:text-[32px] font-semibold tracking-[-0.02em] text-[#181715] leading-tight">
          想法库
        </h1>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[13.5px] text-[#7A766E] tabular-nums">
          <span>{viewpointDocs.length} 份成熟观点文档</span>
          <span aria-hidden="true" className="text-[#CBC6BC]">·</span>
          <span>{allViewpoints.length} 条独立观点</span>
          <span aria-hidden="true" className="text-[#CBC6BC]">·</span>
          <span>{tagStats.length} 个主题标签</span>
        </div>
      </header>

      {allViewpoints.length === 0 && viewpointDocs.length === 0 ? (
        <div className="mt-16 text-center max-w-sm mx-auto py-10">
          <p className="font-editorial text-[19px] font-medium text-[#1C1C1A]">
            想法库尚为空白
          </p>
          <p className="mt-2.5 text-[14px] leading-relaxed text-[#787872]">
            当你积累了几条灵感观点或文章拆解后，可以在这里按单条观点勾选串联，沉淀为可持续迭代的成熟观点文档。
          </p>
          <button
            type="button"
            onClick={onNewInspiration}
            className="mt-6 min-h-[44px] px-6 py-2.5 rounded-xl bg-[#1C1C1A] text-white text-[14px] font-medium hover:bg-[#32322E] active:scale-[0.98] transition-all cursor-pointer"
          >
            开始新对话
          </button>
        </div>
      ) : (
        <>
          {/* Top Tag Filter Bar with fluid shared-element active highlight */}
          {tagStats.length > 0 && (
            <section className="mt-6" aria-label="按标签筛选">
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                <button
                  type="button"
                  onClick={() => onSelectTag(null)}
                  className={`relative min-h-[38px] px-3.5 py-1.5 rounded-xl text-[13.5px] transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                    activeTag === null
                      ? 'text-[#FAF8F3] font-medium'
                      : 'bg-[#FCFBF8] text-[#5C5850] border border-[#181715]/[0.08] hover:border-[#181715]/25 hover:text-[#181715]'
                  }`}
                >
                  {activeTag === null && (
                    <motion.span
                      layoutId="library-tag-active"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-xl bg-[#181715] shadow-[0_3px_10px_-2px_rgba(24,23,21,0.28)]"
                    />
                  )}
                  <span className="relative z-10">全部 {allViewpoints.length}</span>
                </button>

                {tagStats.map(([tag, count]) => {
                  const isSelected = activeTag === tag;
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => onSelectTag(isSelected ? null : tag)}
                      className={`relative min-h-[38px] px-3.5 py-1.5 rounded-xl text-[13.5px] transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                        isSelected
                          ? 'text-[#FAF8F3] font-medium'
                          : 'bg-[#FCFBF8] text-[#5C5850] border border-[#181715]/[0.08] hover:border-[#181715]/25 hover:text-[#181715]'
                      }`}
                    >
                      {isSelected && (
                        <motion.span
                          layoutId="library-tag-active"
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-xl bg-[#181715] shadow-[0_3px_10px_-2px_rgba(24,23,21,0.28)]"
                        />
                      )}
                      <span className="relative z-10">
                        #{tag}{' '}
                        <span className={isSelected ? 'text-white/70' : 'text-[#969188]'}>
                          {count}
                        </span>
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
                      在下方自由勾选来自不同记录的单条观点，点击「串联完整逻辑」生成待审核草稿；亲自认可后即可存为 V1 正式文档，并支持后续追加演进。
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {filteredDocs.map((doc, idx) => {
                  const latest = doc.versions[0];
                  const linkedCount = new Set(
                    doc.versions.flatMap((v) =>
                      v.addedRecords.map((r) => r.pointId || r.recordId || r.title)
                    )
                  ).size;

                  return (
                    <motion.article
                      key={doc.id}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        duration: 0.22,
                        delay: Math.min(idx * 0.035, 0.18),
                        ease: [0.16, 1, 0.3, 1],
                      }}
                      whileTap={{ scale: 0.99 }}
                      onClick={() => setOpenDocId(doc.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setOpenDocId(doc.id);
                        }
                      }}
                      className="group surface-card-interactive rounded-2xl p-5 sm:p-6 cursor-pointer flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 text-[12px] text-[#848078] tabular-nums">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono font-semibold text-[#181715]">
                              V{doc.currentVersion}
                            </span>
                            <span aria-hidden="true" className="text-[#CBC6BC]">·</span>
                            <span className="truncate">{formatRecordDate(doc.updatedAt)}</span>
                          </div>
                          <span className="inline-flex items-center gap-1 text-[#3D5A4C] shrink-0 whitespace-nowrap">
                            <History className="w-3 h-3" />
                            <span>{doc.versions.length} 个版本</span>
                          </span>
                        </div>

                        <h3 className="mt-2.5 font-editorial text-[18px] font-semibold text-[#181715] leading-snug group-hover:text-black text-balance">
                          {latest.content.title}
                        </h3>

                        <p className="mt-2 text-[14px] leading-[1.75] text-[#4F4D47] line-clamp-2">
                          {latest.content.coreProposition}
                        </p>
                      </div>

                      <div className="mt-4 pt-3.5 border-t border-[#181715]/[0.055] flex items-center justify-between gap-2 text-[12px]">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[#3D5A4C] min-w-0">
                          {latest.content.tags.map((t) => (
                            <span key={t}>#{t}</span>
                          ))}
                          {linkedCount > 0 && (
                            <span className="text-[#969188] tabular-nums">
                              · 串联 {linkedCount} 条观点
                            </span>
                          )}
                        </div>
                        <span className="inline-flex items-center gap-0.5 text-[#181715] font-medium shrink-0 whitespace-nowrap group-hover:translate-x-0.5 transition-transform">
                          <span>打开</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    </motion.article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Section 2: Select Individual Viewpoints & Synthesize */}
          {allViewpoints.length > 0 && (
            <section className="mt-10 pt-8 border-t border-[#E8E8E4]" aria-label="按观点勾选串联逻辑">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-[14.5px] font-semibold text-[#1C1C1A]">
                    按独立观点勾选 · 串联完整逻辑
                  </h2>
                  <p className="mt-0.5 text-[12.5px] text-[#787872]">
                    已按每条独立观点自动拆分，可跨记录挑选任意观点，AI 将重组为核心命题与推导链条。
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
                  {selectedViewpointIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedViewpointIds([])}
                      className="text-[#8A8A82] hover:text-[#1C1C1A] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      清空已选 ({selectedViewpointIds.length})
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
                {filteredViewpoints.map((vp, idx) => {
                  const isChecked = selectedViewpointIds.includes(vp.id);
                  const parentRecord = recordMap.get(vp.recordId);

                  return (
                    <motion.article
                      key={vp.id}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        duration: 0.2,
                        delay: Math.min(idx * 0.025, 0.22),
                        ease: [0.16, 1, 0.3, 1],
                      }}
                      whileTap={{ scale: 0.99 }}
                      onClick={() => toggleSelectViewpoint(vp.id)}
                      role="checkbox"
                      aria-checked={isChecked}
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          toggleSelectViewpoint(vp.id);
                        }
                      }}
                      className={`rounded-2xl p-4 sm:p-5 cursor-pointer flex items-start gap-3.5 ${
                        isChecked
                          ? 'bg-[#FCFBF8] border border-[#181715] ring-1 ring-[#181715]/10 shadow-[0_10px_26px_-10px_rgba(24,23,21,0.16)]'
                          : 'surface-card-interactive'
                      }`}
                    >
                      {/* Tactile Checkbox */}
                      <motion.span
                        animate={{ scale: isChecked ? [1, 1.12, 1] : 1 }}
                        transition={{ duration: 0.18 }}
                        className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                          isChecked
                            ? 'bg-[#181715] border-[#181715] text-[#FAF8F3]'
                            : 'bg-white border-[#CFCAC0]'
                        }`}
                      >
                        {isChecked && <Check className="w-3.5 h-3.5" strokeWidth={2.5} />}
                      </motion.span>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            {vp.theme && (
                              <p className="text-[11.5px] font-medium text-[#3D5A4C] tracking-wide mb-0.5 truncate">
                                {vp.theme}
                              </p>
                            )}
                            <h3 className="font-editorial text-[16px] sm:text-[16.5px] font-semibold text-[#181715] leading-snug">
                              {vp.claim}
                            </h3>
                          </div>

                          {parentRecord && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenRecord(parentRecord);
                              }}
                              className="shrink-0 text-[12px] text-[#848078] hover:text-[#181715] px-2 py-1 -mr-1 rounded-lg hover:bg-[#EFECE4] transition-colors cursor-pointer whitespace-nowrap"
                            >
                              原记录
                            </button>
                          )}
                        </div>

                        {vp.context && (
                          <p className="mt-2 text-[13.5px] leading-[1.72] text-[#4F4D47] line-clamp-3">
                            {vp.context}
                          </p>
                        )}

                        <div className="mt-3 pt-2.5 border-t border-[#181715]/[0.055] flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[#848078] tabular-nums">
                          <span className="truncate max-w-[180px] sm:max-w-[240px] text-[#666259]">
                            出自《{vp.recordTitle}》
                          </span>
                          <span aria-hidden="true" className="text-[#CBC6BC]">·</span>
                          <span>{formatRecordDate(vp.createdAt)}</span>
                          {vp.tags.length > 0 && (
                            <span aria-hidden="true" className="text-[#CBC6BC]">·</span>
                          )}
                          {vp.tags.map((tag) => (
                            <span key={tag} className="text-[#3D5A4C]">
                              #{tag}
                            </span>
                          ))}
                        </div>
                      </div>
                    </motion.article>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}

      {/* Floating Bottom Selection Action Bar */}
      <AnimatePresence>
        {selectedViewpointIds.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="fixed bottom-[calc(64px+env(safe-area-inset-bottom,0px))] md:bottom-6 left-0 md:left-64 right-0 z-30 px-4 pointer-events-none"
          >
            <div className="max-w-3xl mx-auto pointer-events-auto rounded-2xl bg-[#181715] text-[#FAF8F3] shadow-[0_16px_38px_rgba(24,23,21,0.28)] border border-white/[0.08] px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0 text-[13.5px] tabular-nums">
                <span className="font-medium truncate">
                  已勾选 {selectedViewpointIds.length} 条观点
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedViewpointIds([])}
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
          </motion.div>
        )}
      </AnimatePresence>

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
