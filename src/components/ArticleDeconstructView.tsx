import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  ImagePlus,
  Link2,
  Loader2,
  Plus,
  RotateCcw,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArticleExtractError,
  extractArticlePoints,
  refineArticlePoint,
} from '../api';
import {
  ACCEPTED_IMAGE_TYPES,
  MAX_IMAGES_PER_MESSAGE,
  processImageFile,
} from '../imageUtils';
import {
  AgentMemoryState,
  ArticleDeconstructPoint,
  ArticlePointStatus,
  ChatImage,
  ThoughtRecord,
} from '../types';

export interface ArticleBackgroundArchivePayload {
  sourceTitle: string;
  sourceUrl?: string;
  sourceText: string;
  points: ArticleDeconstructPoint[];
}

interface ArticleDeconstructViewProps {
  memory: AgentMemoryState;
  records: ThoughtRecord[];
  onClose: () => void;
  onArchiveInBackground: (payload: ArticleBackgroundArchivePayload) => void;
}

type Step = 'input' | 'review';

interface PointSnapshot {
  theme?: string;
  claim: string;
  context: string;
}

function isSafeHttpUrl(url?: string): boolean {
  if (!url) return false;
  return /^https?:\/\//i.test(url.trim());
}

function detectShareLinkInText(input: string): string | null {
  const trimmed = input.trim();
  const match = trimmed.match(/https?:\/\/[^\s<>"'「」『』【】（）()]+/i);
  if (!match) return null;
  const remainder = trimmed.replace(match[0], ' ').replace(/\s+/g, ' ').trim();
  if (remainder.length <= 260) {
    return match[0].replace(/[.,;!?，。；！？、）】》」』"']+$/, '');
  }
  return null;
}

function buildDirectPointsMarkdown(keptPoints: ArticleDeconstructPoint[]): string {
  return keptPoints
    .map((p, idx) => {
      const num = String(idx + 1).padStart(2, '0');
      const heading = p.theme ? `### ${num}. ${p.theme}｜${p.claim}` : `### ${num}. ${p.claim}`;
      return p.context ? `${heading}\n\n${p.context}` : heading;
    })
    .join('\n\n');
}

export function ArticleDeconstructView({
  onClose,
  onArchiveInBackground,
}: ArticleDeconstructViewProps) {
  const [step, setStep] = useState<Step>('input');
  const [rawInput, setRawInput] = useState('');
  const [savedUrl, setSavedUrl] = useState('');
  const [screenshots, setScreenshots] = useState<ChatImage[]>([]);
  const [urlFetchWarning, setUrlFetchWarning] = useState<string | null>(null);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractElapsedSec, setExtractElapsedSec] = useState(0);

  const [sourceTitle, setSourceTitle] = useState('');
  const [sourceText, setSourceText] = useState('');
  const [points, setPoints] = useState<ArticleDeconstructPoint[]>([]);
  const [showOriginalText, setShowOriginalText] = useState(false);

  // Per-card iterative refinement state
  const [refiningIds, setRefiningIds] = useState<Record<string, boolean>>({});
  const [refineErrors, setRefineErrors] = useState<Record<string, string>>({});
  const [feedbackHistoryMap, setFeedbackHistoryMap] = useState<Record<string, string[]>>({});
  const [previousVersionsMap, setPreviousVersionsMap] = useState<Record<string, PointSnapshot[]>>(
    {}
  );

  // Optional brand-new point composer at the bottom of the review list
  const [newPointIdea, setNewPointIdea] = useState('');
  const [isGeneratingNewPoint, setIsGeneratingNewPoint] = useState(false);
  const [newPointError, setNewPointError] = useState<string | null>(null);

  const [archiveError, setArchiveError] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const extractAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!isExtracting) {
      setExtractElapsedSec(0);
      return;
    }
    const timer = window.setInterval(() => {
      setExtractElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isExtracting]);

  useEffect(() => {
    return () => {
      extractAbortRef.current?.abort();
    };
  }, []);

  const trimmedInput = rawInput.trim();
  const detectedLink = useMemo(() => detectShareLinkInText(trimmedInput), [trimmedInput]);
  const canExtract = Boolean(trimmedInput || screenshots.length > 0);

  const stats = useMemo(() => {
    let agreed = 0;
    let ignored = 0;
    let kept = 0;
    let refiningCount = 0;
    for (const p of points) {
      if (p.status === 'agree') agreed++;
      if (p.status === 'ignore') {
        ignored++;
      } else {
        kept++;
      }
      if (refiningIds[p.id]) refiningCount++;
    }
    return { total: points.length, agreed, ignored, kept, refiningCount };
  }, [points, refiningIds]);

  const handleAddFiles = async (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    if (fileArray.length === 0) return;

    const remaining = MAX_IMAGES_PER_MESSAGE - screenshots.length;
    if (remaining <= 0) {
      setExtractError(`最多上传 ${MAX_IMAGES_PER_MESSAGE} 张文章截图。`);
      return;
    }

    setExtractError(null);
    const processed: ChatImage[] = [];
    for (const file of fileArray.slice(0, remaining)) {
      try {
        const img = await processImageFile(file);
        processed.push(img);
      } catch (err) {
        setExtractError(err instanceof Error ? err.message : '部分图片无法读取');
      }
    }

    if (processed.length > 0) {
      setScreenshots((prev) => [...prev, ...processed].slice(0, MAX_IMAGES_PER_MESSAGE));
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const imageFiles: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }
    if (imageFiles.length > 0) {
      e.preventDefault();
      void handleAddFiles(imageFiles);
    }
  };

  const handleCancelExtract = () => {
    extractAbortRef.current?.abort();
    extractAbortRef.current = null;
    setIsExtracting(false);
  };

  const handleExtract = async () => {
    if (!canExtract || isExtracting) return;

    setExtractError(null);
    setUrlFetchWarning(null);
    setIsExtracting(true);
    setExtractElapsedSec(0);

    const controller = new AbortController();
    extractAbortRef.current = controller;

    try {
      const result = await extractArticlePoints(
        savedUrl && !detectedLink
          ? {
              url: savedUrl,
              content: trimmedInput || undefined,
              images: screenshots.length > 0 ? screenshots : undefined,
            }
          : {
              input: trimmedInput || undefined,
              images: screenshots.length > 0 ? screenshots : undefined,
            },
        controller.signal
      );

      setSourceTitle(result.sourceTitle);
      setSourceText(result.sourceText);
      if (result.sourceUrl) {
        setSavedUrl(result.sourceUrl);
      }
      setPoints(
        result.points.map((pt) => ({
          ...pt,
          status: 'pending' as ArticlePointStatus,
          userNote: '',
        }))
      );
      setRefiningIds({});
      setRefineErrors({});
      setFeedbackHistoryMap({});
      setPreviousVersionsMap({});
      setNewPointIdea('');
      setNewPointError(null);
      setShowOriginalText(false);
      setArchiveError(null);
      setStep('review');
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      if (err instanceof ArticleExtractError && err.code === 'URL_FETCH_FAILED') {
        if (err.url) {
          setSavedUrl(err.url);
        } else if (detectedLink) {
          setSavedUrl(detectedLink);
        }
        setUrlFetchWarning(err.message);
        setRawInput('');
        window.setTimeout(() => textareaRef.current?.focus(), 60);
      } else {
        setExtractError(
          err instanceof Error ? err.message : 'AI 提取失败，请检查内容后重试。'
        );
      }
    } finally {
      setIsExtracting(false);
      if (extractAbortRef.current === controller) {
        extractAbortRef.current = null;
      }
    }
  };

  const handleToggleStatus = (id: string, targetStatus: 'agree' | 'ignore') => {
    setPoints((prev) =>
      prev.map((p) => {
        if (p.id !== id) return p;
        const nextStatus: ArticlePointStatus =
          p.status === targetStatus ? 'pending' : targetStatus;
        return { ...p, status: nextStatus };
      })
    );
    if (archiveError) setArchiveError(null);
  };

  const handleUpdateNote = (id: string, note: string) => {
    setPoints((prev) =>
      prev.map((p) => (p.id === id ? { ...p, userNote: note } : p))
    );
    if (refineErrors[id]) {
      setRefineErrors((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
  };

  const handleRefinePoint = async (point: ArticleDeconstructPoint) => {
    const feedback = point.userNote.trim();
    if (!feedback || refiningIds[point.id]) return;

    setRefiningIds((prev) => ({ ...prev, [point.id]: true }));
    setRefineErrors((prev) => {
      const next = { ...prev };
      delete next[point.id];
      return next;
    });

    const priorHistory = feedbackHistoryMap[point.id] ?? [];

    try {
      const updated = await refineArticlePoint({
        sourceText,
        sourceTitle,
        currentPoint: {
          theme: point.theme,
          claim: point.claim,
          context: point.context,
        },
        feedback,
        history: priorHistory,
      });

      setPreviousVersionsMap((prev) => ({
        ...prev,
        [point.id]: [
          ...(prev[point.id] ?? []),
          { theme: point.theme, claim: point.claim, context: point.context },
        ],
      }));
      setFeedbackHistoryMap((prev) => ({
        ...prev,
        [point.id]: [...priorHistory, feedback],
      }));
      setPoints((prev) =>
        prev.map((p) =>
          p.id === point.id
            ? {
                ...p,
                theme: updated.theme,
                claim: updated.claim,
                context: updated.context,
                status: p.status === 'ignore' ? 'pending' : p.status,
                userNote: '',
              }
            : p
        )
      );
    } catch (err) {
      setRefineErrors((prev) => ({
        ...prev,
        [point.id]: err instanceof Error ? err.message : '生成失败，请稍后重试。',
      }));
    } finally {
      setRefiningIds((prev) => {
        const next = { ...prev };
        delete next[point.id];
        return next;
      });
    }
  };

  const handleUndoRefine = (id: string) => {
    const historyStack = previousVersionsMap[id];
    if (!historyStack || historyStack.length === 0) return;

    const lastSnapshot = historyStack[historyStack.length - 1];
    setPreviousVersionsMap((prev) => ({
      ...prev,
      [id]: historyStack.slice(0, -1),
    }));
    setFeedbackHistoryMap((prev) => ({
      ...prev,
      [id]: (prev[id] ?? []).slice(0, -1),
    }));
    setPoints((prev) =>
      prev.map((p) =>
        p.id === id
          ? {
              ...p,
              theme: lastSnapshot.theme,
              claim: lastSnapshot.claim,
              context: lastSnapshot.context,
            }
          : p
      )
    );
  };

  const handleAddNewPoint = async () => {
    const feedback = newPointIdea.trim();
    if (!feedback || isGeneratingNewPoint) return;

    setIsGeneratingNewPoint(true);
    setNewPointError(null);

    try {
      const generated = await refineArticlePoint({
        sourceText,
        sourceTitle,
        feedback,
      });

      const newId = `pt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const newCard: ArticleDeconstructPoint = {
        id: newId,
        ...(generated.theme ? { theme: generated.theme } : {}),
        claim: generated.claim,
        context: generated.context,
        status: 'agree',
        userNote: '',
      };

      setPoints((prev) => [...prev, newCard]);
      setFeedbackHistoryMap((prev) => ({ ...prev, [newId]: [feedback] }));
      setNewPointIdea('');
      if (archiveError) setArchiveError(null);
    } catch (err) {
      setNewPointError(err instanceof Error ? err.message : '生成新观点失败，请稍后重试。');
    } finally {
      setIsGeneratingNewPoint(false);
    }
  };

  const handleDirectArchive = () => {
    if (stats.refiningCount > 0 || isGeneratingNewPoint) return;

    const keptPoints = points.filter((p) => p.status !== 'ignore');
    if (keptPoints.length === 0) {
      setArchiveError('当前全部观点都已忽略，至少保留 1 条才能归档。');
      return;
    }

    const cleanedKeptPoints: ArticleDeconstructPoint[] = keptPoints.map((p) => ({
      id: p.id,
      ...(p.theme ? { theme: p.theme } : {}),
      claim: p.claim,
      context: p.context,
      status: 'agree',
      userNote: '',
    }));

    // Hand off immediately to App-level background archiving so user exits right away without waiting
    onArchiveInBackground({
      sourceTitle: sourceTitle || '文章观点拆解',
      sourceUrl: isSafeHttpUrl(savedUrl) ? savedUrl : undefined,
      sourceText,
      points: cleanedKeptPoints,
    });
  };

  const handleBackToInput = () => {
    setStep('input');
    setArchiveError(null);
    if (!rawInput.trim() && sourceText) {
      setRawInput(sourceText);
    }
  };

  const extractionStageLabel = useMemo(() => {
    if (extractElapsedSec < 5) {
      return detectedLink && screenshots.length === 0
        ? '正在多通道读取链接全文…'
        : '正在通读全文内容…';
    }
    if (extractElapsedSec < 16) {
      return '正在按独立逻辑脉络归类提炼…';
    }
    if (extractElapsedSec < 35) {
      return '篇幅较长，正在逐条打磨大白话详解…';
    }
    return '长文深度整理中，请稍候片刻…';
  }, [extractElapsedSec, detectedLink, screenshots.length]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 14 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="fixed inset-0 z-40 editorial-canvas flex flex-col"
    >
      {/* Compact Sticky Top Bar (standalone safe-area ready) */}
      <header className="shrink-0 pt-safe bg-[#FCFBF8]/92 backdrop-blur-xl border-b border-[#181715]/[0.07]">
        <div className="h-[54px] px-3 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-1 min-w-0">
            <button
              type="button"
              onClick={() => {
                extractAbortRef.current?.abort();
                onClose();
              }}
              aria-label="返回记录列表"
              className="min-h-[44px] min-w-[44px] -ml-1.5 rounded-xl flex items-center justify-center text-[#5C5850] hover:text-[#181715] hover:bg-[#EFECE4] transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <span className="font-editorial text-[17px] font-semibold text-[#181715] truncate">
              拆解文章/观点
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {step === 'review' ? (
              <button
                type="button"
                onClick={handleBackToInput}
                className="min-h-[38px] px-3 rounded-xl text-[13px] text-[#5C5850] hover:text-[#181715] hover:bg-[#EFECE4] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>更换原文</span>
              </button>
            ) : (
              <span className="text-[12.5px] text-[#848078] tabular-nums whitespace-nowrap">
                第 1 步 / 共 2 步
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Main Scrollable Content */}
      <main className="flex-1 overflow-y-auto">
        {step === 'input' ? (
          <div className="max-w-3xl mx-auto px-4 sm:px-8 py-6 sm:py-10">
            <div className="mb-6">
              <h1 className="font-editorial text-[22px] sm:text-[26px] font-semibold text-[#1C1C1A] tracking-tight text-balance">
                粘贴长文本、文章链接或截图
              </h1>
              <p className="mt-1.5 text-[14px] leading-relaxed text-[#6E6E68]">
                支持微信公众号、知乎专栏/分享文案与各类网页链接，AI 将通读全文并按独立逻辑脉络提炼成「观点 — 细节解释」卡片，逐条打磨后直接归档。
              </p>
            </div>

            {urlFetchWarning && (
              <div
                role="alert"
                className="mb-4 rounded-2xl bg-[#FAF6EE] border border-[#E5D8BF] px-4 py-3.5 flex items-start gap-3"
              >
                <AlertCircle className="w-4 h-4 text-[#8C6223] shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-medium text-[#5C4115]">
                    该链接被平台验证拦截，可直接粘贴正文或上传截图
                  </p>
                  <p className="mt-1 text-[13px] leading-relaxed text-[#7A5B2A]">
                    {urlFetchWarning}
                  </p>
                </div>
              </div>
            )}

            {savedUrl && (
              <div className="mb-3 px-3.5 py-2.5 rounded-xl bg-[#EFEFEC] border border-[#E3E3DE] flex items-center justify-between gap-2 text-[12.5px] text-[#595954]">
                <div className="flex items-center gap-2 min-w-0">
                  <Link2 className="w-3.5 h-3.5 text-[#787872] shrink-0" />
                  <span className="truncate">已记录来源链接：{savedUrl}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSavedUrl('');
                    setUrlFetchWarning(null);
                  }}
                  aria-label="清除来源链接"
                  className="p-1 text-[#8A8A82] hover:text-[#1C1C1A] cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="bg-white rounded-2xl border border-[#E4E4DF] focus-within:border-[#1C1C1A] transition-colors overflow-hidden">
              <textarea
                ref={textareaRef}
                value={rawInput}
                onChange={(e) => {
                  setRawInput(e.target.value);
                  if (extractError) setExtractError(null);
                }}
                onPaste={handlePaste}
                placeholder={
                  savedUrl
                    ? '请将文章正文粘贴到这里，或点击左下角上传/直接 Ctrl+V 粘贴文章截图…'
                    : '在此粘贴长文章正文、微信公众号/知乎链接（支持直接粘贴 App 分享文案），或粘贴文章截图…'
                }
                rows={10}
                disabled={isExtracting}
                className="w-full px-4 sm:px-5 py-4 bg-transparent text-[15px] leading-[1.75] text-[#1C1C1A] placeholder:text-[#A3A39B] focus:outline-none resize-y min-h-[220px]"
              />

              {screenshots.length > 0 && (
                <div className="px-4 sm:px-5 pb-3 flex flex-wrap items-center gap-2.5">
                  {screenshots.map((img) => (
                    <div
                      key={img.id}
                      className="relative w-20 h-20 rounded-xl overflow-hidden border border-[#E4E4DF] bg-[#F7F7F5]"
                    >
                      <img
                        src={img.dataUrl}
                        alt={img.name || '文章截图'}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setScreenshots((prev) => prev.filter((item) => item.id !== img.id))
                        }
                        aria-label="移除该截图"
                        className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/65 text-white flex items-center justify-center hover:bg-black cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="px-4 sm:px-5 py-3 border-t border-[#F0F0EC] bg-[#FBFBF9] flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3 text-[12.5px] text-[#8A8A82] tabular-nums">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={ACCEPTED_IMAGE_TYPES}
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files) {
                        void handleAddFiles(e.target.files);
                        e.target.value = '';
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isExtracting || screenshots.length >= MAX_IMAGES_PER_MESSAGE}
                    className="min-h-[36px] px-3 py-1.5 rounded-xl border border-[#E4E4DF] bg-white hover:border-[#1C1C1A] text-[12.5px] text-[#4A4A45] inline-flex items-center gap-1.5 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    <span>
                      {screenshots.length > 0
                        ? `文章截图 (${screenshots.length}/${MAX_IMAGES_PER_MESSAGE})`
                        : '上传文章截图'}
                    </span>
                  </button>

                  {detectedLink ? (
                    <span className="inline-flex items-center gap-1.5 text-[#5E6B63]">
                      <Link2 className="w-3.5 h-3.5 shrink-0" />
                      <span>已识别链接，将自动多通道读取正文</span>
                    </span>
                  ) : trimmedInput.length > 0 ? (
                    <span>{trimmedInput.length} 字</span>
                  ) : null}

                  {(trimmedInput.length > 0 || screenshots.length > 0) && !isExtracting && (
                    <button
                      type="button"
                      onClick={() => {
                        setRawInput('');
                        setScreenshots([]);
                        setExtractError(null);
                      }}
                      className="text-[#8A8A82] hover:text-[#1C1C1A] underline underline-offset-4 cursor-pointer"
                    >
                      清空
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {isExtracting && (
                    <button
                      type="button"
                      onClick={handleCancelExtract}
                      className="min-h-[44px] px-3.5 rounded-xl border border-[#DCDCD6] bg-white text-[13.5px] text-[#595954] hover:text-[#1C1C1A] hover:border-[#1C1C1A] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      取消
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleExtract}
                    disabled={!canExtract || isExtracting}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#1C1C1A] text-[#FBFBF9] text-[14px] font-medium inline-flex items-center justify-center gap-2 hover:bg-[#32322E] disabled:opacity-45 active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
                  >
                    {isExtracting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span className="tabular-nums">提取中 · {extractElapsedSec}s</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" />
                        <span>AI 提取</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>

            <AnimatePresence>
              {isExtracting && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18 }}
                  className="mt-3.5 rounded-2xl bg-white border border-[#E6E6E2] px-4 py-3 flex items-center justify-between gap-3 text-[13px] text-[#595954]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Loader2 className="w-4 h-4 text-[#5E6B63] animate-spin shrink-0" />
                    <span className="truncate">{extractionStageLabel}</span>
                  </div>
                  <span className="text-[12px] text-[#9A9A92] tabular-nums shrink-0">
                    已用 {extractElapsedSec}s
                  </span>
                </motion.div>
              )}
            </AnimatePresence>

            {extractError && (
              <p role="alert" className="mt-3 text-[13.5px] text-[#8F2D24] px-1">
                {extractError}
              </p>
            )}

            <p className="mt-4 text-[12.5px] leading-relaxed text-[#8A8A82]">
              已内置微信正文直解析、无头浏览器渲染与 AI 联网检索三层通道；遇到极少数强登录墙/付费专栏文章时，也可直接粘贴长截图或正文秒级拆解。
            </p>
          </div>
        ) : (
          <div className="max-w-3xl mx-auto px-4 sm:px-8 pt-6 pb-28">
            {/* Article Title & Quiet Summary Metadata */}
            <section className="pb-5 border-b border-[#E6E6E2]">
              <h1 className="font-editorial text-[20px] sm:text-[24px] font-semibold text-[#1C1C1A] leading-snug text-balance">
                {sourceTitle}
              </h1>

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-[13px] text-[#787872]">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
                  <span>共 {stats.total} 条观点</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#3A5A47]">认同 {stats.agreed}</span>
                  <span aria-hidden="true">·</span>
                  <span>忽略 {stats.ignored}</span>
                </div>

                <div className="flex items-center gap-3">
                  {isSafeHttpUrl(savedUrl) && (
                    <a
                      href={savedUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#5E6B63] hover:text-[#1C1C1A] transition-colors whitespace-nowrap"
                    >
                      <span>原文链接</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowOriginalText((v) => !v)}
                    className="inline-flex items-center gap-1 text-[#595954] hover:text-[#1C1C1A] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{showOriginalText ? '收起原文' : '查看原文'}</span>
                    {showOriginalText ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              {showOriginalText && (
                <div className="mt-4 p-4 rounded-2xl bg-[#F1F1ED] border border-[#E4E4DF] max-h-60 overflow-y-auto text-[13.5px] leading-[1.75] text-[#4A4A45] whitespace-pre-wrap">
                  {sourceText}
                </div>
              )}
            </section>

            {/* Viewpoint - Detailed Explanation Cards */}
            <div className="mt-6 space-y-4">
              {points.map((point, index) => {
                const isAgreed = point.status === 'agree';
                const isIgnored = point.status === 'ignore';
                const isRefining = Boolean(refiningIds[point.id]);
                const cardError = refineErrors[point.id];
                const prevVersions = previousVersionsMap[point.id] ?? [];
                const revisionCount = prevVersions.length;
                const numLabel = String(index + 1).padStart(2, '0');

                return (
                  <motion.article
                    key={point.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.2,
                      delay: Math.min(index * 0.03, 0.2),
                      ease: [0.16, 1, 0.3, 1],
                    }}
                    className={`rounded-2xl border p-4 sm:p-5 transition-all duration-200 ${
                      isIgnored
                        ? 'bg-[#F3F3EF] border-[#E6E6E1] opacity-65'
                        : isAgreed
                          ? 'bg-white border-[#B9CBBF]'
                          : 'bg-white border-[#E6E6E2]'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <span className="font-mono text-[12px] text-[#9A9A92] tabular-nums pt-0.5 select-none shrink-0">
                        {numLabel}.
                      </span>
                      <div className="flex-1 min-w-0">
                        {point.theme && (
                          <p
                            className={`text-[12px] font-medium tracking-wide mb-1 ${
                              isIgnored ? 'text-[#9A9A92]' : 'text-[#5E6B63]'
                            }`}
                          >
                            {point.theme}
                          </p>
                        )}
                        <h2
                          className={`text-[15.5px] sm:text-[16px] font-medium leading-[1.55] ${
                            isIgnored ? 'line-through text-[#6E6E68]' : 'text-[#1C1C1A]'
                          }`}
                        >
                          {point.claim}
                        </h2>
                        {point.context && (
                          <p className="mt-2.5 text-[14px] leading-[1.8] text-[#52524D] whitespace-pre-line">
                            {point.context}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Action Row: Agree / Ignore + Quiet Revision Info */}
                    <div className="mt-4 pt-3.5 border-t border-[#F1F1ED] flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(point.id, 'agree')}
                          disabled={isRefining}
                          aria-pressed={isAgreed}
                          className={`min-h-[40px] px-3.5 py-1.5 rounded-xl border text-[13.5px] font-medium inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                            isAgreed
                              ? 'bg-[#E9F1EC] border-[#B4CBB9] text-[#284534]'
                              : 'bg-[#FBFBF9] border-[#E4E4DF] text-[#595954] hover:border-[#C5C5BD] hover:text-[#1C1C1A]'
                          }`}
                        >
                          <Check className="w-4 h-4 shrink-0" strokeWidth={2.2} />
                          <span>认同</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleStatus(point.id, 'ignore')}
                          disabled={isRefining}
                          aria-pressed={isIgnored}
                          className={`min-h-[40px] px-3.5 py-1.5 rounded-xl border text-[13.5px] font-medium inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                            isIgnored
                              ? 'bg-[#EAEAE5] border-[#CFCFC8] text-[#4A4A45]'
                              : 'bg-[#FBFBF9] border-[#E4E4DF] text-[#6E6E68] hover:border-[#C5C5BD] hover:text-[#1C1C1A]'
                          }`}
                        >
                          <X className="w-4 h-4 shrink-0" strokeWidth={2} />
                          <span>忽略</span>
                        </button>
                      </div>

                      {revisionCount > 0 && (
                        <div className="flex items-center gap-2.5 text-[12px] text-[#5E6B63]">
                          <span className="tabular-nums">已按反馈更新（第 {revisionCount} 次）</span>
                          <button
                            type="button"
                            onClick={() => handleUndoRefine(point.id)}
                            disabled={isRefining}
                            className="inline-flex items-center gap-1 text-[#787872] hover:text-[#1C1C1A] transition-colors cursor-pointer disabled:opacity-40 whitespace-nowrap"
                          >
                            <Undo2 className="w-3.5 h-3.5" />
                            <span>撤销</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Inline Supplementary Viewpoint + Generate Button */}
                    <div className="mt-3 flex flex-col sm:flex-row items-stretch sm:items-end gap-2">
                      <textarea
                        value={point.userNote}
                        onChange={(e) => handleUpdateNote(point.id, e.target.value)}
                        onKeyDown={(e) => {
                          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                            e.preventDefault();
                            void handleRefinePoint(point);
                          }
                        }}
                        rows={2}
                        disabled={isRefining}
                        placeholder={
                          revisionCount > 0
                            ? '不满意？继续写你的修改意见或补充想法，再点右侧「生成」调整…'
                            : '补充我的观点或修改意见，点右侧「生成」结合原文更新这条观点与解释…'
                        }
                        aria-label={`补充第 ${index + 1} 条观点或反馈`}
                        className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#F9F9F7] border border-[#E8E8E3] focus:bg-white focus:border-[#1C1C1A] focus:outline-none text-[14px] leading-relaxed text-[#1C1C1A] placeholder:text-[#A3A39B] resize-y min-h-[58px] transition-colors disabled:opacity-60"
                      />
                      <button
                        type="button"
                        onClick={() => handleRefinePoint(point)}
                        disabled={!point.userNote.trim() || isRefining}
                        className="shrink-0 min-h-[44px] sm:min-h-[58px] px-4 rounded-xl bg-[#1C1C1A] text-[#FBFBF9] text-[13.5px] font-medium inline-flex items-center justify-center gap-1.5 hover:bg-[#32322E] disabled:bg-[#E7E7E2] disabled:text-[#9A9A92] active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
                      >
                        {isRefining ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>生成中…</span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>生成</span>
                          </>
                        )}
                      </button>
                    </div>

                    {cardError && (
                      <p role="alert" className="mt-2 text-[12.5px] text-[#8F2D24]">
                        {cardError}
                      </p>
                    )}
                  </motion.article>
                );
              })}

              {/* Add a Brand-New Viewpoint Card Based on User Supplement + Original Article */}
              <div className="rounded-2xl border border-dashed border-[#D8D8D2] bg-[#FBFBF9] p-4 sm:p-5">
                <p className="text-[13px] font-medium text-[#595954] flex items-center gap-1.5 mb-2.5">
                  <Plus className="w-4 h-4 text-[#787872]" />
                  <span>补充一条新观点（结合原文生成新的「观点 — 细节解释」）</span>
                </p>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2">
                  <textarea
                    value={newPointIdea}
                    onChange={(e) => {
                      setNewPointIdea(e.target.value);
                      if (newPointError) setNewPointError(null);
                    }}
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                        e.preventDefault();
                        void handleAddNewPoint();
                      }
                    }}
                    rows={2}
                    disabled={isGeneratingNewPoint}
                    placeholder="如果原文里还有你想留下的角度，或你有新的衍生观点，写在这里后点右侧「生成」…"
                    aria-label="补充一条新观点"
                    className="flex-1 px-3.5 py-2.5 rounded-xl bg-white border border-[#E4E4DF] focus:border-[#1C1C1A] focus:outline-none text-[14px] leading-relaxed text-[#1C1C1A] placeholder:text-[#A3A39B] resize-y min-h-[58px] transition-colors disabled:opacity-60"
                  />
                  <button
                    type="button"
                    onClick={handleAddNewPoint}
                    disabled={!newPointIdea.trim() || isGeneratingNewPoint}
                    className="shrink-0 min-h-[44px] sm:min-h-[58px] px-4 rounded-xl bg-[#1C1C1A] text-[#FBFBF9] text-[13.5px] font-medium inline-flex items-center justify-center gap-1.5 hover:bg-[#32322E] disabled:bg-[#E7E7E2] disabled:text-[#9A9A92] active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
                  >
                    {isGeneratingNewPoint ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>生成中…</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>生成</span>
                      </>
                    )}
                  </button>
                </div>
                {newPointError && (
                  <p role="alert" className="mt-2 text-[12.5px] text-[#8F2D24]">
                    {newPointError}
                  </p>
                )}
              </div>
            </div>

            {archiveError && (
              <div
                role="alert"
                className="mt-5 rounded-2xl bg-[#FDF4F3] border border-[#ECCACA] px-4 py-3 text-[13.5px] text-[#8F2D24]"
              >
                {archiveError}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Sticky Bottom Archive Bar */}
      {step === 'review' && (
        <div className="shrink-0 bg-[#FBFBF9]/95 backdrop-blur-md border-t border-[#E6E6E2] pb-safe">
          <div className="max-w-3xl mx-auto px-4 sm:px-8 h-[64px] flex items-center justify-between gap-3">
            <p className="text-[12.5px] sm:text-[13px] text-[#6E6E68] truncate tabular-nums">
              {stats.kept > 0
                ? `将直接归档 ${stats.kept} 条「观点 — 细节解释」${
                    stats.ignored > 0 ? `（已排除 ${stats.ignored} 条忽略）` : ''
                  }`
                : '至少保留 1 条未忽略的观点才能归档'}
            </p>

            <button
              type="button"
              onClick={handleDirectArchive}
              disabled={stats.kept === 0 || stats.refiningCount > 0 || isGeneratingNewPoint}
              className="shrink-0 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#1C1C1A] text-[#FBFBF9] text-[14px] font-medium inline-flex items-center justify-center gap-2 hover:bg-[#32322E] disabled:opacity-45 active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
            >
              <span>后台归档</span>
            </button>
          </div>
        </div>
      )}
    </motion.div>
  );
}
