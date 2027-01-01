import {RoundObservationEntry, RoundObservationRecord} from '../types/survey';
import {normalizeRad, radToArcSec, signedAngleDiffRad} from './surveyMath';

export type RoundGradeType = RoundObservationRecord['grade'];
export type RoundOptionMode = 'full_auto' | 'auto_turn' | 'manual';
export type HorizontalRoundsCount = 0.5 | 1 | 2 | 3;
export type VerticalRoundsCount = 0.5 | 1;
export type SdShotsFace1 = 0 | 1 | 2 | 4;
export type SdShotsFace2 = 0 | 1 | 2;

export interface FieldbookRoundPattern {
  id: string;
  name: string;
  isPreset: boolean;
  grade: RoundGradeType;
  hRounds: HorizontalRoundsCount;
  vRounds: VerticalRoundsCount;
  sdFace1: SdShotsFace1;
  sdFace2: SdShotsFace2;
  /** 水平較差 (″) */
  hzDiffTolSec: number;
  /** 倍角差 (″) */
  doubleAngleTolSec: number;
  /** 観測差 (″) */
  obsDiffTolSec: number;
  /** 高度定数差 (″) */
  vaConstTolSec: number;
  /** セット内較差 (mm) */
  inSetDistTolMm: number;
  /** セット間較差 (mm) */
  betweenSetDistTolMm: number;
}

export interface FieldbookStationMeta {
  weather: string;
  windStrength: string;
  windDir: string;
  tempC: string;
  pressureHpa: string;
  ppm: string;
  instrumentName: string;
  instrumentNo: string;
  instrumentConstM: string;
  observer: string;
  eccentricity: string;
}

export interface FieldbookPointMeta {
  note: string;
  prismConstMm: string;
  markerNo: string;
}

export interface FieldbookSingleConditions {
  bsReadings: 1 | 2;
  fsReadings: 1 | 2;
  toleranceMm: number;
  resultDisplay: 'none' | 'always' | 'over_tol';
}

export interface FieldbookStationOptions {
  measureBsDist: boolean;
  setAngle: boolean;
  angleMode: 'zero' | 'range';
  angleRangeDeg: number;
}

export const BUILTIN_FIELDBOOK_PATTERNS: FieldbookRoundPattern[] = [
  {
    id: 'preset_2_1ts',
    name: '2級基準点（1級TS）',
    isPreset: true,
    grade: '2級基準点',
    hRounds: 2,
    vRounds: 1,
    sdFace1: 2,
    sdFace2: 2,
    hzDiffTolSec: 10,
    doubleAngleTolSec: 20,
    obsDiffTolSec: 10,
    vaConstTolSec: 15,
    inSetDistTolMm: 20,
    betweenSetDistTolMm: 20,
  },
  {
    id: 'preset_2_2ts',
    name: '2級基準点（2級TS）',
    isPreset: true,
    grade: '2級基準点',
    hRounds: 3,
    vRounds: 1,
    sdFace1: 2,
    sdFace2: 2,
    hzDiffTolSec: 20,
    doubleAngleTolSec: 30,
    obsDiffTolSec: 20,
    vaConstTolSec: 30,
    inSetDistTolMm: 20,
    betweenSetDistTolMm: 20,
  },
  {
    id: 'preset_3',
    name: '3級基準点',
    isPreset: true,
    grade: '3級基準点',
    hRounds: 2,
    vRounds: 1,
    sdFace1: 2,
    sdFace2: 2,
    hzDiffTolSec: 20,
    doubleAngleTolSec: 30,
    obsDiffTolSec: 20,
    vaConstTolSec: 30,
    inSetDistTolMm: 20,
    betweenSetDistTolMm: 20,
  },
  {
    id: 'preset_4',
    name: '4級基準点',
    isPreset: true,
    grade: '4級基準点',
    hRounds: 2,
    vRounds: 1,
    sdFace1: 2,
    sdFace2: 2,
    hzDiffTolSec: 40,
    doubleAngleTolSec: 60,
    obsDiffTolSec: 40,
    vaConstTolSec: 60,
    inSetDistTolMm: 20,
    betweenSetDistTolMm: 20,
  },
  {
    id: 'preset_app_1',
    name: '応用測量（1対回）',
    isPreset: true,
    grade: '応用測量',
    hRounds: 1,
    vRounds: 1,
    sdFace1: 2,
    sdFace2: 2,
    hzDiffTolSec: 40,
    doubleAngleTolSec: 60,
    obsDiffTolSec: 40,
    vaConstTolSec: 60,
    inSetDistTolMm: 20,
    betweenSetDistTolMm: 20,
  },
];

export const DEFAULT_FIELDBOOK_PATTERN_ID = 'preset_4';

export const CUSTOM_PATTERNS_STORAGE_KEY = 's5_fieldbook_custom_patterns_v1';
export const SINGLE_CONDITIONS_STORAGE_KEY = 's5_fieldbook_single_conditions_v1';
export const ROUND_OPTION_STORAGE_KEY = 's5_fieldbook_round_option_v1';
export const STATION_META_STORAGE_KEY = 's5_fieldbook_station_meta_v1';
export const STATION_OPTIONS_STORAGE_KEY = 's5_fieldbook_station_options_v1';

export function getHorizontalCirclePositionsLabel(hRounds: HorizontalRoundsCount): string {
  if (hRounds === 3) return '0°, 60°, 120°';
  if (hRounds === 2) return '0°, 90°';
  return '0°';
}

export function getRequiredRoundInteger(pattern: FieldbookRoundPattern): number {
  return Math.max(1, Math.ceil(pattern.hRounds));
}

export function getAllowedSdFace2Options(sdFace1: SdShotsFace1): SdShotsFace2[] {
  if (sdFace1 === 0) return [0];
  if (sdFace1 === 1) return [0, 1];
  return [0, 1, 2];
}

export function loadCustomFieldbookPatterns(): FieldbookRoundPattern[] {
  try {
    const raw = localStorage.getItem(CUSTOM_PATTERNS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string')
      .map((p) => ({
        ...p,
        isPreset: false,
      }));
  } catch {
    return [];
  }
}

export function saveCustomFieldbookPatterns(patterns: FieldbookRoundPattern[]): void {
  try {
    localStorage.setItem(
      CUSTOM_PATTERNS_STORAGE_KEY,
      JSON.stringify(patterns.filter((p) => !p.isPreset))
    );
  } catch {
    // ignore storage errors
  }
}

export function loadSingleConditions(): FieldbookSingleConditions {
  const fallback: FieldbookSingleConditions = {
    bsReadings: 1,
    fsReadings: 1,
    toleranceMm: 5,
    resultDisplay: 'always',
  };
  try {
    const raw = localStorage.getItem(SINGLE_CONDITIONS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return {
      bsReadings: parsed.bsReadings === 2 ? 2 : 1,
      fsReadings: parsed.fsReadings === 2 ? 2 : 1,
      toleranceMm:
        typeof parsed.toleranceMm === 'number' && Number.isFinite(parsed.toleranceMm)
          ? Math.max(1, parsed.toleranceMm)
          : 5,
      resultDisplay:
        parsed.resultDisplay === 'none' || parsed.resultDisplay === 'over_tol'
          ? parsed.resultDisplay
          : 'always',
    };
  } catch {
    return fallback;
  }
}

export function saveSingleConditions(cond: FieldbookSingleConditions): void {
  try {
    localStorage.setItem(SINGLE_CONDITIONS_STORAGE_KEY, JSON.stringify(cond));
  } catch {
    // ignore
  }
}

export function loadRoundOptionMode(): RoundOptionMode {
  try {
    const raw = localStorage.getItem(ROUND_OPTION_STORAGE_KEY);
    if (raw === 'full_auto' || raw === 'auto_turn' || raw === 'manual') return raw;
  } catch {
    // ignore
  }
  return 'manual';
}

export function saveRoundOptionMode(mode: RoundOptionMode): void {
  try {
    localStorage.setItem(ROUND_OPTION_STORAGE_KEY, mode);
  } catch {
    // ignore
  }
}

export function loadStationOptions(): FieldbookStationOptions {
  const fallback: FieldbookStationOptions = {
    measureBsDist: false,
    setAngle: true,
    angleMode: 'zero',
    angleRangeDeg: 10,
  };
  try {
    const raw = localStorage.getItem(STATION_OPTIONS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return {
      measureBsDist: Boolean(parsed.measureBsDist),
      setAngle: parsed.setAngle !== false,
      angleMode: parsed.angleMode === 'range' ? 'range' : 'zero',
      angleRangeDeg:
        typeof parsed.angleRangeDeg === 'number' && Number.isFinite(parsed.angleRangeDeg)
          ? Math.max(1, Math.min(359, parsed.angleRangeDeg))
          : 10,
    };
  } catch {
    return fallback;
  }
}

export function saveStationOptions(opts: FieldbookStationOptions): void {
  try {
    localStorage.setItem(STATION_OPTIONS_STORAGE_KEY, JSON.stringify(opts));
  } catch {
    // ignore
  }
}

export function loadStationMeta(tempC?: number, pressureHpa?: number): FieldbookStationMeta {
  const fallback: FieldbookStationMeta = {
    weather: '',
    windStrength: '',
    windDir: '',
    tempC: tempC !== undefined && Number.isFinite(tempC) ? tempC.toFixed(1) : '15.0',
    pressureHpa:
      pressureHpa !== undefined && Number.isFinite(pressureHpa) ? pressureHpa.toFixed(1) : '1013.2',
    ppm: '0.0',
    instrumentName: '',
    instrumentNo: '',
    instrumentConstM: '0.000',
    observer: '',
    eccentricity: 'B+P+C',
  };
  try {
    const raw = localStorage.getItem(STATION_META_STORAGE_KEY);
    if (!raw) return fallback;
    return {...fallback, ...JSON.parse(raw)};
  } catch {
    return fallback;
  }
}

export function saveStationMeta(meta: FieldbookStationMeta): void {
  try {
    localStorage.setItem(STATION_META_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // ignore
  }
}

export interface TargetAccuracySummary {
  targetName: string;
  entries: RoundObservationEntry[];
  meanHaRad: number;
  meanVaRad: number;
  meanSd: number;
  /** 高度角（正方向）= 90° - meanVaRad */
  elevationAngleRad: number;
  /** 倍角差 (″): max |F1 - (F2 - 180°)| */
  doubleAngleDiffSec: number | null;
  /** 観測差 (″): max spread across rounds of mean HA */
  obsDiffSec: number | null;
  /** 高度定数差 (″): max spread across rounds of mean VA */
  vaConstDiffSec: number | null;
  /** セット間較差 (mm): max spread across rounds of mean SD */
  betweenSetDistMm: number | null;
  /** 各対回の詳細 */
  roundRows: Array<{
    roundNumber: number;
    ht: number;
    htUnset?: boolean;
    doubleAngleSec: number;
    vaSumRad: number;
    dHdMm: number;
    obsDiffFromMeanSec: number;
    meanHaRad: number;
    meanVaRad: number;
    meanSd: number;
  }>;
}

export function computeTargetAccuracySummaries(
  entries: RoundObservationEntry[]
): TargetAccuracySummary[] {
  const map = new Map<string, RoundObservationEntry[]>();
  for (const e of entries) {
    const key = e.targetName || 'T-1';
    const arr = map.get(key);
    if (arr) arr.push(e);
    else map.set(key, [e]);
  }
  const results: TargetAccuracySummary[] = [];
  for (const [targetName, list] of map.entries()) {
    const sorted = [...list].sort((a, b) => a.roundNumber - b.roundNumber);
    const refHa = sorted[0].meanHaRad;
    let sumHaDiff = 0;
    let sumVa = 0;
    let sumSd = 0;
    for (const e of sorted) {
      sumHaDiff += signedAngleDiffRad(e.meanHaRad, refHa);
      sumVa += normalizeRad(e.meanVaRad);
      sumSd += e.meanSd;
    }
    const meanHaRad = normalizeRad(refHa + sumHaDiff / sorted.length);
    const meanVaRad = normalizeRad(sumVa / sorted.length);
    const meanSd = sumSd / sorted.length;
    const elevationAngleRad = Math.PI / 2 - meanVaRad;

    const doubleAngleVals = sorted.map((e) => e.dHzSec);
    const doubleAngleDiffSec =
      doubleAngleVals.length > 0 ? Math.round(Math.max(...doubleAngleVals) * 10) / 10 : null;

    let obsDiffSec: number | null = null;
    let vaConstDiffSec: number | null = null;
    let betweenSetDistMm: number | null = null;

    if (sorted.length >= 2) {
      const haDiffsSec = sorted.map((e) => radToArcSec(signedAngleDiffRad(e.meanHaRad, refHa)));
      obsDiffSec = Math.round((Math.max(...haDiffsSec) - Math.min(...haDiffsSec)) * 10) / 10;

      const vaSumsSec = sorted.map((e) => {
        const f1v = normalizeRad(e.f1VaRad);
        const f2v = normalizeRad(e.f2VaRad);
        return radToArcSec(signedAngleDiffRad(f1v + f2v, Math.PI * 2));
      });
      vaConstDiffSec = Math.round((Math.max(...vaSumsSec) - Math.min(...vaSumsSec)) * 10) / 10;

      const sds = sorted.map((e) => e.meanSd);
      betweenSetDistMm = Math.round((Math.max(...sds) - Math.min(...sds)) * 1000 * 10) / 10;
    }

    const roundRows = sorted.map((e) => ({
      roundNumber: e.roundNumber,
      ht: e.ht,
      htUnset: e.htUnset,
      doubleAngleSec: e.dHzSec,
      vaSumRad: normalizeRad(e.f1VaRad) + normalizeRad(e.f2VaRad),
      dHdMm: e.dHdMm,
      obsDiffFromMeanSec:
        Math.round(radToArcSec(signedAngleDiffRad(e.meanHaRad, meanHaRad)) * 10) / 10,
      meanHaRad: e.meanHaRad,
      meanVaRad: e.meanVaRad,
      meanSd: e.meanSd,
    }));

    results.push({
      targetName,
      entries: sorted,
      meanHaRad,
      meanVaRad,
      meanSd,
      elevationAngleRad,
      doubleAngleDiffSec,
      obsDiffSec,
      vaConstDiffSec,
      betweenSetDistMm,
      roundRows,
    });
  }
  return results;
}

export function formatAngleSumDMS(rad: number): string {
  const totalSec = Math.round((rad * 180 * 3600) / Math.PI);
  const abs = Math.abs(totalSec);
  const deg = Math.floor(abs / 3600);
  const min = Math.floor((abs % 3600) / 60);
  const sec = abs % 60;
  const sign = totalSec < 0 ? '-' : '';
  return `${sign}${deg}°${String(min).padStart(2, '0')}′${String(sec).padStart(2, '0')}″`;
}
