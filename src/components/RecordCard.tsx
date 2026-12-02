import { ArrowUpRight, Loader2 } from 'lucide-react';
import { motion } from 'motion/react';
import { formatRecordDate } from '../storage';
import { ThoughtRecord } from '../types';

interface RecordCardProps {
  record: ThoughtRecord;
  index?: number;
  isHighlighted?: boolean;
  onOpen: (record: ThoughtRecord) => void;
  onTagClick?: (tag: string) => void;
}

export function RecordCard({
  record,
  index = 0,
  isHighlighted = false,
  onOpen,
  onTagClick,
}: RecordCardProps) {
  const userTurnCount = record.messages.filter((m) => m.role === 'user').length;
  const pointCount =
    record.articleMeta?.points?.filter((p) => p.status !== 'ignore').length ||
    record.points?.length ||
    0;
  const allImages = record.messages.flatMap((m) => m.images ?? []);
  const previewImages = allImages.slice(0, 3);
  const extraImageCount = allImages.length - previewImages.length;

  const kindLabel = record.kind === 'article' ? '文章拆解' : '灵感对话';
  const countLabel =
    pointCount > 0 ? `${pointCount} 条观点` : `${Math.max(1, userTurnCount)} 轮对话`;

  return (
    <motion.article
      layout="position"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: 0.22,
        delay: Math.min(index * 0.03, 0.16),
        ease: [0.16, 1, 0.3, 1],
      }}
      whileTap={{ scale: 0.992 }}
      className={`group rounded-2xl flex flex-col justify-between p-5 sm:p-6 ${
        isHighlighted
          ? 'bg-[#FCFBF8] border border-[#181715] ring-1 ring-[#181715]/10 shadow-[0_12px_30px_-12px_rgba(24,23,21,0.16)]'
          : 'surface-card-interactive'
      }`}
    >
      <button
        type="button"
        onClick={() => onOpen(record)}
        className="text-left w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#181715]/20 rounded-xl cursor-pointer"
      >
        {/* Quiet editorial top metadata kicker */}
        <div className="flex items-center justify-between gap-2 text-[12px] text-[#848078] tabular-nums mb-2.5">
          {record.isSummarizing ? (
            <span className="inline-flex items-center gap-1.5 text-[#3D5A4C] font-medium">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>后台归档整理中…</span>
            </span>
          ) : (
            <div className="flex items-center gap-1.5 min-w-0 truncate">
              <span className={record.kind === 'article' ? 'text-[#3D5A4C] font-medium' : 'text-[#6D6960]'}>
                {kindLabel}
              </span>
              <span aria-hidden="true" className="text-[#CBC6BC]">·</span>
              <span>{countLabel}</span>
            </div>
          )}

          <time
            dateTime={new Date(record.createdAt).toISOString()}
            className="shrink-0 whitespace-nowrap text-[#969188]"
          >
            {formatRecordDate(record.createdAt)}
          </time>
        </div>

        {/* Serif editorial title */}
        <h3 className="font-editorial text-[18px] sm:text-[19px] font-semibold leading-[1.42] tracking-[-0.01em] text-[#181715] text-balance group-hover:text-black transition-colors">
          {record.title}
        </h3>

        {/* Summary prose */}
        <p className="mt-2.5 text-[14.5px] leading-[1.75] text-[#4F4D47] line-clamp-3">
          {record.summary}
        </p>

        {/* Image attachments strip */}
        {previewImages.length > 0 && (
          <div className="mt-4 flex items-center gap-2">
            {previewImages.map((img) => (
              <div
                key={img.id}
                className="w-16 h-14 rounded-xl overflow-hidden ring-1 ring-[#181715]/[0.07] bg-[#EFECE4] shrink-0"
              >
                <img
                  src={img.dataUrl}
                  alt={img.name || '灵感图片'}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            ))}
            {extraImageCount > 0 && (
              <span className="text-[12px] text-[#848078] tabular-nums pl-1">
                +{extraImageCount}
              </span>
            )}
          </div>
        )}
      </button>

      {/* Clean footer with tags + subtle affordance */}
      <div className="mt-4 pt-3.5 border-t border-[#181715]/[0.055] flex items-center justify-between gap-3 text-[12.5px]">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
          {record.tags.map((tag) =>
            onTagClick ? (
              <button
                key={tag}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onTagClick(tag);
                }}
                className="text-[#3D5A4C] hover:text-[#181715] transition-colors cursor-pointer whitespace-nowrap py-0.5"
              >
                #{tag}
              </button>
            ) : (
              <span key={tag} className="text-[#3D5A4C] whitespace-nowrap">
                #{tag}
              </span>
            )
          )}
        </div>

        <button
          type="button"
          onClick={() => onOpen(record)}
          aria-label={`打开「${record.title}」`}
          className="shrink-0 inline-flex items-center gap-0.5 text-[12px] text-[#969188] group-hover:text-[#181715] transition-colors cursor-pointer whitespace-nowrap"
        >
          <span className="hidden sm:inline opacity-0 group-hover:opacity-100 transition-opacity">
            阅读
          </span>
          <ArrowUpRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
        </button>
      </div>
    </motion.article>
  );
}
