import { formatRecordDate } from '../storage';
import { ThoughtRecord } from '../types';

interface RecordCardProps {
  record: ThoughtRecord;
  isHighlighted?: boolean;
  onOpen: (record: ThoughtRecord) => void;
  onTagClick?: (tag: string) => void;
}

export function RecordCard({
  record,
  isHighlighted = false,
  onOpen,
  onTagClick,
}: RecordCardProps) {
  const userTurnCount = record.messages.filter((m) => m.role === 'user').length;
  const allImages = record.messages.flatMap((m) => m.images ?? []);
  const previewImages = allImages.slice(0, 3);
  const extraImageCount = allImages.length - previewImages.length;

  return (
    <article
      className={`group bg-white rounded-2xl border transition-all duration-200 flex flex-col justify-between p-5 sm:p-6 ${
        isHighlighted
          ? 'border-[#1C1C1A] ring-1 ring-[#1C1C1A]/10'
          : 'border-[#E6E6E2] hover:border-[#C8C8C0]'
      }`}
    >
      <button
        type="button"
        onClick={() => onOpen(record)}
        className="text-left w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1C1C1A]/20 rounded-lg cursor-pointer"
      >
        <h3 className="font-editorial text-[17px] sm:text-[18px] font-semibold leading-[1.45] text-[#1C1C1A] text-balance group-hover:text-black transition-colors">
          {record.title}
        </h3>

        <p className="mt-2.5 text-[14.5px] leading-[1.7] text-[#595954] line-clamp-3">
          {record.summary}
        </p>

        {previewImages.length > 0 && (
          <div className="mt-3.5 flex items-center gap-2">
            {previewImages.map((img) => (
              <div
                key={img.id}
                className="w-16 h-14 rounded-xl overflow-hidden border border-[#ECECE8] bg-[#F7F7F5] shrink-0"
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
              <span className="text-[12px] text-[#8A8A82] tabular-nums pl-1">
                +{extraImageCount}
              </span>
            )}
          </div>
        )}
      </button>

      <div className="mt-4 pt-3.5 border-t border-[#F1F1ED] flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-[12.5px] text-[#8A8A82]">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          {record.tags.map((tag) =>
            onTagClick ? (
              <button
                key={tag}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onTagClick(tag);
                }}
                className="text-[#5E6B63] hover:text-[#1C1C1A] transition-colors cursor-pointer whitespace-nowrap py-0.5"
              >
                #{tag}
              </button>
            ) : (
              <span key={tag} className="text-[#5E6B63] whitespace-nowrap">
                #{tag}
              </span>
            )
          )}
        </div>

        <div className="flex items-center gap-1.5 tabular-nums whitespace-nowrap shrink-0 text-[12px] text-[#94948C]">
          {record.isSummarizing ? (
            <span className="text-[#5E6B63]">正在自动整理标题…</span>
          ) : (
            <>
              <time dateTime={new Date(record.createdAt).toISOString()}>
                {formatRecordDate(record.createdAt)}
              </time>
              <span aria-hidden="true">·</span>
              <span>
                {record.kind === 'article' ? '文章拆解' : `${userTurnCount} 轮`}
              </span>
            </>
          )}
        </div>
      </div>
    </article>
  );
}
