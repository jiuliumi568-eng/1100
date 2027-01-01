import type {TraverseMethod, TraverseRecord} from '../types/survey';

export type {TraverseMethod};
export type ClosedMethod = 'lastPoint' | 'external';

export interface Pt {
  name: string;
  x: number;
  y: number;
  z: number | null;
}

export interface Leg {
  from: string;
  to: string;
  angleDeg: number;
  hd: number;
  vd: number | null;
}

export interface TraverseInput {
  method: TraverseMethod;
  closedMethod?: ClosedMethod;
  start: Pt;
  end?: Pt | null;
  backBearingDeg?: number;
  foreBearingDeg?: number;
  closingAngleDeg?: number;
  distanceFactor: number;
  legs: Leg[];
}

export interface TraverseRow {
  from: string;
  to: string;
  angleDeg: number;
  angleCorrDeg: number;
  azimuthDeg: number;
  hd: number;
  hdScaled: number;
  vd: number | null;
  rawX: number;
  rawY: number;
  rawZ: number | null;
  dxCorr: number;
  dyCorr: number;
  dhCorr: number;
  adjX: number;
  adjY: number;
  adjZ: number | null;
  isKnownEnd: boolean;
}

export interface TraverseCalcResult {
  rows: TraverseRow[];
  total: number;
  fx: number;
  fy: number;
  fz: number | null;
  closure: number;
  precision: number | null;
  angularErrorDeg: number | null;
  rotationDeg: number | null;
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const PI2 = Math.PI * 2;
const norm = (r: number) => ((r % PI2) + PI2) % PI2;
const normDeg = (d: number) => ((d % 360) + 360) % 360;
const wrap180 = (d: number) => {
  const n = normDeg(d);
  return n > 180 ? n - 360 : n;
};

export function bearingDeg(
  a: {x: number; y: number},
  b: {x: number; y: number}
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.hypot(dx, dy) < 1e-12) {
    throw new Error('同一点からは方向角を計算できません');
  }
  return normDeg(Math.atan2(dy, dx) * RAD2DEG);
}

export function calculateTraverse(input: TraverseInput): TraverseCalcResult {
  const {method, closedMethod = 'lastPoint', start, end = null, legs, distanceFactor} = input;

  if (!legs || legs.length === 0) {
    throw new Error('観測辺がありません');
  }
  if (!Number.isFinite(distanceFactor) || distanceFactor <= 0) {
    throw new Error('距離補正係数が不正です');
  }
  if (method === 'closed' && legs.length < 3) {
    throw new Error('閉合トラバースは3辺以上必要です');
  }
  if (method === 'closed' && closedMethod === 'external') {
    if (input.closingAngleDeg === undefined || !Number.isFinite(input.closingAngleDeg)) {
      throw new Error('閉合角（closingAngleDeg）が未入力です');
    }
  }
  if (method === 'connecting') {
    if (!end) throw new Error('結合トラバースは終点が必須です');
    if (input.backBearingDeg === undefined || !Number.isFinite(input.backBearingDeg)) {
      throw new Error('結合トラバースは始点→後視点の方向角が必須です');
    }
    if (input.foreBearingDeg === undefined || !Number.isFinite(input.foreBearingDeg)) {
      throw new Error('結合トラバースは終点→前視点の方向角が必須です');
    }
    if (input.closingAngleDeg === undefined || !Number.isFinite(input.closingAngleDeg)) {
      throw new Error('結合トラバースは終端観測角が必須です');
    }
  }
  if (method === 'two_point' && !end) {
    throw new Error('2点結合トラバースは終点が必須です');
  }
  if (method === 'three_point') {
    if (!end) throw new Error('3点結合トラバースは終点が必須です');
    if (input.backBearingDeg === undefined || !Number.isFinite(input.backBearingDeg)) {
      throw new Error('3点結合トラバースは始点→後視点の方向角が必須です');
    }
  }
  if ((method === 'open' || method === 'radial') && (input.backBearingDeg === undefined || !Number.isFinite(input.backBearingDeg))) {
    throw new Error('始点→後視点の方向角が必須です');
  }

  for (let i = 0; i < legs.length; i++) {
    const l = legs[i];
    if (!Number.isFinite(l.hd) || l.hd <= 0) {
      throw new Error(`第${i + 1}辺の水平距離が不正です`);
    }
  }

  const radial = method === 'radial';
  const back = method === 'two_point' ? 0 : normDeg(input.backBearingDeg ?? 0);

  const computeAzimuths = (startAz: number, corrs: number[]) => {
    let prev = 0;
    return legs.map((l, i) => {
      const turn = method === 'two_point' && i === 0 ? 0 : normDeg(l.angleDeg);
      const base = radial || i === 0 ? startAz : prev + 180;
      prev = normDeg(base + turn + (corrs[i] ?? 0));
      return prev;
    });
  };

  // Raw azimuths & angular misclosure
  const rawAz = computeAzimuths(back, []);
  const lastRawAz = rawAz[rawAz.length - 1];
  const angleCorrs: number[] = legs.map(() => 0);
  let angularErrorDeg: number | null = null;
  let angleCount = 0;
  let firstCorrLeg = 0;

  if (method === 'closed' && closedMethod === 'lastPoint') {
    angularErrorDeg = wrap180(lastRawAz + 180 - back);
    angleCount = legs.length;
    firstCorrLeg = 0;
  } else if (method === 'closed' && closedMethod === 'external') {
    const closing = normDeg(input.closingAngleDeg!);
    angularErrorDeg = wrap180(lastRawAz + 180 + closing - rawAz[0]);
    angleCount = legs.length;
    firstCorrLeg = 1;
  } else if (method === 'connecting') {
    const closing = normDeg(input.closingAngleDeg!);
    const fore = normDeg(input.foreBearingDeg!);
    angularErrorDeg = wrap180(lastRawAz + 180 + closing - fore);
    angleCount = legs.length + 1;
    firstCorrLeg = 0;
  }

  if (angularErrorDeg !== null && angleCount > 0) {
    const perAngle = -angularErrorDeg / angleCount;
    for (let i = firstCorrLeg; i < legs.length; i++) {
      angleCorrs[i] = perAngle;
    }
  }

  const hasElevation =
    start.z !== null &&
    Number.isFinite(start.z) &&
    legs.every((l) => l.vd !== null && Number.isFinite(l.vd));

  const forward = (startAz: number) => {
    const azs = computeAzimuths(startAz, angleCorrs);
    let x = start.x;
    let y = start.y;
    let z = hasElevation ? start.z! : 0;
    return legs.map((l, i) => {
      const az = azs[i];
      const hdScaled = l.hd * distanceFactor;
      const rad = az * DEG2RAD;
      const dx = hdScaled * Math.cos(rad);
      const dy = hdScaled * Math.sin(rad);
      const baseX = radial ? start.x : x;
      const baseY = radial ? start.y : y;
      const baseZ = radial ? (hasElevation ? start.z! : 0) : z;
      x = baseX + dx;
      y = baseY + dy;
      z = hasElevation ? baseZ + l.vd! : 0;
      return {
        azimuthDeg: az,
        hdScaled,
        rawX: x,
        rawY: y,
        rawZ: hasElevation ? z : null,
      };
    });
  };

  let fwd = forward(back);
  let rotationDeg: number | null = null;
  if (method === 'two_point' && end) {
    const tail = fwd[fwd.length - 1];
    const targetAz = bearingDeg(start, end);
    const currentAz = bearingDeg(start, {x: tail.rawX, y: tail.rawY});
    rotationDeg = wrap180(targetAz - currentAz);
    fwd = forward(back + rotationDeg);
  }

  const goal: Pt | null =
    method === 'closed'
      ? start
      : method === 'open' || method === 'radial'
      ? null
      : end;

  const tail = fwd[fwd.length - 1];
  const fx = goal ? tail.rawX - goal.x : 0;
  const fy = goal ? tail.rawY - goal.y : 0;
  const closure = goal ? Math.hypot(fx, fy) : 0;
  const total = fwd.reduce((s, r) => s + r.hdScaled, 0);
  const precision = !goal || closure < 1e-12 ? null : total / closure;
  const fz =
    goal && hasElevation && goal.z !== null && Number.isFinite(goal.z) && tail.rawZ !== null
      ? tail.rawZ - goal.z
      : null;

  let cumDist = 0;
  const rows: TraverseRow[] = legs.map((l, i) => {
    const f = fwd[i];
    cumDist += f.hdScaled;
    const w = goal && total > 0 ? cumDist / total : 0;
    const dxCorr = -fx * w;
    const dyCorr = -fy * w;
    const dhCorr = fz !== null ? -fz * w : 0;
    return {
      from: l.from,
      to: l.to,
      angleDeg: method === 'two_point' && i === 0 ? 0 : normDeg(l.angleDeg),
      angleCorrDeg: angleCorrs[i],
      azimuthDeg: f.azimuthDeg,
      hd: l.hd,
      hdScaled: f.hdScaled,
      vd: l.vd,
      rawX: f.rawX,
      rawY: f.rawY,
      rawZ: f.rawZ,
      dxCorr,
      dyCorr,
      dhCorr,
      adjX: f.rawX + dxCorr,
      adjY: f.rawY + dyCorr,
      adjZ: f.rawZ === null ? null : f.rawZ + dhCorr,
      isKnownEnd: Boolean(goal && i === legs.length - 1),
    };
  });

  return {rows, total, fx, fy, fz, closure, precision, angularErrorDeg, rotationDeg};
}

// --- Supporting UI helpers ---

export const EARTH_RADIUS_M = 6370000;

export function dmsToRad(deg: number, min: number, sec: number): number {
  const totalDeg = deg + min / 60 + sec / 3600;
  return norm(totalDeg * DEG2RAD);
}

export function radToDmsParts(rad: number): {deg: number; min: number; sec: number} {
  const normD = norm(rad) * RAD2DEG;
  let deg = Math.floor(normD);
  const remMin = (normD - deg) * 60;
  let min = Math.floor(remMin);
  let sec = Number(((remMin - min) * 60).toFixed(2));
  if (sec >= 60) {
    sec = 0;
    min += 1;
  }
  if (min >= 60) {
    min = 0;
    deg += 1;
  }
  deg = ((deg % 360) + 360) % 360;
  return {deg, min, sec};
}

export function isValidDms(
  deg: number | null,
  min: number | null,
  sec: number | null
): boolean {
  if (deg === null || min === null || sec === null) return false;
  if (!Number.isFinite(deg) || !Number.isFinite(min) || !Number.isFinite(sec)) return false;
  if (!Number.isInteger(deg) || deg < 0 || deg > 359) return false;
  if (!Number.isInteger(min) || min < 0 || min > 59) return false;
  if (sec < 0 || sec >= 60) return false;
  return true;
}

export function formatDmsText(rad: number): string {
  const p = radToDmsParts(rad);
  return `${p.deg}°${String(p.min).padStart(2, '0')}′${p.sec.toFixed(1).padStart(4, '0')}″`;
}

export function computeDistanceCorrectionFactor(
  avgH: number,
  avgInstH: number,
  geoidN: number,
  mapScaleM: number
): number {
  return (EARTH_RADIUS_M / (EARTH_RADIUS_M + avgH + avgInstH + geoidN)) * mapScaleM;
}

export function formatSigned(val: number, digits = 3): string {
  return `${val >= 0 ? '+' : ''}${val.toFixed(digits)}`;
}

const METHOD_LABEL_MAP: Record<TraverseMethod, string> = {
  closed: '閉合',
  open: '開放',
  connecting: '結合',
  two_point: '2点結合',
  three_point: '3点結合',
  radial: '放射座標',
};

export function buildTraverseTxtReport(rec: TraverseRecord): string {
  const methodLabel =
    rec.method === 'closed'
      ? rec.lastStationBacksight
        ? '閉合（閉合点を初期後視）'
        : '閉合（外部後視）'
      : METHOD_LABEL_MAP[rec.method] ?? rec.method;

  const lines: string[] = [];
  lines.push('========================================');
  lines.push(`トラバース計算書（${methodLabel}）`);
  lines.push('========================================');
  lines.push(`作成日時: ${rec.createdAt}`);
  if (rec.label) lines.push(`メモ: ${rec.label}`);
  lines.push(`始点: ${rec.startPointName}`);
  lines.push(`後視点: ${rec.backsightName || '—'}`);
  if (rec.endPointName) lines.push(`終点: ${rec.endPointName}`);
  if (rec.closingBsPointName) lines.push(`終点の前視点: ${rec.closingBsPointName}`);
  lines.push(
    `調整方式: ${
      rec.adjustmentMode === 'transit' ? 'トランジット法則' : 'コンパス法則（距離比例配分）'
    }`
  );
  lines.push('');
  lines.push('【距離補正・縮尺係数】');
  if (rec.distanceCorrection?.enabled) {
    const dc = rec.distanceCorrection;
    lines.push('モード: 基準点に合わせる距離補正 ON');
    lines.push(`  平均標高 E: ${dc.avgH !== null ? `${dc.avgH.toFixed(3)} m` : '未入力'}`);
    lines.push(`  器械・目標平均高 h: ${dc.avgInstrumentHeight.toFixed(3)} m`);
    lines.push(`  ジオイド高 N: ${dc.geoidN !== null ? `${dc.geoidN.toFixed(4)} m` : '未入力'}`);
    lines.push(`  地図の縮尺係数 k: ${dc.mapScaleM !== null ? dc.mapScaleM.toFixed(6) : '未入力'}`);
    lines.push(`  適用係数: ${dc.effectiveSf.toFixed(6)}`);
    lines.push(
      `  100mあたり変化: ${formatSigned((dc.effectiveSf - 1) * 100000, 3)} mm`
    );
    if (dc.gsiMeta) {
      lines.push(`  取得元: ${dc.gsiMeta.source}`);
      lines.push(`  系番号: 第${dc.gsiMeta.zone}系`);
      lines.push(
        `  ジオイドモデル: ${
          dc.gsiMeta.geoidModel === 'geoid2024' ? 'ジオイド2024' : '日本のジオイド2011'
        }`
      );
      lines.push(
        `  使用基準点: ${dc.gsiMeta.usedPoints
          .map((pt) => `${pt.name}(X=${pt.x.toFixed(3)}, Y=${pt.y.toFixed(3)})`)
          .join(', ')}`
      );
      lines.push(`  取得日時: ${dc.gsiMeta.fetchedAt}`);
    }
  } else {
    lines.push(`モード: 縮尺係数 (${rec.scaleFactor.toFixed(6)})`);
  }

  lines.push('');
  lines.push('【精度・誤差】');
  lines.push(`総距離: ${rec.totalLength.toFixed(4)} m`);
  lines.push(
    `測角誤差: ${
      rec.angleMisclosureComputed === false || rec.angleMisclosureSec === undefined
        ? '算定対象外'
        : `${formatSigned(rec.angleMisclosureSec, 2)}″${rec.angleAdjusted ? '（均等配賦済）' : ''}`
    }`
  );
  if (rec.method === 'open' || rec.method === 'radial') {
    lines.push('平面閉合差: 補正なし');
    lines.push('閉合比: 補正なし');
  } else {
    lines.push(
      `平面閉合差: ΔX=${formatSigned(rec.closureDx * 1000, 2)}mm, ΔY=${formatSigned(
        rec.closureDy * 1000,
        2
      )}mm, 合成=${(rec.closureDist * 1000).toFixed(2)}mm (${rec.closureDist.toFixed(6)}m)`
    );
    lines.push(`閉合比: ${rec.closingRatioText}`);
  }
  lines.push(
    `高低閉合差: ${
      rec.heightComputed && rec.closureDz !== undefined && rec.closureDz !== null
        ? `${formatSigned(rec.closureDz * 1000, 2)} mm`
        : '未計算'
    }`
  );
  if (rec.rotationRad !== undefined && rec.rotationRad !== null) {
    const rotSec = (rec.rotationRad * 180 * 3600) / Math.PI;
    lines.push(`路線回転量: ${formatDmsText(rec.rotationRad)} (${formatSigned(rotSec, 2)}″)`);
  }
  if (rec.thirdPointCheck) {
    lines.push(
      `第3点点検 (${rec.thirdPointCheck.name}): 較差 ${rec.thirdPointCheck.distMm.toFixed(
        1
      )}mm (ΔX=${formatSigned(rec.thirdPointCheck.dX * 1000, 1)}mm, ΔY=${formatSigned(
        rec.thirdPointCheck.dY * 1000,
        1
      )}mm)`
    );
  }

  lines.push('');
  lines.push('【座標・補正一覧】');
  lines.push(
    '点名\t方向角\t距離(m)\t角補正(″)\t補正X(m)\t補正Y(m)\t補正H(m)\tΔX(mm)\tΔY(mm)\tΔH(mm)'
  );
  for (const pt of rec.points) {
    const hText = pt.zUnset ? '未計算' : pt.adjZ.toFixed(4);
    const dXmm = pt.corrDx !== undefined ? formatSigned(pt.corrDx * 1000, 2) : '0.00';
    const dYmm = pt.corrDy !== undefined ? formatSigned(pt.corrDy * 1000, 2) : '0.00';
    const dHmm =
      pt.zUnset || pt.corrDz === null || pt.corrDz === undefined
        ? '—'
        : formatSigned(pt.corrDz * 1000, 2);
    const aCorr =
      pt.angleCorrSec !== undefined ? formatSigned(pt.angleCorrSec, 2) : '0.00';
    lines.push(
      `${pt.name}\t${formatDmsText(pt.azimuthRad)}\t${pt.hd.toFixed(
        4
      )}\t${aCorr}\t${pt.adjX.toFixed(6)}\t${pt.adjY.toFixed(
        6
      )}\t${hText}\t${dXmm}\t${dYmm}\t${dHmm}`
    );
  }
  return lines.join('\r\n');
}
