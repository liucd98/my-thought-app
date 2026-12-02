import {
  AlertCircle,
  ArrowLeft,
  ArrowUp,
  Brain,
  Check,
  Feather,
  ImagePlus,
  Keyboard,
  List,
  Loader2,
  MessageSquareText,
  Mic,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { polishVoiceInput, requestArchiveSummary, streamThoughtReply } from '../api';
import {
  ACCEPTED_IMAGE_TYPES,
  MAX_IMAGES_PER_MESSAGE,
  processImageFile,
} from '../imageUtils';
import { buildChatMemoryPayload, generateId } from '../storage';
import {
  AgentMemoryState,
  ArchiveResult,
  ChatImage,
  ChatMessage,
  ComposerMode,
  StylePreset,
  ThoughtRecord,
} from '../types';
import { ImageLightbox } from './ImageLightbox';
import { MarkdownContent } from './MarkdownContent';
import { STYLE_PRESET_OPTIONS } from './MemoryView';

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [index: number]: { transcript: string };
    };
  };
}

interface ChatViewProps {
  initialMessages: ChatMessage[];
  initialInput: string;
  initialPendingImages?: ChatImage[];
  isContinuingExisting: boolean;
  memory: AgentMemoryState;
  records: ThoughtRecord[];
  onUpdateMemory: (next: AgentMemoryState) => void;
  onBack: (messages: ChatMessage[], inputDraft: string, pendingImages: ChatImage[]) => void;
  onBackgroundArchive: (
    messages: ChatMessage[],
    inputDraft: string,
    pendingImages: ChatImage[]
  ) => void;
  onDraftChange: (messages: ChatMessage[], inputDraft: string, pendingImages: ChatImage[]) => void;
  onArchived: (result: ArchiveResult, messages: ChatMessage[]) => void;
}

const STARTER_PROMPTS = [
  '最近总觉得每天都很忙，但晚上复盘时却说不出真正推进了什么大事。',
  '为什么越想把一件事做到完美，反而越容易在开始前反复拖延？',
  '我在想，个人成长里“减少内耗”和“增加投入”哪个才是真正的杠杆。',
];

function getSpeechRecognitionConstructor(): (new () => SpeechRecognitionInstance) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : '');
    };
    reader.onerror = () => reject(new Error('录音编码失败'));
    reader.readAsDataURL(blob);
  });
}

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined') return 'audio/webm';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

function encodeMono16BitWav(samples: Float32Array, sampleRate: number): Blob {
  const dataLength = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // 16-bit
  writeStr(36, 'data');
  view.setUint32(40, dataLength, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

async function convertAudioBlobToWav16kMono(
  blob: Blob
): Promise<{ blob: Blob; mimeType: string; sampleRate: number } | null> {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;
  if (!AudioCtx || !OfflineCtx) return null;

  const ctx = new AudioCtx();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const targetRate = 16000;
    const frameCount = Math.max(1, Math.ceil(decoded.duration * targetRate));
    const offline = new OfflineCtx(1, frameCount, targetRate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start(0);
    const rendered = await offline.startRendering();
    const channelData = rendered.getChannelData(0);
    const wavBlob = encodeMono16BitWav(channelData, targetRate);
    return { blob: wavBlob, mimeType: 'audio/wav', sampleRate: targetRate };
  } catch {
    return null;
  } finally {
    void ctx.close().catch(() => {});
  }
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function ChatView({
  initialMessages,
  initialInput,
  initialPendingImages = [],
  isContinuingExisting,
  memory,
  records,
  onUpdateMemory,
  onBack,
  onBackgroundArchive,
  onDraftChange,
  onArchived,
}: ChatViewProps) {
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [input, setInput] = useState(initialInput);
  const [pendingImages, setPendingImages] = useState<ChatImage[]>(initialPendingImages);
  const [composerMode, setComposerMode] = useState<ComposerMode>('ai');
  const [voiceBarOpen, setVoiceBarOpen] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [cancelSlideActive, setCancelSlideActive] = useState(false);
  const [isPolishingVoice, setIsPolishingVoice] = useState(false);

  // Feishu-style floating voice review editor state
  const [voiceReviewOpen, setVoiceReviewOpen] = useState(false);
  const [voiceReviewStatus, setVoiceReviewStatus] = useState<'polishing' | 'ready' | 'error'>(
    'ready'
  );
  const [voiceReviewText, setVoiceReviewText] = useState('');
  const [voiceReviewError, setVoiceReviewError] = useState<string | null>(null);
  const [isRefiningVoiceDraft, setIsRefiningVoiceDraft] = useState(false);

  const [isProcessingImages, setIsProcessingImages] = useState(false);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<ChatImage | null>(null);

  const [isStreaming, setIsStreaming] = useState(false);
  const [isArchiving, setIsArchiving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [showMemoryMenu, setShowMemoryMenu] = useState(false);

  const scrollEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const voiceTextareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const archiveAbortRef = useRef<AbortController | null>(null);
  const voiceAbortRef = useRef<AbortController | null>(null);

  // Voice capture refs
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const speechRecRef = useRef<SpeechRecognitionInstance | null>(null);
  const speechTranscriptRef = useRef<string>('');
  const recordStartYRef = useRef<number>(0);
  const recordStartTimeRef = useRef<number>(0);
  const cancelRecordingRef = useRef<boolean>(false);
  const activePointerIdRef = useRef<number | null>(null);
  const recordingTimerRef = useRef<number | null>(null);

  const latestStateRef = useRef({ messages, input, pendingImages });
  latestStateRef.current = { messages, input, pendingImages };

  const hasUserMessage = messages.some((m) => m.role === 'user');
  const lastMessage = messages[messages.length - 1];
  const canRequestFeedbackOnSolo =
    composerMode === 'ai' &&
    !isStreaming &&
    !isArchiving &&
    !input.trim() &&
    pendingImages.length === 0 &&
    Boolean(lastMessage && lastMessage.role === 'user');

  const canSend =
    (input.trim().length > 0 || pendingImages.length > 0) &&
    !isStreaming &&
    !isArchiving &&
    !isProcessingImages &&
    !isPolishingVoice;
  const canArchive = hasUserMessage && !isStreaming && !isArchiving;

  const activePresetLabel =
    STYLE_PRESET_OPTIONS.find((p) => p.id === memory.style.preset)?.label ?? '犀利批判';
  const activeDynamicCount = memory.dynamicMemories.filter((m) => m.enabled).length;

  useEffect(() => {
    onDraftChange(messages, input, pendingImages);
  }, [messages, input, pendingImages, onDraftChange]);

  useEffect(() => {
    const flushDraft = () => {
      const { messages: curMsgs, input: curInput, pendingImages: curImgs } = latestStateRef.current;
      onDraftChange(curMsgs, curInput, curImgs);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') flushDraft();
    };
    window.addEventListener('pagehide', flushDraft);
    window.addEventListener('beforeunload', flushDraft);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pagehide', flushDraft);
      window.removeEventListener('beforeunload', flushDraft);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [onDraftChange]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, isStreaming]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [input, voiceBarOpen, composerMode]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      archiveAbortRef.current?.abort();
      voiceAbortRef.current?.abort();
      if (recordingTimerRef.current) window.clearInterval(recordingTimerRef.current);
      mediaRecorderRef.current?.stop();
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      speechRecRef.current?.stop();
    };
  }, []);

  const openVoiceReviewWithText = (polished: string) => {
    const cleaned = polished.trim();
    if (!cleaned) {
      setVoiceReviewStatus('error');
      setVoiceReviewError('未能识别到有效语音，请放弃后重试。');
      return;
    }
    setVoiceReviewText(cleaned);
    setVoiceReviewError(null);
    setVoiceReviewStatus('ready');
    window.requestAnimationFrame(() => {
      const el = voiceTextareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(cleaned.length, cleaned.length);
      }
    });
  };

  const handleDiscardVoiceReview = () => {
    voiceAbortRef.current?.abort();
    voiceAbortRef.current = null;
    setIsPolishingVoice(false);
    setIsRefiningVoiceDraft(false);
    setVoiceReviewOpen(false);
    setVoiceReviewText('');
    setVoiceReviewError(null);
    setVoiceReviewStatus('ready');
  };

  const handleSendVoiceReview = () => {
    const text = voiceReviewText.trim();
    if (!text || isStreaming || isArchiving) return;
    setVoiceReviewOpen(false);
    setVoiceReviewText('');
    setVoiceReviewError(null);
    setVoiceReviewStatus('ready');
    void handleSend(text);
  };

  const handleRefineVoiceDraft = async () => {
    const raw = voiceReviewText.trim();
    if (!raw || isRefiningVoiceDraft) return;
    setIsRefiningVoiceDraft(true);
    setVoiceReviewError(null);
    try {
      const result = await polishVoiceInput({ rawText: raw });
      if (result.text) {
        setVoiceReviewText(result.text);
      }
    } catch (err) {
      setVoiceReviewError(err instanceof Error ? err.message : '整理失败，请重试。');
    } finally {
      setIsRefiningVoiceDraft(false);
    }
  };

  const stopMediaTracks = () => {
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
    if (recordingTimerRef.current) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
  };

  const startHoldRecording = async (clientY: number) => {
    if (isRecording || isPolishingVoice || isArchiving) return;
    setError(null);
    cancelRecordingRef.current = false;
    setCancelSlideActive(false);
    recordStartYRef.current = clientY;
    recordStartTimeRef.current = Date.now();
    setRecordingSeconds(0);

    // Primary engine: MediaRecorder -> /api/voice/polish (gemini-3.5-transcribe + gemini-3.1-flash-lite)
    if (
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices?.getUserMedia &&
      typeof MediaRecorder !== 'undefined'
    ) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        // If user already released pointer while waiting for permission prompt, abort cleanly
        if (activePointerIdRef.current === null) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        mediaStreamRef.current = stream;
        const chosenMime = pickSupportedAudioMime();
        const recorder = chosenMime
          ? new MediaRecorder(stream, { mimeType: chosenMime })
          : new MediaRecorder(stream);

        audioChunksRef.current = [];
        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) {
            audioChunksRef.current.push(e.data);
          }
        };

        recorder.onstop = async () => {
          stopMediaTracks();
          const durationMs = Date.now() - recordStartTimeRef.current;
          const wasCancelled = cancelRecordingRef.current;
          const chunks = audioChunksRef.current;
          audioChunksRef.current = [];

          if (wasCancelled) return;
          if (durationMs < 400 || chunks.length === 0) {
            setError('说话时间太短，请按住按钮说完再松开。');
            return;
          }

          setIsPolishingVoice(true);
          setVoiceReviewOpen(true);
          setVoiceReviewStatus('polishing');
          setVoiceReviewText('');
          setVoiceReviewError(null);
          const controller = new AbortController();
          voiceAbortRef.current = controller;

          try {
            const rawMime = recorder.mimeType || chosenMime || 'audio/webm';
            const rawBlob = new Blob(chunks, { type: rawMime });
            const converted = await convertAudioBlobToWav16kMono(rawBlob);
            const uploadBlob = converted ? converted.blob : rawBlob;
            const uploadMime = converted ? converted.mimeType : rawMime;
            const sampleRate = converted ? converted.sampleRate : 16000;
            const audioBase64 = await blobToBase64(uploadBlob);
            const result = await polishVoiceInput(
              {
                audioBase64,
                mimeType: uploadMime,
                sampleRate,
              },
              controller.signal
            );
            if (!result.text) {
              setVoiceReviewStatus('error');
              setVoiceReviewError('未能识别到有效语音，请放弃后重新按住说话。');
            } else {
              openVoiceReviewWithText(result.text);
            }
          } catch (err) {
            if ((err as Error)?.name === 'AbortError') return;
            setVoiceReviewStatus('error');
            setVoiceReviewError(
              err instanceof Error ? err.message : '语音转文字整理失败，请重试。'
            );
          } finally {
            setIsPolishingVoice(false);
            if (voiceAbortRef.current === controller) {
              voiceAbortRef.current = null;
            }
          }
        };

        mediaRecorderRef.current = recorder;
        recorder.start(250);
        setIsRecording(true);
        recordingTimerRef.current = window.setInterval(() => {
          setRecordingSeconds((s) => s + 1);
        }, 1000);
        return;
      } catch {
        stopMediaTracks();
        // Fall through to SpeechRecognition fallback if available
      }
    }

    // Fallback engine: Web Speech API -> /api/voice/polish (rawText -> bullets)
    const SpeechRec = getSpeechRecognitionConstructor();
    if (!SpeechRec) {
      setError('当前环境无法开启麦克风，请检查浏览器麦克风权限或使用手机输入法语音键。');
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'zh-CN';
      rec.continuous = true;
      rec.interimResults = false;
      speechTranscriptRef.current = '';

      rec.onresult = (event) => {
        for (let i = event.resultIndex; i < event.results.length; i++) {
          if (event.results[i].isFinal) {
            speechTranscriptRef.current += event.results[i][0].transcript;
          }
        }
      };

      rec.onerror = () => {
        setIsRecording(false);
        stopMediaTracks();
      };

      rec.onend = async () => {
        setIsRecording(false);
        stopMediaTracks();
        const raw = speechTranscriptRef.current.trim();
        speechTranscriptRef.current = '';
        if (cancelRecordingRef.current || !raw) return;

        setIsPolishingVoice(true);
        setVoiceReviewOpen(true);
        setVoiceReviewStatus('polishing');
        setVoiceReviewText('');
        setVoiceReviewError(null);
        const controller = new AbortController();
        voiceAbortRef.current = controller;

        try {
          const result = await polishVoiceInput({ rawText: raw }, controller.signal);
          openVoiceReviewWithText(result.text || raw);
        } catch (err) {
          if ((err as Error)?.name === 'AbortError') return;
          openVoiceReviewWithText(raw);
        } finally {
          setIsPolishingVoice(false);
          if (voiceAbortRef.current === controller) {
            voiceAbortRef.current = null;
          }
        }
      };

      speechRecRef.current = rec;
      rec.start();
      setIsRecording(true);
      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setError('语音识别启动失败，请检查麦克风权限。');
    }
  };

  const finishHoldRecording = (cancelled: boolean) => {
    cancelRecordingRef.current = cancelled;
    setCancelSlideActive(false);
    setIsRecording(false);

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
      mediaRecorderRef.current = null;
    } else if (speechRecRef.current) {
      speechRecRef.current.stop();
      speechRecRef.current = null;
    } else {
      stopMediaTracks();
    }
  };

  const handleHoldPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (isPolishingVoice || isArchiving) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    activePointerIdRef.current = e.pointerId;
    startHoldRecording(e.clientY);
  };

  const handleHoldPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!isRecording || activePointerIdRef.current !== e.pointerId) return;
    const deltaY = recordStartYRef.current - e.clientY;
    setCancelSlideActive(deltaY > 56);
  };

  const handleHoldPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    const shouldCancel = recordStartYRef.current - e.clientY > 56;
    if (isRecording) {
      finishHoldRecording(shouldCancel);
    }
  };

  const handleHoldPointerCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    if (isRecording) {
      finishHoldRecording(true);
    }
  };

  const handlePolishTypedDraft = async () => {
    const raw = input.trim();
    if (!raw || isPolishingVoice || isArchiving) return;
    setError(null);
    setIsPolishingVoice(true);
    try {
      const result = await polishVoiceInput({ rawText: raw });
      if (result.text) {
        setInput(result.text);
        textareaRef.current?.focus();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '整理失败，请重试。');
    } finally {
      setIsPolishingVoice(false);
    }
  };

  const handleInsertBullet = () => {
    const el = textareaRef.current;
    if (!el) {
      setInput((prev) => (prev ? `${prev}\n- ` : '- '));
      return;
    }
    const start = el.selectionStart ?? input.length;
    const end = el.selectionEnd ?? input.length;
    const before = input.slice(0, start);
    const after = input.slice(end);
    const needNewline = before.length > 0 && !before.endsWith('\n');
    const insertion = `${needNewline ? '\n' : ''}- `;
    const nextVal = `${before}${insertion}${after}`;
    setInput(nextVal);
    window.requestAnimationFrame(() => {
      const nextPos = start + insertion.length;
      el.focus();
      el.setSelectionRange(nextPos, nextPos);
    });
  };

  const ingestImageFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const remaining = MAX_IMAGES_PER_MESSAGE - pendingImages.length;
    if (remaining <= 0) {
      setError(`单条消息最多附带 ${MAX_IMAGES_PER_MESSAGE} 张图片。`);
      return;
    }

    setError(null);
    setIsProcessingImages(true);
    const chosen = files.slice(0, remaining);
    const added: ChatImage[] = [];
    const errors: string[] = [];

    for (const file of chosen) {
      try {
        const processed = await processImageFile(file);
        added.push(processed);
      } catch (err) {
        errors.push(err instanceof Error ? err.message : '图片处理失败');
      }
    }

    if (added.length > 0) {
      setPendingImages((prev) => [...prev, ...added].slice(0, MAX_IMAGES_PER_MESSAGE));
    }
    if (errors.length > 0) {
      setError(errors[0]);
    }
    setIsProcessingImages(false);
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      await ingestImageFiles(files);
    }
    e.target.value = '';
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const imageFiles: File[] = [];
    for (const item of Array.from(items)) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) imageFiles.push(f);
      }
    }
    if (imageFiles.length > 0) {
      e.preventDefault();
      await ingestImageFiles(imageFiles);
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFiles(false);
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      await ingestImageFiles(e.dataTransfer.files);
    }
  };

  const triggerAIReply = async (conversation: ChatMessage[]) => {
    setError(null);
    setArchiveError(null);
    setIsStreaming(true);

    const assistantId = generateId();
    const placeholderMessage: ChatMessage = {
      id: assistantId,
      role: 'model',
      text: '',
      timestamp: Date.now(),
    };

    setMessages([...conversation, placeholderMessage]);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const memoryPayload = buildChatMemoryPayload(memory, records);
      let accumulated = '';
      await streamThoughtReply(
        conversation,
        memoryPayload,
        (chunk) => {
          accumulated += chunk;
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, text: accumulated } : m))
          );
        },
        controller.signal
      );
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      setMessages(conversation);
      setError(err instanceof Error ? err.message : '回复生成失败，请重试。');
    } finally {
      setIsStreaming(false);
      abortControllerRef.current = null;
    }
  };

  const handleSend = async (overrideText?: string, forceMode?: ComposerMode) => {
    const text = (overrideText ?? input).trim();
    const attached = overrideText ? [] : pendingImages;
    const activeMode = forceMode ?? composerMode;

    if (
      (!text && attached.length === 0) ||
      isStreaming ||
      isArchiving ||
      isProcessingImages ||
      isPolishingVoice
    ) {
      return;
    }

    const userMessage: ChatMessage = {
      id: generateId(),
      role: 'user',
      text,
      ...(attached.length > 0 ? { images: attached } : {}),
      mode: activeMode,
      timestamp: Date.now(),
    };

    const nextMessages = [...messages, userMessage];
    setInput('');
    setPendingImages([]);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }

    if (activeMode === 'solo') {
      setError(null);
      setMessages(nextMessages);
      return;
    }

    await triggerAIReply(nextMessages);
  };

  const handleRetryLast = async () => {
    if (messages.length === 0 || isStreaming || isArchiving) return;
    const last = messages[messages.length - 1];
    if (last.role === 'user') {
      await triggerAIReply(messages);
    }
  };

  const handleArchive = () => {
    if (!canArchive) return;
    abortControllerRef.current?.abort();
    onBackgroundArchive(messages, input, pendingImages);
  };

  // Fallback synchronous archive kept for retry banner if ever triggered
  const handleSyncRetryArchive = async () => {
    if (!canArchive) return;
    setError(null);
    setArchiveError(null);
    setIsArchiving(true);

    const controller = new AbortController();
    archiveAbortRef.current = controller;

    try {
      const validMessages = messages.filter(
        (m) => m.text.trim().length > 0 || (m.images && m.images.length > 0)
      );
      const existingMemoryTexts = [
        ...memory.dynamicMemories.map((m) => m.content),
        memory.identity.profession,
        memory.identity.personality,
      ].filter(Boolean);

      const summaryResult = await requestArchiveSummary(
        validMessages,
        {
          autoLearn: memory.enabled && memory.autoLearn,
          existingMemories: existingMemoryTexts,
        },
        controller.signal
      );
      onArchived(summaryResult, validMessages);
    } catch (err) {
      setArchiveError(err instanceof Error ? err.message : '归档总结失败，请重试。');
      setIsArchiving(false);
    } finally {
      archiveAbortRef.current = null;
    }
  };

  const handleDirectArchiveWithoutAI = () => {
    const validMessages = messages.filter(
      (m) => m.text.trim().length > 0 || (m.images && m.images.length > 0)
    );
    if (validMessages.length === 0) return;
    const firstUserText =
      validMessages.find((m) => m.role === 'user' && m.text.trim())?.text.trim() ?? '';
    const hasImages = validMessages.some((m) => m.images && m.images.length > 0);
    const title = firstUserText
      ? firstUserText
          .replace(/^[-*•]\s+/, '')
          .slice(0, 18)
          .replace(/[。！？,.!?\n]+$/, '')
      : hasImages
        ? '视觉启发随记'
        : '灵感随记';
    const summary = firstUserText
      ? firstUserText.slice(0, 90)
      : '记录了一组外部视觉启发与对话。';

    onArchived(
      {
        title,
        tags: hasImages ? ['视觉启发'] : ['随想'],
        summary,
        newMemories: [],
      },
      validMessages
    );
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      handleSend();
      return;
    }

    // Smart Markdown bullet continuation on Enter
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      const el = e.currentTarget;
      const start = el.selectionStart ?? 0;
      const end = el.selectionEnd ?? 0;
      if (start !== end) return;

      const lineStart = input.lastIndexOf('\n', start - 1) + 1;
      const currentLine = input.slice(lineStart, start);

      const emptyBullet = currentLine.match(/^(\s*[-*•])\s+$/);
      if (emptyBullet) {
        e.preventDefault();
        const nextVal = input.slice(0, lineStart) + input.slice(start);
        setInput(nextVal);
        window.requestAnimationFrame(() => {
          el.setSelectionRange(lineStart, lineStart);
        });
        return;
      }

      const ulMatch = currentLine.match(/^(\s*[-*•]\s+).+/);
      if (ulMatch) {
        e.preventDefault();
        const prefix = `\n${ulMatch[1]}`;
        const nextVal = input.slice(0, start) + prefix + input.slice(end);
        setInput(nextVal);
        window.requestAnimationFrame(() => {
          const nextPos = start + prefix.length;
          el.setSelectionRange(nextPos, nextPos);
        });
        return;
      }

      const olMatch = currentLine.match(/^(\s*)(\d+)\.\s+.+/);
      if (olMatch) {
        e.preventDefault();
        const nextNum = Number(olMatch[2]) + 1;
        const prefix = `\n${olMatch[1]}${nextNum}. `;
        const nextVal = input.slice(0, start) + prefix + input.slice(end);
        setInput(nextVal);
        window.requestAnimationFrame(() => {
          const nextPos = start + prefix.length;
          el.setSelectionRange(nextPos, nextPos);
        });
      }
    }
  };

  const handleClearSession = () => {
    if (isStreaming || isArchiving) return;
    setMessages([]);
    setInput('');
    setPendingImages([]);
    setError(null);
    setArchiveError(null);
  };

  const handleQuickPreset = (preset: StylePreset) => {
    onUpdateMemory({
      ...memory,
      style: { ...memory.style, preset },
      updatedAt: Date.now(),
    });
  };

  const isSoloMode = composerMode === 'solo';
  const showQuickPolishButton =
    !voiceBarOpen && input.trim().length >= 24 && !isPolishingVoice && !isStreaming;

  return (
    <motion.div
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 14 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="fixed inset-0 z-40 flex flex-col editorial-canvas"
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDraggingFiles) setIsDraggingFiles(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
        setIsDraggingFiles(false);
      }}
      onDrop={handleDrop}
    >
      <header className="shrink-0 pt-safe bg-[#FCFBF8]/92 backdrop-blur-xl border-b border-[#181715]/[0.07] relative">
        <div className="h-[56px] px-3 sm:px-6 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 min-w-0">
          <button
            type="button"
            onClick={() => {
              abortControllerRef.current?.abort();
              archiveAbortRef.current?.abort();
              voiceAbortRef.current?.abort();
              onBack(messages, input, pendingImages);
            }}
            className="min-h-[44px] min-w-[44px] -ml-1 px-2 rounded-xl flex items-center gap-1.5 text-[14px] text-[#5C5850] hover:text-[#181715] hover:bg-[#EFECE4] transition-colors cursor-pointer whitespace-nowrap"
            aria-label="返回并自动归档"
          >
            <ArrowLeft className="w-[18px] h-[18px] shrink-0" />
            <span className="hidden sm:inline">返回</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowMemoryMenu((prev) => !prev)}
          aria-expanded={showMemoryMenu}
          className="min-h-[40px] px-2.5 rounded-xl hover:bg-[#EFECE4] transition-colors flex flex-col items-center justify-center min-w-0 cursor-pointer"
        >
          <span className="font-editorial text-[16px] font-semibold text-[#181715] leading-tight truncate">
            {isContinuingExisting ? '继续追问' : '新建灵感'}
          </span>
          <span className="text-[11px] text-[#7A766E] leading-tight mt-0.5 truncate max-w-[160px] sm:max-w-[260px]">
            {memory.enabled
              ? `${activePresetLabel} · ${activeDynamicCount} 条记忆生效`
              : `${activePresetLabel} · 记忆已暂停`}
          </span>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          {messages.length > 0 && !isContinuingExisting && !isStreaming && !isArchiving && (
            <button
              type="button"
              onClick={handleClearSession}
              aria-label="清空当前对话"
              title="清空当前对话"
              className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-[#848078] hover:text-[#181715] hover:bg-[#EFECE4] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={handleArchive}
            disabled={!canArchive}
            className={`min-h-[38px] px-3.5 sm:px-4 rounded-xl text-[13.5px] font-medium inline-flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0 ${
              canArchive
                ? 'btn-ink active:scale-[0.98] cursor-pointer'
                : 'bg-[#E6E2D8] text-[#9A958B] cursor-not-allowed'
            }`}
          >
            {isArchiving ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>归档中...</span>
              </>
            ) : (
              <>
                <Check className="w-3.5 h-3.5" strokeWidth={2.3} />
                <span>完成并归档</span>
              </>
            )}
          </button>
        </div>
        </div>

        {/* Compact quick-adjust popover for memory & response style */}
        {showMemoryMenu && (
          <>
            <div
              className="fixed inset-0 z-10"
              onClick={() => setShowMemoryMenu(false)}
              aria-hidden="true"
            />
            <div className="absolute top-[54px] left-1/2 -translate-x-1/2 z-20 w-[calc(100vw-24px)] max-w-sm bg-white border border-[#E6E6E2] rounded-2xl shadow-[0_12px_32px_rgba(28,28,26,0.1)] p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-[13.5px] font-medium text-[#1C1C1A]">
                  <Brain className="w-4 h-4 text-[#5E6B63]" />
                  <span>多层记忆注入</span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateMemory({
                      ...memory,
                      enabled: !memory.enabled,
                      updatedAt: Date.now(),
                    })
                  }
                  className={`min-h-[32px] px-3 rounded-lg text-[12.5px] font-medium transition-colors cursor-pointer ${
                    memory.enabled
                      ? 'bg-[#1C1C1A] text-white'
                      : 'bg-[#F2F2EE] text-[#666660]'
                  }`}
                >
                  {memory.enabled ? '已开启' : '已暂停'}
                </button>
              </div>

              <div className="pt-3 border-t border-[#F0F0EC]">
                <p className="text-[12px] text-[#787872] mb-2">即时切换回答风格</p>
                <div className="grid grid-cols-2 gap-1.5">
                  {STYLE_PRESET_OPTIONS.map((opt) => {
                    const isSelected = memory.style.preset === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleQuickPreset(opt.id)}
                        className={`min-h-[36px] px-3 rounded-xl text-[13px] transition-colors cursor-pointer whitespace-nowrap ${
                          isSelected
                            ? 'bg-[#1C1C1A] text-white font-medium'
                            : 'bg-[#F7F7F5] text-[#595954] hover:text-[#1C1C1A]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {memory.identity.profession && (
                <p className="text-[12px] text-[#8A8A82] pt-2 border-t border-[#F0F0EC] truncate">
                  当前画像：{memory.identity.profession}
                  {memory.identity.personality ? ` · ${memory.identity.personality}` : ''}
                </p>
              )}
            </div>
          </>
        )}
      </header>

      <main className="flex-1 overflow-y-auto px-4 sm:px-6 py-6 relative">
        {isDraggingFiles && (
          <div className="fixed inset-4 z-30 rounded-3xl border-2 border-dashed border-[#1C1C1A]/40 bg-[#FBFBF9]/90 backdrop-blur-xs flex items-center justify-center pointer-events-none">
            <p className="font-editorial text-[18px] font-medium text-[#1C1C1A]">
              松开即可附带图片作为灵感启发
            </p>
          </div>
        )}

        <div className="max-w-2xl mx-auto space-y-5">
          {messages.length === 0 ? (
            <div className="pt-6 sm:pt-12 pb-6">
              <p className="font-editorial text-[21px] sm:text-[24px] font-medium text-[#1C1C1A] leading-snug text-balance">
                {isSoloMode
                  ? '安静写下连续的思绪，AI 不会打断你。'
                  : '写下此刻的念头，或发一张触动你的图片。'}
              </p>
              <p className="mt-2.5 text-[14px] leading-relaxed text-[#787872]">
                {isSoloMode
                  ? '当前处于「纯粹思考」模式，你可以连续记录多段要点或语音整理，随时切回「AI 反馈」邀请追问；退出时自动归档。'
                  : '支持 Markdown 要点列表、多格式图片及按住说话自动去口语整理为要点；直接返回或退出时将自动归档保存。'}
              </p>

              <div className="mt-8 pt-6 border-t border-[#E8E8E4]">
                <p className="text-[12.5px] text-[#8A8A82] mb-3">或者从一个念头开始</p>
                <div className="space-y-2.5">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => handleSend(prompt)}
                      className="w-full text-left px-4 py-3.5 rounded-2xl bg-white border border-[#E6E6E2] hover:border-[#BDBDB5] text-[14px] leading-relaxed text-[#3F3F3B] hover:text-[#1C1C1A] transition-colors cursor-pointer"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              const isSoloBubble = isUser && msg.mode === 'solo';
              const msgImages = msg.images ?? [];
              return (
                <motion.div
                  key={msg.id}
                  initial={{ opacity: 0, y: 8, scale: 0.985 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  {isSoloBubble && (
                    <span className="text-[11px] text-[#94948C] mb-1 px-1">独白</span>
                  )}
                  <div
                    className={`max-w-[88%] sm:max-w-[82%] px-4 py-3 text-[15px] break-words ${
                      isUser
                        ? isSoloBubble
                          ? 'bg-[#EFECE5] text-[#1C1C1A] border border-[#E2DFD6] rounded-2xl rounded-br-md leading-[1.68]'
                          : 'bg-[#1C1C1A] text-[#FBFBF9] rounded-2xl rounded-br-md leading-[1.65]'
                        : 'bg-white text-[#1C1C1A] border border-[#E6E6E2] rounded-2xl rounded-bl-md leading-[1.72]'
                    }`}
                  >
                    {msgImages.length > 0 && (
                      <div
                        className={`grid gap-2 ${
                          msgImages.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                        } ${msg.text ? 'mb-2.5' : ''}`}
                      >
                        {msgImages.map((img) => (
                          <button
                            key={img.id}
                            type="button"
                            onClick={() => setLightboxImage(img)}
                            className="block overflow-hidden rounded-xl bg-black/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 cursor-pointer"
                          >
                            <img
                              src={img.dataUrl}
                              alt={img.name || '灵感图片'}
                              referrerPolicy="no-referrer"
                              className={`w-full object-cover ${
                                msgImages.length === 1 ? 'max-h-64' : 'h-32 sm:h-36'
                              }`}
                            />
                          </button>
                        ))}
                      </div>
                    )}

                    {msg.text ? (
                      <MarkdownContent
                        text={msg.text}
                        tone={isUser && !isSoloBubble ? 'dark' : 'light'}
                      />
                    ) : msgImages.length === 0 ? (
                      <span className="inline-flex items-center gap-1.5 text-[#8A8A82] text-[13.5px]">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>思考中...</span>
                      </span>
                    ) : null}
                  </div>
                </motion.div>
              );
            })
          )}

          {error && (
            <div
              role="alert"
              className="bg-[#FDF4F3] border border-[#ECCAC6] rounded-2xl px-4 py-3.5 flex items-start justify-between gap-3 text-[13.5px] text-[#8F2D24]"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{error}</span>
              </div>
              {messages.length > 0 && messages[messages.length - 1].role === 'user' && !isSoloMode && (
                <button
                  type="button"
                  onClick={handleRetryLast}
                  className="shrink-0 font-medium underline underline-offset-4 hover:opacity-80 cursor-pointer whitespace-nowrap"
                >
                  重试
                </button>
              )}
            </div>
          )}

          {archiveError && (
            <div
              role="alert"
              className="bg-[#FDF4F3] border border-[#ECCAC6] rounded-2xl px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[13.5px] text-[#8F2D24]"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{archiveError}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                <button
                  type="button"
                  onClick={handleSyncRetryArchive}
                  className="min-h-[34px] px-3 rounded-lg bg-[#8F2D24] text-white text-[12.5px] font-medium hover:bg-[#73231C] cursor-pointer whitespace-nowrap"
                >
                  重试归档
                </button>
                <button
                  type="button"
                  onClick={handleDirectArchiveWithoutAI}
                  className="min-h-[34px] px-3 rounded-lg border border-[#E0B7B2] text-[#8F2D24] text-[12.5px] hover:bg-white cursor-pointer whitespace-nowrap"
                >
                  直接保存
                </button>
              </div>
            </div>
          )}

          <div ref={scrollEndRef} className="h-2" />
        </div>
      </main>

      <footer className="shrink-0 bg-[#FBFBF9] border-t border-[#E6E6E2] px-3 sm:px-6 pt-2.5 pb-safe relative">
        {/* Floating hold-to-talk recording overlay with live animated waveform */}
        <AnimatePresence>
          {isRecording && (
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 460, damping: 32 }}
              className="absolute bottom-full left-1/2 -translate-x-1/2 mb-3 z-30 pointer-events-none"
            >
              <div
                className={`px-6 py-4 rounded-2xl shadow-xl border text-center min-w-[232px] transition-colors ${
                  cancelSlideActive
                    ? 'bg-[#8F2D24] text-white border-[#8F2D24]'
                    : 'bg-[#1C1C1A] text-[#FBFBF9] border-[#2E2E2A]'
                }`}
              >
                <div className="flex items-center justify-center gap-1 h-5 mb-2" aria-hidden="true">
                  {[0, 1, 2, 3, 4].map((bar) => (
                    <motion.span
                      key={bar}
                      className="w-1 rounded-full bg-white/85"
                      animate={
                        cancelSlideActive
                          ? { height: 6 }
                          : { height: [6, 18 - Math.abs(bar - 2) * 2.5, 8, 16, 6] }
                      }
                      transition={{
                        duration: 0.72 + bar * 0.08,
                        repeat: Infinity,
                        ease: 'easeInOut',
                      }}
                    />
                  ))}
                </div>
                <div className="flex items-center justify-center gap-2 text-[14.5px] font-medium tabular-nums">
                  <Mic className="w-4 h-4 shrink-0" />
                  <span>
                    {cancelSlideActive
                      ? '松开取消录音'
                      : `正在聆听 · ${formatDuration(recordingSeconds)}`}
                  </span>
                </div>
                <p className="mt-1 text-[11.5px] text-white/70">
                  {cancelSlideActive
                    ? '本次语音将不会被转写'
                    : '松开后弹出编辑框确认发送 · 上滑取消'}
                </p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="max-w-2xl mx-auto">
          {/* Smooth two-button composer mode switcher */}
          <div className="flex items-center justify-between gap-2 mb-2">
            <div
              role="tablist"
              aria-label="思考输入模式"
              className="relative inline-grid grid-cols-2 p-1 rounded-xl bg-[#ECECE7] select-none"
            >
              {(
                [
                  { id: 'solo' as const, label: '纯粹思考', icon: Feather },
                  { id: 'ai' as const, label: 'AI 反馈', icon: MessageSquareText },
                ]
              ).map((tab) => {
                const Icon = tab.icon;
                const active = composerMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setComposerMode(tab.id)}
                    className={`relative z-10 min-h-[34px] px-3.5 py-1.5 rounded-lg text-[13px] inline-flex items-center justify-center gap-1.5 transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                      active ? 'text-[#1C1C1A] font-medium' : 'text-[#6E6E68] hover:text-[#1C1C1A]'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="composer-mode-pill"
                        transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                        className="absolute inset-0 -z-10 rounded-lg bg-white shadow-[0_1px_3px_rgba(28,28,26,0.08)]"
                      />
                    )}
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 min-w-0">
              {canRequestFeedbackOnSolo && (
                <button
                  type="button"
                  onClick={() => triggerAIReply(messages)}
                  className="min-h-[34px] px-3 rounded-lg text-[12.5px] font-medium text-[#1C1C1A] bg-[#ECECE7] hover:bg-[#E2E2DC] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>请 AI 反馈以上思考</span>
                </button>
              )}

              {showQuickPolishButton && (
                <button
                  type="button"
                  onClick={handlePolishTypedDraft}
                  className="min-h-[34px] px-2.5 rounded-lg text-[12px] text-[#5E6B63] hover:text-[#1C1C1A] hover:bg-[#ECECE7] inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                  title="去除口语语气词并整理为要点列表"
                >
                  <Sparkles className="w-3 h-3 shrink-0" />
                  <span>整理为要点</span>
                </button>
              )}

              {!voiceBarOpen && (
                <button
                  type="button"
                  onClick={handleInsertBullet}
                  disabled={isArchiving || isPolishingVoice}
                  aria-label="插入无序列表要点"
                  title="插入 Markdown 列表项 (- )"
                  className="min-h-[34px] min-w-[34px] px-2 rounded-lg text-[#787872] hover:text-[#1C1C1A] hover:bg-[#ECECE7] inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40"
                >
                  <List className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Smoothly transitioning composer container */}
          <div
            className={`rounded-2xl px-2.5 py-2 border transition-colors duration-200 ${
              isSoloMode
                ? 'bg-[#F3F1EA] border-[#DDD9CE] focus-within:border-[#7B786D]'
                : 'bg-white border-[#DCDCD6] focus-within:border-[#1C1C1A]'
            }`}
          >
            {(pendingImages.length > 0 || isProcessingImages) && (
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-2.5 mb-2 border-b border-black/6 px-1">
                {pendingImages.map((img) => (
                  <div key={img.id} className="relative shrink-0 group">
                    <button
                      type="button"
                      onClick={() => setLightboxImage(img)}
                      className="block w-16 h-16 rounded-xl overflow-hidden border border-[#E6E6E2] bg-[#F7F7F5] cursor-pointer"
                    >
                      <img
                        src={img.dataUrl}
                        alt={img.name || '待发送图片'}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingImages((prev) => prev.filter((item) => item.id !== img.id))
                      }
                      aria-label="移除图片"
                      className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[#1C1C1A] text-white flex items-center justify-center hover:bg-[#8F2D24] transition-colors cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
                {isProcessingImages && (
                  <div className="w-16 h-16 rounded-xl border border-[#E6E6E2] bg-[#F7F7F5] flex items-center justify-center shrink-0 text-[#8A8A82]">
                    <Loader2 className="w-4 h-4 animate-spin" />
                  </div>
                )}
              </div>
            )}

            <div className="flex items-end gap-1.5">
              {/* Toggle between keyboard text box & hold-to-talk bar */}
              <button
                type="button"
                onClick={() => setVoiceBarOpen((prev) => !prev)}
                disabled={isArchiving || isPolishingVoice}
                aria-label={voiceBarOpen ? '切换回文字输入' : '切换到按住说话模式'}
                title={voiceBarOpen ? '切换回文字输入' : '切换到按住说话模式'}
                className={`shrink-0 w-[40px] h-[40px] rounded-xl flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 ${
                  voiceBarOpen
                    ? 'bg-[#1C1C1A] text-white'
                    : 'text-[#787872] hover:text-[#1C1C1A] hover:bg-black/5'
                }`}
              >
                {voiceBarOpen ? (
                  <Keyboard className="w-[19px] h-[19px]" />
                ) : (
                  <Mic className="w-[19px] h-[19px]" />
                )}
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={
                  isStreaming ||
                  isArchiving ||
                  isRecording ||
                  pendingImages.length >= MAX_IMAGES_PER_MESSAGE
                }
                aria-label="上传启发图片"
                title="上传图片（支持 JPG / PNG / WebP / GIF / SVG 等）"
                className="shrink-0 w-[40px] h-[40px] rounded-xl flex items-center justify-center text-[#787872] hover:text-[#1C1C1A] hover:bg-black/5 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ImagePlus className="w-[19px] h-[19px]" />
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPTED_IMAGE_TYPES}
                multiple
                onChange={handleFileInputChange}
                className="hidden"
              />

              <div className="flex-1 min-w-0">
                <AnimatePresence mode="wait" initial={false}>
                  {isPolishingVoice ? (
                    <motion.div
                      key="polishing"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.14 }}
                      className="min-h-[40px] flex items-center justify-center gap-2 text-[14px] text-[#5E6B63]"
                    >
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>正在去除语气词并整理为要点…</span>
                    </motion.div>
                  ) : voiceBarOpen ? (
                    <motion.button
                      key="hold-bar"
                      type="button"
                      initial={{ opacity: 0, scale: 0.98 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.98 }}
                      transition={{ duration: 0.14 }}
                      onPointerDown={handleHoldPointerDown}
                      onPointerMove={handleHoldPointerMove}
                      onPointerUp={handleHoldPointerUp}
                      onPointerCancel={handleHoldPointerCancel}
                      onContextMenu={(e) => e.preventDefault()}
                      style={{ touchAction: 'none' }}
                      className={`w-full min-h-[42px] rounded-xl text-[14.5px] font-medium select-none transition-colors cursor-pointer flex items-center justify-center gap-2 ${
                        isRecording
                          ? cancelSlideActive
                            ? 'bg-[#8F2D24] text-white'
                            : 'bg-[#1C1C1A] text-white'
                          : isSoloMode
                            ? 'bg-[#E6E2D6] text-[#1C1C1A] hover:bg-[#DDD8CA]'
                            : 'bg-[#F2F2EE] text-[#1C1C1A] hover:bg-[#E8E8E2]'
                      }`}
                    >
                      <Mic className="w-4 h-4 shrink-0" />
                      <span>
                        {isRecording
                          ? cancelSlideActive
                            ? '松开取消'
                            : '松开后预览编辑'
                          : '按住说话，松开预览编辑'}
                      </span>
                    </motion.button>
                  ) : (
                    <motion.textarea
                      key={`textarea-${composerMode}`}
                      initial={{ opacity: 0.6 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0.6 }}
                      transition={{ duration: 0.14 }}
                      ref={textareaRef}
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      onKeyDown={handleKeyDown}
                      onPaste={handlePaste}
                      placeholder={
                        pendingImages.length > 0
                          ? isSoloMode
                            ? '为图片补充你的独立思考（AI 不会打断）...'
                            : '补充感受或直接发送图片给 AI 反馈...'
                          : isSoloMode
                            ? '自由倾倒思绪（支持 - 列表，AI 不会打断）...'
                            : '写下想法或 - 列表，发送后 AI 立刻追问...'
                      }
                      rows={1}
                      disabled={isArchiving}
                      aria-label={isSoloMode ? '纯粹思考输入框' : 'AI 反馈输入框'}
                      className="w-full resize-none bg-transparent text-[15px] leading-[1.6] text-[#1C1C1A] placeholder:text-[#9C9C94] focus:outline-none py-1.5 px-1 max-h-[168px] overflow-y-auto overscroll-contain block"
                    />
                  )}
                </AnimatePresence>
              </div>

              <button
                type="button"
                onClick={() => handleSend()}
                disabled={!canSend || voiceBarOpen}
                aria-label={isSoloMode ? '记录独白' : '发送给 AI 反馈'}
                className={`shrink-0 h-[40px] rounded-xl flex items-center justify-center transition-all whitespace-nowrap ${
                  canSend && !voiceBarOpen
                    ? isSoloMode
                      ? 'px-3.5 bg-[#4B5650] text-white hover:bg-[#3A443F] active:scale-[0.96] cursor-pointer text-[13.5px] font-medium'
                      : 'w-[40px] bg-[#1C1C1A] text-white hover:bg-[#32322E] active:scale-[0.95] cursor-pointer'
                    : 'w-[40px] bg-[#E8E8E3] text-[#A8A8A0] cursor-not-allowed'
                }`}
              >
                {isStreaming ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : isSoloMode && canSend && !voiceBarOpen ? (
                  <span>记录</span>
                ) : (
                  <ArrowUp className="w-[18px] h-[18px]" strokeWidth={2.2} />
                )}
              </button>
            </div>
          </div>

          <p className="hidden sm:block text-[11.5px] text-[#9A9A92] mt-1.5 px-1">
            {isSoloMode
              ? '纯粹思考模式：AI 保持静默不打断 · 支持 - 要点列表自动续行 · ⌘/Ctrl+Enter 记录'
              : 'AI 反馈模式：发送后即时追问 · 左侧麦克风可切换按住说话 · ⌘/Ctrl+Enter 发送'}
          </p>
        </div>
      </footer>

      {/* Feishu-style Large Floating Voice Review & Edit Modal */}
      <AnimatePresence>
        {voiceReviewOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            role="dialog"
            aria-modal="true"
            aria-label="语音输入结果确认"
            className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-3 sm:p-6"
          >
            <motion.div
              initial={{ opacity: 0, y: 28, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 22, scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              className="w-full max-w-xl rounded-3xl bg-[#FBFBF9] border border-[#E4E4DF] shadow-[0_20px_56px_rgba(28,28,26,0.22)] overflow-hidden pb-safe"
            >
              <div className="px-5 pt-4 pb-3 border-b border-[#EFEFEB] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <Mic className="w-4 h-4 text-[#5E6B63] shrink-0" />
                  <h2 className="text-[15px] font-semibold text-[#1C1C1A] truncate">
                    {voiceReviewStatus === 'polishing' ? '正在识别与整理语音' : '语音转写结果'}
                  </h2>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {voiceReviewStatus === 'ready' && voiceReviewText.trim().length > 0 && (
                    <>
                      <span className="text-[12px] text-[#9A9A92] tabular-nums">
                        {voiceReviewText.trim().length} 字
                      </span>
                      <button
                        type="button"
                        onClick={handleRefineVoiceDraft}
                        disabled={isRefiningVoiceDraft}
                        className="min-h-[32px] px-2.5 rounded-lg text-[12px] text-[#5E6B63] hover:text-[#1C1C1A] hover:bg-[#EFEFEC] inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        {isRefiningVoiceDraft ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        <span>整理要点</span>
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="p-4 sm:p-5">
                {voiceReviewStatus === 'polishing' ? (
                  <div className="min-h-[190px] rounded-2xl bg-white border border-[#E6E6E2] flex flex-col items-center justify-center gap-3 px-4 text-center">
                    <Loader2 className="w-6 h-6 text-[#5E6B63] animate-spin" />
                    <div>
                      <p className="text-[14.5px] font-medium text-[#1C1C1A]">
                        正在转写并去除口语语气词…
                      </p>
                      <p className="mt-1 text-[12.5px] text-[#8A8A82]">
                        完成后可直接在这里自由阅读和修改，再决定发送或放弃
                      </p>
                    </div>
                  </div>
                ) : voiceReviewStatus === 'error' ? (
                  <div className="min-h-[160px] rounded-2xl bg-[#FDF4F3] border border-[#ECCACA] flex flex-col items-center justify-center gap-2 px-5 text-center">
                    <AlertCircle className="w-5 h-5 text-[#8F2D24]" />
                    <p className="text-[14px] text-[#8F2D24] leading-relaxed">
                      {voiceReviewError || '未能识别到有效语音，请放弃后重试。'}
                    </p>
                  </div>
                ) : (
                  <div>
                    <textarea
                      ref={voiceTextareaRef}
                      value={voiceReviewText}
                      onChange={(e) => {
                        setVoiceReviewText(e.target.value);
                        if (voiceReviewError) setVoiceReviewError(null);
                      }}
                      onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                          e.preventDefault();
                          handleSendVoiceReview();
                        }
                      }}
                      placeholder="可以在这里自由修改识别后的文字…"
                      aria-label="编辑语音转写结果"
                      className="w-full min-h-[200px] max-h-[46dvh] px-4 py-3.5 rounded-2xl bg-white border border-[#E2E2DC] focus:border-[#1C1C1A] focus:outline-none text-[15.5px] leading-[1.78] text-[#1C1C1A] placeholder:text-[#A3A39B] resize-none overflow-y-auto overscroll-contain transition-colors"
                    />
                    {voiceReviewError && (
                      <p role="alert" className="mt-2 text-[12.5px] text-[#8F2D24] px-1">
                        {voiceReviewError}
                      </p>
                    )}
                  </div>
                )}

                {/* Bottom Action Row: Discard & Send */}
                <div className="mt-4 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={handleDiscardVoiceReview}
                    className="min-h-[48px] px-4 rounded-2xl bg-white border border-[#DCDCD6] text-[#595954] hover:text-[#1C1C1A] hover:border-[#BDBDB5] active:scale-[0.98] text-[14.5px] font-medium inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                    <span>放弃</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSendVoiceReview}
                    disabled={
                      voiceReviewStatus !== 'ready' ||
                      !voiceReviewText.trim() ||
                      isRefiningVoiceDraft ||
                      isStreaming
                    }
                    className={`min-h-[48px] px-4 rounded-2xl text-[14.5px] font-medium inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      isSoloMode
                        ? 'bg-[#4B5650] text-white hover:bg-[#3A443F]'
                        : 'bg-[#1C1C1A] text-[#FBFBF9] hover:bg-[#32322E]'
                    }`}
                  >
                    <ArrowUp className="w-4 h-4" strokeWidth={2.2} />
                    <span>{isSoloMode ? '记录独白' : '发送'}</span>
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <ImageLightbox image={lightboxImage} onClose={() => setLightboxImage(null)} />
    </motion.div>
  );
}
