import {
  ArrowLeft,
  Check,
  Clock,
  History,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { synthesizeLibraryViewpoint } from '../api';
import { extractLibraryViewpoints, formatRecordDate } from '../storage';
import {
  LibrarySynthesizeResult,
  LibraryViewpointItem,
  MatureViewpointDoc,
  ThoughtRecord,
  ViewpointSourceRef,
  ViewpointVersionSnapshot,
} from '../types';
import { ViewpointDraftModal } from './ViewpointDraftModal';
import { ViewpointFrameworkBody } from './ViewpointFrameworkBody';

interface ViewpointDocModalProps {
  doc: MatureViewpointDoc;
  allRecords: ThoughtRecord[];
  onClose: () => void;
  onUpdateDoc: (updated: MatureViewpointDoc) => void;
  onDeleteDoc: (docId: string) => void;
  onOpenRecord?: (record: ThoughtRecord) => void;
  onNotify: (msg: string) => void;
}

export function ViewpointDocModal({
  doc,
  allRecords,
  onClose,
  onUpdateDoc,
  onDeleteDoc,
  onOpenRecord,
  onNotify,
}: ViewpointDocModalProps) {
  const [viewingVersionNum, setViewingVersionNum] = useState<number>(doc.currentVersion);
  const [showHistory, setShowHistory] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Append new thoughts panel state
  const [showAppendPanel, setShowAppendPanel] = useState(false);
  const [appendTagFilter, setAppendTagFilter] = useState<string | null>(null);
  const [selectedNewViewpointIds, setSelectedNewViewpointIds] = useState<string[]>([]);
  const [manualNewThought, setManualNewThought] = useState('');
  const [isEvolvingLoading, setIsEvolvingLoading] = useState(false);
  const [evolveError, setEvolveError] = useState<string | null>(null);

  // Pending V(n+1) draft state (never written until user clicks Approve)
  const [pendingDraft, setPendingDraft] = useState<{
    result: LibrarySynthesizeResult;
    viewpointsUsed: LibraryViewpointItem[];
    addedRefs: ViewpointSourceRef[];
    addedNote: string;
  } | null>(null);
  const [isRegeneratingDraft, setIsRegeneratingDraft] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);

  const latestSnapshot = doc.versions[0];
  const activeSnapshot: ViewpointVersionSnapshot =
    doc.versions.find((v) => v.version === viewingVersionNum) ?? latestSnapshot;
  const isViewingLatest = activeSnapshot.version === doc.currentVersion;

  const allViewpoints = useMemo(() => extractLibraryViewpoints(allRecords), [allRecords]);

  const viewpointMap = useMemo(() => {
    const map = new Map<string, LibraryViewpointItem>();
    for (const vp of allViewpoints) map.set(vp.id, vp);
    return map;
  }, [allViewpoints]);

  const alreadyLinkedKeys = useMemo(() => {
    const pointIds = new Set<string>();
    const legacyRecordIds = new Set<string>();
    for (const v of doc.versions) {
      for (const ref of v.addedRecords) {
        if (ref.pointId) {
          pointIds.add(ref.pointId);
        } else if (ref.recordId) {
          legacyRecordIds.add(ref.recordId);
        }
      }
    }
    return { pointIds, legacyRecordIds };
  }, [doc.versions]);

  const recordMap = useMemo(() => {
    const map = new Map<string, ThoughtRecord>();
    for (const r of allRecords) map.set(r.id, r);
    return map;
  }, [allRecords]);

  const appendTagList = useMemo(() => {
    const counts = new Map<string, number>();
    for (const vp of allViewpoints) {
      for (const t of vp.tags) {
        counts.set(t, (counts.get(t) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([tag]) => tag);
  }, [allViewpoints]);

  // Sort unlinked viewpoints first so newly produced viewpoints are immediately easy to pick
  const sortedCandidateViewpoints = useMemo(() => {
    const filtered = appendTagFilter
      ? allViewpoints.filter((vp) => vp.tags.includes(appendTagFilter))
      : allViewpoints;
    return [...filtered].sort((a, b) => {
      const aLinked =
        alreadyLinkedKeys.pointIds.has(a.id) || alreadyLinkedKeys.legacyRecordIds.has(a.recordId)
          ? 1
          : 0;
      const bLinked =
        alreadyLinkedKeys.pointIds.has(b.id) || alreadyLinkedKeys.legacyRecordIds.has(b.recordId)
          ? 1
          : 0;
      if (aLinked !== bLinked) return aLinked - bLinked;
      return b.createdAt - a.createdAt;
    });
  }, [allViewpoints, appendTagFilter, alreadyLinkedKeys]);

  const toggleNewViewpoint = (id: string) => {
    setSelectedNewViewpointIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
    if (evolveError) setEvolveError(null);
  };

  const canTriggerEvolve =
    (selectedNewViewpointIds.length > 0 || manualNewThought.trim().length > 0) &&
    !isEvolvingLoading;

  const handleStartEvolve = async () => {
    if (!canTriggerEvolve) return;

    const chosenViewpoints = selectedNewViewpointIds
      .map((id) => viewpointMap.get(id))
      .filter((vp): vp is LibraryViewpointItem => Boolean(vp));
    const trimmedNote = manualNewThought.trim();

    setIsEvolvingLoading(true);
    setEvolveError(null);

    try {
      const result = await synthesizeLibraryViewpoint({
        mode: 'evolve',
        viewpoints: chosenViewpoints,
        currentDoc: {
          ...latestSnapshot.content,
          version: latestSnapshot.version,
        },
        addedNote: trimmedNote || undefined,
      });

      setPendingDraft({
        result,
        viewpointsUsed: chosenViewpoints,
        addedRefs: chosenViewpoints.map((vp) => ({
          recordId: vp.recordId,
          pointId: vp.id,
          title: vp.theme ? `${vp.theme}：${vp.claim}` : vp.claim,
        })),
        addedNote: trimmedNote,
      });
      setDraftError(null);
    } catch (err) {
      setEvolveError(err instanceof Error ? err.message : '重新串联失败，请稍后重试。');
    } finally {
      setIsEvolvingLoading(false);
    }
  };

  const handleRegenerateDraft = async (tweakInstruction: string) => {
    if (!pendingDraft || isRegeneratingDraft) return;
    setIsRegeneratingDraft(true);
    setDraftError(null);

    try {
      const result = await synthesizeLibraryViewpoint({
        mode: 'evolve',
        viewpoints: pendingDraft.viewpointsUsed,
        currentDoc: {
          ...latestSnapshot.content,
          version: latestSnapshot.version,
        },
        addedNote: pendingDraft.addedNote || undefined,
        tweakInstruction: tweakInstruction || undefined,
      });

      setPendingDraft((prev) => (prev ? { ...prev, result } : null));
    } catch (err) {
      setDraftError(err instanceof Error ? err.message : '重新生成失败，请重试。');
    } finally {
      setIsRegeneratingDraft(false);
    }
  };

  const handleApproveNewVersion = () => {
    if (!pendingDraft) return;
    const now = Date.now();
    const nextVersion = doc.currentVersion + 1;

    const newSnapshot: ViewpointVersionSnapshot = {
      version: nextVersion,
      savedAt: now,
      content: {
        title: pendingDraft.result.title,
        tags: pendingDraft.result.tags,
        coreProposition: pendingDraft.result.coreProposition,
        reasoningChain: pendingDraft.result.reasoningChain,
        gapsAndEvolution: pendingDraft.result.gapsAndEvolution,
      },
      addedRecords: pendingDraft.addedRefs,
      ...(pendingDraft.addedNote ? { addedNote: pendingDraft.addedNote } : {}),
      ...(pendingDraft.result.changeSummary
        ? { changeSummary: pendingDraft.result.changeSummary }
        : {}),
    };

    const updatedDoc: MatureViewpointDoc = {
      ...doc,
      currentVersion: nextVersion,
      versions: [newSnapshot, ...doc.versions],
      updatedAt: now,
    };

    onUpdateDoc(updatedDoc);
    setViewingVersionNum(nextVersion);
    setPendingDraft(null);
    setShowAppendPanel(false);
    setSelectedNewViewpointIds([]);
    setManualNewThought('');
    onNotify(`已认可并升级为 V${nextVersion} 正式版本`);
  };

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={activeSnapshot.content.title}
        className="fixed inset-0 z-50 editorial-canvas flex flex-col"
      >
        {/* Sticky Top Bar (standalone safe-area ready) */}
        <header className="shrink-0 pt-safe bg-[#FCFBF8]/92 backdrop-blur-xl border-b border-[#181715]/[0.07]">
          <div className="h-[54px] px-3 sm:px-6 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-2 -ml-1 rounded-xl text-[13.5px] text-[#5C5850] hover:text-[#181715] hover:bg-[#EFECE4] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>返回想法库</span>
            </button>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setShowHistory((v) => !v)}
                aria-expanded={showHistory}
                className={`min-h-[38px] px-3 rounded-xl border text-[13px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                  showHistory
                    ? 'bg-[#181715] border-[#181715] text-[#FAF8F3]'
                    : 'bg-white border-[#181715]/[0.09] text-[#181715] hover:border-[#181715]/35'
                }`}
              >
                <History className="w-3.5 h-3.5 shrink-0" />
                <span>V{doc.currentVersion} · 查看历史</span>
              </button>

              {confirmDelete ? (
                <div className="flex items-center gap-1.5 ml-1">
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteDoc(doc.id);
                      onClose();
                    }}
                    className="min-h-[36px] px-2.5 rounded-lg bg-[#8F2D24] text-white text-[12.5px] font-medium hover:bg-[#73231C] cursor-pointer whitespace-nowrap"
                  >
                    确认删除
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="min-h-[36px] px-2 rounded-lg text-[12.5px] text-[#666259] hover:bg-[#EFECE4] cursor-pointer whitespace-nowrap"
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  aria-label="删除观点文档"
                  title="删除观点文档"
                  className="min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center text-[#848078] hover:text-[#8F2D24] hover:bg-[#FDF4F3] transition-colors cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Main Workspace */}
        <main className="flex-1 overflow-y-auto">
          <div className="max-w-3xl mx-auto px-4 sm:px-8 pt-6 pb-20">
            {/* Version History Timeline Drawer (Expandable) */}
            {showHistory && (
              <section
                aria-label="历史版本时间轴"
                className="mb-7 rounded-2xl bg-white border border-[#E4E4DF] p-4 sm:p-5"
              >
                <div className="flex items-center justify-between gap-2 pb-3.5 border-b border-[#F0F0EC]">
                  <div>
                    <h2 className="text-[14.5px] font-semibold text-[#1C1C1A]">
                      历史版本演进时间轴
                    </h2>
                    <p className="text-[12px] text-[#8A8A82] mt-0.5 tabular-nums">
                      共 {doc.versions.length} 次亲自认可的版本快照，点击任意版本即可回溯对照
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowHistory(false)}
                    aria-label="收起历史版本"
                    className="p-1.5 rounded-lg text-[#8A8A82] hover:text-[#1C1C1A] hover:bg-[#F2F2EE] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <ol className="mt-4 space-y-3">
                  {doc.versions.map((snap, idx) => {
                    const isSelected = snap.version === activeSnapshot.version;
                    const isLatestSnap = snap.version === doc.currentVersion;
                    const isLastItem = idx === doc.versions.length - 1;

                    return (
                      <li key={snap.version} className="relative flex gap-3">
                        <div className="flex flex-col items-center shrink-0 pt-1.5">
                          <span
                            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                              isSelected
                                ? 'bg-[#1C1C1A]'
                                : isLatestSnap
                                  ? 'bg-[#5E6B63]'
                                  : 'bg-[#CFCFC7]'
                            }`}
                          />
                          {!isLastItem && (
                            <span className="w-px flex-1 bg-[#E8E8E3] my-1" aria-hidden="true" />
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setViewingVersionNum(snap.version);
                            if (snap.version !== doc.currentVersion) {
                              setShowAppendPanel(false);
                            }
                          }}
                          className={`flex-1 min-w-0 text-left rounded-xl border p-3.5 transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-[#F7F7F4] border-[#1C1C1A]'
                              : 'bg-[#FBFBF9] border-[#EBEBE6] hover:border-[#C5C5BD]'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-[13px]">
                              <span className="font-mono font-semibold text-[#1C1C1A] tabular-nums">
                                V{snap.version}
                              </span>
                              {isLatestSnap && (
                                <span className="text-[11.5px] text-[#3A5A47]">当前最新</span>
                              )}
                              {isSelected && !isLatestSnap && (
                                <span className="text-[11.5px] text-[#8C6223]">正在查看</span>
                              )}
                            </div>
                            <span className="inline-flex items-center gap-1 text-[12px] text-[#8A8A82] tabular-nums">
                              <Clock className="w-3 h-3" />
                              {formatRecordDate(snap.savedAt)}
                            </span>
                          </div>

                          {snap.changeSummary && (
                            <p className="mt-1.5 text-[13px] leading-relaxed text-[#3B3B37]">
                              {snap.changeSummary}
                            </p>
                          )}

                          {snap.addedRecords.length > 0 && (
                            <p className="mt-1.5 text-[12px] text-[#787872] leading-relaxed">
                              {snap.version === 1 ? '初始记录' : '新增关联'}：
                              {snap.addedRecords.map((r) => `《${r.title}》`).join('、')}
                            </p>
                          )}

                          {snap.addedNote && (
                            <p className="mt-1 text-[12px] text-[#5E6B63] line-clamp-2">
                              新增思考：{snap.addedNote}
                            </p>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </section>
            )}

            {/* Historical Snapshot Banner */}
            {!isViewingLatest && (
              <div className="mb-6 rounded-2xl bg-[#FAF6EE] border border-[#E5D8BF] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-[13px] text-[#6E5222]">
                <span className="tabular-nums">
                  正在回溯历史快照 V{activeSnapshot.version}（认可保存于{' '}
                  {formatRecordDate(activeSnapshot.savedAt)}）
                </span>
                <button
                  type="button"
                  onClick={() => setViewingVersionNum(doc.currentVersion)}
                  className="text-[#1C1C1A] font-medium underline underline-offset-4 hover:opacity-75 cursor-pointer whitespace-nowrap"
                >
                  回到最新版本 V{doc.currentVersion}
                </button>
              </div>
            )}

            {/* Document Header */}
            <header className="pb-6 border-b border-[#E6E6E2]">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] text-[#787872] mb-2 tabular-nums">
                <span className="font-mono font-semibold text-[#1C1C1A]">
                  V{activeSnapshot.version}
                </span>
                <span aria-hidden="true">·</span>
                <span>保存于 {formatRecordDate(activeSnapshot.savedAt)}</span>
                {activeSnapshot.content.tags.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#5E6B63]">
                      {activeSnapshot.content.tags.map((t) => `#${t}`).join('  ')}
                    </span>
                  </>
                )}
              </div>

              <h1 className="font-editorial text-[22px] sm:text-[27px] font-semibold text-[#1C1C1A] leading-snug text-balance">
                {activeSnapshot.content.title}
              </h1>

              {activeSnapshot.changeSummary && (
                <p className="mt-2.5 text-[13.5px] leading-relaxed text-[#6E6E68]">
                  {activeSnapshot.changeSummary}
                </p>
              )}

              {/* Primary CTA: Append New Thoughts (only on latest version) */}
              {isViewingLatest && (
                <div className="mt-5 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setShowAppendPanel((v) => !v);
                      setEvolveError(null);
                    }}
                    className={`min-h-[42px] px-4 py-2 rounded-xl text-[13.5px] font-medium inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                      showAppendPanel
                        ? 'bg-[#EFEFEC] text-[#1C1C1A]'
                        : 'bg-[#1C1C1A] text-[#FBFBF9] hover:bg-[#32322E] active:scale-[0.98]'
                    }`}
                  >
                    {showAppendPanel ? (
                      <>
                        <X className="w-4 h-4" />
                        <span>收起追加面板</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-4 h-4" />
                        <span>追加新想法</span>
                      </>
                    )}
                  </button>

                  <span className="text-[12.5px] text-[#8A8A82]">
                    可勾选新记录或手动输入思考，生成新草稿后再决定是否升级为 V{doc.currentVersion + 1}
                  </span>
                </div>
              )}
            </header>

            {/* Append New Thoughts Panel */}
            {isViewingLatest && showAppendPanel && (
              <section
                aria-label="追加新想法并迭代"
                className="mt-6 rounded-2xl bg-white border border-[#1C1C1A] p-4 sm:p-5 space-y-5"
              >
                <div>
                  <h2 className="text-[15px] font-semibold text-[#1C1C1A]">
                    追加新想法 → 迭代至 V{doc.currentVersion + 1}
                  </h2>
                  <p className="mt-1 text-[13px] text-[#787872]">
                    选择之后新产生的零散记录，或者直接在下方写一段新思考（可同时使用）。
                  </p>
                </div>

                {/* Manual New Thought Input */}
                <div>
                  <label
                    htmlFor="append-manual-thought"
                    className="block text-[12.5px] font-medium text-[#595954] mb-1.5"
                  >
                    手动输入新思考
                  </label>
                  <textarea
                    id="append-manual-thought"
                    value={manualNewThought}
                    onChange={(e) => {
                      setManualNewThought(e.target.value);
                      if (evolveError) setEvolveError(null);
                    }}
                    disabled={isEvolvingLoading}
                    rows={3}
                    placeholder="写下你最近的新观察、新案例、反例，或者对当前逻辑缺口的回应…"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#F9F9F7] border border-[#E4E4DF] focus:bg-white focus:border-[#1C1C1A] focus:outline-none text-[14px] leading-relaxed text-[#1C1C1A] placeholder:text-[#A3A39B] resize-y"
                  />
                </div>

                {/* Checkboxes for Individual Viewpoints */}
                {allViewpoints.length > 0 && (
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <span className="text-[12.5px] font-medium text-[#595954] tabular-nums">
                        勾选关联历史观点（已选 {selectedNewViewpointIds.length} 条）
                      </span>
                      {selectedNewViewpointIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedNewViewpointIds([])}
                          className="text-[12px] text-[#8A8A82] hover:text-[#1C1C1A] cursor-pointer"
                        >
                          清空勾选
                        </button>
                      )}
                    </div>

                    {appendTagList.length > 0 && (
                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-2 mb-1">
                        <button
                          type="button"
                          onClick={() => setAppendTagFilter(null)}
                          className={`px-2.5 py-1 rounded-lg text-[12px] whitespace-nowrap cursor-pointer transition-colors ${
                            appendTagFilter === null
                              ? 'bg-[#1C1C1A] text-white'
                              : 'bg-[#F2F2EE] text-[#595954] hover:text-[#1C1C1A]'
                          }`}
                        >
                          全部
                        </button>
                        {appendTagList.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() =>
                              setAppendTagFilter(appendTagFilter === tag ? null : tag)
                            }
                            className={`px-2.5 py-1 rounded-lg text-[12px] whitespace-nowrap cursor-pointer transition-colors ${
                              appendTagFilter === tag
                                ? 'bg-[#1C1C1A] text-white'
                                : 'bg-[#F2F2EE] text-[#595954] hover:text-[#1C1C1A]'
                            }`}
                          >
                            #{tag}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
                      {sortedCandidateViewpoints.map((vp) => {
                        const checked = selectedNewViewpointIds.includes(vp.id);
                        const wasLinked =
                          alreadyLinkedKeys.pointIds.has(vp.id) ||
                          alreadyLinkedKeys.legacyRecordIds.has(vp.recordId);

                        return (
                          <button
                            key={vp.id}
                            type="button"
                            onClick={() => toggleNewViewpoint(vp.id)}
                            disabled={isEvolvingLoading}
                            className={`w-full text-left rounded-xl border px-3.5 py-2.5 flex items-start gap-3 transition-colors cursor-pointer ${
                              checked
                                ? 'bg-[#F7F7F4] border-[#1C1C1A]'
                                : 'bg-[#FBFBF9] border-[#EAEAE5] hover:border-[#C5C5BD]'
                            }`}
                          >
                            <span
                              className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                                checked
                                  ? 'bg-[#1C1C1A] border-[#1C1C1A] text-white'
                                  : 'bg-white border-[#C8C8C0]'
                              }`}
                            >
                              {checked && <Check className="w-3 h-3" strokeWidth={2.5} />}
                            </span>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[13.5px] font-medium text-[#1C1C1A] line-clamp-1">
                                  {vp.theme ? `${vp.theme} · ` : ''}
                                  {vp.claim}
                                </span>
                                {wasLinked && (
                                  <span className="text-[11px] text-[#8A8A82] shrink-0 whitespace-nowrap">
                                    此前已关联
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 text-[12px] text-[#787872] line-clamp-1">
                                出自《{vp.recordTitle}》
                                {vp.context ? ` · ${vp.context}` : ''}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {evolveError && (
                  <p role="alert" className="text-[13px] text-[#8F2D24]">
                    {evolveError}
                  </p>
                )}

                <div className="pt-2 border-t border-[#F0F0EC] flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShowAppendPanel(false)}
                    disabled={isEvolvingLoading}
                    className="min-h-[42px] px-4 rounded-xl text-[13.5px] text-[#6E6E68] hover:bg-[#F2F2EE] cursor-pointer"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={handleStartEvolve}
                    disabled={!canTriggerEvolve}
                    className="min-h-[42px] px-5 rounded-xl bg-[#1C1C1A] text-[#FBFBF9] text-[13.5px] font-medium inline-flex items-center gap-1.5 hover:bg-[#32322E] disabled:opacity-40 active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
                  >
                    {isEvolvingLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>正在重新串联…</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" />
                        <span>结合新想法重新串联</span>
                      </>
                    )}
                  </button>
                </div>
              </section>
            )}

            {/* Main Structured Framework Body */}
            <div className="mt-7">
              <ViewpointFrameworkBody content={activeSnapshot.content} />
            </div>

            {/* Associated Inputs for This Version */}
            {(activeSnapshot.addedRecords.length > 0 || activeSnapshot.addedNote) && (
              <section className="mt-8 pt-6 border-t border-[#E6E6E2]">
                <h2 className="text-[12.5px] font-medium text-[#787872] mb-2.5">
                  V{activeSnapshot.version} 关联的原始想法
                </h2>

                {activeSnapshot.addedNote && (
                  <div className="mb-3 rounded-xl bg-[#F2F2EE] px-4 py-3 text-[13.5px] leading-relaxed text-[#3B3B37] whitespace-pre-line">
                    手动输入：{activeSnapshot.addedNote}
                  </div>
                )}

                {activeSnapshot.addedRecords.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {activeSnapshot.addedRecords.map((ref, i) => {
                      const matched = ref.recordId ? recordMap.get(ref.recordId) : undefined;
                      return matched && onOpenRecord ? (
                        <button
                          key={`${ref.recordId}-${i}`}
                          type="button"
                          onClick={() => onOpenRecord(matched)}
                          className="text-[13px] text-[#4A4A45] bg-white border border-[#E4E4DF] hover:border-[#1C1C1A] hover:text-[#1C1C1A] rounded-xl px-3 py-1.5 transition-colors cursor-pointer"
                        >
                          《{ref.title}》
                        </button>
                      ) : (
                        <span
                          key={`${ref.title}-${i}`}
                          className="text-[13px] text-[#787872] bg-[#F2F2EE] rounded-xl px-3 py-1.5"
                        >
                          《{ref.title}》
                        </span>
                      );
                    })}
                  </div>
                )}
              </section>
            )}
          </div>
        </main>
      </div>

      {/* Pending V(n+1) Draft Review Modal */}
      {pendingDraft && (
        <ViewpointDraftModal
          draft={pendingDraft.result}
          targetVersion={doc.currentVersion + 1}
          isEvolving={true}
          addedRecords={pendingDraft.addedRefs}
          addedNote={pendingDraft.addedNote || undefined}
          isRegenerating={isRegeneratingDraft}
          error={draftError}
          onRegenerate={handleRegenerateDraft}
          onApprove={handleApproveNewVersion}
          onDiscard={() => {
            setPendingDraft(null);
            setDraftError(null);
          }}
        />
      )}
    </>
  );
}
