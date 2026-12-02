import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  MessageSquarePlus,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { formatRecordDate } from '../storage';
import { ChatImage, ThoughtRecord } from '../types';
import { ImageLightbox } from './ImageLightbox';
import { MarkdownContent } from './MarkdownContent';

interface RecordDetailModalProps {
  record: ThoughtRecord | null;
  onClose: () => void;
  onUpdateRecord: (updated: ThoughtRecord) => void;
  onDeleteRecord: (id: string) => void;
  onContinueDialogue: (record: ThoughtRecord) => void;
  onTagClick: (tag: string) => void;
}

function buildCopyableMarkdown(record: ThoughtRecord): string {
  const lines: string[] = [`# ${record.title}`, ''];
  if (record.tags.length > 0) {
    lines.push(record.tags.map((t) => `#${t}`).join(' '), '');
  }
  if (record.summary) {
    lines.push(record.summary, '');
  }
  const points =
    record.articleMeta?.points?.filter((p) => p.status !== 'ignore') ?? record.points ?? [];
  if (points.length > 0) {
    points.forEach((p, idx) => {
      const prefix = `${String(idx + 1).padStart(2, '0')}. `;
      const heading = p.theme ? `${prefix}${p.theme}｜${p.claim}` : `${prefix}${p.claim}`;
      lines.push(heading);
      if (p.context) lines.push(p.context);
      lines.push('');
    });
  }
  return lines.join('\n').trim();
}

export function RecordDetailModal({
  record,
  onClose,
  onUpdateRecord,
  onDeleteRecord,
  onContinueDialogue,
  onTagClick,
}: RecordDetailModalProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editSummary, setEditSummary] = useState('');
  const [editTagsText, setEditTagsText] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<ChatImage | null>(null);
  const [showReviewedPoints, setShowReviewedPoints] = useState(false);
  const [showOriginalDialogue, setShowOriginalDialogue] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (record) {
      setEditTitle(record.title);
      setEditSummary(record.summary);
      setEditTagsText(record.tags.join(' '));
      setIsEditing(false);
      setConfirmDelete(false);
      setLightboxImage(null);
      setShowReviewedPoints(false);
      setShowOriginalDialogue(false);
      setCopied(false);
    }
  }, [record]);

  useEffect(() => {
    if (!record) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !lightboxImage) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [record, lightboxImage, onClose]);

  const handleSaveEdit = () => {
    if (!record) return;
    const parsedTags = editTagsText
      .split(/[\s,，、#]+/)
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 3);

    onUpdateRecord({
      ...record,
      title: editTitle.trim() || record.title,
      summary: editSummary.trim() || record.summary,
      tags: parsedTags.length > 0 ? parsedTags : record.tags,
      updatedAt: Date.now(),
    });
    setIsEditing(false);
  };

  const handleCopy = async () => {
    if (!record) return;
    try {
      await navigator.clipboard.writeText(buildCopyableMarkdown(record));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures on restricted contexts
    }
  };

  return (
    <>
      <AnimatePresence>
        {record && (
          <motion.div
            key="record-detail-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-[55] flex items-end sm:items-center justify-center bg-[#181715]/38 backdrop-blur-[4px] sm:p-6"
            role="dialog"
            aria-modal="true"
            aria-label={record.title}
            onClick={onClose}
          >
            <motion.div
              key={record.id}
              initial={{ opacity: 0, y: 28, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 24, scale: 0.985 }}
              transition={{ type: 'spring', stiffness: 420, damping: 34 }}
              className="w-full sm:max-w-2xl max-h-[91dvh] sm:max-h-[86dvh] bg-[#FCFBF8] rounded-t-[26px] sm:rounded-2xl border border-[#181715]/[0.08] shadow-[0_24px_64px_rgba(24,23,21,0.22)] flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Mobile drag handle indicator */}
              <div className="sm:hidden flex justify-center pt-2.5 pb-1">
                <span className="w-10 h-1 rounded-full bg-[#D6D1C6]" aria-hidden="true" />
              </div>

              {/* Modal Top Bar */}
              <div className="px-5 sm:px-7 py-3.5 border-b border-[#181715]/[0.065] flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2 text-[12.5px] text-[#848078] tabular-nums">
                  <span>{record.kind === 'article' ? '文章拆解' : '灵感对话'}</span>
                  <span aria-hidden="true" className="text-[#CBC6BC]">·</span>
                  <span>{formatRecordDate(record.createdAt)}</span>
                </div>

                <div className="flex items-center gap-1">
                  {!isEditing && (
                    <>
                      <button
                        type="button"
                        onClick={handleCopy}
                        aria-label="复制笔记内容"
                        className="min-h-[38px] px-2.5 rounded-xl text-[13px] text-[#666259] hover:text-[#181715] hover:bg-[#EFECE4] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        {copied ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-[#3D5A4C]" />
                            <span className="text-[#3D5A4C]">已复制</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">复制</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => setIsEditing(true)}
                        aria-label="编辑摘要与标签"
                        className="min-h-[38px] px-2.5 rounded-xl text-[13px] text-[#666259] hover:text-[#181715] hover:bg-[#EFECE4] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>编辑</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="关闭详情"
                    className="min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center text-[#666259] hover:text-[#181715] hover:bg-[#EFECE4] transition-colors cursor-pointer"
                  >
                    <X className="w-[18px] h-[18px]" />
                  </button>
                </div>
              </div>

              {/* Scrollable Reading Body */}
              <div className="flex-1 overflow-y-auto px-5 sm:px-7 py-6 space-y-6">
                {isEditing ? (
                  <div className="space-y-4">
                    <div>
                      <label className="block text-[12px] text-[#7A766E] mb-1.5">标题</label>
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#D8D3C8] focus:border-[#181715] focus:outline-none text-[15px] font-medium text-[#181715]"
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] text-[#7A766E] mb-1.5">
                        标签（空格分隔，最多 3 个）
                      </label>
                      <input
                        type="text"
                        value={editTagsText}
                        onChange={(e) => setEditTagsText(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#D8D3C8] focus:border-[#181715] focus:outline-none text-[14px] text-[#181715]"
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] text-[#7A766E] mb-1.5">核心摘要</label>
                      <textarea
                        rows={3}
                        value={editSummary}
                        onChange={(e) => setEditSummary(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#D8D3C8] focus:border-[#181715] focus:outline-none text-[14.5px] leading-relaxed text-[#181715] resize-none"
                      />
                    </div>
                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setIsEditing(false)}
                        className="min-h-[38px] px-4 rounded-xl text-[13.5px] text-[#5C5850] hover:bg-[#EFECE4] transition-colors cursor-pointer"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveEdit}
                        className="btn-ink min-h-[38px] px-4 rounded-xl text-[13.5px] font-medium transition-colors cursor-pointer"
                      >
                        保存修改
                      </button>
                    </div>
                  </div>
                ) : (
                  <div>
                    <h2 className="font-editorial text-[22px] sm:text-[26px] font-semibold tracking-[-0.015em] text-[#181715] leading-[1.35] text-balance">
                      {record.title}
                    </h2>

                    <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-[#3D5A4C]">
                      {record.tags.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => {
                            onTagClick(tag);
                            onClose();
                          }}
                          className="hover:text-[#181715] transition-colors cursor-pointer"
                        >
                          #{tag}
                        </button>
                      ))}
                    </div>

                    <div className="mt-5 p-4 sm:p-5 rounded-2xl bg-[#F2EFE8] border border-[#181715]/[0.05] text-[14.5px] leading-[1.8] text-[#36342F]">
                      {record.summary}
                    </div>
                  </div>
                )}

                {record.articleMeta ? (
                  <div className="space-y-4 pt-5 border-t border-[#181715]/[0.07]">
                    {record.articleMeta.sourceUrl &&
                      /^https?:\/\//i.test(record.articleMeta.sourceUrl) && (
                        <div className="flex items-center justify-between gap-3 text-[13px] text-[#6D6960]">
                          <span className="truncate">
                            原文：{record.articleMeta.sourceTitle || record.articleMeta.sourceUrl}
                          </span>
                          <a
                            href={record.articleMeta.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="shrink-0 inline-flex items-center gap-1 text-[#3D5A4C] hover:text-[#181715] transition-colors whitespace-nowrap"
                          >
                            <span>查看链接</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      )}

                    {record.articleMeta.missedInsights.length === 0 &&
                    record.articleMeta.points.length > 0 ? (
                      <div className="space-y-3.5">
                        {record.articleMeta.points.map((pt, idx) => (
                          <article
                            key={pt.id}
                            className="rounded-2xl bg-white border border-[#181715]/[0.07] p-4 sm:p-5 shadow-[0_1px_2px_rgba(24,23,21,0.025)]"
                          >
                            <div className="flex items-start gap-3">
                              <span className="font-mono text-[12px] text-[#969188] tabular-nums pt-0.5 shrink-0 select-none">
                                {String(idx + 1).padStart(2, '0')}.
                              </span>
                              <div className="flex-1 min-w-0">
                                {pt.theme && (
                                  <p className="text-[12px] font-medium tracking-wide text-[#3D5A4C] mb-1">
                                    {pt.theme}
                                  </p>
                                )}
                                <h3 className="font-editorial text-[16px] font-semibold leading-[1.52] text-[#181715]">
                                  {pt.claim}
                                </h3>
                                {pt.context && (
                                  <p className="mt-2 text-[14px] leading-[1.82] text-[#4F4D47] whitespace-pre-line">
                                    {pt.context}
                                  </p>
                                )}
                              </div>
                            </div>
                          </article>
                        ))}
                      </div>
                    ) : (
                      <>
                        {record.articleMeta.missedInsights.length > 0 && (
                          <section className="rounded-2xl bg-[#F2EFE8] border border-[#E3DDD0] p-4 sm:p-5">
                            <p className="text-[12.5px] font-medium text-[#3D5A4C] mb-2.5">
                              结合你的补充观点 · AI 从原文补全的深层信息
                            </p>
                            <ul className="space-y-2 text-[14px] leading-[1.75] text-[#2F2E2A]">
                              {record.articleMeta.missedInsights.map((insight, idx) => (
                                <li key={idx} className="flex items-start gap-2.5">
                                  <span className="font-mono text-[12px] text-[#848078] tabular-nums pt-0.5 shrink-0">
                                    {String(idx + 1).padStart(2, '0')}.
                                  </span>
                                  <span className="flex-1 min-w-0">{insight}</span>
                                </li>
                              ))}
                            </ul>
                          </section>
                        )}

                        <section className="rounded-2xl bg-white border border-[#181715]/[0.07] p-4 sm:p-5 text-[14.5px] leading-[1.8] text-[#181715]">
                          <MarkdownContent text={record.articleMeta.structuredContent} tone="light" />
                        </section>

                        {record.articleMeta.points.length > 0 && (
                          <section className="pt-2">
                            <button
                              type="button"
                              onClick={() => setShowReviewedPoints((v) => !v)}
                              className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-[#EFECE4] hover:bg-[#E7E2D7] text-[13px] text-[#4F4D47] flex items-center justify-between transition-colors cursor-pointer"
                            >
                              <span className="tabular-nums">
                                逐条审核与我的观点 · 共 {record.articleMeta.points.length} 条
                              </span>
                              {showReviewedPoints ? (
                                <ChevronUp className="w-4 h-4 shrink-0" />
                              ) : (
                                <ChevronDown className="w-4 h-4 shrink-0" />
                              )}
                            </button>

                            {showReviewedPoints && (
                              <div className="mt-3 space-y-2.5">
                                {record.articleMeta.points.map((pt, idx) => (
                                  <div
                                    key={pt.id}
                                    className={`rounded-xl border px-3.5 py-3 text-[13.5px] ${
                                      pt.status === 'ignore'
                                        ? 'bg-[#F5F3EE] border-[#E7E3D9] text-[#8A867E]'
                                        : 'bg-white border-[#181715]/[0.07] text-[#181715]'
                                    }`}
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <span className="leading-relaxed">
                                        <span className="font-mono text-[11.5px] text-[#969188] mr-1.5 tabular-nums">
                                          {String(idx + 1).padStart(2, '0')}.
                                        </span>
                                        {pt.theme && (
                                          <span className="text-[12px] text-[#3D5A4C] mr-1.5">
                                            {pt.theme} ·
                                          </span>
                                        )}
                                        <span
                                          className={
                                            pt.status === 'ignore' ? 'line-through' : 'font-medium'
                                          }
                                        >
                                          {pt.claim}
                                        </span>
                                      </span>
                                      <span className="shrink-0 text-[11.5px] inline-flex items-center gap-0.5 text-[#7A766E] whitespace-nowrap">
                                        {pt.status === 'agree' && (
                                          <>
                                            <Check className="w-3 h-3 text-[#3D5A4C]" />
                                            <span className="text-[#3D5A4C]">认同</span>
                                          </>
                                        )}
                                        {pt.status === 'ignore' && <span>已忽略</span>}
                                      </span>
                                    </div>
                                    {pt.userNote.trim() && (
                                      <p className="mt-2 pt-2 border-t border-[#EFECE4] text-[13px] leading-relaxed text-[#4F4D47]">
                                        我的观点：{pt.userNote}
                                      </p>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </section>
                        )}
                      </>
                    )}

                    {record.messages.length > 2 && (
                      <div className="pt-4 border-t border-[#181715]/[0.07]">
                        <p className="text-[12.5px] text-[#848078] mb-4 tabular-nums">
                          后续追问记录 · 共 {record.messages.length - 2} 条新消息
                        </p>
                        <div className="space-y-4">
                          {record.messages.slice(2).map((m) => {
                            const isUser = m.role === 'user';
                            return (
                              <div
                                key={m.id}
                                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                              >
                                <span className="text-[11.5px] text-[#969188] mb-1 px-1">
                                  {isUser ? (m.mode === 'solo' ? '独白' : '我') : '思绪 AI'}
                                </span>
                                <div
                                  className={`max-w-[90%] px-4 py-3 text-[14.5px] break-words ${
                                    isUser
                                      ? m.mode === 'solo'
                                        ? 'bg-[#EDE9DF] text-[#181715] border border-[#DFD9CC] rounded-2xl rounded-br-md leading-[1.7]'
                                        : 'bg-[#181715] text-[#FAF8F3] rounded-2xl rounded-br-md leading-[1.68]'
                                      : 'bg-white border border-[#181715]/[0.07] text-[#181715] rounded-2xl rounded-bl-md leading-[1.72]'
                                  }`}
                                >
                                  {m.text && (
                                    <MarkdownContent
                                      text={m.text}
                                      tone={isUser && m.mode !== 'solo' ? 'dark' : 'light'}
                                    />
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-4 pt-5 border-t border-[#181715]/[0.07]">
                    {record.points && record.points.length > 0 && (
                      <div className="space-y-3.5">
                        {record.points.map((pt, idx) => (
                          <article
                            key={pt.id}
                            className="rounded-2xl bg-white border border-[#181715]/[0.07] p-4 sm:p-5 shadow-[0_1px_2px_rgba(24,23,21,0.025)]"
                          >
                            <div className="flex items-start gap-3">
                              <span className="font-mono text-[12px] text-[#969188] tabular-nums pt-0.5 shrink-0 select-none">
                                {String(idx + 1).padStart(2, '0')}.
                              </span>
                              <div className="flex-1 min-w-0">
                                {pt.theme && (
                                  <p className="text-[12px] font-medium tracking-wide text-[#3D5A4C] mb-1">
                                    {pt.theme}
                                  </p>
                                )}
                                <h3 className="font-editorial text-[16px] font-semibold leading-[1.52] text-[#181715]">
                                  {pt.claim}
                                </h3>
                                {pt.context && (
                                  <p className="mt-2 text-[14px] leading-[1.82] text-[#4F4D47] whitespace-pre-line">
                                    {pt.context}
                                  </p>
                                )}
                              </div>
                            </div>
                          </article>
                        ))}
                      </div>
                    )}

                    {record.points && record.points.length > 0 ? (
                      <section className="pt-1">
                        <button
                          type="button"
                          onClick={() => setShowOriginalDialogue((v) => !v)}
                          className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-[#EFECE4] hover:bg-[#E7E2D7] text-[13px] text-[#4F4D47] flex items-center justify-between transition-colors cursor-pointer"
                        >
                          <span className="tabular-nums">
                            原始对话记录 · 共 {record.messages.length} 条消息
                          </span>
                          {showOriginalDialogue ? (
                            <ChevronUp className="w-4 h-4 shrink-0" />
                          ) : (
                            <ChevronDown className="w-4 h-4 shrink-0" />
                          )}
                        </button>

                        {showOriginalDialogue && (
                          <div className="mt-4 space-y-4">
                            {record.messages.map((m) => {
                              const isUser = m.role === 'user';
                              const msgImages = m.images ?? [];
                              return (
                                <div
                                  key={m.id}
                                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                                >
                                  <span className="text-[11.5px] text-[#969188] mb-1 px-1">
                                    {isUser ? (m.mode === 'solo' ? '独白' : '我') : '思绪 AI'}
                                  </span>
                                  <div
                                    className={`max-w-[90%] px-4 py-3 text-[14.5px] break-words ${
                                      isUser
                                        ? m.mode === 'solo'
                                          ? 'bg-[#EDE9DF] text-[#181715] border border-[#DFD9CC] rounded-2xl rounded-br-md leading-[1.7]'
                                          : 'bg-[#181715] text-[#FAF8F3] rounded-2xl rounded-br-md leading-[1.68]'
                                        : 'bg-white border border-[#181715]/[0.07] text-[#181715] rounded-2xl rounded-bl-md leading-[1.72]'
                                    }`}
                                  >
                                    {msgImages.length > 0 && (
                                      <div
                                        className={`grid gap-2 ${
                                          msgImages.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                                        } ${m.text ? 'mb-2.5' : ''}`}
                                      >
                                        {msgImages.map((img) => (
                                          <button
                                            key={img.id}
                                            type="button"
                                            onClick={() => setLightboxImage(img)}
                                            className="block overflow-hidden rounded-xl bg-black/10 cursor-pointer"
                                          >
                                            <img
                                              src={img.dataUrl}
                                              alt={img.name || '灵感图片'}
                                              referrerPolicy="no-referrer"
                                              className={`w-full object-cover ${
                                                msgImages.length === 1 ? 'max-h-60' : 'h-28 sm:h-36'
                                              }`}
                                            />
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                    {m.text && (
                                      <MarkdownContent
                                        text={m.text}
                                        tone={isUser && m.mode !== 'solo' ? 'dark' : 'light'}
                                      />
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </section>
                    ) : (
                      <div>
                        <p className="text-[12.5px] text-[#848078] mb-4 tabular-nums">
                          原始对话记录 · 共 {record.messages.length} 条消息
                        </p>
                        <div className="space-y-4">
                          {record.messages.map((m) => {
                            const isUser = m.role === 'user';
                            const msgImages = m.images ?? [];
                            return (
                              <div
                                key={m.id}
                                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                              >
                                <span className="text-[11.5px] text-[#969188] mb-1 px-1">
                                  {isUser ? (m.mode === 'solo' ? '独白' : '我') : '思绪 AI'}
                                </span>
                                <div
                                  className={`max-w-[90%] px-4 py-3 text-[14.5px] break-words ${
                                    isUser
                                      ? m.mode === 'solo'
                                        ? 'bg-[#EDE9DF] text-[#181715] border border-[#DFD9CC] rounded-2xl rounded-br-md leading-[1.7]'
                                        : 'bg-[#181715] text-[#FAF8F3] rounded-2xl rounded-br-md leading-[1.68]'
                                      : 'bg-white border border-[#181715]/[0.07] text-[#181715] rounded-2xl rounded-bl-md leading-[1.72]'
                                  }`}
                                >
                                  {msgImages.length > 0 && (
                                    <div
                                      className={`grid gap-2 ${
                                        msgImages.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                                      } ${m.text ? 'mb-2.5' : ''}`}
                                    >
                                      {msgImages.map((img) => (
                                        <button
                                          key={img.id}
                                          type="button"
                                          onClick={() => setLightboxImage(img)}
                                          className="block overflow-hidden rounded-xl bg-black/10 cursor-pointer"
                                        >
                                          <img
                                            src={img.dataUrl}
                                            alt={img.name || '灵感图片'}
                                            referrerPolicy="no-referrer"
                                            className={`w-full object-cover ${
                                              msgImages.length === 1 ? 'max-h-60' : 'h-28 sm:h-36'
                                            }`}
                                          />
                                        </button>
                                      ))}
                                    </div>
                                  )}
                                  {m.text && (
                                    <MarkdownContent
                                      text={m.text}
                                      tone={isUser && m.mode !== 'solo' ? 'dark' : 'light'}
                                    />
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Sticky Modal Footer */}
              <div className="px-5 sm:px-7 py-3.5 border-t border-[#181715]/[0.065] bg-[#FAF8F3] pb-safe flex items-center justify-between gap-3 shrink-0">
                {confirmDelete ? (
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] text-[#8F2D24]">确认删除？</span>
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteRecord(record.id);
                        onClose();
                      }}
                      className="min-h-[36px] px-3 rounded-lg bg-[#8F2D24] text-white text-[13px] font-medium hover:bg-[#73231C] cursor-pointer whitespace-nowrap"
                    >
                      删除
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="min-h-[36px] px-3 rounded-lg text-[13px] text-[#666259] hover:bg-[#EFECE4] cursor-pointer whitespace-nowrap"
                    >
                      取消
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="min-h-[40px] px-3 rounded-xl text-[13.5px] text-[#848078] hover:text-[#8F2D24] hover:bg-[#FDF4F3] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>删除</span>
                  </button>
                )}

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={() => {
                    onClose();
                    onContinueDialogue(record);
                  }}
                  className="btn-ink min-h-[42px] px-4 py-2 rounded-xl text-[13.5px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <MessageSquarePlus className="w-4 h-4" />
                  <span>继续追问</span>
                </motion.button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <ImageLightbox image={lightboxImage} onClose={() => setLightboxImage(null)} />
    </>
  );
}
