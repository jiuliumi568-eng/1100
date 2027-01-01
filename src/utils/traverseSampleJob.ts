import type {
  RoundObservationEntry,
  RoundObservationRecord,
  StationSetup,
  SurveyJob,
  SurveyPoint,
} from '../types/survey';
import {degToRad, normalizeRad} from './surveyMath';

export const TRAVERSE_SAMPLE_JOB_ID = 'job_traverse_sample_v1';

const EARTH_R = 6371000;
const K_CR = 0.13;

function makeRoundEntry(params: {
  targetName: string;
  haDeg: number;
  hd: number;
  vd: number;
  roundNumber: number;
  targetZ?: number;
  ht?: number;
  dHzSec?: number;
  dHdMm?: number;
}): RoundObservationEntry {
  const {
    targetName,
    haDeg,
    hd,
    vd,
    roundNumber,
    targetZ,
    ht = 1.5,
    dHzSec = 1.2,
    dHdMm = 0.5,
  } = params;

  const crCorr = ((1 - K_CR) * hd * hd) / (2 * EARTH_R);
  const dzForVa = vd - crCorr;
  const sd = Math.hypot(hd, dzForVa);
  const vaRad = Math.atan2(hd, dzForVa);
  const haRad = normalizeRad(degToRad(haDeg));

  const halfDiffRad = degToRad(dHzSec / 2 / 3600);
  const f1HaRad = normalizeRad(haRad - halfDiffRad);
  const f2HaRad = normalizeRad(haRad + halfDiffRad + Math.PI);
  const f1VaRad = vaRad;
  const f2VaRad = normalizeRad(Math.PI * 2 - vaRad);
  const halfSd = dHdMm / 2000;

  return {
    targetName,
    targetZ,
    roundNumber,
    f1HaRad,
    f1VaRad,
    f1Sd: Number((sd - halfSd).toFixed(5)),
    f2HaRad,
    f2VaRad,
    f2Sd: Number((sd + halfSd).toFixed(5)),
    meanHaRad: haRad,
    meanVaRad: vaRad,
    meanSd: Number(sd.toFixed(5)),
    dHzSec,
    dHdMm,
    ht,
    prismConstMm: 0,
    ppm: 0,
  };
}

function makeStationSetup(params: {
  sessionId: string;
  stationName: string;
  x: number;
  y: number;
  z: number;
  backsightName: string;
  bsAzDeg: number;
  setupAt: string;
}): StationSetup {
  return {
    isOriented: true,
    method: 'known_backsight',
    sessionId: params.sessionId,
    stationName: params.stationName,
    stationX: params.x,
    stationY: params.y,
    stationZ: params.z,
    hi: 1.5,
    backsightName: params.backsightName,
    backsightAzimuthRad: normalizeRad(degToRad(params.bsAzDeg)),
    backsightZeroOffsetRad: normalizeRad(degToRad(params.bsAzDeg)),
    setupAt: params.setupAt,
    setupConfirmed: true,
  };
}

/**
 * Create a ready-to-calculate Traverse sample job containing:
 * - Date 2026-12-28: Connecting / 2-point / 3-point traverse (B1, B2, K1, K2, K3, B3, B4)
 * - Date 2026-12-27: Closed traverse (T1→T2→T3→T4→T1, backsight T4)
 * - Date 2026-12-26: Open / Radial traverse (T1, backsight N1 → T2, T3, T4)
 *
 * Registered known points: T1, N1, B1, B2, B3, B4.
 * Intermediate points (T2, T3, T4, K1, K2, K3) are intentionally unregistered so users
 * can compute and register them via Traverse calculation.
 */
export function createTraverseSampleJob(id = TRAVERSE_SAMPLE_JOB_ID): SurveyJob {
  const createdAt = '2026-12-28 09:00';

  const points: SurveyPoint[] = [
    // Closed / Open / Radial known points
    {
      id: `${id}_pt_T1`,
      name: 'T1',
      x: 1000.0,
      y: 1000.0,
      z: 10.0,
      code: 'BM',
      type: 'control',
      note: '閉合・開放・放射 始点',
      createdAt: '2026-12-26 08:30',
    },
    {
      id: `${id}_pt_N1`,
      name: 'N1',
      x: 1000.0,
      y: 800.0,
      z: 10.0,
      code: 'BS',
      type: 'backsight',
      note: '外部後視点（開放・放射用）',
      createdAt: '2026-12-26 08:31',
    },
    // Connecting / 2-point / 3-point known points (shifted East by +500m to avoid overlap)
    {
      id: `${id}_pt_B1`,
      name: 'B1',
      x: 900.0,
      y: 1500.0,
      z: 10.0,
      code: 'CP',
      type: 'control',
      note: '結合・3点結合 後視点',
      createdAt: '2026-12-28 08:30',
    },
    {
      id: `${id}_pt_B2`,
      name: 'B2',
      x: 1000.0,
      y: 1500.0,
      z: 10.0,
      code: 'CP',
      type: 'control',
      note: '結合・2点結合・3点結合 始点',
      createdAt: '2026-12-28 08:31',
    },
    {
      id: `${id}_pt_B3`,
      name: 'B3',
      x: 1000.0,
      y: 1700.0,
      z: 10.2,
      code: 'CP',
      type: 'control',
      note: '結合・2点結合・3点結合 終点',
      createdAt: '2026-12-28 08:32',
    },
    {
      id: `${id}_pt_B4`,
      name: 'B4',
      x: 1100.0,
      y: 1700.0,
      z: 10.2,
      code: 'CP',
      type: 'control',
      note: '結合 前視点',
      createdAt: '2026-12-28 08:33',
    },
  ];

  // Station setups for each observation date
  const stConnB2 = makeStationSetup({
    sessionId: `${id}_ses_conn_B2`,
    stationName: 'B2',
    x: 1000,
    y: 1500,
    z: 10.0,
    backsightName: 'B1',
    bsAzDeg: 180,
    setupAt: '2026-12-28 09:00',
  });
  const stConnK1 = makeStationSetup({
    sessionId: `${id}_ses_conn_K1`,
    stationName: 'K1',
    x: 1100,
    y: 1500,
    z: 10.1,
    backsightName: 'B2',
    bsAzDeg: 180,
    setupAt: '2026-12-28 09:20',
  });
  const stConnK2 = makeStationSetup({
    sessionId: `${id}_ses_conn_K2`,
    stationName: 'K2',
    x: 1100,
    y: 1600,
    z: 10.3,
    backsightName: 'K1',
    bsAzDeg: 270,
    setupAt: '2026-12-28 09:40',
  });
  const stConnK3 = makeStationSetup({
    sessionId: `${id}_ses_conn_K3`,
    stationName: 'K3',
    x: 1000,
    y: 1600,
    z: 10.2,
    backsightName: 'K2',
    bsAzDeg: 0,
    setupAt: '2026-12-28 10:00',
  });
  const stConnB3 = makeStationSetup({
    sessionId: `${id}_ses_conn_B3`,
    stationName: 'B3',
    x: 1000,
    y: 1700,
    z: 10.2,
    backsightName: 'K3',
    bsAzDeg: 270,
    setupAt: '2026-12-28 10:20',
  });

  const stClosedT1 = makeStationSetup({
    sessionId: `${id}_ses_closed_T1`,
    stationName: 'T1',
    x: 1000,
    y: 1000,
    z: 10.0,
    backsightName: 'T4',
    bsAzDeg: 90,
    setupAt: '2026-12-27 09:00',
  });
  const stClosedT2 = makeStationSetup({
    sessionId: `${id}_ses_closed_T2`,
    stationName: 'T2',
    x: 1100,
    y: 1000,
    z: 10.1,
    backsightName: 'T1',
    bsAzDeg: 180,
    setupAt: '2026-12-27 09:20',
  });
  const stClosedT3 = makeStationSetup({
    sessionId: `${id}_ses_closed_T3`,
    stationName: 'T3',
    x: 1100,
    y: 1100,
    z: 10.3,
    backsightName: 'T2',
    bsAzDeg: 270,
    setupAt: '2026-12-27 09:40',
  });
  const stClosedT4 = makeStationSetup({
    sessionId: `${id}_ses_closed_T4`,
    stationName: 'T4',
    x: 1000,
    y: 1100,
    z: 10.2,
    backsightName: 'T3',
    bsAzDeg: 0,
    setupAt: '2026-12-27 10:00',
  });

  const stRadialT1 = makeStationSetup({
    sessionId: `${id}_ses_radial_T1`,
    stationName: 'T1',
    x: 1000,
    y: 1000,
    z: 10.0,
    backsightName: 'N1',
    bsAzDeg: 270,
    setupAt: '2026-12-26 14:00',
  });

  const rounds: RoundObservationRecord[] = [
    // --- Date 2026-12-28: 結合 / 2点結合 / 3点結合 (B1→B2→K1→K2→K3→B3→B4) ---
    {
      id: `${id}_rd_conn_B2`,
      grade: '3級基準点',
      stationName: 'B2',
      stationSessionId: stConnB2.sessionId,
      backsightName: 'B1',
      roundCount: 1,
      createdAt: '2026-12-28 09:05',
      entries: [
        makeRoundEntry({targetName: 'B1', haDeg: 0, hd: 100, vd: 0, roundNumber: 1, targetZ: 10.0}),
        makeRoundEntry({targetName: 'K1', haDeg: 180, hd: 100, vd: 0.1, roundNumber: 1, targetZ: 10.1}),
      ],
    },
    {
      id: `${id}_rd_conn_K1`,
      grade: '3級基準点',
      stationName: 'K1',
      stationSessionId: stConnK1.sessionId,
      backsightName: 'B2',
      roundCount: 1,
      createdAt: '2026-12-28 09:25',
      entries: [
        makeRoundEntry({targetName: 'B2', haDeg: 0, hd: 100, vd: -0.1, roundNumber: 1, targetZ: 10.0}),
        makeRoundEntry({targetName: 'K2', haDeg: 270, hd: 100, vd: 0.2, roundNumber: 1, targetZ: 10.3}),
      ],
    },
    {
      id: `${id}_rd_conn_K2`,
      grade: '3級基準点',
      stationName: 'K2',
      stationSessionId: stConnK2.sessionId,
      backsightName: 'K1',
      roundCount: 1,
      createdAt: '2026-12-28 09:45',
      entries: [
        makeRoundEntry({targetName: 'K1', haDeg: 0, hd: 100, vd: -0.2, roundNumber: 1, targetZ: 10.1}),
        makeRoundEntry({targetName: 'K3', haDeg: 270, hd: 100, vd: -0.1, roundNumber: 1, targetZ: 10.2}),
      ],
    },
    {
      id: `${id}_rd_conn_K3`,
      grade: '3級基準点',
      stationName: 'K3',
      stationSessionId: stConnK3.sessionId,
      backsightName: 'K2',
      roundCount: 1,
      createdAt: '2026-12-28 10:05',
      entries: [
        makeRoundEntry({targetName: 'K2', haDeg: 0, hd: 100, vd: 0.1, roundNumber: 1, targetZ: 10.3}),
        makeRoundEntry({targetName: 'B3', haDeg: 90, hd: 100.004, vd: 0.008, roundNumber: 1, targetZ: 10.208}),
      ],
    },
    {
      id: `${id}_rd_conn_B3`,
      grade: '3級基準点',
      stationName: 'B3',
      stationSessionId: stConnB3.sessionId,
      backsightName: 'K3',
      roundCount: 1,
      createdAt: '2026-12-28 10:25',
      entries: [
        makeRoundEntry({targetName: 'K3', haDeg: 0, hd: 100.004, vd: -0.008, roundNumber: 1, targetZ: 10.2}),
        makeRoundEntry({
          targetName: 'B4',
          haDeg: 89 + 59 / 60 + 50 / 3600,
          hd: 100,
          vd: 0,
          roundNumber: 1,
          targetZ: 10.2,
        }),
      ],
    },

    // --- Date 2026-12-27: 閉合 (T1(後視T4)→T2→T3→T4→T1) ---
    {
      id: `${id}_rd_closed_T1`,
      grade: '3級基準点',
      stationName: 'T1',
      stationSessionId: stClosedT1.sessionId,
      backsightName: 'T4',
      roundCount: 1,
      createdAt: '2026-12-27 09:05',
      entries: [
        makeRoundEntry({targetName: 'T4', haDeg: 0, hd: 100.004, vd: 0.2, roundNumber: 1, targetZ: 10.2}),
        makeRoundEntry({
          targetName: 'T2',
          haDeg: 269 + 59 / 60 + 45 / 3600,
          hd: 100,
          vd: 0.1,
          roundNumber: 1,
          targetZ: 10.1,
        }),
      ],
    },
    {
      id: `${id}_rd_closed_T2`,
      grade: '3級基準点',
      stationName: 'T2',
      stationSessionId: stClosedT2.sessionId,
      backsightName: 'T1',
      roundCount: 1,
      createdAt: '2026-12-27 09:25',
      entries: [
        makeRoundEntry({targetName: 'T1', haDeg: 0, hd: 100, vd: -0.1, roundNumber: 1, targetZ: 10.0}),
        makeRoundEntry({targetName: 'T3', haDeg: 270, hd: 100, vd: 0.2, roundNumber: 1, targetZ: 10.3}),
      ],
    },
    {
      id: `${id}_rd_closed_T3`,
      grade: '3級基準点',
      stationName: 'T3',
      stationSessionId: stClosedT3.sessionId,
      backsightName: 'T2',
      roundCount: 1,
      createdAt: '2026-12-27 09:45',
      entries: [
        makeRoundEntry({targetName: 'T2', haDeg: 0, hd: 100, vd: -0.2, roundNumber: 1, targetZ: 10.1}),
        makeRoundEntry({targetName: 'T4', haDeg: 270, hd: 100, vd: -0.1, roundNumber: 1, targetZ: 10.2}),
      ],
    },
    {
      id: `${id}_rd_closed_T4`,
      grade: '3級基準点',
      stationName: 'T4',
      stationSessionId: stClosedT4.sessionId,
      backsightName: 'T3',
      roundCount: 1,
      createdAt: '2026-12-27 10:05',
      entries: [
        makeRoundEntry({targetName: 'T3', haDeg: 0, hd: 100, vd: 0.1, roundNumber: 1, targetZ: 10.3}),
        makeRoundEntry({targetName: 'T1', haDeg: 270, hd: 100.004, vd: -0.192, roundNumber: 1, targetZ: 10.008}),
      ],
    },

    // --- Date 2026-12-26: 開放 / 放射座標 (T1, 後視N1 → T2, T3, T4) ---
    {
      id: `${id}_rd_radial_T1`,
      grade: '3級基準点',
      stationName: 'T1',
      stationSessionId: stRadialT1.sessionId,
      backsightName: 'N1',
      roundCount: 1,
      createdAt: '2026-12-26 14:10',
      entries: [
        makeRoundEntry({targetName: 'N1', haDeg: 0, hd: 200, vd: 0, roundNumber: 1, targetZ: 10.0}),
        makeRoundEntry({targetName: 'T2', haDeg: 90, hd: 100, vd: 0.1, roundNumber: 1, targetZ: 10.1}),
        makeRoundEntry({
          targetName: 'T3',
          haDeg: 135,
          hd: 141.4214,
          vd: 0.3,
          roundNumber: 1,
          targetZ: 10.3,
        }),
        makeRoundEntry({targetName: 'T4', haDeg: 180, hd: 100, vd: 0.2, roundNumber: 1, targetZ: 10.2}),
      ],
    },
  ];

  return {
    id,
    name: 'トラバース計算サンプル (閉合・結合・放射)',
    zone: 9,
    scaleFactor: 1.0,
    obsDate: '2026-12-28',
    createdAt,
    points,
    lines: [],
    observations: [],
    inspections: [],
    photos: [],
    mapOverlay: null,
    traverseHistory: [],
    tieHistory: [],
    memos: [],
    structures: [],
    rounds,
    crossSections: [],
    alignmentRoute: null,
    hiddenPointIds: [],
    station: {
      ...stConnB2,
      isOriented: false,
      setupConfirmed: false,
      sessionId: undefined,
    },
    stationHistory: [
      stRadialT1,
      stClosedT1,
      stClosedT2,
      stClosedT3,
      stClosedT4,
      stConnB2,
      stConnK1,
      stConnK2,
      stConnK3,
      stConnB3,
    ],
  };
}
