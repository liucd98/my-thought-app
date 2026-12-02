import { BookOpen, Brain, FileText, Layers, Plus, Settings } from 'lucide-react';
import { motion } from 'motion/react';
import { NavTab } from '../types';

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
    <aside className="hidden md:flex md:flex-col md:w-60 lg:w-64 shrink-0 border-r border-[#E6E6E2] bg-[#FBFBF9] min-h-dvh sticky top-0 h-dvh select-none">
      <div className="px-6 pt-7 pb-6">
        <button
          type="button"
          onClick={() => onSelectTab('records')}
          className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1C1C1A]/20 rounded-md cursor-pointer"
        >
          <span className="font-editorial text-[22px] font-semibold tracking-tight text-[#1C1C1A] whitespace-nowrap">
            思绪
          </span>
        </button>
      </div>

      <div className="px-4 mb-5 space-y-2">
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={onNewInspiration}
          className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#1C1C1A] text-[#FBFBF9] text-[14px] font-medium flex items-center justify-center gap-2 hover:bg-[#32322E] transition-colors cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4 shrink-0" strokeWidth={2.2} />
          <span>新建灵感</span>
        </motion.button>

        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={onDeconstructArticle}
          className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-white border border-[#E2E2DC] text-[#1C1C1A] text-[13.5px] font-medium flex items-center justify-center gap-1.5 hover:border-[#1C1C1A] transition-colors cursor-pointer whitespace-nowrap"
        >
          <FileText className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
          <span>拆解文章/观点</span>
        </motion.button>
      </div>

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
                  ? 'text-[#1C1C1A] font-medium'
                  : 'text-[#666660] hover:text-[#1C1C1A] hover:bg-[#F2F2EE]/70'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="desktop-sidebar-active"
                  transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                  className="absolute inset-0 rounded-xl bg-[#ECECE7]"
                />
              )}
              <Icon
                className="relative z-10 w-[18px] h-[18px] shrink-0"
                strokeWidth={isActive ? 2 : 1.75}
              />
              <span className="relative z-10">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="px-6 py-5 border-t border-[#ECECE8] text-[12px] text-[#8E8E87] tabular-nums">
        <span>{recordCount} 条记录</span>
        <span className="mx-1.5" aria-hidden="true">·</span>
        <span>{tagCount} 标签</span>
        <span className="mx-1.5" aria-hidden="true">·</span>
        <span>{activeMemoryCount} 记忆</span>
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
      className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#FBFBF9]/95 backdrop-blur-md border-t border-[#E6E6E2] pb-safe"
    >
      <div className="grid grid-cols-4 h-[52px] max-w-lg mx-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition-colors cursor-pointer ${
                isActive ? 'text-[#1C1C1A]' : 'text-[#8E8E87] active:text-[#1C1C1A]'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="mobile-nav-indicator"
                  transition={{ type: 'spring', stiffness: 480, damping: 34 }}
                  className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-[2.5px] rounded-full bg-[#1C1C1A]"
                />
              )}
              <motion.span
                animate={{ scale: isActive ? 1.06 : 1, y: isActive ? -0.5 : 0 }}
                transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                className="flex items-center justify-center"
              >
                <Icon className="w-[20px] h-[20px]" strokeWidth={isActive ? 2.15 : 1.7} />
              </motion.span>
              <span
                className={`text-[11px] leading-none whitespace-nowrap ${
                  isActive ? 'font-medium' : 'font-normal'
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
