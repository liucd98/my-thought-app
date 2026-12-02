import {
  Check,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Pin,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { requestMemoryExtraction } from '../api';
import { formatRecordDate, generateId } from '../storage';
import {
  AgentMemoryState,
  DynamicMemoryItem,
  MemoryLayerType,
  StylePreset,
  ThoughtRecord,
  VerbosityLevel,
} from '../types';

interface MemoryViewProps {
  memory: AgentMemoryState;
  records: ThoughtRecord[];
  onChangeMemory: (next: AgentMemoryState) => void;
  onNotify: (message: string) => void;
}

export const STYLE_PRESET_OPTIONS: Array<{
  id: StylePreset;
  label: string;
  desc: string;
}> = [
  {
    id: 'sharp',
    label: '犀利批判',
    desc: '直击隐含假设与思维盲区，优先抛出反直觉视角。',
  },
  {
    id: 'socratic',
    label: '苏格拉底追问',
    desc: '不急于给结论，用高密度追问逼近问题核心矛盾。',
  },
  {
    id: 'structural',
    label: '结构推演',
    desc: '将零散念头抽象成底层变量、因果链与高杠杆模型。',
  },
  {
    id: 'pragmatic',
    label: '冷峻务实',
    desc: '剥离空想与情绪，直指现实代价与最小可执行动作。',
  },
];

const VERBOSITY_OPTIONS: Array<{ id: VerbosityLevel; label: string }> = [
  { id: 'ultra_short', label: '极简 1~2 句' },
  { id: 'concise', label: '标准 2~3 句' },
  { id: 'balanced', label: '展开 3~4 句' },
];

const LAYER_META: Record<MemoryLayerType, { label: string }> = {
  identity: { label: '身份事实' },
  trait: { label: '性格特质' },
  preference: { label: '表达偏好' },
  pattern: { label: '思维习惯' },
};

const LAYER_ORDER: MemoryLayerType[] = ['identity', 'trait', 'preference', 'pattern'];

export function MemoryView({
  memory,
  records,
  onChangeMemory,
  onNotify,
}: MemoryViewProps) {
  const [layerFilter, setLayerFilter] = useState<'all' | MemoryLayerType>('all');
  const [isAdding, setIsAdding] = useState(false);
  const [newLayer, setNewLayer] = useState<MemoryLayerType>('trait');
  const [newContent, setNewContent] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);

  const activeDynamicCount = useMemo(
    () => memory.dynamicMemories.filter((m) => m.enabled).length,
    [memory.dynamicMemories]
  );

  const identityFilledCount = useMemo(() => {
    const vals = [
      memory.identity.profession,
      memory.identity.personality,
      memory.identity.focusAreas,
      memory.identity.background,
    ];
    return vals.filter((v) => v.trim().length > 0).length;
  }, [memory.identity]);

  const filteredDynamicMemories = useMemo(() => {
    const list =
      layerFilter === 'all'
        ? memory.dynamicMemories
        : memory.dynamicMemories.filter((m) => m.layer === layerFilter);
    return [...list].sort(
      (a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt - a.createdAt
    );
  }, [memory.dynamicMemories, layerFilter]);

  const activePresetLabel =
    STYLE_PRESET_OPTIONS.find((p) => p.id === memory.style.preset)?.label ?? '犀利批判';

  const updateIdentity = (field: keyof AgentMemoryState['identity'], value: string) => {
    onChangeMemory({
      ...memory,
      identity: {
        ...memory.identity,
        [field]: value,
      },
      updatedAt: Date.now(),
    });
  };

  const updateStyle = <K extends keyof AgentMemoryState['style']>(
    field: K,
    value: AgentMemoryState['style'][K]
  ) => {
    onChangeMemory({
      ...memory,
      style: {
        ...memory.style,
        [field]: value,
      },
      updatedAt: Date.now(),
    });
  };

  const handleAddMemory = () => {
    const trimmed = newContent.trim();
    if (!trimmed) return;

    const item: DynamicMemoryItem = {
      id: generateId(),
      layer: newLayer,
      content: trimmed.slice(0, 160),
      sourceTitle: '手动添加',
      pinned: false,
      enabled: true,
      createdAt: Date.now(),
    };

    onChangeMemory({
      ...memory,
      dynamicMemories: [item, ...memory.dynamicMemories],
      updatedAt: Date.now(),
    });

    setNewContent('');
    setIsAdding(false);
    onNotify('已添加至动态记忆');
  };

  const handleTogglePin = (id: string) => {
    onChangeMemory({
      ...memory,
      dynamicMemories: memory.dynamicMemories.map((m) =>
        m.id === id ? { ...m, pinned: !m.pinned } : m
      ),
      updatedAt: Date.now(),
    });
  };

  const handleToggleItemEnabled = (id: string) => {
    onChangeMemory({
      ...memory,
      dynamicMemories: memory.dynamicMemories.map((m) =>
        m.id === id ? { ...m, enabled: !m.enabled } : m
      ),
      updatedAt: Date.now(),
    });
  };

  const handleDeleteItem = (id: string) => {
    onChangeMemory({
      ...memory,
      dynamicMemories: memory.dynamicMemories.filter((m) => m.id !== id),
      updatedAt: Date.now(),
    });
    onNotify('已移除该条记忆');
  };

  const handleSaveInlineEdit = (id: string) => {
    const trimmed = editingText.trim();
    if (!trimmed) return;
    onChangeMemory({
      ...memory,
      dynamicMemories: memory.dynamicMemories.map((m) =>
        m.id === id ? { ...m, content: trimmed.slice(0, 160) } : m
      ),
      updatedAt: Date.now(),
    });
    setEditingId(null);
    setEditingText('');
  };

  const handleExtractFromHistory = async () => {
    if (records.length === 0 || isExtracting) return;
    setExtractError(null);
    setIsExtracting(true);
    try {
      const existingTexts = [
        ...memory.dynamicMemories.map((m) => m.content),
        memory.identity.profession,
        memory.identity.personality,
      ].filter(Boolean);

      const candidates = await requestMemoryExtraction(records, existingTexts);
      if (candidates.length === 0) {
        onNotify('历史记录中暂未发现新的长期记忆线索');
        return;
      }

      const existingSet = new Set(memory.dynamicMemories.map((m) => m.content.trim()));
      const freshItems: DynamicMemoryItem[] = candidates
        .filter((c) => !existingSet.has(c.content.trim()))
        .map((c) => ({
          id: generateId(),
          layer: c.layer,
          content: c.content.trim(),
          sourceTitle: '历史灵感提炼',
          pinned: false,
          enabled: true,
          createdAt: Date.now(),
        }));

      if (freshItems.length === 0) {
        onNotify('提炼出的记忆均已存在');
        return;
      }

      onChangeMemory({
        ...memory,
        dynamicMemories: [...freshItems, ...memory.dynamicMemories],
        updatedAt: Date.now(),
      });
      onNotify(`已从历史灵感中提炼 ${freshItems.length} 条新记忆`);
    } catch (err) {
      setExtractError(err instanceof Error ? err.message : '提炼失败，请稍后重试。');
    } finally {
      setIsExtracting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-8 pt-6 sm:pt-11 pb-40 md:pb-20">
      <header className="pb-6 border-b border-[#181715]/[0.08] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-editorial text-[26px] sm:text-[32px] font-semibold tracking-[-0.02em] text-[#181715] leading-tight">
            Agent 记忆
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] text-[#7A766E] tabular-nums">
            <span>核心画像 {identityFilledCount}/4</span>
            <span aria-hidden="true" className="text-[#CBC6BC]">·</span>
            <span>风格：{activePresetLabel}</span>
            <span aria-hidden="true" className="text-[#CBC6BC]">·</span>
            <span>已启用 {activeDynamicCount} 条沉淀记忆</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() =>
              onChangeMemory({ ...memory, enabled: !memory.enabled, updatedAt: Date.now() })
            }
            className={`min-h-[40px] px-3.5 py-2 rounded-xl text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              memory.enabled
                ? 'btn-ink'
                : 'bg-[#FCFBF8] text-[#666259] border border-[#181715]/[0.1] hover:text-[#181715]'
            }`}
          >
            {memory.enabled ? '对话记忆：已开启' : '对话记忆：已暂停'}
          </button>

          <button
            type="button"
            onClick={() =>
              onChangeMemory({ ...memory, autoLearn: !memory.autoLearn, updatedAt: Date.now() })
            }
            className={`min-h-[40px] px-3.5 py-2 rounded-xl text-[13px] transition-colors cursor-pointer whitespace-nowrap ${
              memory.autoLearn
                ? 'bg-[#EAE6DC] text-[#181715] font-medium hover:bg-[#E1DDD1]'
                : 'bg-[#FCFBF8] text-[#848078] border border-[#181715]/[0.08] hover:text-[#181715]'
            }`}
          >
            {memory.autoLearn ? '归档自动学习：开' : '归档自动学习：关'}
          </button>
        </div>
      </header>

      {/* Layer 1: Core Identity */}
      <section className="mt-7 surface-card rounded-2xl p-5 sm:p-6">
        <div className="flex items-baseline justify-between gap-3">
          <div>
            <h2 className="font-editorial text-[18px] font-semibold text-[#1C1C1A]">
              01. 核心画像记忆
            </h2>
            <p className="mt-1 text-[13.5px] text-[#787872]">
              长期稳定的个人背景，帮助 AI 理解你的处境与思维惯性，所有输入自动保存。
            </p>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="mem-profession" className="block text-[12.5px] text-[#666660] mb-1.5">
              职业与角色
            </label>
            <input
              id="mem-profession"
              type="text"
              value={memory.identity.profession}
              onChange={(e) => updateIdentity('profession', e.target.value)}
              placeholder="例如：独立产品经理 / 算法工程师 / 早期创业者"
              className="w-full h-[42px] px-3.5 rounded-xl bg-[#FBFBF9] border border-[#E6E6E2] focus:border-[#1C1C1A] focus:bg-white focus:outline-none text-[14px] text-[#1C1C1A] placeholder:text-[#A8A8A0] transition-colors"
            />
          </div>

          <div>
            <label htmlFor="mem-focus" className="block text-[12.5px] text-[#666660] mb-1.5">
              长期关注领域
            </label>
            <input
              id="mem-focus"
              type="text"
              value={memory.identity.focusAreas}
              onChange={(e) => updateIdentity('focusAreas', e.target.value)}
              placeholder="例如：AI 应用设计、个人效率系统、商业策略"
              className="w-full h-[42px] px-3.5 rounded-xl bg-[#FBFBF9] border border-[#E6E6E2] focus:border-[#1C1C1A] focus:bg-white focus:outline-none text-[14px] text-[#1C1C1A] placeholder:text-[#A8A8A0] transition-colors"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="mem-personality" className="block text-[12.5px] text-[#666660] mb-1.5">
              性格与思维特质
            </label>
            <textarea
              id="mem-personality"
              rows={2}
              value={memory.identity.personality}
              onChange={(e) => updateIdentity('personality', e.target.value)}
              placeholder="例如：偏好第一性原理和极简逻辑；遇到宏大目标容易陷入过度规划或完美主义拖延"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#FBFBF9] border border-[#E6E6E2] focus:border-[#1C1C1A] focus:bg-white focus:outline-none text-[14px] leading-relaxed text-[#1C1C1A] placeholder:text-[#A8A8A0] resize-none transition-colors"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="mem-background" className="block text-[12.5px] text-[#666660] mb-1.5">
              当前阶段与核心目标（选填）
            </label>
            <textarea
              id="mem-background"
              rows={2}
              value={memory.identity.background}
              onChange={(e) => updateIdentity('background', e.target.value)}
              placeholder="例如：今年的核心命题是把副业做成可持续的独立产品，同时保持低焦虑的生活节奏"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#FBFBF9] border border-[#E6E6E2] focus:border-[#1C1C1A] focus:bg-white focus:outline-none text-[14px] leading-relaxed text-[#1C1C1A] placeholder:text-[#A8A8A0] resize-none transition-colors"
            />
          </div>
        </div>
      </section>

      {/* Layer 2: Interaction & Response Style */}
      <section className="mt-5 surface-card rounded-2xl p-5 sm:p-6">
        <h2 className="font-editorial text-[19px] font-semibold text-[#181715]">
          02. 回答风格与交互边界
        </h2>
        <p className="mt-1 text-[13.5px] text-[#7A766E]">
          定制 AI 伙伴与你交锋的方式，始终保持零客套、零拍马屁的克制底色。
        </p>

        <div className="mt-5">
          <span className="block text-[12.5px] text-[#666259] mb-2">思维交锋风格</span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {STYLE_PRESET_OPTIONS.map((option) => {
              const isSelected = memory.style.preset === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => updateStyle('preset', option.id)}
                  className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-[#181715] text-[#FAF8F3] border-[#181715] shadow-[0_8px_22px_-8px_rgba(24,23,21,0.34)]'
                      : 'bg-[#FAF8F3] text-[#181715] border-[#181715]/[0.08] hover:border-[#181715]/25 hover:bg-white'
                  }`}
                >
                  <div className="text-[14px] font-medium">{option.label}</div>
                  <p
                    className={`mt-1 text-[12.5px] leading-relaxed ${
                      isSelected ? 'text-white/75' : 'text-[#787872]'
                    }`}
                  >
                    {option.desc}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-5">
          <span className="block text-[12.5px] text-[#666660] mb-2">单次回复篇幅</span>
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#F2F2EE] rounded-xl">
            {VERBOSITY_OPTIONS.map((opt) => {
              const isSelected = memory.style.verbosity === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateStyle('verbosity', opt.id)}
                  className={`relative min-h-[36px] px-3.5 py-1.5 rounded-lg text-[13px] transition-colors cursor-pointer whitespace-nowrap ${
                    isSelected
                      ? 'text-[#1C1C1A] font-medium'
                      : 'text-[#666660] hover:text-[#1C1C1A]'
                  }`}
                >
                  {isSelected && (
                    <motion.span
                      layoutId="memory-verbosity-pill"
                      transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                      className="absolute inset-0 rounded-lg bg-white shadow-xs"
                    />
                  )}
                  <span className="relative z-10">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="mem-directives" className="block text-[12.5px] text-[#666660] mb-1.5">
              偏好切入角度 / 语言风格
            </label>
            <input
              id="mem-directives"
              type="text"
              value={memory.style.customDirectives}
              onChange={(e) => updateStyle('customDirectives', e.target.value)}
              placeholder="例如：多从博弈与成本角度切入，结论先行"
              className="w-full h-[42px] px-3.5 rounded-xl bg-[#FBFBF9] border border-[#E6E6E2] focus:border-[#1C1C1A] focus:bg-white focus:outline-none text-[14px] text-[#1C1C1A] placeholder:text-[#A8A8A0] transition-colors"
            />
          </div>

          <div>
            <label htmlFor="mem-avoid" className="block text-[12.5px] text-[#666660] mb-1.5">
              明确避免 / 表达禁忌
            </label>
            <input
              id="mem-avoid"
              type="text"
              value={memory.style.avoidList}
              onChange={(e) => updateStyle('avoidList', e.target.value)}
              placeholder="例如：不要讲空泛大道理、不要用鸡汤或感叹号"
              className="w-full h-[42px] px-3.5 rounded-xl bg-[#FBFBF9] border border-[#E6E6E2] focus:border-[#1C1C1A] focus:bg-white focus:outline-none text-[14px] text-[#1C1C1A] placeholder:text-[#A8A8A0] transition-colors"
            />
          </div>
        </div>
      </section>

      {/* Layer 3: Dynamic Episodic & Cognitive Memories */}
      <section className="mt-5 surface-card rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <h2 className="font-editorial text-[18px] font-semibold text-[#1C1C1A]">
              03. 动态沉淀记忆
            </h2>
            <p className="mt-1 text-[13.5px] text-[#787872]">
              每次归档对话时自动沉淀关于你的长期认知，你可随时置顶、停用、编辑或删除。
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExtractFromHistory}
              disabled={records.length === 0 || isExtracting}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-[#DCDCD6] bg-[#FBFBF9] text-[13px] font-medium text-[#1C1C1A] hover:border-[#1C1C1A] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {isExtracting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>提炼中...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>从历史提炼</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setIsAdding((prev) => !prev)}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#1C1C1A] text-white text-[13px] font-medium hover:bg-[#32322E] inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>添加记忆</span>
            </button>
          </div>
        </div>

        {extractError && (
          <p role="alert" className="mt-3 text-[13px] text-[#8F2D24]">
            {extractError}
          </p>
        )}

        {isAdding && (
          <div className="mt-4 p-4 rounded-xl bg-[#F7F7F5] border border-[#E6E6E2] space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {LAYER_ORDER.map((layer) => (
                <button
                  key={layer}
                  type="button"
                  onClick={() => setNewLayer(layer)}
                  className={`min-h-[34px] px-3 rounded-lg text-[12.5px] transition-colors cursor-pointer whitespace-nowrap ${
                    newLayer === layer
                      ? 'bg-[#1C1C1A] text-white font-medium'
                      : 'bg-white text-[#666660] border border-[#E6E6E2] hover:text-[#1C1C1A]'
                  }`}
                >
                  {LAYER_META[layer].label}
                </button>
              ))}
            </div>

            <textarea
              rows={2}
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder="写下希望 Agent 长期记住的一条事实、性格特点或表达偏好..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#DCDCD6] focus:border-[#1C1C1A] focus:outline-none text-[14px] leading-relaxed text-[#1C1C1A] resize-none"
            />

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsAdding(false);
                  setNewContent('');
                }}
                className="min-h-[36px] px-3.5 rounded-lg text-[13px] text-[#666660] hover:bg-[#ECECE7] cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleAddMemory}
                disabled={!newContent.trim()}
                className="min-h-[36px] px-4 rounded-lg bg-[#1C1C1A] text-white text-[13px] font-medium hover:bg-[#32322E] cursor-pointer disabled:opacity-40"
              >
                确认添加
              </button>
            </div>
          </div>
        )}

        {/* Filter tabs */}
        <div className="mt-5 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          <button
            type="button"
            onClick={() => setLayerFilter('all')}
            className={`relative min-h-[34px] px-3 rounded-lg text-[13px] transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
              layerFilter === 'all'
                ? 'text-[#1C1C1A] font-medium'
                : 'text-[#787872] hover:text-[#1C1C1A]'
            }`}
          >
            {layerFilter === 'all' && (
              <motion.span
                layoutId="memory-layer-pill"
                transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                className="absolute inset-0 rounded-lg bg-[#ECECE7]"
              />
            )}
            <span className="relative z-10">全部 {memory.dynamicMemories.length}</span>
          </button>
          {LAYER_ORDER.map((layer) => {
            const count = memory.dynamicMemories.filter((m) => m.layer === layer).length;
            const isSelected = layerFilter === layer;
            return (
              <button
                key={layer}
                type="button"
                onClick={() => setLayerFilter(layer)}
                className={`relative min-h-[34px] px-3 rounded-lg text-[13px] transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                  isSelected
                    ? 'text-[#1C1C1A] font-medium'
                    : 'text-[#787872] hover:text-[#1C1C1A]'
                }`}
              >
                {isSelected && (
                  <motion.span
                    layoutId="memory-layer-pill"
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                    className="absolute inset-0 rounded-lg bg-[#ECECE7]"
                  />
                )}
                <span className="relative z-10">
                  {LAYER_META[layer].label} {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Memory list */}
        {filteredDynamicMemories.length === 0 ? (
          <div className="mt-4 py-10 text-center border-t border-[#F0F0EC]">
            <p className="text-[14px] text-[#787872]">
              {memory.dynamicMemories.length === 0
                ? '还没有沉淀的动态记忆，可点击上方“从历史提炼”或在对话归档时自动积累。'
                : '该分类下暂无记忆条目。'}
            </p>
          </div>
        ) : (
          <ul className="mt-3 divide-y divide-[#F0F0EC] border-t border-[#F0F0EC]">
            {filteredDynamicMemories.map((item) => {
              const isEditingThis = editingId === item.id;
              return (
                <li key={item.id} className="py-4 first:pt-4 last:pb-1">
                  {isEditingThis ? (
                    <div className="space-y-2.5">
                      <textarea
                        rows={2}
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-[#FBFBF9] border border-[#1C1C1A] focus:outline-none text-[14px] leading-relaxed text-[#1C1C1A] resize-none"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="min-h-[34px] px-3 rounded-lg text-[13px] text-[#666660] hover:bg-[#F2F2EE] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>取消</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveInlineEdit(item.id)}
                          className="min-h-[34px] px-3.5 rounded-lg bg-[#1C1C1A] text-white text-[13px] font-medium hover:bg-[#32322E] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>保存</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-[14.5px] leading-[1.65] break-words ${
                            item.enabled ? 'text-[#1C1C1A]' : 'text-[#A3A39B] line-through'
                          }`}
                        >
                          {item.content}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[#8E8E87] tabular-nums">
                          <span className="text-[#5E6B63]">{LAYER_META[item.layer].label}</span>
                          {item.pinned && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[#1C1C1A] font-medium">已置顶</span>
                            </>
                          )}
                          {!item.enabled && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>已停用</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="truncate max-w-[200px]">{item.sourceTitle}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatRecordDate(item.createdAt)}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleTogglePin(item.id)}
                          aria-label={item.pinned ? '取消置顶' : '置顶该条记忆'}
                          title={item.pinned ? '取消置顶' : '置顶优先注入'}
                          className={`w-[36px] h-[36px] rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                            item.pinned
                              ? 'text-[#1C1C1A] bg-[#ECECE7]'
                              : 'text-[#9A9A92] hover:text-[#1C1C1A] hover:bg-[#F2F2EE]'
                          }`}
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleItemEnabled(item.id)}
                          aria-label={item.enabled ? '停用该条记忆' : '启用该条记忆'}
                          title={item.enabled ? '暂停注入' : '恢复注入'}
                          className="w-[36px] h-[36px] rounded-lg flex items-center justify-center text-[#9A9A92] hover:text-[#1C1C1A] hover:bg-[#F2F2EE] transition-colors cursor-pointer"
                        >
                          {item.enabled ? (
                            <Eye className="w-3.5 h-3.5" />
                          ) : (
                            <EyeOff className="w-3.5 h-3.5" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(item.id);
                            setEditingText(item.content);
                          }}
                          aria-label="编辑记忆"
                          title="编辑"
                          className="w-[36px] h-[36px] rounded-lg flex items-center justify-center text-[#9A9A92] hover:text-[#1C1C1A] hover:bg-[#F2F2EE] transition-colors cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteItem(item.id)}
                          aria-label="删除记忆"
                          title="删除"
                          className="w-[36px] h-[36px] rounded-lg flex items-center justify-center text-[#9A9A92] hover:text-[#8F2D24] hover:bg-[#FDF4F3] transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
