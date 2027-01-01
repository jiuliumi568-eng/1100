import React, {useState} from 'react';
import {AlertTriangle, MapPin, Save} from 'lucide-react';
import type {SurveyPoint, TraverseManualPoint} from '../../types/survey';
import {NullableNumericInput} from './NullableNumericInput';

export interface PointSelectorCardProps {
  label: string;
  badge?: string;
  points: SurveyPoint[];
  selectedId: string;
  manual: TraverseManualPoint | null;
  onSelectId: (id: string) => void;
  onChangeManual: (next: TraverseManualPoint | null) => void;
  onSaveToPointBook?: (pt: TraverseManualPoint, mode: 'new' | 'overwrite') => SurveyPoint | void;
  onPickOnMap?: () => void;
  allowEmpty?: boolean;
  emptyLabel?: string;
}

/**
 * Allows picking a point from the coordinate list OR manually entering Name / X / Y / H.
 * Saving a manual point to the coordinate book checks for duplicate names with differing coordinates
 * and prompts for rename (別名) or overwrite (上書き).
 */
export const PointSelectorCard: React.FC<PointSelectorCardProps> = ({
  label,
  badge,
  points,
  selectedId,
  manual,
  onSelectId,
  onChangeManual,
  onSaveToPointBook,
  onPickOnMap,
  allowEmpty = false,
  emptyLabel = '未指定',
}) => {
  const isManual = selectedId === '__MANUAL__';
  const [conflictOpen, setConflictOpen] = useState(false);
  const [aliasName, setAliasName] = useState('');
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  const selectedPt = !isManual ? points.find((p) => p.id === selectedId) ?? null : null;

  const handleSaveManual = () => {
    setSaveNotice(null);
    if (!manual || !manual.name.trim()) {
      setSaveNotice('点名を入力してください');
      return;
    }
    if (!Number.isFinite(manual.x) || !Number.isFinite(manual.y)) {
      setSaveNotice('X・Y座標を入力してください');
      return;
    }
    const trimmedName = manual.name.trim();
    const existing = points.find((p) => p.name === trimmedName);
    if (existing) {
      const sameXY =
        Math.abs(existing.x - manual.x) < 1e-4 &&
        Math.abs(existing.y - manual.y) < 1e-4 &&
        (manual.z === null || Math.abs(existing.z - manual.z) < 1e-4);
      if (sameXY) {
        onSelectId(existing.id);
        onChangeManual(null);
        setSaveNotice(`既存の「${trimmedName}」と同一座標のため選択しました`);
        return;
      }
      setAliasName(`${trimmedName}_2`);
      setConflictOpen(true);
      return;
    }
    const saved = onSaveToPointBook?.({...manual, name: trimmedName}, 'new');
    if (saved) {
      onSelectId(saved.id);
    }
    setSaveNotice(`「${trimmedName}」を座標帳へ保存しました`);
  };

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[11px] font-extrabold text-slate-800">{label}</span>
          {badge && (
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200 text-slate-700">
              {badge}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            setSaveNotice(null);
            if (isManual) {
              const fallback = points[0]?.id ?? '';
              onSelectId(allowEmpty ? '' : fallback);
            } else {
              const base = selectedPt;
              onChangeManual({
                name: base ? `${base.name}` : '',
                x: base ? base.x : NaN,
                y: base ? base.y : NaN,
                z: base && !base.zUnset ? base.z : null,
              });
              onSelectId('__MANUAL__');
            }
          }}
          className="min-h-[26px] px-2 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-[10.5px] font-bold text-slate-700 shrink-0"
        >
          {isManual ? '一覧から選ぶ' : '手入力'}
        </button>
      </div>

      {!isManual ? (
        <div className="flex items-center gap-1.5">
          <select
            value={selectedId}
            onChange={(e) => {
              setSaveNotice(null);
              onSelectId(e.target.value);
            }}
            className="flex-1 min-w-0 h-10 px-2.5 rounded-lg border border-slate-300 bg-white font-bold text-xs text-slate-900"
          >
            {allowEmpty && <option value="">{emptyLabel}</option>}
            {points.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} (X {p.x.toFixed(3)}, Y {p.y.toFixed(3)}, H{' '}
                {p.zUnset ? '未設定' : p.z.toFixed(3)})
              </option>
            ))}
          </select>
          {onPickOnMap && (
            <button
              type="button"
              onClick={onPickOnMap}
              title={`平面図から${label}を選ぶ`}
              aria-label={`平面図から${label}を選ぶ`}
              className="w-10 h-10 shrink-0 rounded-lg border border-sky-300 bg-sky-50 hover:bg-sky-100 text-[#0369A1] flex items-center justify-center"
            >
              <MapPin className="w-4 h-4" />
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-1.5 pt-0.5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            <div className="col-span-2 sm:col-span-1">
              <label className="block text-[10px] font-bold text-slate-500 mb-0.5">点名</label>
              <input
                type="text"
                value={manual?.name ?? ''}
                onChange={(e) =>
                  onChangeManual({
                    name: e.target.value,
                    x: manual?.x ?? NaN,
                    y: manual?.y ?? NaN,
                    z: manual?.z ?? null,
                  })
                }
                placeholder="例: T1"
                className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-500 mb-0.5">X (m)</label>
              <NullableNumericInput
                value={manual && Number.isFinite(manual.x) ? manual.x : null}
                onChange={(v) =>
                  onChangeManual({
                    name: manual?.name ?? '',
                    x: v ?? NaN,
                    y: manual?.y ?? NaN,
                    z: manual?.z ?? null,
                  })
                }
                placeholder="1000.000"
                className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs text-right"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Y (m)</label>
              <NullableNumericInput
                value={manual && Number.isFinite(manual.y) ? manual.y : null}
                onChange={(v) =>
                  onChangeManual({
                    name: manual?.name ?? '',
                    x: manual?.x ?? NaN,
                    y: v ?? NaN,
                    z: manual?.z ?? null,
                  })
                }
                placeholder="1000.000"
                className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs text-right"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                H (m・空欄可)
              </label>
              <NullableNumericInput
                value={manual?.z ?? null}
                onChange={(v) =>
                  onChangeManual({
                    name: manual?.name ?? '',
                    x: manual?.x ?? NaN,
                    y: manual?.y ?? NaN,
                    z: v,
                  })
                }
                placeholder="空欄可"
                className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs text-right"
              />
            </div>
          </div>
          {onSaveToPointBook && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] text-slate-500 font-bold">
                手入力座標はそのまま計算でき、座標帳へ保存できます
              </span>
              <button
                type="button"
                onClick={handleSaveManual}
                className="min-h-[30px] px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[10.5px] font-bold flex items-center gap-1 shrink-0"
              >
                <Save className="w-3 h-3" />
                <span>座標帳へ保存</span>
              </button>
            </div>
          )}
        </div>
      )}

      {saveNotice && (
        <div className="text-[10.5px] font-bold text-emerald-700">{saveNotice}</div>
      )}

      {conflictOpen && manual && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="同名点の確認"
          className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4"
          onClick={() => setConflictOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 p-4 space-y-3 shadow-2xl"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="text-sm font-extrabold text-slate-900">
                  「{manual.name.trim()}」は別の座標で既に登録されています
                </div>
                <div className="text-[11px] text-slate-600">
                  別名で新規登録するか、既存点を上書きするかを選んでください。
                </div>
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                別名で登録する場合の点名
              </label>
              <input
                type="text"
                value={aliasName}
                onChange={(e) => setAliasName(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg border border-slate-300 font-mono font-bold text-xs"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <button
                type="button"
                disabled={!aliasName.trim()}
                onClick={() => {
                  const nextName = aliasName.trim();
                  if (!nextName) return;
                  if (points.some((p) => p.name === nextName)) {
                    setSaveNotice(`「${nextName}」も既に存在します`);
                    return;
                  }
                  const saved = onSaveToPointBook?.({...manual, name: nextName}, 'new');
                  onChangeManual({...manual, name: nextName});
                  if (saved) onSelectId(saved.id);
                  setConflictOpen(false);
                  setSaveNotice(`別名「${nextName}」で座標帳へ保存しました`);
                }}
                className="min-h-[40px] rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-extrabold"
              >
                別名で保存
              </button>
              <button
                type="button"
                onClick={() => {
                  const trimmed = manual.name.trim();
                  const saved = onSaveToPointBook?.({...manual, name: trimmed}, 'overwrite');
                  if (saved) onSelectId(saved.id);
                  setConflictOpen(false);
                  setSaveNotice(`「${trimmed}」の座標を上書きしました`);
                }}
                className="min-h-[40px] rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-extrabold"
              >
                既存の「{manual.name.trim()}」を上書き
              </button>
              <button
                type="button"
                onClick={() => setConflictOpen(false)}
                className="min-h-[38px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
              >
                キャンセル
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
