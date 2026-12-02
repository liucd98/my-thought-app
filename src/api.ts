import { extractBase64Payload } from './imageUtils';
import {
  ArchiveResult,
  ArticleArchiveMetaResult,
  ArticleDeconstructPoint,
  ArticleExtractResult,
  ArticleRefinePointResult,
  ArticleSynthesizeResult,
  ChatImage,
  ChatMemoryPayload,
  ChatMessage,
  ExtractedMemoryCandidate,
  LibrarySynthesizeResult,
  LibraryViewpointItem,
  ThoughtRecord,
  ViewpointDocumentContent,
} from './types';

function serializeMessagesForApi(messages: ChatMessage[]) {
  return messages.map((m) => {
    const encodedImages = (m.images ?? [])
      .map(extractBase64Payload)
      .filter((x): x is { mimeType: string; data: string } => Boolean(x));

    return {
      role: m.role,
      text: m.text,
      ...(encodedImages.length > 0 ? { images: encodedImages } : {}),
    };
  });
}

export async function streamThoughtReply(
  messages: ChatMessage[],
  memoryContext: ChatMemoryPayload,
  onDelta: (chunk: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: serializeMessagesForApi(messages),
      memory: memoryContext,
    }),
    signal,
  });

  if (!response.ok) {
    let errorMessage = 'AI 回复请求失败，请稍后重试。';
    try {
      const data = (await response.json()) as { error?: string };
      if (data?.error) errorMessage = data.error;
    } catch {
      // keep default message
    }
    throw new Error(errorMessage);
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('浏览器不支持流式读取，请稍后重试。');
  }

  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const jsonStr = line.slice(5).trim();
      if (!jsonStr) continue;

      let parsed: { delta?: string; done?: boolean; error?: string };
      try {
        parsed = JSON.parse(jsonStr);
      } catch {
        continue;
      }

      if (parsed.error) {
        throw new Error(parsed.error);
      }
      if (parsed.delta) {
        fullText += parsed.delta;
        onDelta(parsed.delta);
      }
    }
  }

  if (!fullText.trim()) {
    throw new Error('未收到模型回复，请重试。');
  }

  return fullText.trim();
}

export async function requestArchiveSummary(
  messages: ChatMessage[],
  options: {
    autoLearn: boolean;
    existingMemories: string[];
  },
  signal?: AbortSignal
): Promise<ArchiveResult> {
  const timeoutController = new AbortController();
  const timeoutId = window.setTimeout(() => timeoutController.abort(), 65000);

  const onExternalAbort = () => timeoutController.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const response = await fetch('/api/archive', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: serializeMessagesForApi(messages),
        autoLearn: options.autoLearn,
        existingMemories: options.existingMemories.slice(0, 20),
      }),
      signal: timeoutController.signal,
    });

    const data = (await response.json().catch(() => ({}))) as Partial<ArchiveResult> & {
      error?: string;
    };

    if (!response.ok) {
      throw new Error(data.error || '归档总结失败，请稍后重试。');
    }

    return {
      title: data.title || '未命名灵感',
      tags: Array.isArray(data.tags) && data.tags.length > 0 ? data.tags.slice(0, 3) : ['随想'],
      summary: data.summary || '',
      points: Array.isArray(data.points) ? data.points : [],
      newMemories: Array.isArray(data.newMemories) ? data.newMemories : [],
    };
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      throw new Error('AI 归档响应超时，可点击重试或直接快速归档。');
    }
    throw err;
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function requestMemoryExtraction(
  records: ThoughtRecord[],
  existingMemories: string[]
): Promise<ExtractedMemoryCandidate[]> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 20000);

  try {
    const response = await fetch('/api/memory/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        records: records.slice(0, 15).map((r) => ({
          title: r.title,
          summary: r.summary,
          tags: r.tags,
          userMessages: r.messages
            .filter((m) => m.role === 'user')
            .map((m) => m.text)
            .filter(Boolean)
            .slice(0, 4),
        })),
        existingMemories: existingMemories.slice(0, 30),
      }),
      signal: controller.signal,
    });

    const data = (await response.json().catch(() => ({}))) as {
      memories?: ExtractedMemoryCandidate[];
      error?: string;
    };

    if (!response.ok) {
      throw new Error(data.error || '记忆提炼失败，请稍后重试。');
    }

    return Array.isArray(data.memories) ? data.memories : [];
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      throw new Error('记忆提炼超时，请稍后重试。');
    }
    throw err;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function polishVoiceInput(
  payload: {
    rawText?: string;
    audioBase64?: string;
    mimeType?: string;
    sampleRate?: number;
  },
  signal?: AbortSignal
): Promise<{ text: string; rawTranscript?: string }> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 45000);

  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const response = await fetch('/api/voice/polish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const data = (await response.json().catch(() => ({}))) as {
      text?: string;
      rawTranscript?: string;
      error?: string;
    };

    if (!response.ok) {
      throw new Error(data.error || '语音转文字整理失败，请重试。');
    }

    return {
      text: (data.text ?? '').trim(),
      rawTranscript: data.rawTranscript,
    };
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      if (signal?.aborted) {
        const cancelErr = new Error('已取消语音整理');
        cancelErr.name = 'AbortError';
        throw cancelErr;
      }
      throw new Error('语音整理超时，请重试。');
    }
    throw err;
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

export class ArticleExtractError extends Error {
  code?: string;
  url?: string;

  constructor(message: string, code?: string, url?: string) {
    super(message);
    this.name = 'ArticleExtractError';
    this.code = code;
    this.url = url;
  }
}

export async function extractArticlePoints(
  payload: {
    input?: string;
    url?: string;
    content?: string;
    images?: ChatImage[];
  },
  signal?: AbortSignal
): Promise<ArticleExtractResult> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 160000);

  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  const encodedImages = (payload.images ?? [])
    .map(extractBase64Payload)
    .filter((x): x is { mimeType: string; data: string } => Boolean(x));

  try {
    const response = await fetch('/api/article/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        input: payload.input,
        url: payload.url,
        content: payload.content,
        ...(encodedImages.length > 0 ? { images: encodedImages } : {}),
      }),
      signal: controller.signal,
    });

    const data = (await response.json().catch(() => ({}))) as Partial<ArticleExtractResult> & {
      code?: string;
      url?: string;
      error?: string;
    };

    if (!response.ok) {
      throw new ArticleExtractError(
        data.error || 'AI 提取核心判断失败，请稍后重试。',
        data.code,
        data.url
      );
    }

    return {
      sourceTitle: data.sourceTitle || '未命名文章',
      sourceUrl: data.sourceUrl,
      sourceText: data.sourceText || payload.content || payload.input || '',
      points: Array.isArray(data.points) ? data.points.slice(0, 10) : [],
    };
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      if (signal?.aborted) {
        const cancelErr = new Error('已取消文章提取');
        cancelErr.name = 'AbortError';
        throw cancelErr;
      }
      throw new ArticleExtractError('文章篇幅较长或链接读取超时，请重试，或直接粘贴正文分段拆解。');
    }
    throw err;
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function refineArticlePoint(payload: {
  sourceText: string;
  sourceTitle?: string;
  currentPoint?: {
    theme?: string;
    claim: string;
    context: string;
  };
  feedback: string;
  history?: string[];
}): Promise<ArticleRefinePointResult> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 65000);

  try {
    const response = await fetch('/api/article/refine-point', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const data = (await response.json().catch(() => ({}))) as Partial<ArticleRefinePointResult> & {
      error?: string;
    };

    if (!response.ok) {
      throw new Error(data.error || '重新生成失败，请稍后重试。');
    }

    if (!data.claim) {
      throw new Error('未能生成有效的观点，请稍后重试。');
    }

    return {
      ...(data.theme ? { theme: data.theme } : {}),
      claim: data.claim,
      context: data.context || '',
    };
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      throw new Error('生成超时，请点击重试。');
    }
    throw err;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function requestArticleArchiveMeta(payload: {
  sourceTitle?: string;
  points: Array<{ theme?: string; claim: string; context: string }>;
  autoLearn: boolean;
  existingMemories: string[];
}): Promise<ArticleArchiveMetaResult> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 50000);

  try {
    const response = await fetch('/api/article/archive-meta', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const data = (await response.json().catch(() => ({}))) as Partial<ArticleArchiveMetaResult> & {
      error?: string;
    };

    if (!response.ok) {
      throw new Error(data.error || '归档标签生成失败');
    }

    return {
      title: data.title || payload.sourceTitle || '文章观点拆解',
      tags: Array.isArray(data.tags) && data.tags.length > 0 ? data.tags.slice(0, 3) : ['文章拆解'],
      summary: data.summary || '',
      newMemories: Array.isArray(data.newMemories) ? data.newMemories : [],
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function synthesizeArticleRecord(payload: {
  sourceText: string;
  sourceTitle?: string;
  sourceUrl?: string;
  points: ArticleDeconstructPoint[];
  memory: ChatMemoryPayload;
  autoLearn: boolean;
  existingMemories: string[];
}): Promise<ArticleSynthesizeResult> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 32000);

  try {
    const response = await fetch('/api/article/synthesize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const data = (await response.json().catch(() => ({}))) as Partial<ArticleSynthesizeResult> & {
      error?: string;
    };

    if (!response.ok) {
      throw new Error(data.error || '生成最终记录失败，请稍后重试。');
    }

    return {
      title: data.title || payload.sourceTitle || '文章观点拆解',
      tags: Array.isArray(data.tags) && data.tags.length > 0 ? data.tags.slice(0, 3) : ['文章拆解'],
      summary: data.summary || '',
      structuredContent: data.structuredContent || data.summary || '',
      missedInsights: Array.isArray(data.missedInsights) ? data.missedInsights : [],
      newMemories: Array.isArray(data.newMemories) ? data.newMemories : [],
    };
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      throw new Error('生成最终记录超时，请点击重试。');
    }
    throw err;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

function formatRecordForSynthesis(record: ThoughtRecord) {
  let content = '';
  if (record.points && record.points.length > 0) {
    content = record.points
      .map((p, i) => `${i + 1}. ${p.theme ? `【${p.theme}】` : ''}${p.claim}\n${p.context}`)
      .join('\n\n');
  } else if (record.articleMeta && record.articleMeta.points.length > 0) {
    content = record.articleMeta.points
      .filter((p) => p.status !== 'ignore')
      .map((p, i) => `${i + 1}. ${p.theme ? `【${p.theme}】` : ''}${p.claim}\n${p.context}`)
      .join('\n\n');
  } else if (record.articleMeta?.structuredContent) {
    content = record.articleMeta.structuredContent;
  } else {
    content = record.messages
      .map((m) => `${m.role === 'user' ? '我' : '思考伙伴'}：${m.text}`)
      .filter(Boolean)
      .join('\n\n');
  }

  return {
    title: record.title,
    summary: record.summary,
    tags: record.tags,
    content: content.slice(0, 2400),
  };
}

function formatViewpointForSynthesis(vp: LibraryViewpointItem) {
  const title = vp.theme ? `【${vp.theme}】${vp.claim}` : vp.claim;
  const content = [
    `来源记录：《${vp.recordTitle}》`,
    `核心观点：${vp.claim}`,
    vp.context ? `细节解释：${vp.context}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    title: title.slice(0, 80),
    summary: vp.claim.slice(0, 240),
    tags: vp.tags,
    content: content.slice(0, 2000),
  };
}

export async function synthesizeLibraryViewpoint(payload: {
  mode: 'create' | 'evolve';
  records?: ThoughtRecord[];
  viewpoints?: LibraryViewpointItem[];
  currentDoc?: ViewpointDocumentContent & { version: number };
  addedNote?: string;
  tweakInstruction?: string;
}): Promise<LibrarySynthesizeResult> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 130000);

  const formattedItems =
    payload.viewpoints && payload.viewpoints.length > 0
      ? payload.viewpoints.map(formatViewpointForSynthesis)
      : (payload.records ?? []).map(formatRecordForSynthesis);

  try {
    const response = await fetch('/api/library/synthesize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: payload.mode,
        records: formattedItems,
        ...(payload.currentDoc ? { currentDoc: payload.currentDoc } : {}),
        ...(payload.addedNote?.trim() ? { addedNote: payload.addedNote.trim() } : {}),
        ...(payload.tweakInstruction?.trim()
          ? { tweakInstruction: payload.tweakInstruction.trim() }
          : {}),
      }),
      signal: controller.signal,
    });

    const data = (await response.json().catch(() => ({}))) as Partial<LibrarySynthesizeResult> & {
      error?: string;
    };

    if (!response.ok) {
      throw new Error(data.error || '串联思考框架失败，请稍后重试。');
    }

    if (!data.coreProposition || !Array.isArray(data.reasoningChain)) {
      throw new Error('生成的框架不完整，请点击重试。');
    }

    return {
      title: data.title || payload.currentDoc?.title || '思考框架文档',
      tags: Array.isArray(data.tags) && data.tags.length > 0 ? data.tags.slice(0, 3) : ['观点框架'],
      coreProposition: data.coreProposition,
      reasoningChain: data.reasoningChain,
      gapsAndEvolution: Array.isArray(data.gapsAndEvolution) ? data.gapsAndEvolution : [],
      changeSummary: data.changeSummary || '',
    };
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      throw new Error('串联思考超时，请点击重试。');
    }
    throw err;
  } finally {
    window.clearTimeout(timeoutId);
  }
}
