import React, {useMemo, useState} from 'react';
import {CheckCircle2, Download, FileText, Share2, SlidersHorizontal, X} from 'lucide-react';
import type {BackgroundMapType, SurveyPoint, TraverseRecord} from '../../types/survey';
import {
  buildTraverseTxtReport,
  formatDmsText,
  formatSigned,
} from '../../utils/traverseCalc';
import {triggerFileDownload} from '../../utils/simaExchange';
import {
  TraverseNetworkMapView,
  type NetworkMapEdge,
  type NetworkMapPoint,
} from './TraverseNetworkMapView';

export interface TraverseResultViewProps {
  record: TraverseRecord;
  existingPoints: SurveyPoint[];
  methodLabel: string;
  zone?: number;
  onChangeZone?: (nextZone: number) => void;
  backgroundMap?: BackgroundMapType;
  onChangeBackgroundMap?: (nextMap: BackgroundMapType) => void;
  onRegisterPoints: (pts: Array<Omit<SurveyPoint, 'id' | 'createdAt'>>) => void;
  onExportCsv: (rec: TraverseRecord) => void;
  onEditConditions?: () => void;
}

type ResultTab = 'accuracy' | 'coords' | 'route';

export const TraverseResultView: React.FC<TraverseResultViewProps> = ({
  record,
  existingPoints,
  methodLabel,
  zone = 9,
  onChangeZone,
  backgroundMap,
  onChangeBackgroundMap,
  onRegisterPoints,
  onExportCsv,
  onEditConditions,
}) => {
  const [tab, setTab] = useState<ResultTab>('accuracy');
  const [regOpen, setRegOpen] = useState(false);
  const [txtOpen, setTxtOpen] = useState(false);
  const [prefix, setPrefix] = useState('');
  const [regError, setRegError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const txtReport = useMemo(() => buildTraverseTxtReport(record), [record]);

  // Exclude start, end, and known endpoints from coordinate registration (PDF p.104)
  const registrablePoints = useMemo(() => {
    const exclude = new Set<string>();
    if (record.startPointName) exclude.add(record.startPointName);
    if (record.endPointName) exclude.add(record.endPointName);
    return record.points.filter((p) => !p.isKnownEnd && !exclude.has(p.name));
  }, [record]);

  const existingNameSet = useMemo(
    () => new Set(existingPoints.map((p) => p.name)),
    [existingPoints]
  );

  const conflictingNames = useMemo(() => {
    return registrablePoints
      .map((p) => `${prefix}${p.name}`)
      .filter((n) => existingNameSet.has(n));
  }, [registrablePoints, prefix, existingNameSet]);

  const isOpenOrRadial = record.method === 'open' || record.method === 'radial';
  const showAngleMisclosure =
    record.angleMisclosureComputed !== false && record.angleMisclosureSec !== undefined;

  const networkMapData = useMemo<{
    points: NetworkMapPoint[];
    edges: NetworkMapEdge[];
  }>(() => {
    const pts: NetworkMapPoint[] = [];
    const seen = new Set<string>();
    const posByName = new Map<string, {x: number; y: number}>();

    const addPt = (p: NetworkMapPoint) => {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
      posByName.set(p.name, {x: p.x, y: p.y});
      if (seen.has(p.name)) return;
      seen.add(p.name);
      pts.push(p);
    };

    const bsPt = record.backsightName
      ? existingPoints.find((p) => p.name === record.backsightName)
      : undefined;
    const forePt = record.closingBsPointName
      ? existingPoints.find((p) => p.name === record.closingBsPointName)
      : undefined;

    let bsRef: {name: string; x: number; y: number} | null = null;
    if (record.draft?.useStartAzimuthOnly && record.startCoords && record.backsightName) {
      const azDeg =
        (record.draft.bsTempAzDeg ?? 0) +
        (record.draft.bsTempAzMin ?? 0) / 60 +
        (record.draft.bsTempAzSec ?? 0) / 3600;
      const rad = (azDeg * Math.PI) / 180;
      bsRef = {
        name: record.backsightName,
        x: record.startCoords.x + 80 * Math.cos(rad),
        y: record.startCoords.y + 80 * Math.sin(rad),
      };
    } else if (record.draft?.bsManual && record.backsightName) {
      bsRef = {
        name: record.backsightName,
        x: record.draft.bsManual.x,
        y: record.draft.bsManual.y,
      };
    } else if (bsPt) {
      bsRef = {name: bsPt.name, x: bsPt.x, y: bsPt.y};
    }

    let foreRef: {name: string; x: number; y: number} | null = null;
    if (record.draft?.closingBsManual && record.closingBsPointName) {
      foreRef = {
        name: record.closingBsPointName,
        x: record.draft.closingBsManual.x,
        y: record.draft.closingBsManual.y,
      };
    } else if (forePt) {
      foreRef = {name: forePt.name, x: forePt.x, y: forePt.y};
    }

    if (record.startCoords) {
      addPt({
        name: record.startPointName,
        x: record.startCoords.x,
        y: record.startCoords.y,
        kind: 'start',
        badge: '始',
      });
    }
    for (const p of record.points) {
      const isEnd = Boolean(record.endPointName && p.name === record.endPointName);
      const isStart = p.name === record.startPointName;
      if (isStart && seen.has(p.name)) continue;
      addPt({
        name: p.name,
        x: p.adjX,
        y: p.adjY,
        kind: isEnd ? 'end' : isStart ? 'start' : 'calculated',
        badge: isEnd ? '終' : isStart ? '始' : undefined,
      });
    }
    if (bsRef && !seen.has(bsRef.name)) {
      addPt({
        name: bsRef.name,
        x: bsRef.x,
        y: bsRef.y,
        kind: 'bs',
        badge: '後',
      });
    }
    if (foreRef && !seen.has(foreRef.name)) {
      addPt({
        name: foreRef.name,
        x: foreRef.x,
        y: foreRef.y,
        kind: 'closingBs',
        badge: '前',
      });
    }

    const edges: NetworkMapEdge[] = [];
    if (record.startCoords && bsRef) {
      edges.push({
        fromX: record.startCoords.x,
        fromY: record.startCoords.y,
        toX: bsRef.x,
        toY: bsRef.y,
        kind: 'bs',
      });
    }
    record.points.forEach((p, idx) => {
      const from = p.fromName ? posByName.get(p.fromName) : undefined;
      if (!from) return;
      edges.push({
        fromX: from.x,
        fromY: from.y,
        toX: p.adjX,
        toY: p.adjY,
        kind: 'route',
        label: String(idx + 1),
      });
    });
    if (record.endPointName && foreRef) {
      const endPos = posByName.get(record.endPointName);
      if (endPos) {
        edges.push({
          fromX: endPos.x,
          fromY: endPos.y,
          toX: foreRef.x,
          toY: foreRef.y,
          kind: 'fore',
        });
      }
    }

    return {points: pts, edges};
  }, [record, existingPoints]);

  const handleDownloadTxt = () => {
    triggerFileDownload(
      `traverse_${record.id}.txt`,
      '\uFEFF' + txtReport,
      'text/plain;charset=utf-8'
    );
  };

  const handleShareTxt = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `トラバース計算書（${methodLabel}）`,
          text: txtReport,
        });
        return;
      } catch {
        // fallback to download
      }
    }
    handleDownloadTxt();
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-3xl mx-auto p-3 pb-6">
          <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-2.5">
        <div className="text-xs font-bold text-slate-600 leading-relaxed">
          計算履歴に保存済みです。座標帳への追加は「座標登録」で行います。
        </div>

        {/* 3 PDF Tabs */}
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              {id: 'accuracy', label: '精度・誤差'},
              {id: 'coords', label: '座標・補正'},
              {id: 'route', label: '網図・地図'},
            ] as Array<{id: ResultTab; label: string}>
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`min-h-[40px] rounded-xl text-xs font-extrabold border transition-colors ${
                tab === t.id
                  ? 'bg-sky-700 text-white border-sky-700 shadow-sm'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'accuracy' && (
          <div className="space-y-2.5 pt-1">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1.5 text-xs">
              <div className="font-extrabold text-slate-900">
                トラバース・{methodLabel} 計算書
              </div>
              <div className="font-mono text-[11px] text-slate-700 space-y-0.5 leading-relaxed">
                <div>
                  始点：{record.startPointName}
                  {record.startCoords
                    ? `  X ${record.startCoords.x.toFixed(6)}  Y ${record.startCoords.y.toFixed(6)}${
                        record.startCoords.z !== null ? `  H ${record.startCoords.z.toFixed(6)}` : ''
                      }`
                    : ''}
                </div>
                {record.backsightName && <div>後視点：{record.backsightName}</div>}
                {record.endPointName && (
                  <div>
                    終点：{record.endPointName}
                    {record.endCoords
                      ? `  X ${record.endCoords.x.toFixed(6)}  Y ${record.endCoords.y.toFixed(6)}${
                          record.endCoords.z !== null ? `  H ${record.endCoords.z.toFixed(6)}` : ''
                        }`
                      : ''}
                  </div>
                )}
                {record.closingBsPointName && (
                  <div>終点の前視点：{record.closingBsPointName}</div>
                )}
                {record.method === 'closed' && (
                  <div>
                    閉合方式：
                    {record.lastStationBacksight
                      ? '閉合点を初期後視点にする（基本閉合）'
                      : '閉合点を初期後視点としない（外部後視）'}
                  </div>
                )}
                <div>
                  角補正：
                  {showAngleMisclosure && record.angleAdjusted ? '測角誤差の均等配分' : 'なし'}
                </div>
                <div>
                  座標補正：
                  {isOpenOrRadial ? 'なし' : '閉合差の距離比例配分'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono tabular-nums text-xs">
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
                <div className="text-[10.5px] font-sans font-bold text-slate-500">路線長</div>
                <div className="font-extrabold text-slate-900">{record.totalLength.toFixed(3)} m</div>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
                <div className="text-[10.5px] font-sans font-bold text-slate-500">実測精度</div>
                <div className="font-extrabold text-[#92400E]">
                  {isOpenOrRadial ? '算定対象外' : record.closingRatioText}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
                <div className="text-[10.5px] font-sans font-bold text-slate-500">測角誤差</div>
                <div className="font-extrabold text-slate-900">
                  {showAngleMisclosure
                    ? `${formatSigned(record.angleMisclosureSec!, 3)} 秒`
                    : '算定対象外'}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
                <div className="text-[10.5px] font-sans font-bold text-slate-500">平面閉合差</div>
                <div className="font-extrabold text-slate-900">
                  {isOpenOrRadial ? '算定対象外' : `${record.closureDist.toFixed(6)} m`}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
                <div className="text-[10.5px] font-sans font-bold text-slate-500">閉合差 X / Y</div>
                <div className="font-extrabold text-slate-900 text-[11px]">
                  {isOpenOrRadial
                    ? '算定対象外'
                    : `${formatSigned(record.closureDx, 6)} / ${formatSigned(record.closureDy, 6)} m`}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
                <div className="text-[10.5px] font-sans font-bold text-slate-500">高低閉合差</div>
                <div className="font-extrabold text-slate-900">
                  {!isOpenOrRadial &&
                  record.heightComputed &&
                  record.closureDz !== null &&
                  record.closureDz !== undefined
                    ? `${formatSigned(record.closureDz, 6)} m`
                    : '算定対象外'}
                </div>
              </div>
            </div>

            {record.method === 'two_point' &&
              record.rotationRad !== undefined &&
              record.rotationRad !== null && (
                <div className="rounded-lg bg-sky-50 border border-sky-200 px-3 py-2 text-xs font-mono flex flex-wrap justify-between gap-1">
                  <span className="font-sans font-bold text-sky-900">路線全体の回転量</span>
                  <span className="font-extrabold text-sky-950">
                    {formatDmsText(record.rotationRad)}
                  </span>
                </div>
              )}

            <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 text-[11px] font-mono text-slate-700 space-y-0.5">
              {record.distanceCorrection?.enabled ? (
                <>
                  <div className="font-sans font-extrabold text-slate-900">
                    距離補正：基準点に合わせる（この計算のみ）
                  </div>
                  <div>
                    平均標高 {record.distanceCorrection.avgH?.toFixed(3) ?? '—'} m ／ 器械・目標平均高{' '}
                    {record.distanceCorrection.avgInstrumentHeight.toFixed(3)} m ／ ジオイド高{' '}
                    {record.distanceCorrection.geoidN?.toFixed(4) ?? '—'} m ／ 地図縮尺{' '}
                    {record.distanceCorrection.mapScaleM?.toFixed(6) ?? '—'}
                  </div>
                  <div>
                    適用係数：{record.distanceCorrection.effectiveSf.toFixed(6)}（100mあたり{' '}
                    {formatSigned((record.distanceCorrection.effectiveSf - 1) * 100000, 3)} mm）
                  </div>
                  {record.distanceCorrection.gsiMeta && (
                    <div>
                      取得元：{record.distanceCorrection.gsiMeta.source} / 第
                      {record.distanceCorrection.gsiMeta.zone}系 /{' '}
                      {record.distanceCorrection.gsiMeta.fetchedAt}
                    </div>
                  )}
                </>
              ) : (
                <div>縮尺係数：{record.scaleFactor.toFixed(6)}（従来の係数のみ適用）</div>
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => onExportCsv(record)}
                className="min-h-[34px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold text-[11px] flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV出力</span>
              </button>
            </div>
          </div>
        )}

        {tab === 'coords' && (
          <div className="space-y-2 pt-1">
            {record.points.map((pt, idx) => (
              <div
                key={`${pt.name}_${idx}`}
                className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1 font-mono tabular-nums text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-extrabold text-sm text-slate-900">{pt.name}</span>
                  {pt.isKnownEnd && (
                    <span className="text-[10px] font-sans font-extrabold px-2 py-0.5 rounded bg-slate-200 text-slate-700">
                      固定点（登録除外）
                    </span>
                  )}
                </div>
                <div className="text-slate-900 font-bold">
                  X {pt.adjX.toFixed(6)}　Y {pt.adjY.toFixed(6)}
                </div>
                <div className="text-slate-800">
                  H {pt.zUnset ? '未計算' : pt.adjZ.toFixed(6)}
                </div>
                <div className="text-[11px] text-slate-600 pt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
                  <span>
                    角補正 {pt.angleCorrSec !== undefined ? `${formatSigned(pt.angleCorrSec, 3)} 秒` : '0.000 秒'}
                  </span>
                  <span>
                    X補正 {pt.corrDx !== undefined ? `${formatSigned(pt.corrDx, 6)} m` : '0.000000 m'}
                  </span>
                  <span>
                    Y補正 {pt.corrDy !== undefined ? `${formatSigned(pt.corrDy, 6)} m` : '0.000000 m'}
                  </span>
                  <span>
                    H補正{' '}
                    {pt.zUnset || pt.corrDz === null || pt.corrDz === undefined
                      ? '—'
                      : `${formatSigned(pt.corrDz, 6)} m`}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'route' && (
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <TraverseNetworkMapView
              points={networkMapData.points}
              edges={networkMapData.edges}
              zone={record.distanceCorrection?.zone ?? zone}
              onChangeZone={onChangeZone}
              backgroundMap={backgroundMap}
              onChangeBackgroundMap={onChangeBackgroundMap}
              heightClass="h-[360px]"
              badgeText="計算後 網図"
              emptyMessage="網図を表示できません"
            />
          </div>
        )}

        {notice && (
          <div className="flex items-center gap-1.5 text-emerald-700 font-bold text-xs pt-1">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}
          </div>
        </div>
      </div>

      {/* Bottom Action Bar (PDF p.99-101) */}
      <div className="shrink-0 bg-white border-t border-slate-300 px-3 py-2.5 pb-safe">
        <div className="max-w-3xl mx-auto grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={onEditConditions}
            className="min-h-[44px] rounded-xl border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-900 font-extrabold text-xs flex items-center justify-center gap-1"
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span>計算条件</span>
          </button>
          <button
            type="button"
            onClick={() => setTxtOpen(true)}
            className="min-h-[44px] rounded-xl border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-900 font-extrabold text-xs flex items-center justify-center gap-1"
          >
            <FileText className="w-4 h-4" />
            <span>計算書TXT</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setRegError(null);
              setRegOpen(true);
            }}
            className="min-h-[44px] rounded-xl bg-sky-700 hover:bg-sky-800 text-white font-extrabold text-xs flex items-center justify-center gap-1"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>座標登録</span>
          </button>
        </div>
      </div>

      {/* 計算書TXT preview modal (PDF p.108-109) */}
      {txtOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="計算書TXTプレビュー"
          className="fixed inset-0 z-50 bg-slate-900/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setTxtOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[88dvh] rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 flex flex-col overflow-hidden shadow-2xl pb-safe"
          >
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-slate-900">計算書TXTプレビュー</div>
                <div className="text-[10.5px] font-mono text-slate-500 truncate">
                  traverse_{record.id}.txt
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTxtOpen(false)}
                aria-label="閉じる"
                className="w-8 h-8 rounded-lg hover:bg-slate-200 flex items-center justify-center text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="flex-1 overflow-auto p-3.5 text-[11px] font-mono leading-relaxed text-slate-800 bg-slate-50 whitespace-pre-wrap break-all">
              {txtReport}
            </pre>
            <div className="px-4 py-3 border-t border-slate-200 bg-white flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={handleDownloadTxt}
                className="min-h-[42px] px-4 rounded-xl border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold flex items-center gap-1"
              >
                <Download className="w-4 h-4" />
                <span>ダウンロード</span>
              </button>
              <button
                type="button"
                onClick={handleShareTxt}
                className="min-h-[42px] px-5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-extrabold flex items-center gap-1"
              >
                <Share2 className="w-4 h-4" />
                <span>保存/共有</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 補正座標の登録 modal (PDF p.103-104) */}
      {regOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="補正座標の登録"
          className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4"
          onClick={() => setRegOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 p-4 space-y-3 shadow-2xl"
          >
            <div className="text-sm font-extrabold text-slate-900">補正座標の登録</div>
            <p className="text-xs text-slate-700 leading-relaxed">
              登録対象：<strong>{registrablePoints.length}点</strong>（固定した始終点は除外）
            </p>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                登録点名の接頭辞
              </label>
              <input
                type="text"
                value={prefix}
                onChange={(e) => {
                  setPrefix(e.target.value);
                  setRegError(null);
                }}
                placeholder="例: 補正-"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono font-bold text-xs"
              />
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-2 max-h-32 overflow-y-auto font-mono text-[11px] text-slate-700 space-y-0.5">
              {registrablePoints.length === 0 ? (
                <span>登録対象の新点がありません</span>
              ) : (
                registrablePoints.map((p) => (
                  <div key={p.name}>
                    {prefix}
                    {p.name}
                    {existingNameSet.has(`${prefix}${p.name}`) && (
                      <span className="ml-1 text-red-700 font-sans font-bold">（同名あり）</span>
                    )}
                  </div>
                ))
              )}
            </div>
            {conflictingNames.length > 0 && (
              <div className="text-[11px] font-bold text-red-700">
                既存の点名です（{conflictingNames.join(', ')}）。接頭辞を変更してください。
              </div>
            )}
            {regError && <div className="text-[11px] font-bold text-red-700">{regError}</div>}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRegOpen(false)}
                className="min-h-[40px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
              >
                取消
              </button>
              <button
                type="button"
                disabled={registrablePoints.length === 0 || conflictingNames.length > 0}
                onClick={() => {
                  if (conflictingNames.length > 0) {
                    setRegError('接頭辞を変えて同名点を回避してください');
                    return;
                  }
                  onRegisterPoints(
                    registrablePoints.map((p) => ({
                      name: `${prefix}${p.name}`,
                      x: Number(p.adjX.toFixed(6)),
                      y: Number(p.adjY.toFixed(6)),
                      z: p.zUnset ? 0 : Number(p.adjZ.toFixed(6)),
                      zUnset: p.zUnset ? true : undefined,
                      code: `トラバース(${methodLabel})`,
                      type: 'control',
                    }))
                  );
                  setRegOpen(false);
                  setNotice('座標を登録しました');
                }}
                className="min-h-[40px] px-5 rounded-xl bg-sky-700 hover:bg-sky-800 disabled:bg-slate-300 text-white text-xs font-extrabold"
              >
                登録
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
