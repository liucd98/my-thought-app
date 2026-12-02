import { FileText, Plus } from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { requestArchiveSummary, requestArticleArchiveMeta } from './api';
import {
  ArticleBackgroundArchivePayload,
  ArticleDeconstructView,
} from './components/ArticleDeconstructView';
import { BrandMark } from './components/BrandMark';
import { ChatView } from './components/ChatView';
import { LibraryView } from './components/LibraryView';
import { MemoryView } from './components/MemoryView';
import { MobileBottomNav, Sidebar } from './components/Navigation';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { RecordDetailModal } from './components/RecordDetailModal';
import { RecordsView } from './components/RecordsView';
import { SettingsView } from './components/SettingsView';
import {
  clearDraft,
  generateId,
  loadAgentMemory,
  loadDraft,
  loadRecords,
  loadViewpointDocs,
  saveAgentMemory,
  saveDraft,
  saveRecords,
  saveViewpointDocs,
} from './storage';
import {
  AgentMemoryState,
  ArchiveResult,
  ArticleDeconstructPoint,
  ChatImage,
  ChatMessage,
  DraftSession,
  DynamicMemoryItem,
  MatureViewpointDoc,
  NavTab,
  ThoughtRecord,
} from './types';

function buildProvisionalMetadata(messages: ChatMessage[]) {
  const firstUserText =
    messages.find((m) => m.role === 'user' && m.text.trim())?.text.trim() ?? '';
  const hasImages = messages.some((m) => m.images && m.images.length > 0);
  const title = firstUserText
    ? firstUserText.slice(0, 18).replace(/[。！？,.!?\n]+$/, '')
    : hasImages
      ? '视觉启发随记'
      : '灵感随记';
  const summary = firstUserText
    ? firstUserText.slice(0, 90)
    : '记录了一组外部视觉启发与思考。';
  const tags = hasImages ? ['视觉启发'] : ['随想'];
  return { title, summary, tags };
}

function buildArticlePointsMarkdown(keptPoints: ArticleDeconstructPoint[]): string {
  return keptPoints
    .map((p, idx) => {
      const num = String(idx + 1).padStart(2, '0');
      const heading = p.theme ? `### ${num}. ${p.theme}｜${p.claim}` : `### ${num}. ${p.claim}`;
      return p.context ? `${heading}\n\n${p.context}` : heading;
    })
    .join('\n\n');
}

function finalizeMessagesWithDraft(
  messages: ChatMessage[],
  inputDraft: string,
  pendingImages: ChatImage[]
): ChatMessage[] {
  const cleaned = messages.filter(
    (m) => m.text.trim().length > 0 || (m.images && m.images.length > 0)
  );
  const trimmedInput = inputDraft.trim();
  if (trimmedInput || pendingImages.length > 0) {
    cleaned.push({
      id: generateId(),
      role: 'user',
      text: trimmedInput,
      ...(pendingImages.length > 0 ? { images: pendingImages } : {}),
      timestamp: Date.now(),
    });
  }
  return cleaned;
}

export default function App() {
  const [records, setRecords] = useState<ThoughtRecord[]>(() => loadRecords());
  const [viewpointDocs, setViewpointDocs] = useState<MatureViewpointDoc[]>(() =>
    loadViewpointDocs()
  );
  const [memory, setMemory] = useState<AgentMemoryState>(() => loadAgentMemory());
  const [activeTab, setActiveTab] = useState<NavTab>('records');
  const [selectedLibraryTag, setSelectedLibraryTag] = useState<string | null>(null);
  const [libraryOverlayActive, setLibraryOverlayActive] = useState(false);
  const [openRecord, setOpenRecord] = useState<ThoughtRecord | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [draft, setDraft] = useState<DraftSession | null>(() => loadDraft());
  const [isDeconstructing, setIsDeconstructing] = useState(false);
  const [chatSession, setChatSession] = useState<{
    editingRecordId: string | null;
    originalMessageCount: number;
    messages: ChatMessage[];
    inputDraft: string;
    pendingImages: ChatImage[];
  } | null>(null);

  const memoryRef = useRef(memory);
  memoryRef.current = memory;

  const showToast = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    const saved = saveRecords(records);
    if (!saved) {
      showToast('本地存储空间接近上限，建议先导出 JSON 备份再清理旧图片记录');
    }
  }, [records, showToast]);

  useEffect(() => {
    saveAgentMemory(memory);
  }, [memory]);

  useEffect(() => {
    saveViewpointDocs(viewpointDocs);
  }, [viewpointDocs]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!highlightedId) return;
    const timer = window.setTimeout(() => setHighlightedId(null), 4000);
    return () => window.clearTimeout(timer);
  }, [highlightedId]);

  const applyLearnedMemories = useCallback(
    (newMemories: ArchiveResult['newMemories'], sourceTitle: string, now: number): number => {
      if (!newMemories || newMemories.length === 0) return 0;
      const existingSet = new Set(
        memoryRef.current.dynamicMemories.map((m) => m.content.trim())
      );
      const additions: DynamicMemoryItem[] = newMemories
        .filter((item) => !existingSet.has(item.content.trim()))
        .map((item) => ({
          id: generateId(),
          layer: item.layer,
          content: item.content.trim(),
          sourceTitle,
          pinned: false,
          enabled: true,
          createdAt: now,
        }));

      if (additions.length > 0) {
        setMemory((prev) => {
          const prevSet = new Set(prev.dynamicMemories.map((m) => m.content.trim()));
          const uniqueAdditions = additions.filter((a) => !prevSet.has(a.content));
          if (uniqueAdditions.length === 0) return prev;
          return {
            ...prev,
            dynamicMemories: [...uniqueAdditions, ...prev.dynamicMemories],
            updatedAt: now,
          };
        });
      }
      return additions.length;
    },
    []
  );

  const autoArchiveInBackground = useCallback(
    (
      finalMessages: ChatMessage[],
      editingRecordId: string | null,
      reasonLabel = '正在后台归档'
    ) => {
      if (finalMessages.length === 0) return;

      const now = Date.now();
      const provisional = buildProvisionalMetadata(finalMessages);
      const targetId = editingRecordId ?? generateId();

      // 1. Immediately persist to state & localStorage so content is 100% safe and user can navigate freely
      if (editingRecordId) {
        setRecords((prev) =>
          prev.map((rec) =>
            rec.id === editingRecordId
              ? {
                  ...rec,
                  messages: finalMessages,
                  updatedAt: now,
                  isSummarizing: true,
                }
              : rec
          )
        );
      } else {
        const newRecord: ThoughtRecord = {
          id: targetId,
          title: provisional.title,
          summary: provisional.summary,
          tags: provisional.tags,
          messages: finalMessages,
          createdAt: now,
          updatedAt: now,
          isSummarizing: true,
        };
        setRecords((prev) => [newRecord, ...prev]);
      }

      setHighlightedId(targetId);
      clearDraft();
      setDraft(null);
      showToast(`${reasonLabel}，可自由浏览或继续记录…`);

      // 2. Refine title, tags, summary, viewpoints & memory asynchronously in background
      const currentMem = memoryRef.current;
      const existingMemoryTexts = [
        ...currentMem.dynamicMemories.map((m) => m.content),
        currentMem.identity.profession,
        currentMem.identity.personality,
      ].filter(Boolean);

      requestArchiveSummary(finalMessages, {
        autoLearn: currentMem.enabled && currentMem.autoLearn,
        existingMemories: existingMemoryTexts,
      })
        .then((result) => {
          const doneAt = Date.now();
          const distilledPoints =
            result.points && result.points.length > 0 ? result.points : undefined;
          setRecords((prev) =>
            prev.map((rec) =>
              rec.id === targetId
                ? {
                    ...rec,
                    title: result.title,
                    tags: result.tags,
                    summary: result.summary,
                    ...(distilledPoints ? { points: distilledPoints } : {}),
                    updatedAt: doneAt,
                    isSummarizing: false,
                  }
                : rec
            )
          );
          setOpenRecord((prev) =>
            prev && prev.id === targetId
              ? {
                  ...prev,
                  title: result.title,
                  tags: result.tags,
                  summary: result.summary,
                  ...(distilledPoints ? { points: distilledPoints } : {}),
                  updatedAt: doneAt,
                  isSummarizing: false,
                }
              : prev
          );

          const learnedCount = applyLearnedMemories(result.newMemories, result.title, doneAt);
          showToast(
            learnedCount > 0
              ? `已归档「${result.title}」，并沉淀 ${learnedCount} 条新记忆`
              : `已归档「${result.title}」`
          );
        })
        .catch(() => {
          setRecords((prev) =>
            prev.map((rec) =>
              rec.id === targetId ? { ...rec, isSummarizing: false } : rec
            )
          );
          showToast('已保存对话内容至记录列表');
        });
    },
    [applyLearnedMemories, showToast]
  );

  // Background article archiving: immediately saves finalized viewpoints and closes view while AI generates title/tags/summary in background
  const archiveArticleInBackground = useCallback(
    (payload: ArticleBackgroundArchivePayload) => {
      const now = Date.now();
      const targetId = generateId();
      const provisionalTitle = payload.sourceTitle || '文章观点拆解';
      const provisionalSummary = payload.points
        .slice(0, 2)
        .map((p) => p.claim)
        .join('；');
      const markdownText = buildArticlePointsMarkdown(payload.points);

      const provisionalRecord: ThoughtRecord = {
        id: targetId,
        title: provisionalTitle,
        summary: provisionalSummary,
        tags: ['文章拆解'],
        kind: 'article',
        isSummarizing: true,
        articleMeta: {
          sourceTitle: provisionalTitle,
          sourceUrl: payload.sourceUrl,
          sourceExcerpt: payload.sourceText.slice(0, 2000),
          structuredContent: markdownText,
          missedInsights: [],
          points: payload.points,
        },
        messages: [
          {
            id: generateId(),
            role: 'user',
            text: `拆解文章：《${provisionalTitle}》`,
            timestamp: now - 1000,
          },
          {
            id: generateId(),
            role: 'model',
            text: markdownText,
            timestamp: now,
          },
        ],
        createdAt: now,
        updatedAt: now,
      };

      setRecords((prev) => [provisionalRecord, ...prev]);
      setHighlightedId(targetId);
      setIsDeconstructing(false);
      setActiveTab('records');
      showToast('已进入后台归档，正在整理标题与标签…');

      const currentMem = memoryRef.current;
      const existingMemoryTexts = [
        ...currentMem.dynamicMemories.map((m) => m.content),
        currentMem.identity.profession,
        currentMem.identity.personality,
      ].filter(Boolean);

      requestArticleArchiveMeta({
        sourceTitle: payload.sourceTitle,
        points: payload.points.map((p) => ({
          theme: p.theme,
          claim: p.claim,
          context: p.context,
        })),
        autoLearn: currentMem.enabled && currentMem.autoLearn,
        existingMemories: existingMemoryTexts,
      })
        .then((meta) => {
          const doneAt = Date.now();
          const finalTitle = meta.title || provisionalTitle;
          const finalTags = meta.tags.length > 0 ? meta.tags : ['文章拆解'];
          const finalSummary = meta.summary || provisionalSummary;

          setRecords((prev) =>
            prev.map((rec) =>
              rec.id === targetId
                ? {
                    ...rec,
                    title: finalTitle,
                    tags: finalTags,
                    summary: finalSummary,
                    updatedAt: doneAt,
                    isSummarizing: false,
                  }
                : rec
            )
          );
          setOpenRecord((prev) =>
            prev && prev.id === targetId
              ? {
                  ...prev,
                  title: finalTitle,
                  tags: finalTags,
                  summary: finalSummary,
                  updatedAt: doneAt,
                  isSummarizing: false,
                }
              : prev
          );

          const learnedCount = applyLearnedMemories(meta.newMemories, finalTitle, doneAt);
          showToast(
            learnedCount > 0
              ? `已归档「${finalTitle}」，并沉淀 ${learnedCount} 条新记忆`
              : `已归档「${finalTitle}」`
          );
        })
        .catch(() => {
          setRecords((prev) =>
            prev.map((rec) =>
              rec.id === targetId ? { ...rec, isSummarizing: false } : rec
            )
          );
          showToast(`已归档「${provisionalTitle}」`);
        });
    },
    [applyLearnedMemories, showToast]
  );

  // On app startup: if user closed/refreshed the browser mid-conversation without clicking archive,
  // automatically recover & archive that unarchived draft into Records so nothing is ever lost.
  const didRecoverDraftRef = useRef(false);
  useEffect(() => {
    if (didRecoverDraftRef.current) return;
    didRecoverDraftRef.current = true;

    const savedDraft = loadDraft();
    if (!savedDraft) return;

    const finalMessages = finalizeMessagesWithDraft(
      savedDraft.messages,
      savedDraft.inputDraft,
      savedDraft.pendingImages ?? []
    );

    const originalCount = savedDraft.originalMessageCount ?? 0;
    const hasNewContent = savedDraft.editingRecordId
      ? finalMessages.length > originalCount
      : finalMessages.length > 0;

    if (hasNewContent) {
      autoArchiveInBackground(
        finalMessages,
        savedDraft.editingRecordId,
        '已自动归档上次未完成的灵感'
      );
    } else {
      clearDraft();
      setDraft(null);
    }
  }, [autoArchiveInBackground]);

  const uniqueTagCount = useMemo(() => {
    const set = new Set<string>();
    for (const r of records) {
      for (const t of r.tags) set.add(t);
    }
    return set.size;
  }, [records]);

  const activeMemoryCount = useMemo(
    () => memory.dynamicMemories.filter((m) => m.enabled).length,
    [memory.dynamicMemories]
  );

  const handleOpenNewChat = () => {
    setChatSession({
      editingRecordId: null,
      originalMessageCount: 0,
      messages: [],
      inputDraft: '',
      pendingImages: [],
    });
  };

  const handleResumeDraft = () => {
    if (!draft) {
      handleOpenNewChat();
      return;
    }
    setChatSession({
      editingRecordId: draft.editingRecordId,
      originalMessageCount: draft.originalMessageCount ?? 0,
      messages: draft.messages,
      inputDraft: draft.inputDraft,
      pendingImages: draft.pendingImages ?? [],
    });
  };

  const handleContinueDialogue = (record: ThoughtRecord) => {
    setChatSession({
      editingRecordId: record.id,
      originalMessageCount: record.messages.length,
      messages: record.messages,
      inputDraft: '',
      pendingImages: [],
    });
  };

  const handleDraftChange = useCallback(
    (messages: ChatMessage[], inputDraft: string, pendingImages: ChatImage[]) => {
      if (!chatSession) return;
      if (messages.length === 0 && !inputDraft.trim() && pendingImages.length === 0) {
        clearDraft();
        setDraft(null);
        return;
      }
      const nextDraft: DraftSession = {
        editingRecordId: chatSession.editingRecordId,
        originalMessageCount: chatSession.originalMessageCount,
        messages,
        inputDraft,
        pendingImages,
        updatedAt: Date.now(),
      };
      saveDraft(nextDraft);
      setDraft(nextDraft);
    },
    [chatSession]
  );

  const handleChatBack = (
    messages: ChatMessage[],
    inputDraft: string,
    pendingImages: ChatImage[]
  ) => {
    const editingId = chatSession?.editingRecordId ?? null;
    const originalCount = chatSession?.originalMessageCount ?? 0;
    const finalMessages = finalizeMessagesWithDraft(messages, inputDraft, pendingImages);

    const hasNewContent = editingId
      ? finalMessages.length > originalCount
      : finalMessages.length > 0;

    setChatSession(null);

    if (hasNewContent) {
      setActiveTab('records');
      autoArchiveInBackground(finalMessages, editingId, '退出时已转入后台归档');
    } else {
      clearDraft();
      setDraft(null);
    }
  };

  const handleChatBackgroundArchive = (
    messages: ChatMessage[],
    inputDraft: string,
    pendingImages: ChatImage[]
  ) => {
    const editingId = chatSession?.editingRecordId ?? null;
    const finalMessages = finalizeMessagesWithDraft(messages, inputDraft, pendingImages);

    setChatSession(null);
    setActiveTab('records');

    if (finalMessages.length > 0) {
      autoArchiveInBackground(
        finalMessages,
        editingId,
        editingId ? '正在后台更新追问记录' : '正在后台整理归档'
      );
    } else {
      clearDraft();
      setDraft(null);
    }
  };

  const handleArchived = (result: ArchiveResult, messages: ChatMessage[]) => {
    const now = Date.now();
    const editingId = chatSession?.editingRecordId ?? null;

    const distilledPoints =
      result.points && result.points.length > 0 ? result.points : undefined;

    if (editingId) {
      setRecords((prev) =>
        prev.map((rec) =>
          rec.id === editingId
            ? {
                ...rec,
                title: result.title,
                tags: result.tags,
                summary: result.summary,
                ...(distilledPoints ? { points: distilledPoints } : {}),
                messages,
                updatedAt: now,
                isSummarizing: false,
              }
            : rec
        )
      );
      setHighlightedId(editingId);
    } else {
      const newId = generateId();
      const newRecord: ThoughtRecord = {
        id: newId,
        title: result.title,
        summary: result.summary,
        tags: result.tags,
        ...(distilledPoints ? { points: distilledPoints } : {}),
        messages,
        createdAt: now,
        updatedAt: now,
        isSummarizing: false,
      };
      setRecords((prev) => [newRecord, ...prev]);
      setHighlightedId(newId);
    }

    const learnedCount = applyLearnedMemories(result.newMemories, result.title, now);

    const baseMsg = editingId ? '已更新并归档本次追问' : '灵感已总结并归档';
    showToast(
      learnedCount > 0 ? `${baseMsg}，并沉淀 ${learnedCount} 条新记忆` : baseMsg
    );

    clearDraft();
    setDraft(null);
    setChatSession(null);
    setActiveTab('records');
  };

  const handleUpdateRecord = (updated: ThoughtRecord) => {
    setRecords((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    setOpenRecord(updated);
    showToast('已保存修改');
  };

  const handleDeleteRecord = (id: string) => {
    setRecords((prev) => prev.filter((r) => r.id !== id));
    showToast('已删除该条记录');
  };

  const handleSelectTagFromAnywhere = (tag: string) => {
    setSelectedLibraryTag(tag);
    setActiveTab('library');
  };

  const handleCreateViewpointDoc = (doc: MatureViewpointDoc) => {
    setViewpointDocs((prev) => [doc, ...prev]);
  };

  const handleUpdateViewpointDoc = (updated: MatureViewpointDoc) => {
    setViewpointDocs((prev) =>
      prev
        .map((d) => (d.id === updated.id ? updated : d))
        .sort((a, b) => b.updatedAt - a.updatedAt)
    );
  };

  const handleDeleteViewpointDoc = (docId: string) => {
    setViewpointDocs((prev) => prev.filter((d) => d.id !== docId));
    showToast('已删除该份观点文档');
  };

  const handleImportBackup = (
    importedRecords: ThoughtRecord[],
    importedMemory: AgentMemoryState | null,
    importedViewpointDocs: MatureViewpointDoc[] = []
  ) => {
    let addedRecords = 0;
    if (importedRecords.length > 0) {
      const existingIds = new Set(records.map((r) => r.id));
      const newRecords = importedRecords.filter((item) => !existingIds.has(item.id));
      addedRecords = newRecords.length;
      if (addedRecords > 0) {
        setRecords((prev) => {
          const prevIds = new Set(prev.map((r) => r.id));
          const merged = [...prev, ...newRecords.filter((r) => !prevIds.has(r.id))];
          return merged.sort((a, b) => b.createdAt - a.createdAt);
        });
      }
    }

    let addedDocs = 0;
    if (importedViewpointDocs.length > 0) {
      const existingDocIds = new Set(viewpointDocs.map((d) => d.id));
      const newDocs = importedViewpointDocs.filter((d) => !existingDocIds.has(d.id));
      addedDocs = newDocs.length;
      if (addedDocs > 0) {
        setViewpointDocs((prev) => {
          const prevIds = new Set(prev.map((d) => d.id));
          const merged = [...prev, ...newDocs.filter((d) => !prevIds.has(d.id))];
          return merged.sort((a, b) => b.updatedAt - a.updatedAt);
        });
      }
    }

    if (importedMemory) {
      setMemory((prev) => {
        const existingContents = new Set(prev.dynamicMemories.map((m) => m.content.trim()));
        const mergedDynamic = [...prev.dynamicMemories];
        for (const m of importedMemory.dynamicMemories) {
          if (!existingContents.has(m.content.trim())) {
            mergedDynamic.push(m);
            existingContents.add(m.content.trim());
          }
        }
        return {
          ...importedMemory,
          identity: {
            profession: importedMemory.identity.profession || prev.identity.profession,
            personality: importedMemory.identity.personality || prev.identity.personality,
            focusAreas: importedMemory.identity.focusAreas || prev.identity.focusAreas,
            background: importedMemory.identity.background || prev.identity.background,
          },
          dynamicMemories: mergedDynamic,
          updatedAt: Date.now(),
        };
      });
    }

    const parts: string[] = [];
    if (addedRecords > 0) parts.push(`${addedRecords} 条灵感记录`);
    if (addedDocs > 0) parts.push(`${addedDocs} 份成熟观点文档`);
    if (importedMemory) parts.push('Agent 多层记忆');

    if (parts.length > 0) {
      showToast(`已导入 ${parts.join('、')}`);
    } else {
      showToast('备份中的记录与文档已全部存在');
    }
  };

  const handleClearAll = () => {
    setRecords([]);
    setViewpointDocs([]);
    clearDraft();
    setDraft(null);
    setSelectedLibraryTag(null);
    showToast('已清空全部本地记录与观点文档');
  };

  const showFloatingActions =
    !chatSession && !isDeconstructing && !(activeTab === 'library' && libraryOverlayActive);

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-dvh editorial-canvas text-[#181715] flex flex-col md:flex-row">
        <Sidebar
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          onNewInspiration={handleOpenNewChat}
          onDeconstructArticle={() => setIsDeconstructing(true)}
          recordCount={records.length}
          tagCount={uniqueTagCount}
          activeMemoryCount={activeMemoryCount}
        />

        <div className="flex-1 min-w-0 flex flex-col">
          {/* Mobile Standalone-Safe Translucent Top Bar */}
          <header className="md:hidden sticky top-0 z-20 pt-safe bg-[#F4F2EC]/86 backdrop-blur-xl border-b border-[#181715]/[0.065]">
            <div className="h-[52px] px-4 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setActiveTab('records')}
                className="inline-flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#181715]/20 rounded-lg cursor-pointer"
              >
                <BrandMark size="sm" />
                <span className="font-editorial text-[18px] font-semibold tracking-[-0.015em] text-[#181715] whitespace-nowrap">
                  思绪
                </span>
              </button>

              <div className="flex items-center gap-2.5 shrink-0">
                <PWAInstallButton variant="compact" />
                <span className="text-[12px] text-[#848078] tabular-nums whitespace-nowrap">
                  {records.length} 灵感 · {activeMemoryCount} 记忆
                </span>
              </div>
            </div>
          </header>

          <main className="flex-1">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -5 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              >
                {activeTab === 'records' && (
                  <RecordsView
                    records={records}
                    highlightedId={highlightedId}
                    draft={draft}
                    onOpenRecord={setOpenRecord}
                    onSelectTag={handleSelectTagFromAnywhere}
                    onNewInspiration={handleOpenNewChat}
                    onDeconstructArticle={() => setIsDeconstructing(true)}
                    onResumeDraft={handleResumeDraft}
                  />
                )}

                {activeTab === 'library' && (
                  <LibraryView
                    records={records}
                    viewpointDocs={viewpointDocs}
                    selectedTag={selectedLibraryTag}
                    onSelectTag={setSelectedLibraryTag}
                    onOpenRecord={setOpenRecord}
                    onCreateViewpointDoc={handleCreateViewpointDoc}
                    onUpdateViewpointDoc={handleUpdateViewpointDoc}
                    onDeleteViewpointDoc={handleDeleteViewpointDoc}
                    onNewInspiration={handleOpenNewChat}
                    onNotify={showToast}
                    onSelectionBarChange={setLibraryOverlayActive}
                  />
                )}

                {activeTab === 'memory' && (
                  <MemoryView
                    memory={memory}
                    records={records}
                    onChangeMemory={setMemory}
                    onNotify={showToast}
                  />
                )}

                {activeTab === 'settings' && (
                  <SettingsView
                    records={records}
                    viewpointDocs={viewpointDocs}
                    memory={memory}
                    onImportBackup={handleImportBackup}
                    onClearAll={handleClearAll}
                    onNotify={showToast}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </main>
        </div>

        {/* Peer-level Creation Actions: Mobile Thumb-Zone Dual Action Dock + Desktop Floating Button */}
        <AnimatePresence>
          {showFloatingActions && (
            <>
              {/* Mobile peer-level dual-action floating dock above MobileBottomNav (safe-area aware) */}
              <motion.div
                key="mobile-action-dock"
                initial={{ opacity: 0, y: 18, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 16, scale: 0.97 }}
                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                className="md:hidden fixed bottom-[calc(64px+env(safe-area-inset-bottom,0px))] left-4 right-4 z-30 pointer-events-none flex justify-center"
              >
                <div className="pointer-events-auto w-full max-w-sm p-1.5 rounded-[20px] bg-[#FCFBF8]/92 backdrop-blur-xl border border-[#181715]/[0.09] shadow-[0_14px_34px_-8px_rgba(24,23,21,0.18)] grid grid-cols-2 gap-1.5">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onClick={() => setIsDeconstructing(true)}
                    className="min-h-[44px] px-3 py-2 rounded-[14px] bg-white border border-[#181715]/[0.08] text-[#181715] text-[13.5px] font-medium inline-flex items-center justify-center gap-1.5 hover:border-[#181715]/30 transition-colors cursor-pointer whitespace-nowrap shadow-[0_1px_2px_rgba(24,23,21,0.03)]"
                  >
                    <FileText className="w-4 h-4 shrink-0 text-[#3D5A4C]" strokeWidth={2} />
                    <span>拆解文章/观点</span>
                  </motion.button>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onClick={handleOpenNewChat}
                    className="btn-ink min-h-[44px] px-3 py-2 rounded-[14px] text-[13.5px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4 shrink-0" strokeWidth={2.2} />
                    <span>新建灵感</span>
                  </motion.button>
                </div>
              </motion.div>

              {/* Desktop quick-create button */}
              <motion.button
                key="desktop-fab"
                type="button"
                initial={{ opacity: 0, y: 16, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 14, scale: 0.95 }}
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.96 }}
                transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                onClick={handleOpenNewChat}
                className="btn-ink hidden md:inline-flex fixed bottom-8 right-8 z-30 min-h-[48px] px-5 py-3 rounded-full text-[14.5px] font-medium transition-colors items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-[18px] h-[18px] shrink-0" strokeWidth={2.2} />
                <span>新建灵感</span>
              </motion.button>
            </>
          )}
        </AnimatePresence>

        {!chatSession && !isDeconstructing && (
          <MobileBottomNav activeTab={activeTab} onSelectTab={setActiveTab} />
        )}

        <AnimatePresence>
          {isDeconstructing && (
            <ArticleDeconstructView
              key="article-deconstruct-overlay"
              memory={memory}
              records={records}
              onClose={() => setIsDeconstructing(false)}
              onArchiveInBackground={archiveArticleInBackground}
            />
          )}
        </AnimatePresence>

        <AnimatePresence>
          {chatSession && (
            <ChatView
              key="chat-overlay"
              initialMessages={chatSession.messages}
              initialInput={chatSession.inputDraft}
              initialPendingImages={chatSession.pendingImages}
              isContinuingExisting={Boolean(chatSession.editingRecordId)}
              memory={memory}
              records={records}
              onUpdateMemory={setMemory}
              onBack={handleChatBack}
              onBackgroundArchive={handleChatBackgroundArchive}
              onDraftChange={handleDraftChange}
              onArchived={handleArchived}
            />
          )}
        </AnimatePresence>

        <RecordDetailModal
          record={openRecord}
          onClose={() => setOpenRecord(null)}
          onUpdateRecord={handleUpdateRecord}
          onDeleteRecord={handleDeleteRecord}
          onContinueDialogue={handleContinueDialogue}
          onTagClick={handleSelectTagFromAnywhere}
        />

        <OfflineIndicator />

        <AnimatePresence>
          {toast && (
            <motion.div
              key={toast}
              initial={{ opacity: 0, y: -14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 460, damping: 32 }}
              role="status"
              aria-live="polite"
              className="fixed top-[calc(1rem+env(safe-area-inset-top,0px))] left-1/2 -translate-x-1/2 z-[65] px-4 py-2.5 rounded-2xl bg-[#181715] text-[#FAF8F3] text-[13.5px] shadow-[0_14px_34px_rgba(24,23,21,0.24)] border border-white/[0.08] whitespace-nowrap max-w-[92vw] truncate"
            >
              {toast}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
