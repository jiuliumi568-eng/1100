import React, {useState} from 'react';
import {Trash2} from 'lucide-react';
import type {TraverseMethod, TraverseRecord} from '../../types/survey';

export interface TraverseHistoryListProps {
  history: TraverseRecord[];
  methodLabelOf: (method: TraverseMethod) => string;
  onResume: (record: TraverseRecord) => void;
  onDeleteSelected?: (ids: string[]) => void;
}

export const TraverseHistoryList: React.FC<TraverseHistoryListProps> = ({
  history,
  methodLabelOf,
  onResume,
  onDeleteSelected,
}) => {
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const toggle = (id: string) => {
    setCheckedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-extrabold text-slate-800">
          計算履歴（自動保存）
        </h3>
        <span className="text-[11px] font-bold text-slate-500">{history.length}件</span>
      </div>

      {onDeleteSelected && (
        <button
          type="button"
          disabled={checkedIds.length === 0}
          onClick={() => setConfirmOpen(true)}
          className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-slate-100 hover:bg-red-50 hover:border-red-300 hover:text-red-700 disabled:opacity-50 disabled:hover:bg-slate-100 disabled:hover:border-slate-300 disabled:hover:text-slate-500 text-slate-700 text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>
            {checkedIds.length > 0 ? `選択削除（${checkedIds.length}件）` : '選択削除'}
          </span>
        </button>
      )}

      {history.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white py-6 px-3 text-center text-xs text-slate-500">
          保存された計算履歴はまだありません
        </div>
      ) : (
        <div className="space-y-2">
          {history.map((h) => {
            const isDraft = h.status === 'draft';
            const checked = checkedIds.includes(h.id);
            const legCount = isDraft ? h.draft?.legs.length ?? 0 : h.points.length;
            return (
              <div
                key={h.id}
                className={`rounded-xl border bg-white p-2.5 flex items-center gap-2.5 transition-colors ${
                  checked ? 'border-sky-500 bg-sky-50/40' : 'border-slate-200'
                }`}
              >
                {onDeleteSelected && (
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggle(h.id)}
                    aria-label={`${h.startPointName || methodLabelOf(h.method)}を選択`}
                    className="w-5 h-5 accent-sky-700 shrink-0 cursor-pointer"
                  />
                )}
                <button
                  type="button"
                  onClick={() => onResume(h)}
                  className="flex-1 min-w-0 text-left space-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono text-[11px] font-bold text-slate-600 truncate">
                      {h.updatedAt ?? h.createdAt}
                    </span>
                    <span className="font-extrabold text-slate-900 shrink-0">
                      {methodLabelOf(h.method)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800 truncate">
                      <span
                        className={`mr-1.5 text-[10px] font-extrabold px-1.5 py-0.5 rounded ${
                          isDraft
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-emerald-100 text-emerald-900'
                        }`}
                      >
                        {isDraft ? '入力途中' : '計算済み'}
                      </span>
                      {legCount}辺
                      {h.startPointName ? ` · ${h.startPointName}` : ''}
                      {h.endPointName ? `→${h.endPointName}` : ''}
                    </span>
                    {!isDraft && (
                      <span className="font-mono text-[11px] font-bold text-[#92400E] shrink-0">
                        {h.closingRatioText}
                      </span>
                    )}
                  </div>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {confirmOpen && onDeleteSelected && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="計算履歴を削除"
          className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4"
          onClick={() => setConfirmOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 p-4 space-y-3 shadow-2xl"
          >
            <div className="text-sm font-extrabold text-slate-900">計算履歴を削除</div>
            <p className="text-xs text-slate-700 leading-relaxed">
              選択した<strong>{checkedIds.length}件</strong>の計算履歴・途中入力を削除します。元には戻せません。
              <br />
              観測データと登録済み座標は削除しません。
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="min-h-[40px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteSelected(checkedIds);
                  setCheckedIds([]);
                  setConfirmOpen(false);
                }}
                className="min-h-[40px] px-5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold"
              >
                削除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
