import React, {useEffect, useMemo, useRef, useState} from 'react';
import {AlertTriangle, Save, Search, X} from 'lucide-react';
import type {SurveyPoint, TraverseManualPoint} from '../../types/survey';
import {dmsToRad, isValidDms} from '../../utils/traverseCalc';
import {NullableNumericInput} from './NullableNumericInput';
import {DmsInput} from './DmsInput';
import {ExternalBsAzimuthDiagram} from './TraverseDiagrams';

export interface TraversePointDialogProps {
  open: boolean;
  title: string;
  subtitle?: string;
  points: SurveyPoint[];
  /** Extra unregistered point names (e.g. from fieldbook observations) selectable when direction-only mode is allowed. */
  extraPointNames?: string[];
  selectedId: string;
  manual: TraverseManualPoint | null;
  allowDirectionOnly?: boolean;
  directionOnly?: boolean;
  startCoords?: {x: number; y: number; z: number | null} | null;
  startName?: string;
  bsAzDeg?: number | null;
  bsAzMin?: number | null;
  bsAzSec?: number | null;
  knownOnly?: boolean;
  showExtraPoints?: boolean;
  onConfirm: (result: {
    selectedId: string;
    manual: TraverseManualPoint | null;
    useDirectionOnly?: boolean;
    bsAz?: {deg: number; min: number; sec: number};
  }) => void;
  onSaveToPointBook?: (pt: TraverseManualPoint, mode: 'new' | 'overwrite') => SurveyPoint | void;
  onClose: () => void;
}

export const TraversePointDialog: React.FC<TraversePointDialogProps> = ({
  open,
  title,
  subtitle,
  points,
  extraPointNames = [],
  selectedId,
  manual,
  allowDirectionOnly = false,
  directionOnly = false,
  startCoords = null,
  startName = 'T1',
  bsAzDeg = 0,
  bsAzMin = 0,
  bsAzSec = 0,
  knownOnly = false,
  showExtraPoints = false,
  onConfirm,
  onSaveToPointBook,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [draftId, setDraftId] = useState('');
  const [draftName, setDraftName] = useState('');
  const [draftX, setDraftX] = useState<number | null>(null);
  const [draftY, setDraftY] = useState<number | null>(null);
  const [draftZ, setDraftZ] = useState<number | null>(null);
  const [useDir, setUseDir] = useState(false);
  const [azDeg, setAzDeg] = useState<number | null>(0);
  const [azMin, setAzMin] = useState<number | null>(0);
  const [azSec, setAzSec] = useState<number | null>(0);
  const [error, setError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [conflictOpen, setConflictOpen] = useState(false);
  const [aliasName, setAliasName] = useState('');

  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;
    setQuery('');
    setError(null);
    setSaveNotice(null);
    setConflictOpen(false);
    setUseDir(allowDirectionOnly && directionOnly);
    setAzDeg(bsAzDeg ?? 0);
    setAzMin(bsAzMin ?? 0);
    setAzSec(bsAzSec ?? 0);
    if (selectedId === '__MANUAL__' && manual) {
      setDraftId('__MANUAL__');
      setDraftName(manual.name);
      setDraftX(Number.isFinite(manual.x) ? manual.x : null);
      setDraftY(Number.isFinite(manual.y) ? manual.y : null);
      setDraftZ(manual.z !== null && Number.isFinite(manual.z) ? manual.z : null);
    } else {
      const pt = points.find((p) => p.id === selectedId);
      setDraftId(pt?.id ?? '');
      setDraftName(pt?.name ?? '');
      setDraftX(pt ? pt.x : null);
      setDraftY(pt ? pt.y : null);
      setDraftZ(pt && !pt.zUnset ? pt.z : null);
    }
  }, [open, selectedId, manual, points, allowDirectionOnly, directionOnly, bsAzDeg, bsAzMin, bsAzSec]);

  const filteredPoints = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return points;
    return points.filter((p) => p.name.toLowerCase().includes(q));
  }, [points, query]);

  const unregisteredCandidates = useMemo(() => {
    if (!allowDirectionOnly && !showExtraPoints) return [];
    const existing = new Set(points.map((p) => p.name));
    const q = query.trim().toLowerCase();
    return Array.from(new Set(extraPointNames))
      .filter((n) => n && !existing.has(n) && (!q || n.toLowerCase().includes(q)))
      .sort((a, b) => a.localeCompare(b, 'ja'));
  }, [allowDirectionOnly, showExtraPoints, extraPointNames, points, query]);

  const tempCoords = useMemo(() => {
    if (!useDir || !startCoords || !isValidDms(azDeg, azMin, azSec)) return null;
    const rad = dmsToRad(azDeg!, azMin!, azSec!);
    return {
      x: startCoords.x + 100 * Math.cos(rad),
      y: startCoords.y + 100 * Math.sin(rad),
    };
  }, [useDir, startCoords, azDeg, azMin, azSec]);

  if (!open) return null;

  const handleSaveManualToBook = () => {
    setError(null);
    setSaveNotice(null);
    const name = draftName.trim();
    if (!name) {
      setError('点名を入力してください');
      return;
    }
    if (draftX === null || draftY === null || !Number.isFinite(draftX) || !Number.isFinite(draftY)) {
      setError('X・Y座標を入力してください');
      return;
    }
    const existing = points.find((p) => p.name === name);
    if (existing) {
      const same =
        Math.abs(existing.x - draftX) < 1e-4 &&
        Math.abs(existing.y - draftY) < 1e-4 &&
        (draftZ === null || Math.abs(existing.z - draftZ) < 1e-4);
      if (same) {
        setDraftId(existing.id);
        setSaveNotice(`既存の「${name}」と同一座標のため選択しました`);
        return;
      }
      setAliasName(`${name}_2`);
      setConflictOpen(true);
      return;
    }
    const saved = onSaveToPointBook?.({name, x: draftX, y: draftY, z: draftZ}, 'new');
    if (saved) setDraftId(saved.id);
    setSaveNotice(`「${name}」を座標帳へ保存しました`);
  };

  const handleSelect = () => {
    setError(null);
    const name = draftName.trim();
    if (!name) {
      setError('一覧から点を選ぶか、点名を入力してください');
      return;
    }
    if (allowDirectionOnly && useDir) {
      if (!isValidDms(azDeg, azMin, azSec)) {
        setError('方向角（度・分・秒）を正しく入力してください');
        return;
      }
      onConfirm({
        selectedId: '__MANUAL__',
        manual: {
          name,
          x: tempCoords ? tempCoords.x : 0,
          y: tempCoords ? tempCoords.y : 0,
          z: null,
        },
        useDirectionOnly: true,
        bsAz: {deg: azDeg!, min: azMin!, sec: azSec!},
      });
      onClose();
      return;
    }

    if (draftId && draftId !== '__MANUAL__') {
      const existing = points.find((p) => p.id === draftId);
      if (
        existing &&
        existing.name === name &&
        draftX !== null &&
        draftY !== null &&
        Math.abs(existing.x - draftX) < 1e-9 &&
        Math.abs(existing.y - draftY) < 1e-9 &&
        ((existing.zUnset && draftZ === null) ||
          (!existing.zUnset && draftZ !== null && Math.abs(existing.z - draftZ) < 1e-9))
      ) {
        onConfirm({selectedId: existing.id, manual: null, useDirectionOnly: false});
        onClose();
        return;
      }
    }

    if (draftX === null || draftY === null || !Number.isFinite(draftX) || !Number.isFinite(draftY)) {
      setError('X・Y座標を入力してください');
      return;
    }

    onConfirm({
      selectedId: '__MANUAL__',
      manual: {name, x: draftX, y: draftY, z: draftZ},
      useDirectionOnly: false,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 bg-slate-900/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[90dvh] rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 flex flex-col overflow-hidden shadow-2xl pb-safe"
      >
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-start justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-slate-900 truncate">{title}</h3>
            {subtitle && <p className="text-[11px] text-slate-600 mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="w-8 h-8 rounded-lg hover:bg-slate-200 flex items-center justify-center text-slate-600 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto scroll-touch p-3.5 space-y-3">
          {/* Search */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="点名で検索"
              className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-xs font-bold"
            />
          </div>

          {/* Coordinate list */}
          <div className="border border-slate-200 rounded-xl divide-y divide-slate-200 max-h-[45dvh] sm:max-h-72 overflow-y-auto scroll-touch bg-white">
            {filteredPoints.length === 0 && unregisteredCandidates.length === 0 ? (
              <div className="py-6 text-center text-[11px] text-slate-500 font-bold">
                {knownOnly
                  ? '一致する既知点がありません（先に座標帳へ登録してください）'
                  : '一致する点がありません（下の欄から手入力できます）'}
              </div>
            ) : (
              <>
                {filteredPoints.map((p) => {
                  const active = draftId === p.id && !useDir;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setDraftId(p.id);
                        setDraftName(p.name);
                        setDraftX(p.x);
                        setDraftY(p.y);
                        setDraftZ(p.zUnset ? null : p.z);
                        setUseDir(false);
                        setError(null);
                      }}
                      className={`w-full min-h-[48px] px-3 py-3 text-left flex items-center justify-between gap-2 text-xs transition-colors ${
                        active
                          ? 'bg-sky-50 text-sky-950 font-extrabold'
                          : 'active:bg-slate-100 hover:bg-slate-50 text-slate-800'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[9.5px] font-extrabold px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 shrink-0">
                          既知
                        </span>
                        <span className="font-mono font-extrabold truncate">{p.name}</span>
                      </span>
                      <span className="font-mono tabular-nums text-[10.5px] text-slate-600 shrink-0">
                        X {p.x.toFixed(3)} · Y {p.y.toFixed(3)}
                        {!p.zUnset ? ` · H ${p.z.toFixed(3)}` : ''}
                      </span>
                    </button>
                  );
                })}
                {unregisteredCandidates.map((name) => (
                  <button
                    key={`obs_${name}`}
                    type="button"
                    onClick={() => {
                      setDraftId('__MANUAL__');
                      setDraftName(name);
                      setDraftX(null);
                      setDraftY(null);
                      setDraftZ(null);
                      setUseDir(allowDirectionOnly);
                      setError(null);
                    }}
                    className={`w-full min-h-[48px] px-3 py-3 text-left flex items-center justify-between gap-2 text-xs ${
                      draftName === name && draftId === '__MANUAL__'
                        ? 'bg-amber-50'
                        : 'active:bg-slate-100 hover:bg-slate-50'
                    }`}
                  >
                    <span className="font-mono font-bold text-slate-800">{name}</span>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-800">
                      選択観測点（座標未登録）
                    </span>
                  </button>
                ))}
              </>
            )}
          </div>

          {/* Point Name (shown when editable or an unregistered observation point is picked) */}
          {(!knownOnly || useDir || draftId === '__MANUAL__') && (
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">点名</label>
              <input
                type="text"
                value={draftName}
                onChange={(e) => {
                  setDraftName(e.target.value);
                  setDraftId('__MANUAL__');
                  setError(null);
                }}
                placeholder="例: T1"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
              />
            </div>
          )}

          {/* External backsight direction-only option (PDF p.55-57) */}
          {allowDirectionOnly && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 space-y-2.5">
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useDir}
                  onChange={(e) => {
                    setUseDir(e.target.checked);
                    setError(null);
                  }}
                  className="w-4 h-4 mt-0.5 accent-slate-900"
                />
                <span className="text-xs font-extrabold text-slate-900 leading-snug">
                  この観測点方向を指定した方向角とする（磁北など）
                </span>
              </label>
              {useDir && (
                <div className="space-y-2 pt-1">
                  <DmsInput
                    label={`方向角：${startName || '始点'} → ${draftName || '後視点'}（度・分・秒）`}
                    deg={azDeg}
                    min={azMin}
                    sec={azSec}
                    onChange={({deg, min, sec}) => {
                      setAzDeg(deg);
                      setAzMin(min);
                      setAzSec(sec);
                    }}
                  />
                  <div className="rounded-lg bg-white border border-amber-200 p-2 text-[10.5px] text-slate-700 leading-relaxed">
                    後視座標は方向を表す計算用の仮位置です。座標帳への自動登録は行いません。磁北を0°にした場合は磁北基準の任意座標になります。
                  </div>
                  <ExternalBsAzimuthDiagram />
                </div>
              )}
            </div>
          )}

          {/* Coordinates (shown when editable or an unregistered observation point is picked) */}
          {(!knownOnly || useDir || draftId === '__MANUAL__') && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold text-slate-600">
              {useDir ? '座標（方向を表す仮位置・編集不可）' : '座標（X・Y・Hの単位：m）'}
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-0.5">X (北)</label>
                <NullableNumericInput
                  value={useDir ? tempCoords?.x ?? null : draftX}
                  disabled={useDir}
                  placeholder="1000.000"
                  onChange={(v) => {
                    setDraftX(v);
                    setDraftId('__MANUAL__');
                  }}
                  className="w-full h-10 px-2 rounded-lg border border-slate-300 bg-white disabled:bg-slate-100 disabled:text-slate-500 font-mono font-bold text-xs text-right"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Y (東)</label>
                <NullableNumericInput
                  value={useDir ? tempCoords?.y ?? null : draftY}
                  disabled={useDir}
                  placeholder="1000.000"
                  onChange={(v) => {
                    setDraftY(v);
                    setDraftId('__MANUAL__');
                  }}
                  className="w-full h-10 px-2 rounded-lg border border-slate-300 bg-white disabled:bg-slate-100 disabled:text-slate-500 font-mono font-bold text-xs text-right"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-0.5">H (省略可)</label>
                <NullableNumericInput
                  value={useDir ? null : draftZ}
                  disabled={useDir}
                  placeholder="空欄可"
                  onChange={(v) => {
                    setDraftZ(v);
                    setDraftId('__MANUAL__');
                  }}
                  className="w-full h-10 px-2 rounded-lg border border-slate-300 bg-white disabled:bg-slate-100 disabled:text-slate-500 font-mono font-bold text-xs text-right"
                />
              </div>
            </div>
            {!useDir && onSaveToPointBook && (
              <div className="flex justify-end pt-0.5">
                <button
                  type="button"
                  onClick={handleSaveManualToBook}
                  className="min-h-[30px] px-2.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-[10.5px] font-bold text-slate-700 flex items-center gap-1"
                >
                  <Save className="w-3 h-3" />
                  <span>この座標を座標帳へ保存</span>
                </button>
              </div>
            )}
          </div>
          )}

          {saveNotice && <div className="text-[11px] font-bold text-emerald-700">{saveNotice}</div>}
          {error && <div className="text-[11px] font-bold text-red-700">{error}</div>}
        </div>

        <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-4 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-extrabold"
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleSelect}
            className="min-h-[42px] px-6 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold"
          >
            選択
          </button>
        </div>
      </div>

      {conflictOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="同名点の確認"
          className="fixed inset-0 z-[60] bg-slate-900/60 flex items-center justify-center p-4"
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
                  「{draftName.trim()}」は別の座標で既に登録されています
                </div>
                <div className="text-[11px] text-slate-600">
                  別名で保存するか、既存の座標を上書きするか選んでください。
                </div>
              </div>
            </div>
            <input
              type="text"
              value={aliasName}
              onChange={(e) => setAliasName(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono font-bold text-xs"
            />
            <div className="flex flex-col gap-1.5">
              <button
                type="button"
                disabled={!aliasName.trim()}
                onClick={() => {
                  const next = aliasName.trim();
                  if (!next || draftX === null || draftY === null) return;
                  if (points.some((p) => p.name === next)) {
                    setError(`「${next}」も既に存在します`);
                    return;
                  }
                  const saved = onSaveToPointBook?.({name: next, x: draftX, y: draftY, z: draftZ}, 'new');
                  setDraftName(next);
                  if (saved) setDraftId(saved.id);
                  setConflictOpen(false);
                  setSaveNotice(`別名「${next}」で保存しました`);
                }}
                className="min-h-[40px] rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-extrabold"
              >
                別名で保存
              </button>
              <button
                type="button"
                onClick={() => {
                  const trimmed = draftName.trim();
                  if (!trimmed || draftX === null || draftY === null) return;
                  const saved = onSaveToPointBook?.(
                    {name: trimmed, x: draftX, y: draftY, z: draftZ},
                    'overwrite'
                  );
                  if (saved) setDraftId(saved.id);
                  setConflictOpen(false);
                  setSaveNotice(`「${trimmed}」を上書きしました`);
                }}
                className="min-h-[40px] rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-extrabold"
              >
                既存点を上書き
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
