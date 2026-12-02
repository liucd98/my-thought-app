import { useState } from 'react';

interface BrandMarkProps {
  size?: 'sm' | 'md';
}

export function BrandMark({ size = 'md' }: BrandMarkProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const dimClass = size === 'sm' ? 'w-7 h-7 rounded-[8px]' : 'w-8 h-8 rounded-[9px]';

  if (imgFailed) {
    return (
      <span
        aria-hidden="true"
        className={`${dimClass} bg-[#171611] text-[#F6F3EC] font-editorial text-[14px] font-semibold inline-flex items-center justify-center shrink-0 ring-1 ring-black/10 shadow-[0_2px_6px_rgba(23,22,17,0.16)]`}
      >
        思
      </span>
    );
  }

  return (
    <img
      src="/pwa-192x192.png"
      alt=""
      aria-hidden="true"
      referrerPolicy="no-referrer"
      onError={() => setImgFailed(true)}
      className={`${dimClass} object-cover shrink-0 ring-1 ring-black/10 shadow-[0_2px_6px_rgba(23,22,17,0.16)]`}
    />
  );
}
