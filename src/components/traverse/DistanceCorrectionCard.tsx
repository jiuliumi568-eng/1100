import React, {useState} from 'react';
import {AlertTriangle, Globe, Loader2} from 'lucide-react';
import type {GeoidModelType, TraverseGsiMeta} from '../../types/survey';
import {
  computeDistanceCorrectionFactor,
  formatSigned,
} from '../../utils/traverseCalc';
import {
  fetchGsiGeoidAndScale,
  hasAndroidGsiRelay,
  type GsiPointInput,
} from '../../utils/gsiGeoid';
import {NumericInput} from '../NumericInput';
import {NullableNumericInput} from './NullableNumericInput';

export interface DistanceCorrectionCardProps {
  enabled: boolean;
  onToggleEnabled: (next: boolean) => void;
  scaleInput: string;
  onChangeScaleInput: (next: string) => void;
  avgH: number | null;
  onChangeAvgH: (next: number | null) => void;
  avgInstH: number;
  onChangeAvgInstH: (next: number) => void;
  geoidN: number | null;
  onChangeGeoidN: (next: number | null) => void;
  mapScaleM: number | null;
  onChangeMapScaleM: (next: number | null) => void;
  zone: number;
  onChangeZone: (next: number) => void;
  geoidModel: GeoidModelType;
  onChangeGeoidModel: (next: GeoidModelType) => void;
  gsiMeta: TraverseGsiMeta | null;
  gsiStale: boolean;
  onGsiFetched: (res: {geoidN: number; mapScaleM: number; meta: TraverseGsiMeta}) => void;
  startZ: number | null;
  endZ: number | null;
  gsiPoints: GsiPointInput[];
  methodNeedsEnd: boolean;
}

export const DistanceCorrectionCard: React.FC<DistanceCorrectionCardProps> = ({
  enabled,
  onToggleEnabled,
  scaleInput,
  onChangeScaleInput,
  avgH,
  onChangeAvgH,
  avgInstH,
  onChangeAvgInstH,
  geoidN,
  onChangeGeoidN,
  mapScaleM,
  onChangeMapScaleM,
  zone,
  onChangeZone,
  geoidModel,
  onChangeGeoidModel,
  gsiMeta,
  gsiStale,
  onGsiFetched,
  startZ,
  endZ,
  gsiPoints,
  methodNeedsEnd,
}) => {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [jgdChecked, setJgdChecked] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [progressMsg, setProgressMsg] = useState<string | null>(null);
  const [gsiError, setGsiError] = useState<string | null>(null);
  const [gsiNotice, setGsiNotice] = useState<string | null>(null);

  const canComputeSf =
    enabled && avgH !== null && geoidN !== null && mapScaleM !== null &&
    Number.isFinite(avgH) && Number.isFinite(avgInstH) &&
    Number.isFinite(geoidN) && Number.isFinite(mapScaleM);

  const effectiveSf = canComputeSf
    ? computeDistanceCorrectionFactor(avgH!, avgInstH, geoidN!, mapScaleM!)
    : parseFloat(scaleInput) || 1;

  const deltaPer100mMm = canComputeSf ? (effectiveSf - 1) * 100000 : null;

  const handleSuggestH = () => {
    const vals: number[] = [];
    if (startZ !== null && Number.isFinite(startZ)) vals.push(startZ);
    if (methodNeedsEnd && endZ !== null && Number.isFinite(endZ)) vals.push(endZ);
    if (vals.length === 0) {
      setGsiNotice('始点・終点のHが未入力のため標高候補を計算できません');
      return;
    }
    const avg = vals.reduce((s, v) => s + v, 0) / vals.length;
    onChangeAvgH(Number(avg.toFixed(3)));
    setGsiNotice(
      vals.length === 2
        ? `始点・終点の平均標高 ${avg.toFixed(3)}m を入力しました`
        : `始点標高 ${avg.toFixed(3)}m を入力しました`
    );
  };

  const handleExecuteGsiFetch = async () => {
    setConfirmOpen(false);
    setFetching(true);
    setGsiError(null);
    setGsiNotice(null);
    setProgressMsg('国土地理院へ接続中...');
    const res = await fetchGsiGeoidAndScale(gsiPoints, zone, geoidModel, (msg) =>
      setProgressMsg(msg)
    );
    setFetching(false);
    setProgressMsg(null);
    if (res.ok) {
      onGsiFetched({geoidN: res.geoidN, mapScaleM: res.mapScaleM, meta: res.meta});
      setGsiNotice(
        `取得完了: N=${res.geoidN.toFixed(4)}m / m=${res.mapScaleM.toFixed(6)}（${res.perPoint.length}点平均）`
      );
    } else {
      setGsiError(res.reason);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => onToggleEnabled(e.target.checked)}
            className="w-4 h-4 accent-slate-900"
          />
          <span className="text-xs font-extrabold text-slate-900">
            基準点に合わせる距離補正を使う
          </span>
        </label>
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-bold text-slate-500">縮尺係数</span>
          <input
            type="text"
            inputMode="decimal"
            value={scaleInput}
            disabled={enabled}
            onChange={(e) => onChangeScaleInput(e.target.value)}
            aria-label="縮尺係数"
            className="w-28 h-8 px-2 rounded-lg border border-slate-300 bg-slate-50 disabled:bg-slate-100 disabled:text-slate-400 font-mono font-bold text-xs text-right"
          />
        </div>
      </div>

      {enabled && (
        <div className="pt-2 border-t border-slate-200 space-y-2.5">
          <div className="text-[10.5px] font-bold text-slate-500">
            ONのときは縮尺係数欄は使わず（重ね掛けしません）、下の4項目から補正係数を計算します（高低差には掛けません）。
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div>
              <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">
                平均標高 E (m)
              </label>
              <NullableNumericInput
                value={avgH}
                min={-500}
                max={10000}
                placeholder="-500〜10000"
                onChange={onChangeAvgH}
                className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs text-right"
              />
            </div>
            <div>
              <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">
                器械・目標平均高 h (m)
              </label>
              <NumericInput
                value={avgInstH}
                min={0}
                max={100}
                allowNegative={false}
                fallback={1.5}
                onCommit={onChangeAvgInstH}
                className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs text-right"
              />
            </div>
            <div>
              <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">
                ジオイド高 N (m)
              </label>
              <NullableNumericInput
                value={geoidN}
                min={-200}
                max={200}
                placeholder="-200〜200"
                onChange={onChangeGeoidN}
                className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs text-right"
              />
            </div>
            <div>
              <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">
                地図の縮尺係数 k
              </label>
              <NullableNumericInput
                value={mapScaleM}
                min={0.99}
                max={1.01}
                allowNegative={false}
                placeholder="0.99〜1.01"
                onChange={onChangeMapScaleM}
                className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs text-right"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-2 text-[11px]">
            <button
              type="button"
              onClick={handleSuggestH}
              className="min-h-[30px] px-2.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 font-bold text-slate-700"
            >
              始終点のHから標高候補を入力
            </button>
            <div className="font-mono tabular-nums font-bold text-slate-800">
              {canComputeSf && deltaPer100mMm !== null ? (
                <>
                  係数 = {effectiveSf.toFixed(6)} / 100mあたり{' '}
                  <span className="text-[#92400E]">{formatSigned(deltaPer100mMm, 3)} mm</span>
                </>
              ) : (
                <span className="text-amber-800">
                  E・N・k をすべて入力してください（空欄は0とみなしません）
                </span>
              )}
            </div>
          </div>

          {/* GSI Auto Fetch */}
          <div className="rounded-lg border border-sky-200 bg-sky-50/50 p-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-sky-900">
                <Globe className="w-3.5 h-3.5" />
                <span>国土地理院から N・m を自動取得</span>
              </div>
              <span
                className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                  hasAndroidGsiRelay()
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                    : 'bg-amber-50 border-amber-300 text-amber-800'
                }`}
              >
                {hasAndroidGsiRelay() ? 'Android中継対応' : 'ブラウザ版(CORS制限あり)'}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                  平面直角座標 系番号
                </label>
                <select
                  value={zone}
                  onChange={(e) => onChangeZone(Number(e.target.value))}
                  className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white text-xs font-bold"
                >
                  {Array.from({length: 19}, (_, i) => i + 1).map((z) => (
                    <option key={z} value={z}>
                      第{z}系{z === 2 ? '（福岡など）' : z === 9 ? '（東京など）' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                  ジオイドモデル
                </label>
                <select
                  value={geoidModel}
                  onChange={(e) => onChangeGeoidModel(e.target.value as GeoidModelType)}
                  className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white text-xs font-bold"
                >
                  <option value="geoid2024">ジオイド2024</option>
                  <option value="geoid2011">日本のジオイド2011</option>
                </select>
              </div>
              <button
                type="button"
                disabled={fetching || gsiPoints.length === 0}
                onClick={() => {
                  setGsiError(null);
                  setJgdChecked(false);
                  setConfirmOpen(true);
                }}
                className="min-h-[36px] px-2.5 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-[11px] font-extrabold flex items-center justify-center gap-1 whitespace-nowrap"
              >
                {fetching ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>取得中...</span>
                  </>
                ) : (
                  <span>基準点座標から取得（通信が必要）</span>
                )}
              </button>
            </div>
            {gsiPoints.length === 0 && (
              <div className="text-[10px] font-bold text-slate-500">
                ※ 始点を選択すると有効になります
              </div>
            )}

            {progressMsg && (
              <div className="text-[11px] font-bold text-sky-800">{progressMsg}</div>
            )}
            {gsiStale && gsiMeta && (
              <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-amber-800 bg-amber-50 border border-amber-300 rounded-lg px-2 py-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>始点・終点・系番号・モデルが変更されました。再取得してください。</span>
              </div>
            )}
            {gsiNotice && (
              <div className="text-[11px] font-bold text-emerald-700">{gsiNotice}</div>
            )}
            {gsiError && (
              <div className="text-[11px] font-bold text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-2 leading-relaxed">
                {gsiError}
              </div>
            )}
            {gsiMeta && (
              <div className="text-[10px] font-mono text-slate-600 leading-relaxed">
                取得済: {gsiMeta.source} / 第{gsiMeta.zone}系 / 点:{' '}
                {gsiMeta.usedPoints.map((p) => p.name).join(', ')} / {gsiMeta.fetchedAt}
              </div>
            )}
          </div>
        </div>
      )}

      {confirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="国土地理院API送信確認"
          className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4"
          onClick={() => setConfirmOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 p-4 space-y-3 shadow-2xl"
          >
            <div className="text-sm font-extrabold text-slate-900">
              座標を国土地理院へ送信します
            </div>
            <div className="text-[11.5px] text-slate-700 leading-relaxed space-y-1">
              <p>
                以下の基準点座標を国土地理院サーバーへ送信し、縮尺係数 m とジオイド高 N を取得します（後視点・前視点・現在地は送信しません）。
              </p>
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-2 font-mono text-[11px] space-y-0.5">
                {gsiPoints.map((p) => (
                  <div key={p.name}>
                    {p.name}: X={p.x.toFixed(3)}, Y={p.y.toFixed(3)}
                  </div>
                ))}
                <div>
                  系番号: 第{zone}系 / モデル:{' '}
                  {geoidModel === 'geoid2024' ? 'ジオイド2024' : '日本のジオイド2011'}
                </div>
              </div>
            </div>
            <label className="flex items-start gap-2 text-[11.5px] font-bold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={jgdChecked}
                onChange={(e) => setJgdChecked(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-sky-700"
              />
              <span>これらの座標は世界測地系（平面直角座標）であることを確認しました</span>
            </label>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="min-h-[40px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
              >
                キャンセル
              </button>
              <button
                type="button"
                disabled={!jgdChecked}
                onClick={handleExecuteGsiFetch}
                className="min-h-[40px] px-4 rounded-xl bg-sky-700 hover:bg-sky-800 disabled:bg-slate-300 text-white text-xs font-extrabold"
              >
                送信して取得
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
