import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Check, X} from 'lucide-react';
import {formatDmsText} from '../../utils/traverseCalc';

export interface ObsEdgeCandidate {
  id: string;
  source: 'round' | 'obs';
  sourceLabel: string;
  stationName: string;
  backsightName?: string;
  toName: string;
  turnRad: number;
  hd: number;
  vd: number;
  createdAt: string;
  roundCount?: number;
}

export interface ObsPickerModalProps {
  open: boolean;
  title: string;
  expectedStation: string;
  expectedBacksight: string;
  expectedTo: string;
  edges: ObsEdgeCandidate[];
  onAdopt: (edge: ObsEdgeCandidate) => void;
  onCancel: () => void;
}

/**
 * Observation recall modal.
 * Strictly requires the user to choose a row and press "この観測を採用" (never auto-adopts even with 1 candidate).
 */
export const ObsPickerModal: React.FC<ObsPickerModalProps> = ({
  open,
  title,
  expectedStation,
  expectedBacksight,
  expectedTo,
  edges,
  onAdopt,
  onCancel,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState<boolean>(false);

  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;
    setSelectedId(null);
    setShowAll(false);
  }, [open]);

  const exactMatches = useMemo(() => {
    const st = expectedStation.trim();
    const bs = expectedBacksight.trim();
    const to = expectedTo.trim();
    return edges.filter((e) => {
      if (st && e.stationName !== st) return false;
      if (to && e.toName !== to) return false;
      if (bs && e.backsightName && e.backsightName !== bs) return false;
      return true;
    });
  }, [edges, expectedStation, expectedBacksight, expectedTo]);

  const list = showAll ? edges : exactMatches;
  const selectedEdge = list.find((e) => e.id === selectedId) ?? null;

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 bg-slate-900/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onCancel}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 text-slate-900 max-h-[85dvh] flex flex-col overflow-hidden shadow-2xl pb-safe"
      >
        <div className="bg-slate-50 px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="text-sm font-extrabold text-slate-900 truncate">{title}</div>
            <div className="text-[11px] font-mono font-bold text-slate-600 truncate">
              条件: 器械 {expectedStation || '未設定'} / 後視 {expectedBacksight || '未設定'} / 次点{' '}
              {expectedTo || '未設定'}
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="閉じる"
            className="w-9 h-9 rounded-lg hover:bg-slate-200 flex items-center justify-center text-slate-600 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-3.5 py-2 border-b border-slate-200 bg-white flex items-center justify-between gap-2 shrink-0 text-[11px]">
          <span className="font-bold text-slate-600">
            {showAll
              ? `全観測記録 (${edges.length}件)`
              : `一致候補 (${exactMatches.length}件)`}
          </span>
          <button
            type="button"
            onClick={() => {
              setShowAll((v) => !v);
              setSelectedId(null);
            }}
            className="min-h-[28px] px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 font-bold text-slate-700"
          >
            {showAll ? '条件一致のみ表示' : '全件を表示'}
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto scroll-touch divide-y divide-slate-200">
          {list.length === 0 ? (
            <div className="py-10 px-4 text-center space-y-2">
              <div className="text-xs font-bold text-slate-700">
                条件（器械点・後視点・次点）に一致する観測記録がありません
              </div>
              <div className="text-[11px] text-slate-500">
                {edges.length > 0
                  ? '全件から探すか、手入力で観測角・距離を入力してください。'
                  : '観測記録がまだありません。手入力で観測角・距離を入力してください。'}
              </div>
              {!showAll && edges.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setShowAll(true);
                    setSelectedId(null);
                  }}
                  className="mt-1 min-h-[38px] px-4 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-300 text-[#0369A1] text-xs font-extrabold"
                >
                  全件から探す（{edges.length}件）
                </button>
              )}
            </div>
          ) : (
            list.map((edge) => {
              const selected = edge.id === selectedId;
              return (
                <button
                  key={edge.id}
                  type="button"
                  onClick={() => setSelectedId(edge.id)}
                  className={`w-full min-h-[56px] px-3.5 py-3 flex items-start gap-2.5 text-left transition-colors ${
                    selected
                      ? 'bg-amber-50 active:bg-amber-100'
                      : 'bg-white active:bg-slate-100 hover:bg-slate-50'
                  }`}
                >
                  <span
                    className={`mt-0.5 w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                      selected
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white border-slate-300 text-transparent'
                    }`}
                  >
                    <Check className="w-3 h-3 stroke-[3]" />
                  </span>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded ${
                          edge.source === 'round'
                            ? 'bg-emerald-100 text-emerald-900'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {edge.sourceLabel}
                      </span>
                      <span className="font-mono font-extrabold text-xs text-slate-900">
                        {edge.stationName} (BS:{edge.backsightName || '—'}) → {edge.toName}
                      </span>
                    </div>
                    <div className="font-mono tabular-nums text-[11px] text-slate-700">
                      角 {formatDmsText(edge.turnRad)} · HD {edge.hd.toFixed(4)}m · ΔH{' '}
                      {edge.vd >= 0 ? '+' : ''}
                      {edge.vd.toFixed(4)}m
                    </div>
                    <div className="text-[10px] text-slate-400">{edge.createdAt}</div>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="px-3.5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[42px] px-4 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-extrabold"
          >
            取消
          </button>
          <button
            type="button"
            disabled={!selectedEdge}
            onClick={() => {
              if (selectedEdge) onAdopt(selectedEdge);
            }}
            className="min-h-[42px] px-5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-500 text-white text-xs font-extrabold"
          >
            この観測を採用
          </button>
        </div>
      </div>
    </div>
  );
};
