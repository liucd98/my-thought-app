import { BookOpen, Brain, FileText, Layers, Plus, Settings } from 'lucide-react';
import { motion } from 'motion/react';
import { NavTab } from '../types';
import { BrandMark } from './BrandMark';
import { PWAInstallButton } from './PWAInstallButton';

interface NavigationProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onNewInspiration: () => void;
  onDeconstructArticle: () => void;
  recordCount: number;
  tagCount: number;
  activeMemoryCount: number;
}

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  mobileLabel: string;
  icon: typeof BookOpen;
}> = [
  { id: 'records', label: '记录列表', mobileLabel: '记录', icon: BookOpen },
  { id: 'library', label: '想法库', mobileLabel: '想法库', icon: Layers },
  { id: 'memory', label: 'Agent 记忆', mobileLabel: '记忆', icon: Brain },
  { id: 'settings', label: '设置与备份', mobileLabel: '设置', icon: Settings },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  onNewInspiration,
  onDeconstructArticle,
  recordCount,
  tagCount,
  activeMemoryCount,
}: NavigationProps) {
  return (
    <aside className="hidden md:flex md:flex-col md:w-64 shrink-0 border-r border-[#181715]/[0.07] bg-[#FAF8F3] min-h-dvh sticky top-0 h-dvh select-none">
      {/* Brand Lockup */}
      <div className="px-5 pt-7 pb-6">
        <button
          type="button"
          onClick={() => onSelectTab('records')}
          className="inline-flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#181715]/20 rounded-xl cursor-pointer group"
        >
          <BrandMark size="md" />
          <span className="font-editorial text-[21px] font-semibold tracking-[-0.015em] text-[#181715] whitespace-nowrap">
            思绪
          </span>
        </button>
      </div>

      {/* Creation Actions */}
      <div className="px-4 mb-6 space-y-2">
        <motion.button
          type="button"
          whileTap={{ scale: 0.975 }}
          onClick={onNewInspiration}
          className="btn-ink w-full min-h-[44px] px-4 py-2.5 rounded-xl text-[14px] font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4 shrink-0" strokeWidth={2.2} />
          <span>新建灵感</span>
        </motion.button>

        <motion.button
          type="button"
          whileTap={{ scale: 0.975 }}
          onClick={onDeconstructArticle}
          className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#FCFBF8] border border-[#181715]/[0.09] text-[#181715] text-[13.5px] font-medium flex items-center justify-center gap-1.5 hover:border-[#181715]/25 hover:bg-white transition-all cursor-pointer whitespace-nowrap shadow-[0_1px_2px_rgba(24,23,21,0.03)]"
        >
          <FileText className="w-3.5 h-3.5 shrink-0 text-[#3D5A4C]" strokeWidth={2} />
          <span>拆解文章/观点</span>
        </motion.button>
      </div>

      {/* Primary Navigation */}
      <nav className="flex-1 px-3 space-y-1" aria-label="主导航">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative w-full min-h-[42px] px-3.5 py-2 rounded-xl flex items-center gap-3 text-[14px] transition-colors cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'text-[#181715] font-medium'
                  : 'text-[#6D6960] hover:text-[#181715] hover:bg-[#EFECE4]/65'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="desktop-sidebar-active"
                  transition={{ type: 'spring', stiffness: 460, damping: 35 }}
                  className="absolute inset-0 rounded-xl bg-[#FCFBF8] ring-1 ring-[#181715]/[0.06] shadow-[0_2px_8px_-2px_rgba(24,23,21,0.07)]"
                />
              )}
              <Icon
                className={`relative z-10 w-[17px] h-[17px] shrink-0 transition-colors ${
                  isActive ? 'text-[#3D5A4C]' : ''
                }`}
                strokeWidth={isActive ? 2.1 : 1.75}
              />
              <span className="relative z-10">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Sidebar Footer + Optional PWA Install */}
      <div className="px-4 py-4 border-t border-[#181715]/[0.06] space-y-3">
        <PWAInstallButton variant="sidebar" />
        <div className="px-2 text-[12px] text-[#848078] tabular-nums flex items-center justify-between">
          <span>{recordCount} 条记录</span>
          <span aria-hidden="true" className="text-[#CBC6BC]">·</span>
          <span>{tagCount} 标签</span>
          <span aria-hidden="true" className="text-[#CBC6BC]">·</span>
          <span>{activeMemoryCount} 记忆</span>
        </div>
      </div>
    </aside>
  );
}

export function MobileBottomNav({
  activeTab,
  onSelectTab,
}: Pick<NavigationProps, 'activeTab' | 'onSelectTab'>) {
  return (
    <nav
      aria-label="底部导航"
      className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#FCFBF8]/88 backdrop-blur-xl border-t border-[#181715]/[0.07] pb-safe"
    >
      <div className="grid grid-cols-4 h-[54px] max-w-lg mx-auto px-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors cursor-pointer ${
                isActive ? 'text-[#181715]' : 'text-[#8E8A81] active:text-[#181715]'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="mobile-nav-indicator"
                  transition={{ type: 'spring', stiffness: 480, damping: 35 }}
                  className="absolute top-0 left-1/2 -translate-x-1/2 w-7 h-[2px] rounded-full bg-[#181715]"
                />
              )}
              <motion.span
                animate={{ scale: isActive ? 1.05 : 1, y: isActive ? -0.5 : 0 }}
                transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                className="flex items-center justify-center"
              >
                <Icon
                  className={`w-[20px] h-[20px] ${isActive ? 'text-[#181715]' : ''}`}
                  strokeWidth={isActive ? 2.15 : 1.7}
                />
              </motion.span>
              <span
                className={`text-[10.5px] leading-none tracking-tight whitespace-nowrap ${
                  isActive ? 'font-semibold text-[#181715]' : 'font-normal'
                }`}
              >
                {item.mobileLabel}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
