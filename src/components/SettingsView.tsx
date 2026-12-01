import { Download, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import {
  estimateStorageBytes,
  exportRecordsToJson,
  formatBytes,
  parseImportedBackup,
} from '../storage';
import { AgentMemoryState, MatureViewpointDoc, ThoughtRecord } from '../types';

interface SettingsViewProps {
  records: ThoughtRecord[];
  viewpointDocs: MatureViewpointDoc[];
  memory: AgentMemoryState;
  onImportBackup: (
    importedRecords: ThoughtRecord[],
    importedMemory: AgentMemoryState | null,
    importedViewpointDocs?: MatureViewpointDoc[]
  ) => void;
  onClearAll: () => void;
  onNotify: (message: string) => void;
}

export function SettingsView({
  records,
  viewpointDocs,
  memory,
  onImportBackup,
  onClearAll,
  onNotify,
}: SettingsViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const totalMessages = records.reduce((sum, r) => sum + r.messages.length, 0);
  const storageSize = formatBytes(estimateStorageBytes(records, memory, viewpointDocs));

  const handleExport = () => {
    exportRecordsToJson(records, memory, viewpointDocs);
    onNotify(
      `已导出 ${records.length} 条记录、${viewpointDocs.length} 份观点文档与多层记忆`
    );
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImportError(null);
    try {
      const text = await file.text();
      const {
        records: importedRecords,
        viewpointDocs: importedDocs,
        memory: importedMemory,
      } = parseImportedBackup(text);
      onImportBackup(importedRecords, importedMemory, importedDocs);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '导入失败，请检查文件格式。');
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-8 pt-5 sm:pt-10 pb-28 md:pb-16">
      <header className="pb-6 border-b border-[#E8E8E4]">
        <h1 className="font-editorial text-[24px] sm:text-[28px] font-semibold tracking-tight text-[#1C1C1A]">
          设置与备份
        </h1>
        <p className="mt-1 text-[13.5px] text-[#787872]">
          所有灵感记录与 Agent 多层记忆均保存在本地浏览器存储中，刷新页面不会丢失。
        </p>
      </header>

      <section className="mt-7 bg-white border border-[#E6E6E2] rounded-2xl p-5 sm:p-6">
        <h2 className="text-[16px] font-semibold text-[#1C1C1A]">数据备份与恢复</h2>
        <p className="mt-1.5 text-[14px] leading-relaxed text-[#666660]">
          一键导出 JSON 备份文件（包含全部历史灵感、原始对话以及三层 Agent 记忆），可在更换设备或清理缓存后随时导入恢复。
        </p>

        <div className="mt-4 pt-4 border-t border-[#F1F1ED] flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-[#787872] tabular-nums">
          <span>已存记录：{records.length} 条</span>
          <span aria-hidden="true">·</span>
          <span>成熟观点：{viewpointDocs.length} 份</span>
          <span aria-hidden="true">·</span>
          <span>对话消息：{totalMessages} 条</span>
          <span aria-hidden="true">·</span>
          <span>动态记忆：{memory.dynamicMemories.length} 条</span>
          <span aria-hidden="true">·</span>
          <span>占用空间：{storageSize}</span>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleExport}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#1C1C1A] text-white text-[14px] font-medium inline-flex items-center gap-2 hover:bg-[#32322E] active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>导出所有记录为 JSON</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white border border-[#DCDCD6] text-[#1C1C1A] text-[14px] font-medium inline-flex items-center gap-2 hover:border-[#1C1C1A] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-4 h-4 shrink-0" />
            <span>导入 JSON 备份</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleFileSelected}
            className="hidden"
          />
        </div>

        {importError && (
          <p role="alert" className="mt-3 text-[13px] text-[#8F2D24]">
            {importError}
          </p>
        )}
      </section>

      <section className="mt-5 bg-white border border-[#E6E6E2] rounded-2xl p-5 sm:p-6">
        <h2 className="text-[16px] font-semibold text-[#1C1C1A]">多层记忆工作机制</h2>
        <p className="mt-2 text-[14px] leading-[1.75] text-[#595954]">
          对话时，Agent 会自动融合「核心画像（职业与性格）」「回答风格与禁忌」以及「动态沉淀记忆与近期脉络」，始终保持零客套、精炼有力的追问与延伸。你可以在【Agent 记忆】页面随时微调、置顶或停用任意一条记忆。
        </p>
      </section>

      <section className="mt-5 bg-white border border-[#E6E6E2] rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-[15.5px] font-semibold text-[#1C1C1A]">清空本地记录</h2>
            <p className="mt-1 text-[13.5px] text-[#787872]">
              删除当前浏览器内保存的全部灵感记录（保留核心画像与回答风格设定），操作不可撤销。
            </p>
          </div>

          {confirmClear ? (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  onClearAll();
                  setConfirmClear(false);
                }}
                className="min-h-[40px] px-4 rounded-xl bg-[#8F2D24] text-white text-[13.5px] font-medium hover:bg-[#73231C] cursor-pointer whitespace-nowrap"
              >
                确认清空
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="min-h-[40px] px-3.5 rounded-xl border border-[#DCDCD6] text-[13.5px] text-[#595954] hover:text-[#1C1C1A] cursor-pointer whitespace-nowrap"
              >
                取消
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              disabled={records.length === 0 && viewpointDocs.length === 0}
              className="min-h-[40px] px-4 rounded-xl border border-[#E6E6E2] text-[13.5px] text-[#8F2D24] hover:bg-[#FDF4F3] hover:border-[#ECCAC6] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Trash2 className="w-4 h-4" />
              <span>清空全部记录</span>
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
