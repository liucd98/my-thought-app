export interface ChatImage {
  id: string;
  dataUrl: string;
  mimeType: string;
  name?: string;
  width?: number;
  height?: number;
}

export type ComposerMode = 'ai' | 'solo';

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  images?: ChatImage[];
  mode?: ComposerMode;
  timestamp: number;
}

export type ArticlePointStatus = 'pending' | 'agree' | 'ignore';

export interface ThoughtPoint {
  id: string;
  theme?: string;
  claim: string;
  context: string;
}

export interface ArticleDeconstructPoint {
  id: string;
  theme?: string;
  claim: string;
  context: string;
  status: ArticlePointStatus;
  userNote: string;
}

export interface ArticleDeconstructMeta {
  sourceTitle?: string;
  sourceUrl?: string;
  sourceExcerpt: string;
  structuredContent: string;
  missedInsights: string[];
  points: ArticleDeconstructPoint[];
}

export interface ArticleExtractResult {
  sourceTitle: string;
  sourceUrl?: string;
  sourceText: string;
  points: Array<{
    id: string;
    theme?: string;
    claim: string;
    context: string;
  }>;
}

export interface ArticleRefinePointResult {
  theme?: string;
  claim: string;
  context: string;
}

export interface ArticleArchiveMetaResult {
  title: string;
  tags: string[];
  summary: string;
  newMemories: ExtractedMemoryCandidate[];
}

export interface ArticleSynthesizeResult {
  title: string;
  tags: string[];
  summary: string;
  structuredContent: string;
  missedInsights: string[];
  newMemories: ExtractedMemoryCandidate[];
}

export interface ThoughtRecord {
  id: string;
  title: string;
  summary: string;
  tags: string[];
  points?: ThoughtPoint[];
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
  isSummarizing?: boolean;
  kind?: 'chat' | 'article';
  articleMeta?: ArticleDeconstructMeta;
}

export interface DraftSession {
  editingRecordId: string | null;
  originalMessageCount?: number;
  messages: ChatMessage[];
  inputDraft: string;
  pendingImages?: ChatImage[];
  updatedAt: number;
}

export type StylePreset = 'sharp' | 'socratic' | 'structural' | 'pragmatic';
export type VerbosityLevel = 'ultra_short' | 'concise' | 'balanced';
export type MemoryLayerType = 'identity' | 'trait' | 'preference' | 'pattern';

export interface CoreIdentityMemory {
  profession: string;
  personality: string;
  focusAreas: string;
  background: string;
}

export interface StyleMemory {
  preset: StylePreset;
  verbosity: VerbosityLevel;
  customDirectives: string;
  avoidList: string;
}

export interface DynamicMemoryItem {
  id: string;
  layer: MemoryLayerType;
  content: string;
  sourceTitle: string;
  pinned: boolean;
  enabled: boolean;
  createdAt: number;
}

export interface AgentMemoryState {
  enabled: boolean;
  autoLearn: boolean;
  identity: CoreIdentityMemory;
  style: StyleMemory;
  dynamicMemories: DynamicMemoryItem[];
  updatedAt: number;
}

export interface RecentThoughtDigest {
  title: string;
  summary: string;
  tags: string[];
}

export interface ChatMemoryPayload {
  enabled: boolean;
  identity: CoreIdentityMemory;
  style: StyleMemory;
  dynamicMemories: Array<{
    layer: MemoryLayerType;
    content: string;
    pinned: boolean;
  }>;
  recentThoughts: RecentThoughtDigest[];
}

export interface ExtractedMemoryCandidate {
  layer: MemoryLayerType;
  content: string;
}

export type NavTab = 'records' | 'library' | 'memory' | 'settings';

export interface ArchiveResult {
  title: string;
  tags: string[];
  summary: string;
  points?: ThoughtPoint[];
  newMemories: ExtractedMemoryCandidate[];
}

export type LogicChainStage = 'premise' | 'deduction' | 'conclusion';

export interface LogicChainStep {
  stage: LogicChainStage;
  label: string;
  title: string;
  detail: string;
}

export interface ViewpointDocumentContent {
  title: string;
  tags: string[];
  coreProposition: string;
  reasoningChain: LogicChainStep[];
  gapsAndEvolution: string[];
}

export interface ViewpointSourceRef {
  recordId: string;
  pointId?: string;
  title: string;
}

export interface LibraryViewpointItem {
  id: string;
  recordId: string;
  recordTitle: string;
  createdAt: number;
  tags: string[];
  theme?: string;
  claim: string;
  context: string;
  kind: 'chat' | 'article';
}

export interface ViewpointVersionSnapshot {
  version: number;
  savedAt: number;
  content: ViewpointDocumentContent;
  addedRecords: ViewpointSourceRef[];
  addedNote?: string;
  changeSummary?: string;
}

export interface MatureViewpointDoc {
  id: string;
  currentVersion: number;
  versions: ViewpointVersionSnapshot[];
  createdAt: number;
  updatedAt: number;
}

export interface LibrarySynthesizeResult extends ViewpointDocumentContent {
  changeSummary: string;
}

export interface ExportPayload {
  app: string;
  version: number;
  exportedAt: string;
  count: number;
  records: ThoughtRecord[];
  viewpointDocs?: MatureViewpointDoc[];
  memory?: AgentMemoryState;
}
