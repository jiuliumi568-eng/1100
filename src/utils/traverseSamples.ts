import type {TraverseDraftLeg, TraverseManualPoint, TraverseMethod} from '../types/survey';

export type TraverseSampleKey =
  | 'closed_t4'
  | 'closed_n1'
  | 'connecting'
  | 'two_point'
  | 'three_point'
  | 'open'
  | 'radial';

export interface TraverseSamplePreset {
  key: TraverseSampleKey;
  method: TraverseMethod;
  label: string;
  description: string;
  lastStationBacksight: boolean;
  start: TraverseManualPoint;
  startAz?: {deg: number; min: number; sec: number};
  bs?: TraverseManualPoint;
  end?: TraverseManualPoint;
  closingBs?: TraverseManualPoint;
  closingAngle?: {deg: number; min: number; sec: number};
  legs: Array<{
    toName: string;
    haDeg: number | null;
    haMin: number | null;
    haSec: number | null;
    hd: number;
    vd: number | null;
  }>;
  scaleFactor?: string;
}

/**
 * PDF 取扱説明書の各方式「確認用データ」（教材例）と同一値
 */
export const TRAVERSE_SAMPLES: TraverseSamplePreset[] = [
  {
    key: 'closed_t4',
    method: 'closed',
    label: '閉合（T4バックの基本例）',
    description: '路線長 400.004m / 測角誤差 -15.000秒 / 平面閉合差 0.008458m',
    lastStationBacksight: true,
    start: {name: 'T1', x: 1000, y: 1000, z: 10},
    startAz: {deg: 90, min: 0, sec: 0},
    legs: [
      {toName: 'T2', haDeg: 269, haMin: 59, haSec: 45, hd: 100, vd: 0.1},
      {toName: 'T3', haDeg: 270, haMin: 0, haSec: 0, hd: 100, vd: 0.2},
      {toName: 'T4', haDeg: 270, haMin: 0, haSec: 0, hd: 100, vd: -0.1},
      {toName: 'T1', haDeg: 270, haMin: 0, haSec: 0, hd: 100.004, vd: -0.192},
    ],
    scaleFactor: '1.00000000',
  },
  {
    key: 'closed_n1',
    method: 'closed',
    label: '閉合（外部N1の追加例）',
    description: '閉合角 269°59′45″ / 測角誤差 -15.000秒 / 平面閉合差 0.008458m',
    lastStationBacksight: false,
    start: {name: 'T1', x: 1000, y: 1000, z: 10},
    bs: {name: 'N1', x: 1000, y: 800, z: null},
    closingAngle: {deg: 269, min: 59, sec: 45},
    legs: [
      {toName: 'T2', haDeg: 90, haMin: 0, haSec: 0, hd: 100, vd: 0.1},
      {toName: 'T3', haDeg: 270, haMin: 0, haSec: 0, hd: 100, vd: 0.2},
      {toName: 'T4', haDeg: 270, haMin: 0, haSec: 0, hd: 100, vd: -0.1},
      {toName: 'T1', haDeg: 270, haMin: 0, haSec: 0, hd: 100.004, vd: -0.192},
    ],
    scaleFactor: '1.00000000',
  },
  {
    key: 'open',
    method: 'open',
    label: '開放（教材例）',
    description: '路線長 300.000m / T1・N1→T2→T3→T4',
    lastStationBacksight: false,
    start: {name: 'T1', x: 1000, y: 1000, z: 10},
    bs: {name: 'N1', x: 900, y: 1000, z: null},
    legs: [
      {toName: 'T2', haDeg: 180, haMin: 0, haSec: 0, hd: 100, vd: 0.1},
      {toName: 'T3', haDeg: 270, haMin: 0, haSec: 0, hd: 100, vd: 0.2},
      {toName: 'T4', haDeg: 90, haMin: 0, haSec: 0, hd: 100, vd: -0.1},
    ],
    scaleFactor: '1.00000000',
  },
  {
    key: 'connecting',
    method: 'connecting',
    label: '結合（教材例）',
    description: '終端角 89°59′50″ / 測角誤差 -10.000秒 / 平面閉合差 0.006172m',
    lastStationBacksight: false,
    start: {name: 'B2', x: 1000, y: 1000, z: 10},
    bs: {name: 'B1', x: 900, y: 1000, z: null},
    end: {name: 'B3', x: 1000, y: 1200, z: 10.2},
    closingBs: {name: 'B4', x: 1100, y: 1200, z: null},
    closingAngle: {deg: 89, min: 59, sec: 50},
    legs: [
      {toName: 'T1', haDeg: 180, haMin: 0, haSec: 0, hd: 100, vd: 0.1},
      {toName: 'T2', haDeg: 270, haMin: 0, haSec: 0, hd: 100, vd: 0.2},
      {toName: 'T3', haDeg: 270, haMin: 0, haSec: 0, hd: 100, vd: -0.1},
      {toName: 'B3', haDeg: 90, haMin: 0, haSec: 0, hd: 100.004, vd: 0.008},
    ],
    scaleFactor: '1.00000000',
  },
  {
    key: 'two_point',
    method: 'two_point',
    label: '2点結合（教材例）',
    description: '初辺角対象外 / 回転量 0°00′00″ / 平面閉合差 0.004000m',
    lastStationBacksight: false,
    start: {name: 'B1', x: 1000, y: 1000, z: 10},
    end: {name: 'B2', x: 1000, y: 1200, z: 10.2},
    legs: [
      {toName: 'T1', haDeg: null, haMin: null, haSec: null, hd: 100, vd: 0.1},
      {toName: 'T2', haDeg: 270, haMin: 0, haSec: 0, hd: 100, vd: 0.2},
      {toName: 'T3', haDeg: 270, haMin: 0, haSec: 0, hd: 100, vd: -0.1},
      {toName: 'B2', haDeg: 90, haMin: 0, haSec: 0, hd: 100.004, vd: 0.008},
    ],
    scaleFactor: '1.00000000',
  },
  {
    key: 'three_point',
    method: 'three_point',
    label: '3点結合（教材例）',
    description: '終端角なし / 平面閉合差 0.004000m / 高低閉合差 +0.008m',
    lastStationBacksight: false,
    start: {name: 'B2', x: 1000, y: 1000, z: 10},
    bs: {name: 'B1', x: 900, y: 1000, z: null},
    end: {name: 'B3', x: 1000, y: 1200, z: 10.2},
    legs: [
      {toName: 'T1', haDeg: 180, haMin: 0, haSec: 0, hd: 100, vd: 0.1},
      {toName: 'T2', haDeg: 270, haMin: 0, haSec: 0, hd: 100, vd: 0.2},
      {toName: 'T3', haDeg: 270, haMin: 0, haSec: 0, hd: 100, vd: -0.1},
      {toName: 'B3', haDeg: 90, haMin: 0, haSec: 0, hd: 100.004, vd: 0.008},
    ],
    scaleFactor: '1.00000000',
  },
  {
    key: 'radial',
    method: 'radial',
    label: '放射座標（教材例）',
    description: '路線長 341.421m / 毎行 器械点T1・後視N1',
    lastStationBacksight: false,
    start: {name: 'T1', x: 1000, y: 1000, z: 10},
    bs: {name: 'N1', x: 900, y: 1000, z: null},
    legs: [
      {toName: 'T2', haDeg: 180, haMin: 0, haSec: 0, hd: 100, vd: 0.1},
      {toName: 'T3', haDeg: 225, haMin: 0, haSec: 0, hd: 141.421356, vd: 0.2},
      {toName: 'T4', haDeg: 270, haMin: 0, haSec: 0, hd: 100, vd: -0.1},
    ],
    scaleFactor: '1.00000000',
  },
];

export function getSampleForMethod(
  method: TraverseMethod,
  lastStationBacksight = true
): TraverseSamplePreset {
  if (method === 'closed') {
    return TRAVERSE_SAMPLES.find(
      (s) => s.method === 'closed' && s.lastStationBacksight === lastStationBacksight
    )!;
  }
  return TRAVERSE_SAMPLES.find((s) => s.method === method)!;
}

export function buildSampleDraftLegs(preset: TraverseSamplePreset): TraverseDraftLeg[] {
  const stamp = Date.now();
  return preset.legs.map((l, idx) => ({
    id: `sample_${preset.key}_${stamp}_${idx}`,
    toName: l.toName,
    haDeg: l.haDeg,
    haMin: l.haMin,
    haSec: l.haSec,
    hd: l.hd,
    vd: l.vd,
    adoptedSourceLabel: '確認用データ',
  }));
}
