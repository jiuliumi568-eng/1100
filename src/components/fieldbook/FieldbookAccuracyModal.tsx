import React, {useMemo, useState} from 'react';
import {createPortal} from 'react-dom';
import {ArrowLeft, ChevronDown, ChevronUp} from 'lucide-react';
import {RoundObservationEntry} from '../../types/survey';
import {
  computeTargetAccuracySummaries,
  FieldbookRoundPattern,
  formatAngleSumDMS,
} from '../../utils/fieldbookPatterns';
import {formatDMS} from '../../utils/surveyMath';
import {fmtDist, fmtHeight} from '../../utils/rounding';

interface FieldbookAccuracyModalProps {
  open: boolean;
  stationName: string;
  hi: number;
  hiUnset?: boolean;
  pattern: FieldbookRoundPattern;
  entries: RoundObservationEntry[];
  onClose: () => void;
  onReobserve: () => void;
  onCommitSave: () => void;
}

export const FieldbookAccuracyModal: React.FC<FieldbookAccuracyModalProps> = ({
  open,
  stationName,
  hi,
  hiUnset,
  pattern,
  entries,
  onClose,
  onReobserve,
  onCommitSave,
}) => {
  const summaries = useMemo(() => computeTargetAccuracySummaries(entries), [entries]);
  const [selectedTarget, setSelectedTarget] = useState<string>('');
  const [patternOpen, setPatternOpen] = useState(false);

  if (!open || typeof document === 'undefined') return null;

  const activeSummary =
    summaries.find((s) => s.targetName === selectedTarget) ?? summaries[0] ?? null;

  return createPortal(
    <div
      className="fixed inset-0 z-[85] bg-slate-900/55 flex items-center justify-center p-3 pt-safe pb-safe"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[min(90dvh,780px)] flex flex-col rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden text-slate-900"
      >
        {/* Header */}
        <div className="shrink-0 px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-bold text-slate-600 flex items-center gap-1"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>閉じる</span>
          </button>
          <span className="text-sm font-extrabold text-slate-950">平均・精度確認</span>
          <span className="text-[11px] font-mono font-bold text-[#92400E]">
            {entries.length}観測
          </span>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto scroll-touch p-3.5 space-y-3 text-xs">
          {/* Station Info */}
          <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 grid grid-cols-2 gap-2 font-mono">
            <div>
              <div className="font-sans text-[10px] font-bold text-slate-500">器械点名</div>
              <div className="font-extrabold text-slate-900">{stationName || '---'}</div>
            </div>
            <div>
              <div className="font-sans text-[10px] font-bold text-slate-500">器械高</div>
              <div className="font-extrabold text-slate-900">
                {hiUnset ? '設定なし' : `${fmtHeight(hi)} m`}
              </div>
            </div>
          </div>

          {summaries.length === 0 ? (
            <div className="p-6 text-center text-slate-500">
              確認できる対回観測データがありません
            </div>
          ) : (
            activeSummary && (
              <>
                {/* Target selector */}
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-700 shrink-0">視準点</span>
                  <select
                    value={activeSummary.targetName}
                    onChange={(e) => setSelectedTarget(e.target.value)}
                    className="flex-1 h-9 px-2.5 rounded-lg border border-amber-400 bg-[#FEFCE8] font-mono font-extrabold text-slate-950"
                  >
                    {summaries.map((s) => (
                      <option key={s.targetName} value={s.targetName}>
                        {s.targetName}（{s.roundRows.length}対回）
                      </option>
                    ))}
                  </select>
                </div>

                {/* Mean values */}
                <div className="rounded-lg border border-slate-200 divide-y divide-slate-200 font-mono tabular-nums">
                  <div className="px-3 py-2 flex justify-between">
                    <span className="font-sans font-bold text-slate-600">平均水平角</span>
                    <span className="font-extrabold text-slate-900">
                      {formatDMS(activeSummary.meanHaRad)}
                    </span>
                  </div>
                  <div className="px-3 py-2 flex justify-between">
                    <span className="font-sans font-bold text-slate-600">平均鉛直角</span>
                    <span className="font-extrabold text-slate-900">
                      {formatDMS(activeSummary.meanVaRad)}
                    </span>
                  </div>
                  <div className="px-3 py-2 flex justify-between">
                    <span className="font-sans font-bold text-slate-600">平均斜距離</span>
                    <span className="font-extrabold text-[#B45309]">
                      {fmtDist(activeSummary.meanSd)} m
                    </span>
                  </div>
                  <div className="px-3 py-2 flex justify-between">
                    <span className="font-sans font-bold text-slate-600">高度角（正方向）</span>
                    <span className="font-bold text-slate-800">
                      {formatAngleSumDMS(activeSummary.elevationAngleRad)}
                    </span>
                  </div>
                  <div className="px-3 py-2 grid grid-cols-2 gap-x-3 gap-y-1.5">
                    <div className="flex justify-between">
                      <span className="font-sans font-bold text-slate-600">倍角差</span>
                      <span
                        className={`font-extrabold ${
                          activeSummary.doubleAngleDiffSec !== null &&
                          activeSummary.doubleAngleDiffSec > pattern.doubleAngleTolSec
                            ? 'text-red-600'
                            : 'text-emerald-700'
                        }`}
                      >
                        {activeSummary.doubleAngleDiffSec !== null
                          ? `${activeSummary.doubleAngleDiffSec}″`
                          : '---'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-sans font-bold text-slate-600">観測差</span>
                      <span
                        className={`font-extrabold ${
                          activeSummary.obsDiffSec !== null &&
                          activeSummary.obsDiffSec > pattern.obsDiffTolSec
                            ? 'text-red-600'
                            : 'text-emerald-700'
                        }`}
                      >
                        {activeSummary.obsDiffSec !== null
                          ? `${activeSummary.obsDiffSec}″`
                          : '---'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-sans font-bold text-slate-600">高度定数差</span>
                      <span
                        className={`font-extrabold ${
                          activeSummary.vaConstDiffSec !== null &&
                          activeSummary.vaConstDiffSec > pattern.vaConstTolSec
                            ? 'text-red-600'
                            : 'text-emerald-700'
                        }`}
                      >
                        {activeSummary.vaConstDiffSec !== null
                          ? `${activeSummary.vaConstDiffSec}″`
                          : '---'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-sans font-bold text-slate-600">セット間較差</span>
                      <span
                        className={`font-extrabold ${
                          activeSummary.betweenSetDistMm !== null &&
                          activeSummary.betweenSetDistMm > pattern.betweenSetDistTolMm
                            ? 'text-red-600'
                            : 'text-emerald-700'
                        }`}
                      >
                        {activeSummary.betweenSetDistMm !== null
                          ? `${activeSummary.betweenSetDistMm}mm`
                          : '---'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Per-round details */}
                <div className="space-y-1.5">
                  {activeSummary.roundRows.map((rr, idx) => {
                    const dblOver = rr.doubleAngleSec > pattern.doubleAngleTolSec;
                    const distOver = rr.dHdMm > pattern.inSetDistTolMm;
                    return (
                      <div
                        key={`acc_r_${activeSummary.targetName}_${rr.roundNumber}_${idx}`}
                        className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 font-mono space-y-1"
                      >
                        <div className="flex items-center justify-between font-sans font-extrabold text-slate-900">
                          <span>{rr.roundNumber}対回</span>
                          <span className="font-mono text-[11px] text-slate-600">
                            目標高 {rr.htUnset ? '設定なし' : `${fmtHeight(rr.ht)}m`}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px]">
                          <div className="flex justify-between">
                            <span className="font-sans text-slate-500">倍角</span>
                            <span className={dblOver ? 'text-red-600 font-extrabold' : 'text-slate-800'}>
                              {rr.doubleAngleSec}″
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="font-sans text-slate-500">較差</span>
                            <span className="text-slate-800">{rr.obsDiffFromMeanSec}″</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="font-sans text-slate-500">鉛直角合計</span>
                            <span className="text-slate-800">{formatAngleSumDMS(rr.vaSumRad)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="font-sans text-slate-500">セット内較差</span>
                            <span className={distOver ? 'text-red-600 font-extrabold' : 'text-slate-800'}>
                              {rr.dHdMm}mm
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )
          )}

          {/* Pattern summary collapsible */}
          <div className="rounded-lg border border-slate-200 overflow-hidden">
            <button
              type="button"
              onClick={() => setPatternOpen((v) => !v)}
              className="w-full px-3 py-2 bg-slate-50 flex items-center justify-between font-bold text-slate-700"
            >
              <span>パターン内容: {pattern.name || 'カスタム'}</span>
              {patternOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
            {patternOpen && (
              <div className="p-2.5 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] font-mono bg-white border-t border-slate-200">
                <div>H対回数: {pattern.hRounds}対回</div>
                <div>V対回数: {pattern.vRounds}対回</div>
                <div>SD正: {pattern.sdFace1} / 反: {pattern.sdFace2}</div>
                <div>水平較差: {pattern.hzDiffTolSec}″</div>
                <div>倍角差: {pattern.doubleAngleTolSec}″</div>
                <div>観測差: {pattern.obsDiffTolSec}″</div>
                <div>高度定数差: {pattern.vaConstTolSec}″</div>
                <div>セット内/間: {pattern.inSetDistTolMm}/{pattern.betweenSetDistTolMm}mm</div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="shrink-0 px-3.5 py-2.5 bg-white border-t border-slate-200 grid grid-cols-2 gap-2 text-xs">
          <button
            type="button"
            onClick={onReobserve}
            className="min-h-[42px] rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold"
          >
            再観測
          </button>
          <button
            type="button"
            disabled={entries.length === 0}
            onClick={onCommitSave}
            className="min-h-[42px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold disabled:opacity-45"
          >
            OK（確定保存）
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
