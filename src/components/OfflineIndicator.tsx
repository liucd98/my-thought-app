import { WifiOff } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  return (
    <AnimatePresence>
      {!isOnline && (
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          role="status"
          aria-live="polite"
          className="fixed bottom-[126px] md:bottom-6 left-4 z-[65] inline-flex items-center gap-2 rounded-xl bg-[#2B2620] text-[#FAF8F3] border border-white/10 px-3.5 py-2 text-[12.5px] font-medium shadow-[0_10px_28px_rgba(24,23,21,0.22)]"
        >
          <WifiOff className="w-3.5 h-3.5 text-[#D8B480] shrink-0" />
          <span>离线模式 · 本地记录与想法库可继续浏览</span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
