import { Plus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { requestArchiveSummary } from './api';
import { ArticleDeconstructView } from './components/ArticleDeconstructView';
import { ChatView } from './components/ChatView';
import { LibraryView } from './components/LibraryView';
import { MemoryView } from './components/MemoryView';
import { MobileBottomNav, Sidebar } from './components/Navigation';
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
  ArticleSynthesizeResult,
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
      reasonLabel = '退出时已自动归档'
    ) => {
      if (finalMessages.length === 0) return;

      const now = Date.now();
      const provisional = buildProvisionalMetadata(finalMessages);
      const targetId = editingRecordId ?? generateId();

      // 1. Immediately persist to state & localStorage so content is 100% safe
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
      showToast(`${reasonLabel}，正在整理标题与标签…`);

      // 2. Refine title, tags, summary & memory asynchronously in background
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
              ? `已自动归档「${result.title}」，并沉淀 ${learnedCount} 条新记忆`
              : `已自动归档「${result.title}」`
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
      autoArchiveInBackground(finalMessages, editingId, '退出时已自动归档');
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

  const handleArticleDeconstructComplete = (
    record: ThoughtRecord,
    newMemories: ArticleSynthesizeResult['newMemories']
  ) => {
    setRecords((prev) => [record, ...prev]);
    setHighlightedId(record.id);
    const learnedCount = applyLearnedMemories(newMemories, record.title, record.createdAt);
    showToast(
      learnedCount > 0
        ? `已归档「${record.title}」，并沉淀 ${learnedCount} 条新记忆`
        : `已归档「${record.title}」`
    );
    setIsDeconstructing(false);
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

  return (
    <div className="min-h-dvh bg-[#F7F7F5] text-[#1C1C1A] flex flex-col md:flex-row">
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
        <header className="md:hidden sticky top-0 z-20 h-[50px] bg-[#F7F7F5]/92 backdrop-blur-md border-b border-[#E8E8E4] px-4 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setActiveTab('records')}
            className="font-editorial text-[18px] font-semibold tracking-tight text-[#1C1C1A] whitespace-nowrap"
          >
            思绪
          </button>
          <span className="text-[12px] text-[#8A8A82] tabular-nums whitespace-nowrap">
            {records.length} 灵感 · {activeMemoryCount} 记忆
          </span>
        </header>

        <main className="flex-1">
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
        </main>
      </div>

      {!chatSession && !isDeconstructing && (
        <>
          {!(activeTab === 'library' && libraryOverlayActive) && (
            <button
              type="button"
              onClick={handleOpenNewChat}
              className="fixed bottom-[72px] right-4 md:bottom-8 md:right-8 z-30 min-h-[48px] px-5 py-3 rounded-full bg-[#1C1C1A] text-[#FBFBF9] text-[14.5px] font-medium shadow-[0_8px_24px_rgba(28,28,26,0.18)] hover:bg-[#32322E] active:scale-[0.97] transition-all inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-[18px] h-[18px] shrink-0" strokeWidth={2.2} />
              <span>新建灵感</span>
            </button>
          )}

          <MobileBottomNav activeTab={activeTab} onSelectTab={setActiveTab} />
        </>
      )}

      {isDeconstructing && (
        <ArticleDeconstructView
          memory={memory}
          records={records}
          onClose={() => setIsDeconstructing(false)}
          onComplete={handleArticleDeconstructComplete}
        />
      )}

      {chatSession && (
        <ChatView
          initialMessages={chatSession.messages}
          initialInput={chatSession.inputDraft}
          initialPendingImages={chatSession.pendingImages}
          isContinuingExisting={Boolean(chatSession.editingRecordId)}
          memory={memory}
          records={records}
          onUpdateMemory={setMemory}
          onBack={handleChatBack}
          onDraftChange={handleDraftChange}
          onArchived={handleArchived}
        />
      )}

      <RecordDetailModal
        record={openRecord}
        onClose={() => setOpenRecord(null)}
        onUpdateRecord={handleUpdateRecord}
        onDeleteRecord={handleDeleteRecord}
        onContinueDialogue={handleContinueDialogue}
        onTagClick={handleSelectTagFromAnywhere}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[60] px-4 py-2.5 rounded-xl bg-[#1C1C1A] text-[#FBFBF9] text-[13.5px] shadow-lg whitespace-nowrap max-w-[92vw] truncate"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
