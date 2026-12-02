import {
  AgentMemoryState,
  ChatMemoryPayload,
  DraftSession,
  DynamicMemoryItem,
  ExportPayload,
  LibraryViewpointItem,
  LogicChainStage,
  LogicChainStep,
  MatureViewpointDoc,
  MemoryLayerType,
  StylePreset,
  ThoughtRecord,
  VerbosityLevel,
  ViewpointVersionSnapshot,
} from './types';

const RECORDS_STORAGE_KEY = 'sixu_thought_records_v1';
const DRAFT_STORAGE_KEY = 'sixu_active_draft_v1';
const MEMORY_STORAGE_KEY = 'sixu_agent_memory_v1';
const VIEWPOINT_DOCS_STORAGE_KEY = 'sixu_viewpoint_docs_v1';

const SEED_RECORDS: ThoughtRecord[] = [
  {
    id: 'seed-focus-friction',
    title: '减少选择成本，比提升意志力更可靠',
    summary:
      '很多时候拖延不是因为缺乏动力，而是启动前的决策阻力过高。把日常高频动作固定成默认路径，比反复动员意志力更能维持长期节律。',
    tags: ['习惯设计', '决策摩擦', '个人效率'],
    points: [
      {
        id: 'seed-pt-1',
        theme: '拆开决策与执行',
        claim: '拖延往往不是缺少意志力，而是把“决定做什么”和“立刻动手”混在了一起',
        context:
          '每天早上打开电脑先纠结二十分钟做什么，本身就在快速消耗精力。前一天收尾时就锁死次日第一个动作，能把启动阻力降到最低。',
      },
      {
        id: 'seed-pt-2',
        theme: '把第一步压小',
        claim: '任务越模糊启动门槛越高，把目标改成极小动作才能破冰',
        context:
          '与其写“完成方案”，不如只规定“先列出三个反对意见”。只要动作小到无法拒绝，进入状态就会自然得多。',
      },
    ],
    createdAt: Date.now() - 1000 * 60 * 60 * 14,
    updatedAt: Date.now() - 1000 * 60 * 60 * 14,
    messages: [
      {
        id: 'm-101',
        role: 'user',
        text: '最近发现每天早上打开电脑，光想先做哪件事就要耗掉二十分钟，最后干脆刷手机去了。我在想是不是自己的自律出了问题。',
        timestamp: Date.now() - 1000 * 60 * 60 * 14 - 120000,
      },
      {
        id: 'm-102',
        role: 'model',
        text: '这通常不是自律缺口，而是你把“决定做什么”和“开始执行”混在了同一时段。前一天收尾时就锁死次日第一个动作，如果明天早上依然卡住，那问题就不再是选择，而是你根本在逃避那件任务本身。',
        timestamp: Date.now() - 1000 * 60 * 60 * 14 - 90000,
      },
      {
        id: 'm-103',
        role: 'user',
        text: '确实，往往拖着不开始的那件事，都是定义最模糊、不知道第一步该写什么的文档。',
        timestamp: Date.now() - 1000 * 60 * 60 * 14 - 45000,
      },
      {
        id: 'm-104',
        role: 'model',
        text: '模糊才是真正的摩擦力来源。与其制定“写完方案”，不如只规定“列出三个反对意见”，把启动门槛压到无法拒绝的尺度。',
        timestamp: Date.now() - 1000 * 60 * 60 * 14 - 15000,
      },
    ],
  },
  {
    id: 'seed-tool-minimalism',
    title: '好工具应当隐退到思考之后',
    summary:
      '过度打磨笔记系统的分类体系，容易沦为“整理癖带来的勤奋幻觉”。真正有价值的记录工具应该缩短念头闪现到落笔之间的距离。',
    tags: ['笔记方法', '极简主义', '思维工具'],
    points: [
      {
        id: 'seed-pt-3',
        theme: '警惕整理幻觉',
        claim: '折腾模板和看板会带来廉价掌控感，反而挤占真正的思考与记录',
        context:
          '搭好复杂书架不等于产出了思想。如果一张纯文本便签都留不住你的念头，换再强的数据库也只是在装修空房间。',
      },
    ],
    createdAt: Date.now() - 1000 * 60 * 60 * 52,
    updatedAt: Date.now() - 1000 * 60 * 60 * 52,
    messages: [
      {
        id: 'm-201',
        role: 'user',
        text: '之前用过很多复杂的双链笔记软件，花了大量时间折腾模板、属性和看板，结果真正记下来的想法反而变少了。',
        timestamp: Date.now() - 1000 * 60 * 60 * 52 - 180000,
      },
      {
        id: 'm-202',
        role: 'model',
        text: '整理框架会给人一种廉价的掌控感，让你误以为“搭好书架”等于“产出思想”。反过来想，如果一张只能写纯文本的便签都装不下你的思考，换再强的数据库也只是在装修空房间。',
        timestamp: Date.now() - 1000 * 60 * 60 * 52 - 120000,
      },
    ],
  },
];

export const DEFAULT_AGENT_MEMORY: AgentMemoryState = {
  enabled: true,
  autoLearn: true,
  identity: {
    profession: '',
    personality: '',
    focusAreas: '',
    background: '',
  },
  style: {
    preset: 'pragmatic',
    verbosity: 'ultra_short',
    customDirectives: '简单易读，像说话一样，不要反驳型人格',
    avoidList: '不要空泛、难读',
  },
  dynamicMemories: [
    {
      id: 'seed-mem-1',
      layer: 'pattern',
      content: '更相信通过降低启动摩擦力来改变行为，而非单纯依赖意志力。',
      sourceTitle: '减少选择成本，比提升意志力更可靠',
      pinned: false,
      enabled: true,
      createdAt: Date.now() - 1000 * 60 * 60 * 14,
    },
    {
      id: 'seed-mem-2',
      layer: 'preference',
      content: '反感过度形式化的工具与流程，偏好克制、直抵本质的表达方式。',
      sourceTitle: '好工具应当隐退到思考之后',
      pinned: false,
      enabled: true,
      createdAt: Date.now() - 1000 * 60 * 60 * 52,
    },
  ],
  updatedAt: Date.now(),
};

const VALID_PRESETS: StylePreset[] = ['sharp', 'socratic', 'structural', 'pragmatic'];
const VALID_VERBOSITY: VerbosityLevel[] = ['ultra_short', 'concise', 'balanced'];
const VALID_LAYERS: MemoryLayerType[] = ['identity', 'trait', 'preference', 'pattern'];

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

export function loadRecords(): ThoughtRecord[] {
  try {
    const raw = localStorage.getItem(RECORDS_STORAGE_KEY);
    if (raw === null) {
      localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(SEED_RECORDS));
      return SEED_RECORDS;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is ThoughtRecord =>
          Boolean(item) &&
          typeof item.id === 'string' &&
          typeof item.title === 'string' &&
          Array.isArray(item.messages)
      )
      .sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

export function saveRecords(records: ThoughtRecord[]): boolean {
  const sorted = [...records]
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(({ isSummarizing: _ignored, ...rest }) => rest);
  try {
    localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(sorted));
    return true;
  } catch {
    return false;
  }
}

export function normalizeAgentMemory(raw: unknown): AgentMemoryState {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_AGENT_MEMORY, updatedAt: Date.now() };
  }
  const obj = raw as Partial<AgentMemoryState>;
  const identity = obj.identity ?? ({} as Partial<AgentMemoryState['identity']>);
  const style = obj.style ?? ({} as Partial<AgentMemoryState['style']>);

  const dynamicMemories: DynamicMemoryItem[] = Array.isArray(obj.dynamicMemories)
    ? obj.dynamicMemories
        .filter((item) => item && typeof item === 'object' && typeof item.content === 'string')
        .map((item) => ({
          id: typeof item.id === 'string' && item.id ? item.id : generateId(),
          layer: VALID_LAYERS.includes(item.layer) ? item.layer : 'pattern',
          content: item.content.trim().slice(0, 200),
          sourceTitle: typeof item.sourceTitle === 'string' ? item.sourceTitle : '手动添加',
          pinned: Boolean(item.pinned),
          enabled: item.enabled !== false,
          createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
        }))
        .filter((item) => item.content.length > 0)
    : [];

  return {
    enabled: obj.enabled !== false,
    autoLearn: obj.autoLearn !== false,
    identity: {
      profession: typeof identity.profession === 'string' ? identity.profession : '',
      personality: typeof identity.personality === 'string' ? identity.personality : '',
      focusAreas: typeof identity.focusAreas === 'string' ? identity.focusAreas : '',
      background: typeof identity.background === 'string' ? identity.background : '',
    },
    style: {
      preset: VALID_PRESETS.includes(style.preset as StylePreset)
        ? (style.preset as StylePreset)
        : DEFAULT_AGENT_MEMORY.style.preset,
      verbosity: VALID_VERBOSITY.includes(style.verbosity as VerbosityLevel)
        ? (style.verbosity as VerbosityLevel)
        : DEFAULT_AGENT_MEMORY.style.verbosity,
      customDirectives:
        typeof style.customDirectives === 'string'
          ? style.customDirectives
          : DEFAULT_AGENT_MEMORY.style.customDirectives,
      avoidList:
        typeof style.avoidList === 'string'
          ? style.avoidList
          : DEFAULT_AGENT_MEMORY.style.avoidList,
    },
    dynamicMemories,
    updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : Date.now(),
  };
}

export function loadAgentMemory(): AgentMemoryState {
  try {
    const raw = localStorage.getItem(MEMORY_STORAGE_KEY);
    if (raw === null) {
      localStorage.setItem(MEMORY_STORAGE_KEY, JSON.stringify(DEFAULT_AGENT_MEMORY));
      return DEFAULT_AGENT_MEMORY;
    }
    const normalized = normalizeAgentMemory(JSON.parse(raw));
    // Upgrade untouched legacy empty style defaults to the new recommended style defaults
    if (
      normalized.style.preset === 'sharp' &&
      normalized.style.verbosity === 'concise' &&
      !normalized.style.customDirectives.trim() &&
      !normalized.style.avoidList.trim()
    ) {
      const upgraded: AgentMemoryState = {
        ...normalized,
        style: { ...DEFAULT_AGENT_MEMORY.style },
      };
      localStorage.setItem(MEMORY_STORAGE_KEY, JSON.stringify(upgraded));
      return upgraded;
    }
    return normalized;
  } catch {
    return DEFAULT_AGENT_MEMORY;
  }
}

export function saveAgentMemory(memory: AgentMemoryState): void {
  try {
    localStorage.setItem(MEMORY_STORAGE_KEY, JSON.stringify(memory));
  } catch {
    // Ignore storage quota errors
  }
}

export function buildChatMemoryPayload(
  memory: AgentMemoryState,
  records: ThoughtRecord[]
): ChatMemoryPayload {
  const activeMemories = memory.dynamicMemories
    .filter((m) => m.enabled)
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt - a.createdAt)
    .slice(0, 16)
    .map((m) => ({
      layer: m.layer,
      content: m.content,
      pinned: m.pinned,
    }));

  const recentThoughts = records.slice(0, 5).map((r) => ({
    title: r.title,
    summary: r.summary,
    tags: r.tags,
  }));

  return {
    enabled: memory.enabled,
    identity: memory.identity,
    style: memory.style,
    dynamicMemories: activeMemories,
    recentThoughts,
  };
}

export function loadDraft(): DraftSession | null {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DraftSession;
    if (!parsed || !Array.isArray(parsed.messages)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveDraft(draft: DraftSession): void {
  try {
    localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage quota issues for transient drafts
  }
}

export function clearDraft(): void {
  try {
    localStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

const VALID_STAGES: LogicChainStage[] = ['premise', 'deduction', 'conclusion'];

function normalizeLogicChain(raw: unknown): LogicChainStep[] {
  if (!Array.isArray(raw)) return [];
  const stageDefaultLabels: Record<LogicChainStage, string> = {
    premise: '前提 / 观察',
    deduction: '逻辑推演',
    conclusion: '核心结论',
  };
  return raw
    .filter((item) => item && typeof item === 'object' && typeof (item as { title?: unknown }).title === 'string')
    .map((item) => {
      const obj = item as Partial<LogicChainStep>;
      const stage: LogicChainStage = VALID_STAGES.includes(obj.stage as LogicChainStage)
        ? (obj.stage as LogicChainStage)
        : 'deduction';
      return {
        stage,
        label:
          typeof obj.label === 'string' && obj.label.trim()
            ? obj.label.trim()
            : stageDefaultLabels[stage],
        title: (obj.title ?? '').trim(),
        detail: typeof obj.detail === 'string' ? obj.detail.trim() : '',
      };
    })
    .filter((s) => s.title.length > 0);
}

export function normalizeViewpointDocs(raw: unknown): MatureViewpointDoc[] {
  if (!Array.isArray(raw)) return [];
  const validDocs: MatureViewpointDoc[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const doc = item as Partial<MatureViewpointDoc>;
    if (!Array.isArray(doc.versions) || doc.versions.length === 0) continue;

    const cleanVersions: ViewpointVersionSnapshot[] = [];
    for (const v of doc.versions) {
      if (!v || typeof v !== 'object' || !v.content || typeof v.content !== 'object') continue;
      const content = v.content;
      const title = typeof content.title === 'string' ? content.title.trim() : '';
      const coreProposition =
        typeof content.coreProposition === 'string' ? content.coreProposition.trim() : '';
      if (!title || !coreProposition) continue;

      const tags = Array.isArray(content.tags)
        ? content.tags
            .map((t) => String(t).replace(/^#+/, '').trim())
            .filter(Boolean)
            .slice(0, 3)
        : [];
      const reasoningChain = normalizeLogicChain(content.reasoningChain);
      const gapsAndEvolution = Array.isArray(content.gapsAndEvolution)
        ? content.gapsAndEvolution.map((g) => String(g).trim()).filter(Boolean)
        : [];

      const addedRecords = Array.isArray(v.addedRecords)
        ? v.addedRecords
            .filter((r) => r && typeof r === 'object' && typeof r.title === 'string')
            .map((r) => ({
              recordId: typeof r.recordId === 'string' ? r.recordId : '',
              ...(typeof r.pointId === 'string' && r.pointId.trim()
                ? { pointId: r.pointId.trim() }
                : {}),
              title: r.title.trim(),
            }))
            .filter((r) => r.title.length > 0)
        : [];

      cleanVersions.push({
        version: typeof v.version === 'number' && v.version >= 1 ? v.version : cleanVersions.length + 1,
        savedAt: typeof v.savedAt === 'number' ? v.savedAt : Date.now(),
        content: {
          title,
          tags: tags.length > 0 ? tags : ['观点框架'],
          coreProposition,
          reasoningChain,
          gapsAndEvolution,
        },
        addedRecords,
        ...(typeof v.addedNote === 'string' && v.addedNote.trim()
          ? { addedNote: v.addedNote.trim() }
          : {}),
        ...(typeof v.changeSummary === 'string' && v.changeSummary.trim()
          ? { changeSummary: v.changeSummary.trim() }
          : {}),
      });
    }

    if (cleanVersions.length === 0) continue;
    cleanVersions.sort((a, b) => b.version - a.version);
    const latest = cleanVersions[0];
    const earliest = cleanVersions[cleanVersions.length - 1];

    validDocs.push({
      id: typeof doc.id === 'string' && doc.id ? doc.id : generateId(),
      currentVersion: latest.version,
      versions: cleanVersions,
      createdAt: typeof doc.createdAt === 'number' ? doc.createdAt : earliest.savedAt,
      updatedAt: typeof doc.updatedAt === 'number' ? doc.updatedAt : latest.savedAt,
    });
  }

  return validDocs.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function loadViewpointDocs(): MatureViewpointDoc[] {
  try {
    const raw = localStorage.getItem(VIEWPOINT_DOCS_STORAGE_KEY);
    if (!raw) return [];
    return normalizeViewpointDocs(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveViewpointDocs(docs: MatureViewpointDoc[]): boolean {
  const sorted = [...docs].sort((a, b) => b.updatedAt - a.updatedAt);
  try {
    localStorage.setItem(VIEWPOINT_DOCS_STORAGE_KEY, JSON.stringify(sorted));
    return true;
  } catch {
    return false;
  }
}

export function estimateStorageBytes(
  records: ThoughtRecord[],
  memory?: AgentMemoryState,
  viewpointDocs?: MatureViewpointDoc[]
): number {
  const serialized = JSON.stringify({ records, memory, viewpointDocs });
  try {
    return new Blob([serialized]).size;
  } catch {
    return serialized.length * 2;
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function exportRecordsToJson(
  records: ThoughtRecord[],
  memory: AgentMemoryState,
  viewpointDocs: MatureViewpointDoc[] = []
): void {
  const payload: ExportPayload = {
    app: '思绪 · 极简灵感笔记',
    version: 3,
    exportedAt: new Date().toISOString(),
    count: records.length,
    records,
    viewpointDocs,
    memory,
  };

  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  const now = new Date();
  const datePart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;

  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `sixu-thoughts-backup-${datePart}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function parseImportedBackup(rawJson: string): {
  records: ThoughtRecord[];
  viewpointDocs: MatureViewpointDoc[];
  memory: AgentMemoryState | null;
} {
  const parsed = JSON.parse(rawJson);
  const candidateList: unknown = Array.isArray(parsed) ? parsed : parsed?.records;

  const validRecords: ThoughtRecord[] = [];
  if (Array.isArray(candidateList)) {
    for (const item of candidateList) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Partial<ThoughtRecord>;
      if (typeof rec.title !== 'string' || !Array.isArray(rec.messages)) continue;

      const cleanMessages = rec.messages
        .filter(
          (m) =>
            m &&
            typeof m === 'object' &&
            (m.role === 'user' || m.role === 'model') &&
            typeof m.text === 'string'
        )
        .map((m) => {
          const validImages = Array.isArray(m.images)
            ? m.images
                .filter(
                  (img) =>
                    img &&
                    typeof img === 'object' &&
                    typeof img.dataUrl === 'string' &&
                    img.dataUrl.startsWith('data:image/')
                )
                .map((img) => ({
                  id: typeof img.id === 'string' ? img.id : generateId(),
                  dataUrl: img.dataUrl,
                  mimeType: typeof img.mimeType === 'string' ? img.mimeType : 'image/jpeg',
                  name: typeof img.name === 'string' ? img.name : undefined,
                }))
            : [];
          return {
            id: typeof m.id === 'string' ? m.id : generateId(),
            role: m.role,
            text: m.text,
            ...(validImages.length > 0 ? { images: validImages } : {}),
            timestamp: typeof m.timestamp === 'number' ? m.timestamp : Date.now(),
          };
        });

      if (cleanMessages.length === 0) continue;

      const createdAt = typeof rec.createdAt === 'number' ? rec.createdAt : Date.now();
      const rawArticleMeta =
        rec.articleMeta && typeof rec.articleMeta === 'object' ? rec.articleMeta : undefined;
      const validArticleMeta =
        rawArticleMeta && typeof rawArticleMeta.structuredContent === 'string'
          ? {
              sourceTitle:
                typeof rawArticleMeta.sourceTitle === 'string'
                  ? rawArticleMeta.sourceTitle
                  : undefined,
              sourceUrl:
                typeof rawArticleMeta.sourceUrl === 'string' &&
                /^https?:\/\//i.test(rawArticleMeta.sourceUrl)
                  ? rawArticleMeta.sourceUrl
                  : undefined,
              sourceExcerpt:
                typeof rawArticleMeta.sourceExcerpt === 'string'
                  ? rawArticleMeta.sourceExcerpt
                  : '',
              structuredContent: rawArticleMeta.structuredContent,
              missedInsights: Array.isArray(rawArticleMeta.missedInsights)
                ? rawArticleMeta.missedInsights.map((s) => String(s)).filter(Boolean)
                : [],
              points: Array.isArray(rawArticleMeta.points)
                ? rawArticleMeta.points
                    .filter((p) => p && typeof p === 'object' && typeof p.claim === 'string')
                    .map((p) => ({
                      id: typeof p.id === 'string' ? p.id : generateId(),
                      ...(typeof p.theme === 'string' && p.theme.trim()
                        ? { theme: p.theme.trim() }
                        : {}),
                      claim: p.claim,
                      context: typeof p.context === 'string' ? p.context : '',
                      status:
                        p.status === 'agree' || p.status === 'ignore'
                          ? p.status
                          : ('pending' as const),
                      userNote: typeof p.userNote === 'string' ? p.userNote : '',
                    }))
                : [],
            }
          : undefined;

      const validPoints = Array.isArray(rec.points)
        ? rec.points
            .filter((p) => p && typeof p === 'object' && typeof p.claim === 'string')
            .map((p) => ({
              id: typeof p.id === 'string' && p.id ? p.id : generateId(),
              ...(typeof p.theme === 'string' && p.theme.trim() ? { theme: p.theme.trim() } : {}),
              claim: p.claim,
              context: typeof p.context === 'string' ? p.context : '',
            }))
        : [];

      validRecords.push({
        id: typeof rec.id === 'string' && rec.id ? rec.id : generateId(),
        title: rec.title.trim() || '未命名灵感',
        summary: typeof rec.summary === 'string' ? rec.summary.trim() : '',
        tags: Array.isArray(rec.tags)
          ? rec.tags
              .map((t) => String(t).replace(/^#+/, '').trim())
              .filter(Boolean)
              .slice(0, 3)
          : ['随想'],
        ...(validPoints.length > 0 ? { points: validPoints } : {}),
        messages: cleanMessages,
        createdAt,
        updatedAt: typeof rec.updatedAt === 'number' ? rec.updatedAt : createdAt,
        ...(rec.kind === 'article' || validArticleMeta ? { kind: 'article' as const } : {}),
        ...(validArticleMeta ? { articleMeta: validArticleMeta } : {}),
      });
    }
  }

  const viewpointDocs =
    parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.viewpointDocs
      ? normalizeViewpointDocs(parsed.viewpointDocs)
      : [];

  const memory =
    parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.memory
      ? normalizeAgentMemory(parsed.memory)
      : null;

  if (validRecords.length === 0 && viewpointDocs.length === 0 && !memory) {
    throw new Error('文件中没有可导入的有效灵感记录、观点文档或记忆配置。');
  }

  return { records: validRecords, viewpointDocs, memory };
}

export function extractLibraryViewpoints(records: ThoughtRecord[]): LibraryViewpointItem[] {
  const items: LibraryViewpointItem[] = [];

  for (const record of records) {
    const kind: 'chat' | 'article' = record.kind === 'article' ? 'article' : 'chat';

    const articlePoints = record.articleMeta?.points?.filter(
      (p) => p.status !== 'ignore' && p.claim.trim().length > 0
    );

    if (articlePoints && articlePoints.length > 0) {
      for (const pt of articlePoints) {
        items.push({
          id: `${record.id}::${pt.id}`,
          recordId: record.id,
          recordTitle: record.title,
          createdAt: record.createdAt,
          tags: record.tags,
          theme: pt.theme,
          claim: pt.claim.trim(),
          context: pt.context.trim(),
          kind: 'article',
        });
      }
      continue;
    }

    const recordPoints = record.points?.filter((p) => p.claim.trim().length > 0);
    if (recordPoints && recordPoints.length > 0) {
      for (const pt of recordPoints) {
        items.push({
          id: `${record.id}::${pt.id}`,
          recordId: record.id,
          recordTitle: record.title,
          createdAt: record.createdAt,
          tags: record.tags,
          theme: pt.theme,
          claim: pt.claim.trim(),
          context: pt.context.trim(),
          kind,
        });
      }
      continue;
    }

    items.push({
      id: `${record.id}::summary`,
      recordId: record.id,
      recordTitle: record.title,
      createdAt: record.createdAt,
      tags: record.tags,
      theme: record.tags[0],
      claim: record.title.trim(),
      context: record.summary.trim(),
      kind,
    });
  }

  return items;
}

export function formatRecordDate(timestamp: number): string {
  const d = new Date(timestamp);
  const now = new Date();
  const isSameYear = d.getFullYear() === now.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hours = String(d.getHours()).padStart(2, '0');
  const mins = String(d.getMinutes()).padStart(2, '0');

  if (isSameYear) {
    return `${month}月${day}日 ${hours}:${mins}`;
  }
  return `${d.getFullYear()}年${month}月${day}日`;
}
