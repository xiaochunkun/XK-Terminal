import { useState } from 'react';
import { IconX, IconAi, IconLoader } from '../../lib/icons';
import { api, type ServerSnapshot } from '../../lib/tauri';
import { useSettingsStore } from '../../stores/settingsStore';
import ReactMarkdown from 'react-markdown';

interface SnapshotDiffProps {
  snapA: ServerSnapshot;
  snapB: ServerSnapshot;
  onClose: () => void;
}

export default function SnapshotDiff({ snapA, snapB, onClose }: SnapshotDiffProps) {
  const [aiReport, setAiReport] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const settings = useSettingsStore((s) => s.settings);
  const apiKey = useSettingsStore((s) => s.apiKey);

  // 逐项对比
  const allKeys = Array.from(
    new Set([...snapA.sections.map((s) => s.key), ...snapB.sections.map((s) => s.key)]),
  );

  const diffs = allKeys.map((key) => {
    const a = snapA.sections.find((s) => s.key === key);
    const b = snapB.sections.find((s) => s.key === key);
    const same = a?.data === b?.data;
    return { key, label: a?.label ?? b?.label ?? key, dataA: a?.data ?? '', dataB: b?.data ?? '', same };
  });

  const handleAiAnalyze = async () => {
    if (!apiKey) return;
    setAiLoading(true);
    setAiReport(null);

    const diffText = diffs
      .filter((d) => !d.same)
      .map((d) => `### ${d.label}\n**快照A:**\n\`\`\`\n${d.dataA.slice(0, 500)}\n\`\`\`\n**快照B:**\n\`\`\`\n${d.dataB.slice(0, 500)}\n\`\`\``)
      .join('\n\n');

    const prompt = `以下是两次服务器快照的差异，请分析：
1. 主要变更内容
2. 潜在安全风险
3. 变更是否合理
4. 需要关注的点

${diffText}`;

    try {
      const resp = await api.aiChat(
        settings.ai,
        apiKey,
        [{ role: 'user', content: prompt }],
        false,
      );
      setAiReport(resp.content ?? '无分析结果');
    } catch (err) {
      setAiReport(`分析失败: ${err}`);
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" onClick={onClose}>
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
      <div
        className="relative w-full max-w-3xl mx-4 bg-bg-surface border border-border
          rounded-xl shadow-2xl overflow-hidden max-h-[85vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border shrink-0">
          <h3 className="text-sm font-medium text-text">
            快照对比 — {snapA.host} vs {snapB.host}
          </h3>
          <div className="flex items-center gap-2">
            <button
              onClick={handleAiAnalyze}
              disabled={aiLoading || !apiKey || diffs.every((d) => d.same)}
              className="flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium
                bg-primary/90 hover:bg-primary text-white transition-colors
                disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {aiLoading ? <IconLoader size={11} className="animate-spin" /> : <IconAi size={11} />}
              AI 分析差异
            </button>
            <button
              onClick={onClose}
              className="p-1 rounded-md hover:bg-bg-hover text-text3 hover:text-text transition-colors"
            >
              <IconX size={16} />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {/* AI Report */}
          {aiReport && (
            <div className="rounded-lg border border-primary/20 bg-primary/5 p-3">
              <div className="text-[10px] text-primary font-semibold mb-2">AI 分析报告</div>
              <div className="text-xs text-text2 prose prose-invert prose-xs max-w-none">
                <ReactMarkdown>{aiReport}</ReactMarkdown>
              </div>
            </div>
          )}

          {/* Diff sections */}
          {diffs.map((d) => (
            <div
              key={d.key}
              className={`rounded-lg border p-3 ${
                d.same
                  ? 'border-green-500/20 bg-green-500/5'
                  : 'border-red-500/20 bg-red-500/5'
              }`}
            >
              <div className="flex items-center gap-2 mb-2">
                <span
                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                    d.same ? 'bg-green-500/20 text-green-400' : 'bg-red-500/20 text-red-400'
                  }`}
                >
                  {d.same ? '相同' : '变化'}
                </span>
                <span className="text-xs font-medium text-text">{d.label}</span>
              </div>

              {d.same ? (
                <details>
                  <summary className="text-[10px] text-text3 cursor-pointer">展开查看</summary>
                  <pre className="text-[11px] text-text3 font-mono mt-1 whitespace-pre-wrap break-all max-h-40 overflow-y-auto">
                    {d.dataA}
                  </pre>
                </details>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="text-[10px] text-text3 mb-1">快照 A</div>
                    <pre className="text-[11px] text-text2 font-mono whitespace-pre-wrap break-all
                      max-h-40 overflow-y-auto bg-bg-deep/50 rounded p-2">
                      {d.dataA}
                    </pre>
                  </div>
                  <div>
                    <div className="text-[10px] text-text3 mb-1">快照 B</div>
                    <pre className="text-[11px] text-text2 font-mono whitespace-pre-wrap break-all
                      max-h-40 overflow-y-auto bg-bg-deep/50 rounded p-2">
                      {d.dataB}
                    </pre>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
