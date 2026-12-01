import {
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  MessageSquarePlus,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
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

  if (!record) return null;

  const handleSaveEdit = () => {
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

  return (
    <>
      <div
        className="fixed inset-0 z-[55] flex items-end sm:items-center justify-center bg-black/35 backdrop-blur-[2px] sm:p-6"
        role="dialog"
        aria-modal="true"
        aria-label={record.title}
        onClick={onClose}
      >
        <div
          className="w-full sm:max-w-2xl max-h-[90dvh] sm:max-h-[85dvh] bg-[#FBFBF9] rounded-t-3xl sm:rounded-2xl border border-[#E6E6E2] flex flex-col overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="sm:hidden flex justify-center pt-2.5 pb-1">
            <span className="w-10 h-1 rounded-full bg-[#D8D8D2]" aria-hidden="true" />
          </div>

          <div className="px-5 sm:px-7 py-3.5 border-b border-[#ECECE8] flex items-center justify-between gap-3 shrink-0">
            <span className="text-[12.5px] text-[#8A8A82] tabular-nums">
              {formatRecordDate(record.createdAt)}
            </span>

            <div className="flex items-center gap-1">
              {!isEditing && (
                <button
                  type="button"
                  onClick={() => setIsEditing(true)}
                  aria-label="编辑摘要与标签"
                  className="min-h-[38px] px-2.5 rounded-xl text-[13px] text-[#666660] hover:text-[#1C1C1A] hover:bg-[#EFEFEC] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>编辑</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="关闭详情"
                className="min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center text-[#666660] hover:text-[#1C1C1A] hover:bg-[#EFEFEC] transition-colors cursor-pointer"
              >
                <X className="w-[18px] h-[18px]" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-5 sm:px-7 py-6 space-y-6">
            {isEditing ? (
              <div className="space-y-4">
                <div>
                  <label className="block text-[12px] text-[#787872] mb-1.5">标题</label>
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#DCDCD6] focus:border-[#1C1C1A] focus:outline-none text-[15px] font-medium text-[#1C1C1A]"
                  />
                </div>
                <div>
                  <label className="block text-[12px] text-[#787872] mb-1.5">标签（空格分隔，最多 3 个）</label>
                  <input
                    type="text"
                    value={editTagsText}
                    onChange={(e) => setEditTagsText(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#DCDCD6] focus:border-[#1C1C1A] focus:outline-none text-[14px] text-[#1C1C1A]"
                  />
                </div>
                <div>
                  <label className="block text-[12px] text-[#787872] mb-1.5">核心摘要</label>
                  <textarea
                    rows={3}
                    value={editSummary}
                    onChange={(e) => setEditSummary(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#DCDCD6] focus:border-[#1C1C1A] focus:outline-none text-[14.5px] leading-relaxed text-[#1C1C1A] resize-none"
                  />
                </div>
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setIsEditing(false)}
                    className="min-h-[38px] px-4 rounded-xl text-[13.5px] text-[#595954] hover:bg-[#EFEFEC] transition-colors cursor-pointer"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveEdit}
                    className="min-h-[38px] px-4 rounded-xl bg-[#1C1C1A] text-white text-[13.5px] font-medium hover:bg-[#32322E] transition-colors cursor-pointer"
                  >
                    保存修改
                  </button>
                </div>
              </div>
            ) : (
              <div>
                <h2 className="font-editorial text-[21px] sm:text-[24px] font-semibold text-[#1C1C1A] leading-snug text-balance">
                  {record.title}
                </h2>

                <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-[#5E6B63]">
                  {record.tags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => {
                        onTagClick(tag);
                        onClose();
                      }}
                      className="hover:text-[#1C1C1A] transition-colors cursor-pointer"
                    >
                      #{tag}
                    </button>
                  ))}
                </div>

                <div className="mt-5 p-4 sm:p-5 rounded-2xl bg-[#F2F2EE] text-[14.5px] leading-[1.75] text-[#3B3B37]">
                  {record.summary}
                </div>
              </div>
            )}

            {record.articleMeta ? (
              <div className="space-y-4 pt-5 border-t border-[#E8E8E4]">
                {record.articleMeta.sourceUrl && /^https?:\/\//i.test(record.articleMeta.sourceUrl) && (
                  <div className="flex items-center justify-between gap-3 text-[13px] text-[#6E6E68]">
                    <span className="truncate">
                      原文：{record.articleMeta.sourceTitle || record.articleMeta.sourceUrl}
                    </span>
                    <a
                      href={record.articleMeta.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="shrink-0 inline-flex items-center gap-1 text-[#5E6B63] hover:text-[#1C1C1A] transition-colors whitespace-nowrap"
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
                        className="rounded-2xl bg-white border border-[#E6E6E2] p-4 sm:p-5"
                      >
                        <div className="flex items-start gap-3">
                          <span className="font-mono text-[12px] text-[#9A9A92] tabular-nums pt-0.5 shrink-0 select-none">
                            {String(idx + 1).padStart(2, '0')}.
                          </span>
                          <div className="flex-1 min-w-0">
                            {pt.theme && (
                              <p className="text-[12px] font-medium tracking-wide text-[#5E6B63] mb-1">
                                {pt.theme}
                              </p>
                            )}
                            <h3 className="text-[15.5px] font-medium leading-[1.55] text-[#1C1C1A]">
                              {pt.claim}
                            </h3>
                            {pt.context && (
                              <p className="mt-2 text-[14px] leading-[1.8] text-[#52524D] whitespace-pre-line">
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
                      <section className="rounded-2xl bg-[#F4F3EE] border border-[#E4E2D9] p-4 sm:p-5">
                        <p className="text-[12.5px] font-medium text-[#5E6B63] mb-2.5">
                          结合你的补充观点 · AI 从原文补全的深层信息
                        </p>
                        <ul className="space-y-2 text-[14px] leading-[1.7] text-[#2F2F2B]">
                          {record.articleMeta.missedInsights.map((insight, idx) => (
                            <li key={idx} className="flex items-start gap-2.5">
                              <span className="font-mono text-[12px] text-[#8A8A82] tabular-nums pt-0.5 shrink-0">
                                {String(idx + 1).padStart(2, '0')}.
                              </span>
                              <span className="flex-1 min-w-0">{insight}</span>
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}

                    <section className="rounded-2xl bg-white border border-[#E6E6E2] p-4 sm:p-5 text-[14.5px] leading-[1.75] text-[#1C1C1A]">
                      <MarkdownContent text={record.articleMeta.structuredContent} tone="light" />
                    </section>

                    {record.articleMeta.points.length > 0 && (
                      <section className="pt-2">
                        <button
                          type="button"
                          onClick={() => setShowReviewedPoints((v) => !v)}
                          className="w-full min-h-[40px] px-3.5 py-2 rounded-xl bg-[#F2F2EE] hover:bg-[#EAEAE5] text-[13px] text-[#595954] flex items-center justify-between transition-colors cursor-pointer"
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
                                    ? 'bg-[#F5F5F2] border-[#E8E8E4] text-[#8A8A82]'
                                    : 'bg-white border-[#E6E6E2] text-[#1C1C1A]'
                                }`}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <span className="leading-relaxed">
                                    <span className="font-mono text-[11.5px] text-[#9A9A92] mr-1.5 tabular-nums">
                                      {String(idx + 1).padStart(2, '0')}.
                                    </span>
                                    {pt.theme && (
                                      <span className="text-[12px] text-[#5E6B63] mr-1.5">
                                        {pt.theme} ·
                                      </span>
                                    )}
                                    <span className={pt.status === 'ignore' ? 'line-through' : 'font-medium'}>
                                      {pt.claim}
                                    </span>
                                  </span>
                                  <span className="shrink-0 text-[11.5px] inline-flex items-center gap-0.5 text-[#787872] whitespace-nowrap">
                                    {pt.status === 'agree' && (
                                      <>
                                        <Check className="w-3 h-3 text-[#3A5A47]" />
                                        <span className="text-[#3A5A47]">认同</span>
                                      </>
                                    )}
                                    {pt.status === 'ignore' && <span>已忽略</span>}
                                  </span>
                                </div>
                                {pt.userNote.trim() && (
                                  <p className="mt-2 pt-2 border-t border-[#F0F0EC] text-[13px] leading-relaxed text-[#4A4A45]">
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
                  <div className="pt-4 border-t border-[#E8E8E4]">
                    <p className="text-[12.5px] text-[#8A8A82] mb-4 tabular-nums">
                      后续追问记录 · 共 {record.messages.length - 2} 条新消息
                    </p>
                    <div className="space-y-4">
                      {record.messages.slice(2).map((m) => {
                        const isUser = m.role === 'user';
                        return (
                          <div key={m.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                            <span className="text-[11.5px] text-[#9A9A92] mb-1 px-1">
                              {isUser ? (m.mode === 'solo' ? '独白' : '我') : '思绪 AI'}
                            </span>
                            <div
                              className={`max-w-[90%] px-4 py-3 text-[14.5px] break-words ${
                                isUser
                                  ? m.mode === 'solo'
                                    ? 'bg-[#EFECE5] text-[#1C1C1A] border border-[#E2DFD6] rounded-2xl rounded-br-md leading-[1.68]'
                                    : 'bg-[#1C1C1A] text-[#FBFBF9] rounded-2xl rounded-br-md leading-[1.65]'
                                  : 'bg-white border border-[#E6E6E2] text-[#1C1C1A] rounded-2xl rounded-bl-md leading-[1.7]'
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
              <div className="space-y-4 pt-5 border-t border-[#E8E8E4]">
                {record.points && record.points.length > 0 && (
                  <div className="space-y-3.5">
                    {record.points.map((pt, idx) => (
                      <article
                        key={pt.id}
                        className="rounded-2xl bg-white border border-[#E6E6E2] p-4 sm:p-5"
                      >
                        <div className="flex items-start gap-3">
                          <span className="font-mono text-[12px] text-[#9A9A92] tabular-nums pt-0.5 shrink-0 select-none">
                            {String(idx + 1).padStart(2, '0')}.
                          </span>
                          <div className="flex-1 min-w-0">
                            {pt.theme && (
                              <p className="text-[12px] font-medium tracking-wide text-[#5E6B63] mb-1">
                                {pt.theme}
                              </p>
                            )}
                            <h3 className="text-[15.5px] font-medium leading-[1.55] text-[#1C1C1A]">
                              {pt.claim}
                            </h3>
                            {pt.context && (
                              <p className="mt-2 text-[14px] leading-[1.8] text-[#52524D] whitespace-pre-line">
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
                      className="w-full min-h-[40px] px-3.5 py-2 rounded-xl bg-[#F2F2EE] hover:bg-[#EAEAE5] text-[13px] text-[#595954] flex items-center justify-between transition-colors cursor-pointer"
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
                            <div key={m.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                              <span className="text-[11.5px] text-[#9A9A92] mb-1 px-1">
                                {isUser ? (m.mode === 'solo' ? '独白' : '我') : '思绪 AI'}
                              </span>
                              <div
                                className={`max-w-[90%] px-4 py-3 text-[14.5px] break-words ${
                                  isUser
                                    ? m.mode === 'solo'
                                      ? 'bg-[#EFECE5] text-[#1C1C1A] border border-[#E2DFD6] rounded-2xl rounded-br-md leading-[1.68]'
                                      : 'bg-[#1C1C1A] text-[#FBFBF9] rounded-2xl rounded-br-md leading-[1.65]'
                                    : 'bg-white border border-[#E6E6E2] text-[#1C1C1A] rounded-2xl rounded-bl-md leading-[1.7]'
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
                    <p className="text-[12.5px] text-[#8A8A82] mb-4 tabular-nums">
                      原始对话记录 · 共 {record.messages.length} 条消息
                    </p>
                    <div className="space-y-4">
                      {record.messages.map((m) => {
                        const isUser = m.role === 'user';
                        const msgImages = m.images ?? [];
                        return (
                          <div key={m.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                            <span className="text-[11.5px] text-[#9A9A92] mb-1 px-1">
                              {isUser ? (m.mode === 'solo' ? '独白' : '我') : '思绪 AI'}
                            </span>
                            <div
                              className={`max-w-[90%] px-4 py-3 text-[14.5px] break-words ${
                                isUser
                                  ? m.mode === 'solo'
                                    ? 'bg-[#EFECE5] text-[#1C1C1A] border border-[#E2DFD6] rounded-2xl rounded-br-md leading-[1.68]'
                                    : 'bg-[#1C1C1A] text-[#FBFBF9] rounded-2xl rounded-br-md leading-[1.65]'
                                  : 'bg-white border border-[#E6E6E2] text-[#1C1C1A] rounded-2xl rounded-bl-md leading-[1.7]'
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

          <div className="px-5 sm:px-7 py-3.5 border-t border-[#ECECE8] bg-[#FBFBF9] pb-safe flex items-center justify-between gap-3 shrink-0">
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
                  className="min-h-[36px] px-3 rounded-lg text-[13px] text-[#666660] hover:bg-[#EFEFEC] cursor-pointer whitespace-nowrap"
                >
                  取消
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="min-h-[40px] px-3 rounded-xl text-[13.5px] text-[#8A8A82] hover:text-[#8F2D24] hover:bg-[#FDF4F3] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-4 h-4" />
                <span>删除</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onClose();
                onContinueDialogue(record);
              }}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#1C1C1A] text-white text-[13.5px] font-medium inline-flex items-center gap-1.5 hover:bg-[#32322E] active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
            >
              <MessageSquarePlus className="w-4 h-4" />
              <span>继续追问</span>
            </button>
          </div>
        </div>
      </div>

      <ImageLightbox image={lightboxImage} onClose={() => setLightboxImage(null)} />
    </>
  );
}
