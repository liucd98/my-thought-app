import { Download, Share, Smartphone, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'sidebar' | 'compact' | 'settings';
}

export function PWAInstallButton({ variant = 'sidebar' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  // Suppress ambient install triggers when already running in standalone app mode
  if (isInstalled) {
    if (variant === 'settings') {
      return (
        <div className="inline-flex items-center gap-2 text-[13px] text-[#3D5A4C] font-medium">
          <Smartphone className="w-4 h-4 shrink-0" />
          <span>当前已处于全屏独立 App 模式（地址栏已隐藏）</span>
        </div>
      );
    }
    return null;
  }

  // For header/sidebar ambient slots, only show when Chromium install prompt is ready or on iOS Safari
  if (variant !== 'settings' && !isInstallable && !isIOS) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      {variant === 'compact' && (
        <motion.button
          type="button"
          whileTap={{ scale: 0.96 }}
          onClick={handleClick}
          className="min-h-[34px] px-3 rounded-lg bg-[#181715] text-[#FAF8F3] text-[12px] font-medium inline-flex items-center gap-1.5 hover:bg-[#2E2C28] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>安装 App</span>
        </motion.button>
      )}

      {variant === 'sidebar' && (
        <motion.button
          type="button"
          whileTap={{ scale: 0.98 }}
          onClick={handleClick}
          className="w-full min-h-[40px] px-3.5 py-2 rounded-xl bg-[#EFECE5] hover:bg-[#E7E3D9] text-[#181715] text-[13px] font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5 shrink-0 text-[#3D5A4C]" />
          <span>{isInstallable ? '安装为独立应用' : '添加到主屏幕'}</span>
        </motion.button>
      )}

      {variant === 'settings' && (
        <motion.button
          type="button"
          whileTap={{ scale: 0.98 }}
          onClick={handleClick}
          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#181715] text-[#FAF8F3] text-[14px] font-medium inline-flex items-center gap-2 hover:bg-[#2E2C28] transition-colors cursor-pointer whitespace-nowrap"
        >
          <Download className="w-4 h-4 shrink-0" />
          <span>{isInstallable ? '一键安装到桌面 / 主屏幕' : '查看全屏安装指引'}</span>
        </motion.button>
      )}

      <AnimatePresence>
        {showGuide && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            role="dialog"
            aria-modal="true"
            aria-label="安装为全屏手机应用"
            onClick={() => setShowGuide(false)}
            className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-[#181715]/40 backdrop-blur-[3px] p-0 sm:p-4"
          >
            <motion.div
              initial={{ opacity: 0, y: 28, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.98 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-[#FCFBF8] border border-[#E5E1D8] shadow-[0_20px_50px_rgba(24,23,21,0.18)] p-6 pb-safe"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-editorial text-[19px] font-semibold text-[#181715]">
                    {isIOS ? '在 iPhone / iPad 全屏安装' : '添加到主屏幕全屏使用'}
                  </h3>
                  <p className="mt-1 text-[13px] text-[#7A766E]">
                    安装后将隐藏浏览器地址栏，以原生 App 方式独立启动。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  aria-label="关闭指引"
                  className="w-9 h-9 rounded-xl flex items-center justify-center text-[#7A766E] hover:text-[#181715] hover:bg-[#EFECE5] transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <ol className="mt-5 space-y-3 text-[13.5px] leading-relaxed text-[#3D3B36]">
                {isIOS ? (
                  <>
                    <li className="flex items-start gap-2.5">
                      <span className="font-mono text-[12px] text-[#3D5A4C] font-medium pt-0.5">01.</span>
                      <span>
                        使用 <strong>Safari</strong> 浏览器打开本页面，点击底部工具栏的{' '}
                        <span className="inline-flex items-center gap-0.5 font-medium text-[#181715]">
                          <Share className="w-3.5 h-3.5 inline" /> 分享
                        </span>{' '}
                        按钮。
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <span className="font-mono text-[12px] text-[#3D5A4C] font-medium pt-0.5">02.</span>
                      <span>
                        向上滑动菜单，轻点 <strong>添加到主屏幕</strong>，然后点击右上角「添加」。
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <span className="font-mono text-[12px] text-[#3D5A4C] font-medium pt-0.5">03.</span>
                      <span>从桌面图标打开「思绪」，即可全屏无地址栏沉浸记录。</span>
                    </li>
                  </>
                ) : (
                  <>
                    <li className="flex items-start gap-2.5">
                      <span className="font-mono text-[12px] text-[#3D5A4C] font-medium pt-0.5">01.</span>
                      <span>在浏览器右上角或地址栏中点击 <strong>安装应用</strong> / <strong>添加到主屏幕</strong>。</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <span className="font-mono text-[12px] text-[#3D5A4C] font-medium pt-0.5">02.</span>
                      <span>确认安装后，应用将以全屏独立窗口运行，不再显示浏览器地址栏。</span>
                    </li>
                  </>
                )}
              </ol>

              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="mt-6 w-full min-h-[44px] rounded-xl bg-[#181715] text-[#FAF8F3] text-[14px] font-medium hover:bg-[#2E2C28] transition-colors cursor-pointer"
              >
                知道了
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
