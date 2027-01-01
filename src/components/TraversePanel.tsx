import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  AlertTriangle,
  BookOpen,
  Calculator,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  FlaskConical,
  HelpCircle,
  ListChecks,
  MapPin,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BackgroundMapType,
  GeoidModelType,
  RawObservation,
  RoundObservationRecord,
  StationSetup,
  SurveyPoint,
  TraverseCalculatedPoint,
  TraverseDistanceCorrection,
  TraverseDraftLeg,
  TraverseDraftState,
  TraverseGsiMeta,
  TraverseManualPoint,
  TraverseMethod,
  TraverseRecord,
} from '../types/survey';
import {normalizeRad} from '../utils/surveyMath';
import {
  bearingDeg,
  calculateTraverse,
  computeDistanceCorrectionFactor,
  dmsToRad,
  formatDmsText,
  isValidDms,
  radToDmsParts,
  type ClosedMethod,
  type Leg,
  type TraverseInput,
} from '../utils/traverseCalc';
import {
  buildSampleDraftLegs,
  getSampleForMethod,
} from '../utils/traverseSamples';
import {triggerFileDownload} from '../utils/simaExchange';
import {
  IconTravClosed,
  IconTravConnecting,
  IconTravOpen,
  IconTravRadial,
  IconTravThreePoint,
  IconTravTwoPoint,
} from './SokurimoIcons';
import {DmsInput} from './traverse/DmsInput';
import {NullableNumericInput} from './traverse/NullableNumericInput';
import {ObsPickerModal, type ObsEdgeCandidate} from './traverse/ObsPickerModal';
import {DistanceCorrectionCard} from './traverse/DistanceCorrectionCard';
import {TraverseResultView} from './traverse/TraverseResultView';
import {TraverseHistoryList} from './traverse/TraverseHistoryList';
import {TraversePointDialog} from './traverse/TraversePointDialog';
import {TraverseDiagramModal} from './traverse/TraverseDiagramModal';
import {MethodSchematicDiagram} from './traverse/TraverseDiagrams';
import {
  TraverseMapPickerModal,
  type MapPickRole,
  type MapPickerSelection,
} from './traverse/TraverseMapPickerModal';
import {TraverseObsSelector} from './traverse/TraverseObsSelector';
import {TraverseObsPlanModal} from './traverse/TraverseObsPlanModal';
import {
  TraverseNetworkMapView,
  type NetworkMapEdge,
  type NetworkMapPoint,
} from './traverse/TraverseNetworkMapView';
import {
  autoBuildTraverseRoute,
  buildFieldbookDateSummaries,
  buildMapPointsWithEstimates,
  resolveObsDateKey,
  resolveRoundDateKey,
  type DatedObsEdge,
} from '../utils/traverseRouteBuilder';
import {extractDateKey, formatDateKeyLabel} from '../utils/obsDates';

export interface TraversePanelProps {
  points: SurveyPoint[];
  observations: RawObservation[];
  rounds?: RoundObservationRecord[];
  station?: StationSetup;
  stationHistory?: StationSetup[];
  history: TraverseRecord[];
  scaleFactor: number;
  defaultZone?: number;
  backgroundMap?: BackgroundMapType;
  onChangeBackgroundMap?: (nextMap: BackgroundMapType) => void;
  onRegisterCalculatedPoints: (
    pts: Array<Omit<SurveyPoint, 'id' | 'createdAt'>>,
    record: TraverseRecord
  ) => void;
  onRegisterPointsOnly?: (
    pts: Array<Omit<SurveyPoint, 'id' | 'createdAt'>>
  ) => void;
  onUpsertPoint?: (
    pt: TraverseManualPoint,
    mode: 'new' | 'overwrite'
  ) => SurveyPoint | void;
  onSaveHistoryRecord?: (record: TraverseRecord) => void;
  onDeleteHistoryRecords?: (ids: string[]) => void;
}

type PointDialogRole = 'start' | 'bs' | 'end' | 'closingBs';

const ZONE_STORAGE_KEY = 's5_traverse_last_zone';

const METHOD_META: Array<{
  id: TraverseMethod;
  label: string;
  subtitle: string;
  renderIcon: () => React.ReactNode;
  routeHint: string;
}> = [
  {
    id: 'closed',
    label: '閉合',
    subtitle: 'T1から一周してT1へ戻る',
    renderIcon: () => <IconTravClosed className="w-12 h-12" />,
    routeHint: 'T1→T2→T3→T4→T1',
  },
  {
    id: 'open',
    label: '開放',
    subtitle: '初期座標と方向から先へ進む',
    renderIcon: () => <IconTravOpen className="w-12 h-12" />,
    routeHint: 'N1後視 / T1→T2→T3→T4…',
  },
  {
    id: 'connecting',
    label: '結合',
    subtitle: '基準点B1・B2からB3・B4へ',
    renderIcon: () => <IconTravConnecting className="w-12 h-12" />,
    routeHint: 'B1→B2→T1→T2→T3→B3→B4',
  },
  {
    id: 'two_point',
    label: '2点結合',
    subtitle: '基準点B1・B2の両端で合わせる',
    renderIcon: () => <IconTravTwoPoint className="w-12 h-12" />,
    routeHint: 'B1→T1→T2→T3→B2（初辺角対象外）',
  },
  {
    id: 'three_point',
    label: '3点結合',
    subtitle: '基準点B1・B2から終点B3へ',
    renderIcon: () => <IconTravThreePoint className="w-12 h-12" />,
    routeHint: 'B1→B2→T1→T2→T3→B3',
  },
  {
    id: 'radial',
    label: '放射座標',
    subtitle: '器械点T1・後視N1を共通で展開',
    renderIcon: () => <IconTravRadial className="w-12 h-12" />,
    routeHint: 'T1→T2, T1→T3, T1→T4…',
  },
];

function circularMeanRad(angles: number[]): number {
  if (angles.length === 0) return 0;
  let sumSin = 0;
  let sumCos = 0;
  for (const a of angles) {
    sumSin += Math.sin(a);
    sumCos += Math.cos(a);
  }
  return normalizeRad(Math.atan2(sumSin, sumCos));
}

function getBacksightCircleHa(st?: StationSetup | null): number {
  if (!st) return 0;
  if (st.backsightObs && Number.isFinite(st.backsightObs.haRad)) {
    return normalizeRad(st.backsightObs.haRad);
  }
  if (Number.isFinite(st.backsightAzimuthRad) && Number.isFinite(st.backsightZeroOffsetRad)) {
    return normalizeRad(st.backsightAzimuthRad - st.backsightZeroOffsetRad);
  }
  return 0;
}

function isVerifyBacksightTargetName(name: string): boolean {
  return name.startsWith('#') || name.startsWith('＃');
}

function loadSavedZone(fallback?: number): number {
  try {
    const raw = localStorage.getItem(ZONE_STORAGE_KEY);
    if (raw) {
      const n = parseInt(raw, 10);
      if (Number.isInteger(n) && n >= 1 && n <= 19) return n;
    }
  } catch {
    // ignore storage errors
  }
  if (fallback && Number.isInteger(fallback) && fallback >= 1 && fallback <= 19) {
    return fallback;
  }
  return 2;
}

function makeEmptyLeg(toName = ''): TraverseDraftLeg {
  return {
    id: `leg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    toName,
    haDeg: null,
    haMin: null,
    haSec: null,
    hd: null,
    vd: null,
  };
}

function methodLabelOf(method: TraverseMethod): string {
  return METHOD_META.find((m) => m.id === method)?.label ?? method;
}

function nowStamp(): string {
  return new Date().toLocaleString('ja-JP');
}

function nowTimeShort(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export const TraversePanel: React.FC<TraversePanelProps> = ({
  points,
  observations,
  rounds = [],
  station,
  stationHistory = [],
  history,
  scaleFactor: defaultScale,
  defaultZone,
  backgroundMap,
  onChangeBackgroundMap,
  onRegisterCalculatedPoints,
  onRegisterPointsOnly,
  onUpsertPoint,
  onSaveHistoryRecord,
  onDeleteHistoryRecords,
}) => {
  // Navigation: null = Menu, 'input' = Input screen, 'result' = Result screen
  const [selectedMethod, setSelectedMethod] = useState<TraverseMethod | null>(null);
  const [viewMode, setViewMode] = useState<'menu' | 'input' | 'result'>('menu');
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);

  // Dialogs
  const [showDiagrams, setShowDiagrams] = useState(false);
  const [showRouteConfirm, setShowRouteConfirm] = useState(false);
  const [pointDialogRole, setPointDialogRole] = useState<PointDialogRole | null>(null);
  const [mapPickerOpen, setMapPickerOpen] = useState(false);
  const [mapPickerSingleRole, setMapPickerSingleRole] = useState<MapPickRole | null>(null);
  const [namePickerLegId, setNamePickerLegId] = useState<string | null>(null);
  const [obsPickerTarget, setObsPickerTarget] = useState<
    | {kind: 'leg'; legId: string; stationName: string; backsightName: string; toName: string}
    | {kind: 'closing'; stationName: string; backsightName: string; toName: string}
    | null
  >(null);

  // Selected fieldbook observation dates & specific observation edge IDs (strictly filters all observations for route & calculation)
  const [selectedObsDates, setSelectedObsDates] = useState<string[]>([]);
  const [selectedEdgeIds, setSelectedEdgeIds] = useState<string[]>([]);
  const [showObsSelectorModal, setShowObsSelectorModal] = useState(false);
  const [showObsPlanModal, setShowObsPlanModal] = useState(false);
  const [routeConfirmTab, setRouteConfirmTab] = useState<'map' | 'list'>('map');
  const [lastPointHintName, setLastPointHintName] = useState<string>('');
  const [routeAutoNote, setRouteAutoNote] = useState<{kind: 'ok' | 'warn'; text: string} | null>(
    null
  );

  // Closed mode option
  const [lastStationBacksight, setLastStationBacksight] = useState(true);

  // Points & initial direction
  const [startPointId, setStartPointId] = useState<string>('');
  const [startManual, setStartManual] = useState<TraverseManualPoint | null>(null);
  const [startAzDeg, setStartAzDeg] = useState<number | null>(90);
  const [startAzMin, setStartAzMin] = useState<number | null>(0);
  const [startAzSec, setStartAzSec] = useState<number | null>(0);

  const [bsPointId, setBsPointId] = useState<string>('');
  const [bsManual, setBsManual] = useState<TraverseManualPoint | null>(null);
  const [useBsTempAzimuth, setUseBsTempAzimuth] = useState(false);
  const [bsTempAzDeg, setBsTempAzDeg] = useState<number | null>(0);
  const [bsTempAzMin, setBsTempAzMin] = useState<number | null>(0);
  const [bsTempAzSec, setBsTempAzSec] = useState<number | null>(0);

  const [endPointId, setEndPointId] = useState<string>('');
  const [endManual, setEndManual] = useState<TraverseManualPoint | null>(null);

  const [closingBsPointId, setClosingBsPointId] = useState<string>('');
  const [closingBsManual, setClosingBsManual] = useState<TraverseManualPoint | null>(null);

  const mapPickerInitialSelection = useMemo<MapPickerSelection>(
    () => ({
      startPointId: startPointId === '__MANUAL__' ? '' : startPointId,
      bsPointId: bsPointId === '__MANUAL__' ? '' : bsPointId,
      lastPointName: lastPointHintName,
      endPointId: endPointId === '__MANUAL__' ? '' : endPointId,
      closingBsPointId: closingBsPointId === '__MANUAL__' ? '' : closingBsPointId,
    }),
    [startPointId, bsPointId, lastPointHintName, endPointId, closingBsPointId]
  );

  // Legs & terminal closing angle
  const [legs, setLegs] = useState<TraverseDraftLeg[]>([makeEmptyLeg('')]);
  const [closingDeg, setClosingDeg] = useState<number | null>(null);
  const [closingMin, setClosingMin] = useState<number | null>(null);
  const [closingSec, setClosingSec] = useState<number | null>(null);
  const [closingAdoptedObsId, setClosingAdoptedObsId] = useState<string | undefined>(undefined);
  const [closingAdoptedFrom, setClosingAdoptedFrom] = useState<
    {stationName: string; backsightName?: string; toName: string} | undefined
  >(undefined);
  const [manualStartAngle, setManualStartAngle] = useState(false);

  // Scale & distance correction
  const [scaleInput, setScaleInput] = useState<string>(defaultScale.toFixed(6));
  const [distCorrEnabled, setDistCorrEnabled] = useState(false);
  const [avgH, setAvgH] = useState<number | null>(null);
  const [avgInstH, setAvgInstH] = useState<number>(1.5);
  const [geoidN, setGeoidN] = useState<number | null>(null);
  const [mapScaleM, setMapScaleM] = useState<number | null>(null);
  const [zone, setZone] = useState<number>(() => loadSavedZone(defaultZone));
  const [geoidModel, setGeoidModel] = useState<GeoidModelType>('geoid2024');
  const [gsiMeta, setGsiMeta] = useState<TraverseGsiMeta | null>(null);
  const [gsiStale, setGsiStale] = useState(false);

  // Results & feedback
  const [computed, setComputed] = useState<TraverseRecord | null>(null);
  const [calcError, setCalcError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!activeDraftId && !computed) {
      setScaleInput(defaultScale.toFixed(6));
    }
  }, [defaultScale, activeDraftId, computed]);

  // Android back button handling
  useEffect(() => {
    if (
      !showDiagrams &&
      !showRouteConfirm &&
      !showObsSelectorModal &&
      !showObsPlanModal &&
      !pointDialogRole &&
      !namePickerLegId &&
      !obsPickerTarget
    ) {
      return;
    }
    const onBack = (e: Event) => {
      e.preventDefault();
      if (obsPickerTarget) setObsPickerTarget(null);
      else if (namePickerLegId) setNamePickerLegId(null);
      else if (pointDialogRole) setPointDialogRole(null);
      else if (showObsPlanModal) setShowObsPlanModal(false);
      else if (showObsSelectorModal) setShowObsSelectorModal(false);
      else if (showRouteConfirm) setShowRouteConfirm(false);
      else if (showDiagrams) setShowDiagrams(false);
    };
    window.addEventListener('s5-android-back', onBack);
    return () => window.removeEventListener('s5-android-back', onBack);
  }, [
    showDiagrams,
    showRouteConfirm,
    showObsSelectorModal,
    showObsPlanModal,
    pointDialogRole,
    namePickerLegId,
    obsPickerTarget,
  ]);

  const handleChangeZone = (nextZone: number) => {
    setZone(nextZone);
    try {
      localStorage.setItem(ZONE_STORAGE_KEY, String(nextZone));
    } catch {
      // ignore
    }
    if (gsiMeta) setGsiStale(true);
  };

  // Station setup lookup for observation recall
  const stationSetupLookup = useMemo(() => {
    const bySession = new Map<string, StationSetup>();
    const byName = new Map<string, StationSetup>();
    const all: StationSetup[] = [...stationHistory];
    if (station) all.push(station);
    for (const st of all) {
      if (st.sessionId) bySession.set(st.sessionId, st);
      if (st.stationName) byName.set(st.stationName, st);
    }
    return {bySession, byName};
  }, [station, stationHistory]);

  // Point date lookup for fallback date resolution on RawObservation
  const pointDateById = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of points) {
      const dk = extractDateKey(p.createdAt);
      if (dk) m.set(p.id, dk);
    }
    return m;
  }, [points]);

  // Extract all observed edges from 電子野帳 (rounds & non-cross-section observations) tagged by dateKey
  const datedObservedEdges = useMemo<DatedObsEdge[]>(() => {
    const result: DatedObsEdge[] = [];

    for (const rec of rounds) {
      if (!rec.entries || rec.entries.length === 0) continue;
      const dateKey = resolveRoundDateKey(rec, stationSetupLookup);
      const stSetup =
        (rec.stationSessionId ? stationSetupLookup.bySession.get(rec.stationSessionId) : undefined) ??
        stationSetupLookup.byName.get(rec.stationName) ??
        station;
      const bsName = rec.backsightName || stSetup?.backsightName;

      const byTarget = new Map<string, typeof rec.entries>();
      for (const e of rec.entries) {
        const key = e.targetName.trim();
        if (!key) continue;
        const arr = byTarget.get(key) ?? [];
        arr.push(e);
        byTarget.set(key, arr);
      }

      let bsCircleHa = getBacksightCircleHa(stSetup);
      if (bsName) {
        const bsEntries =
          byTarget.get(bsName) ??
          byTarget.get(`#${bsName}`) ??
          byTarget.get(`＃${bsName}`);
        if (bsEntries && bsEntries.length > 0) {
          bsCircleHa = circularMeanRad(bsEntries.map((e) => e.meanHaRad));
        }
      }

      const effHi = stSetup && !stSetup.hiUnset ? stSetup.hi : 0;

      for (const [targetName, entries] of byTarget.entries()) {
        if (targetName === rec.stationName) continue;
        const avgHa = circularMeanRad(entries.map((e) => e.meanHaRad));
        const avgHd =
          entries.reduce((sum, e) => {
            const ppm = e.ppm ?? 0;
            const prismMm = e.prismConstMm ?? 0;
            const sdCorr = e.meanSd * (1 + ppm * 1e-6) + prismMm / 1000;
            return sum + Math.abs(sdCorr * Math.sin(e.meanVaRad));
          }, 0) / entries.length;
        const avgVd =
          entries.reduce((sum, e) => {
            if (
              typeof e.targetZ === 'number' &&
              Number.isFinite(e.targetZ) &&
              stSetup &&
              Number.isFinite(stSetup.stationZ)
            ) {
              return sum + (e.targetZ - stSetup.stationZ);
            }
            const effHt = e.htUnset ? 0 : e.ht;
            const ppm = e.ppm ?? 0;
            const prismMm = e.prismConstMm ?? 0;
            const sdCorr = e.meanSd * (1 + ppm * 1e-6) + prismMm / 1000;
            const hdRaw = Math.abs(sdCorr * Math.sin(e.meanVaRad));
            const crCorr = ((1 - 0.13) * hdRaw * hdRaw) / (2 * 6371000);
            return sum + (sdCorr * Math.cos(e.meanVaRad) + crCorr + effHi - effHt);
          }, 0) / entries.length;

        const cleanTarget = isVerifyBacksightTargetName(targetName)
          ? targetName.slice(1)
          : targetName;

        result.push({
          id: `rd_${rec.id}_${targetName}`,
          dateKey,
          source: 'round',
          sourceLabel: `${entries.length}対回`,
          stationName: rec.stationName,
          backsightName: bsName,
          toName: cleanTarget,
          turnRad: normalizeRad(avgHa - bsCircleHa),
          hd: Number(Math.max(0, avgHd).toFixed(4)),
          vd: Number(avgVd.toFixed(4)),
          createdAt: `${formatDateKeyLabel(dateKey)} ${rec.createdAt}`.trim(),
          roundCount: entries.length,
        });
      }
    }

    const chronoObs = [...observations].reverse();
    const baseScale = defaultScale > 0 ? defaultScale : 1;
    for (const obs of chronoObs) {
      if (obs.source === 'cross_section') continue;
      if (obs.sd <= 0 && obs.hd <= 0) continue;
      const stName = obs.stationName || station?.stationName || '';
      if (!stName || !obs.targetName) continue;
      const dateKey = resolveObsDateKey(obs, stationSetupLookup, pointDateById);
      const stSetup =
        (obs.stationSessionId ? stationSetupLookup.bySession.get(obs.stationSessionId) : undefined) ??
        stationSetupLookup.byName.get(stName) ??
        station;
      const bsName = obs.backsightName || stSetup?.backsightName;
      const f1Ha =
        obs.face === 2 ? normalizeRad(obs.haRad - Math.PI) : normalizeRad(obs.haRad);
      const bsCircleHa = getBacksightCircleHa(stSetup);
      const cleanTarget = isVerifyBacksightTargetName(obs.targetName)
        ? obs.targetName.slice(1)
        : obs.targetName;
      if (cleanTarget === stName) continue;

      let groundHd: number;
      if (obs.sd > 0) {
        const ppm = obs.ppm ?? 0;
        const prismMm = obs.prismConstMm ?? 0;
        const sdCorr = obs.sd * (1 + ppm * 1e-6) + prismMm / 1000;
        groundHd = Math.abs(sdCorr * Math.sin(obs.vaRad));
      } else {
        groundHd = obs.hd / baseScale;
      }

      result.push({
        id: `obs_${obs.id}`,
        dateKey,
        source: 'obs',
        sourceLabel: obs.twoFaceCheck ? '2面観測' : '単観測',
        stationName: stName,
        backsightName: bsName,
        toName: cleanTarget,
        turnRad: normalizeRad(f1Ha - bsCircleHa),
        hd: Number(Math.max(0, groundHd).toFixed(4)),
        vd: Number(obs.vd.toFixed(4)),
        createdAt: obs.timestamp,
      });
    }

    return result;
  }, [rounds, observations, station, stationSetupLookup, defaultScale, pointDateById]);

  const fieldbookDateSummaries = useMemo(
    () => buildFieldbookDateSummaries(datedObservedEdges, rounds, stationSetupLookup),
    [datedObservedEdges, rounds, stationSetupLookup]
  );

  // Strictly filter observations to ONLY the user-selected observation edge IDs (never mutates raw source data)
  const selectedEdgeIdSet = useMemo(() => new Set(selectedEdgeIds), [selectedEdgeIds]);

  const allObservedEdges = useMemo<DatedObsEdge[]>(() => {
    if (selectedEdgeIdSet.size === 0) return [];
    return datedObservedEdges.filter((e) => selectedEdgeIdSet.has(e.id));
  }, [datedObservedEdges, selectedEdgeIdSet]);

  const handleChangeSelectedEdgeIds = useCallback(
    (nextIds: string[]) => {
      setSelectedEdgeIds(nextIds);
      const idSet = new Set(nextIds);
      const dates = new Set<string>();
      for (const e of datedObservedEdges) {
        if (idSet.has(e.id)) dates.add(e.dateKey);
      }
      setSelectedObsDates(Array.from(dates));
    },
    [datedObservedEdges]
  );

  // Unique point names appearing in the selected observations
  const selectedObservedPointNames = useMemo(() => {
    const names = new Set<string>();
    for (const e of allObservedEdges) {
      if (e.stationName) names.add(e.stationName);
      if (e.backsightName) names.add(e.backsightName);
      if (e.toName) names.add(e.toName);
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'ja'));
  }, [allObservedEdges]);

  const knownNameSet = useMemo(() => {
    const s = new Set<string>();
    for (const p of points) {
      if (p.name) s.add(p.name);
    }
    return s;
  }, [points]);

  const selectedUnregisteredPointNames = useMemo(
    () => selectedObservedPointNames.filter((n) => !knownNameSet.has(n)),
    [selectedObservedPointNames, knownNameSet]
  );

  const selectedDateLabels = useMemo(() => {
    const labelMap = new Map(fieldbookDateSummaries.map((s) => [s.dateKey, s.label]));
    return selectedObsDates.map((dk) => labelMap.get(dk) ?? formatDateKeyLabel(dk));
  }, [fieldbookDateSummaries, selectedObsDates]);

  // All known + selected observation point names
  const allPointNameCandidates = useMemo(() => {
    const names = new Set<string>();
    for (const p of points) {
      if (p.name) names.add(p.name);
    }
    for (const n of selectedObservedPointNames) {
      names.add(n);
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'ja'));
  }, [points, selectedObservedPointNames]);

  // Resolve selected point objects
  const resolvePoint = useCallback(
    (id: string, manual: TraverseManualPoint | null): {name: string; x: number; y: number; z: number | null} | null => {
      if (id === '__MANUAL__') {
        if (!manual || !manual.name.trim()) return null;
        if (!Number.isFinite(manual.x) || !Number.isFinite(manual.y)) return null;
        return {name: manual.name.trim(), x: manual.x, y: manual.y, z: manual.z};
      }
      if (!id) return null;
      const found = points.find((p) => p.id === id);
      if (!found) return null;
      return {name: found.name, x: found.x, y: found.y, z: found.zUnset ? null : found.z};
    },
    [points]
  );

  const startPt = useMemo(() => resolvePoint(startPointId, startManual), [resolvePoint, startPointId, startManual]);
  const bsPt = useMemo(() => resolvePoint(bsPointId, bsManual), [resolvePoint, bsPointId, bsManual]);
  const endPt = useMemo(() => resolvePoint(endPointId, endManual), [resolvePoint, endPointId, endManual]);
  const closingBsPt = useMemo(
    () => resolvePoint(closingBsPointId, closingBsManual),
    [resolvePoint, closingBsPointId, closingBsManual]
  );

  const startName = startPt?.name || (startPointId === '__MANUAL__' ? startManual?.name.trim() || '' : '');
  const bsName =
    selectedMethod === 'closed' && lastStationBacksight
      ? (legs.length >= 2 ? legs[legs.length - 2].toName.trim() : '') || '最終点'
      : bsPt?.name || (bsPointId === '__MANUAL__' ? bsManual?.name.trim() || '' : '');

  // Compute expected station/backsight/to for every leg
  const getLegContext = useCallback(
    (idx: number) => {
      if (selectedMethod === 'radial') {
        return {
          stationName: startName,
          backsightName: bsName,
          toName: legs[idx]?.toName.trim() || '',
        };
      }
      const st = idx === 0 ? startName : legs[idx - 1]?.toName.trim() || '';
      let bs = '';
      if (selectedMethod === 'two_point' && idx === 0) {
        bs = '';
      } else if (idx === 0) {
        if (selectedMethod === 'closed' && lastStationBacksight) {
          bs = legs.length >= 2 ? legs[legs.length - 2].toName.trim() : '';
        } else {
          bs = bsName;
        }
      } else if (idx === 1) {
        bs = startName;
      } else {
        bs = legs[idx - 2]?.toName.trim() || '';
      }
      return {
        stationName: st,
        backsightName: bs,
        toName: legs[idx]?.toName.trim() || '',
      };
    },
    [selectedMethod, startName, bsName, legs, lastStationBacksight]
  );

  // Check if GSI points are needed
  const methodNeedsEnd =
    selectedMethod === 'connecting' ||
    selectedMethod === 'two_point' ||
    selectedMethod === 'three_point';

  const gsiPoints = useMemo(() => {
    const arr: Array<{name: string; x: number; y: number}> = [];
    if (startPt) arr.push({name: startPt.name, x: startPt.x, y: startPt.y});
    if (methodNeedsEnd && endPt) arr.push({name: endPt.name, x: endPt.x, y: endPt.y});
    return arr;
  }, [startPt, endPt, methodNeedsEnd]);

  // Pre-calculation network map data (known points + selected observed edges + route preview)
  const preCalcNetworkMap = useMemo<{
    points: NetworkMapPoint[];
    edges: NetworkMapEdge[];
  }>(() => {
    const activeEdges = allObservedEdges;
    const estimated = buildMapPointsWithEstimates(points, activeEdges);
    const posByName = new Map<string, {x: number; y: number; isKnown: boolean}>();
    for (const p of estimated) {
      posByName.set(p.name, {x: p.x, y: p.y, isKnown: p.isKnown});
    }
    if (startPt) posByName.set(startPt.name, {x: startPt.x, y: startPt.y, isKnown: true});
    if (bsPt) posByName.set(bsPt.name, {x: bsPt.x, y: bsPt.y, isKnown: true});
    if (endPt) posByName.set(endPt.name, {x: endPt.x, y: endPt.y, isKnown: true});
    if (closingBsPt) posByName.set(closingBsPt.name, {x: closingBsPt.x, y: closingBsPt.y, isKnown: true});

    const roleByName = new Map<string, {kind: NetworkMapPoint['kind']; badge: string}>();
    if (startPt?.name) roleByName.set(startPt.name, {kind: 'start', badge: '始'});
    if (bsPt?.name && selectedMethod !== 'two_point' && !(selectedMethod === 'closed' && lastStationBacksight)) {
      roleByName.set(bsPt.name, {kind: 'bs', badge: '後'});
    }
    if (lastPointHintName && selectedMethod === 'closed' && lastStationBacksight) {
      roleByName.set(lastPointHintName, {kind: 'lastPoint', badge: '終'});
    }
    if (endPt?.name && methodNeedsEnd) {
      roleByName.set(endPt.name, {kind: 'end', badge: '終'});
    }
    if (closingBsPt?.name && selectedMethod === 'connecting') {
      roleByName.set(closingBsPt.name, {kind: 'closingBs', badge: '前'});
    }

    const netPoints: NetworkMapPoint[] = [];
    for (const [name, pos] of posByName.entries()) {
      const role = roleByName.get(name);
      netPoints.push({
        name,
        x: pos.x,
        y: pos.y,
        kind: role ? role.kind : pos.isKnown ? 'known' : 'observed',
        badge: role?.badge,
      });
    }

    const netEdges: NetworkMapEdge[] = [];
    const seenObs = new Set<string>();
    for (const e of activeEdges) {
      const from = posByName.get(e.stationName);
      const to = posByName.get(e.toName);
      if (!from || !to || e.stationName === e.toName) continue;
      const key = `${e.stationName}=>${e.toName}`;
      if (seenObs.has(key)) continue;
      seenObs.add(key);
      netEdges.push({
        fromX: from.x,
        fromY: from.y,
        toX: to.x,
        toY: to.y,
        kind: 'observed',
      });
    }

    // Add dashed BS / fore reference arrows if roles are chosen
    if (startPt && bsPt && selectedMethod !== 'two_point' && !(selectedMethod === 'closed' && lastStationBacksight)) {
      netEdges.push({
        fromX: startPt.x,
        fromY: startPt.y,
        toX: bsPt.x,
        toY: bsPt.y,
        kind: 'bs',
      });
    }
    if (endPt && closingBsPt && selectedMethod === 'connecting') {
      netEdges.push({
        fromX: endPt.x,
        fromY: endPt.y,
        toX: closingBsPt.x,
        toY: closingBsPt.y,
        kind: 'fore',
      });
    }

    // Overlay assembled legs (if entered/built) or auto-previewed route
    if (selectedMethod && startPt) {
      let drawnRoute = false;
      if (legs.some((l) => l.toName.trim())) {
        legs.forEach((l, idx) => {
          const toName = l.toName.trim();
          if (!toName) return;
          const ctx = getLegContext(idx);
          const fromPos = ctx.stationName ? posByName.get(ctx.stationName) : undefined;
          const toPos = posByName.get(toName);
          if (!fromPos || !toPos) return;
          drawnRoute = true;
          netEdges.push({
            fromX: fromPos.x,
            fromY: fromPos.y,
            toX: toPos.x,
            toY: toPos.y,
            kind: 'route',
            label: String(idx + 1),
          });
        });
      }
      if (!drawnRoute && activeEdges.length > 0) {
        const preview = autoBuildTraverseRoute({
          method: selectedMethod,
          lastStationBacksight,
          startName: startPt.name,
          bsName: bsPt?.name ?? '',
          lastPointName: lastPointHintName,
          endName: endPt?.name ?? '',
          closingBsName: closingBsPt?.name ?? '',
          edges: activeEdges,
        });
        preview.edges.forEach((e, idx) => {
          const fromPos = posByName.get(e.stationName);
          const toPos = posByName.get(e.toName);
          if (!fromPos || !toPos) return;
          netEdges.push({
            fromX: fromPos.x,
            fromY: fromPos.y,
            toX: toPos.x,
            toY: toPos.y,
            kind: 'route',
            label: String(idx + 1),
          });
        });
      }
    }

    return {points: netPoints, edges: netEdges};
  }, [
    allObservedEdges,
    points,
    startPt,
    bsPt,
    endPt,
    closingBsPt,
    selectedMethod,
    lastStationBacksight,
    lastPointHintName,
    methodNeedsEnd,
    legs,
    getLegContext,
  ]);

  // Auto-assemble route legs & closing angle strictly from selected observation date(s)
  const runAutoBuildRoute = useCallback(
    (overrides?: {
      method?: TraverseMethod;
      lastStationBacksight?: boolean;
      startId?: string;
      bsId?: string;
      lastPtName?: string;
      endId?: string;
      closingBsId?: string;
      edges?: DatedObsEdge[];
    }) => {
      const m = overrides?.method ?? selectedMethod;
      if (!m) return;
      const lastBs = overrides?.lastStationBacksight ?? lastStationBacksight;
      const sId = overrides?.startId ?? startPointId;
      const bId = overrides?.bsId ?? bsPointId;
      const eId = overrides?.endId ?? endPointId;
      const cbId = overrides?.closingBsId ?? closingBsPointId;
      const lpName = overrides?.lastPtName ?? lastPointHintName;
      const activeEdges = overrides?.edges ?? allObservedEdges;

      const sName =
        sId === '__MANUAL__'
          ? startManual?.name.trim() || ''
          : points.find((p) => p.id === sId)?.name || '';
      const bName =
        bId === '__MANUAL__'
          ? bsManual?.name.trim() || ''
          : points.find((p) => p.id === bId)?.name || '';
      const eName =
        eId === '__MANUAL__'
          ? endManual?.name.trim() || ''
          : points.find((p) => p.id === eId)?.name || '';
      const cbName =
        cbId === '__MANUAL__'
          ? closingBsManual?.name.trim() || ''
          : points.find((p) => p.id === cbId)?.name || '';

      if (!sName) {
        setRouteAutoNote({
          kind: 'warn',
          text: '始点の既知点を選択してから路線を作成してください',
        });
        return;
      }
      if (
        (m === 'connecting' || m === 'two_point' || m === 'three_point') &&
        !eName
      ) {
        setRouteAutoNote({
          kind: 'warn',
          text: '終点の既知点を選択してから路線を作成してください',
        });
        return;
      }
      if (activeEdges.length === 0) {
        setRouteAutoNote({
          kind: 'warn',
          text: '観測日を1つ以上選択し、電子野帳データを取り込んでください',
        });
        return;
      }

      const built = autoBuildTraverseRoute({
        method: m,
        lastStationBacksight: lastBs,
        startName: sName,
        bsName: bName,
        lastPointName: lpName,
        endName: eName,
        closingBsName: cbName,
        edges: activeEdges,
      });

      if (built.edges.length === 0) {
        setRouteAutoNote({
          kind: 'warn',
          text: built.warning ?? '選択した観測日の電子野帳から路線を作成できませんでした',
        });
        return;
      }

      const newLegs: TraverseDraftLeg[] = built.edges.map((edge, idx) => {
        const dms = radToDmsParts(edge.turnRad);
        return {
          id: `leg_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
          toName: edge.toName,
          haDeg: dms.deg,
          haMin: dms.min,
          haSec: dms.sec,
          hd: edge.hd,
          vd: edge.vd,
          adoptedObsId: edge.id,
          adoptedFrom: {
            stationName: edge.stationName,
            backsightName: edge.backsightName,
            toName: edge.toName,
          },
          adoptedSourceLabel: `${edge.sourceLabel} ${edge.createdAt.slice(0, 16)}`,
          angleFromObs: true,
          staleWarning: false,
        };
      });
      setLegs(newLegs);
      setManualStartAngle(false);

      if (built.closingEdge) {
        const cdms = radToDmsParts(built.closingEdge.turnRad);
        setClosingDeg(cdms.deg);
        setClosingMin(cdms.min);
        setClosingSec(cdms.sec);
        setClosingAdoptedObsId(built.closingEdge.id);
        setClosingAdoptedFrom({
          stationName: built.closingEdge.stationName,
          backsightName: built.closingEdge.backsightName,
          toName: built.closingEdge.toName,
        });
      }

      // If closed(lastPoint) and final station is a known point, auto-fill initial azimuth
      if (m === 'closed' && lastBs && newLegs.length >= 2) {
        const startObj = points.find((p) => p.id === sId);
        const lastObj = points.find((p) => p.name === newLegs[newLegs.length - 2].toName);
        if (startObj && lastObj) {
          try {
            const deg = bearingDeg(startObj, lastObj);
            const parts = radToDmsParts((deg * Math.PI) / 180);
            setStartAzDeg(parts.deg);
            setStartAzMin(parts.min);
            setStartAzSec(parts.sec);
          } catch {
            // ignore
          }
        }
      }

      setRouteAutoNote({
        kind: 'ok',
        text: `選択日の電子野帳から ${newLegs.length} 辺${built.closingEdge ? '＋終端角' : ''}を自動設定しました`,
      });
      setCalcError(null);
    },
    [
      selectedMethod,
      lastStationBacksight,
      startPointId,
      bsPointId,
      endPointId,
      closingBsPointId,
      lastPointHintName,
      allObservedEdges,
      points,
      startManual,
      bsManual,
      endManual,
      closingBsManual,
    ]
  );

  // Reset form for a newly selected method
  const startNewMethod = (method: TraverseMethod) => {
    setSelectedMethod(method);
    setViewMode('input');
    setActiveDraftId(null);
    setComputed(null);
    setCalcError(null);
    setSavedNotice(null);
    setRouteAutoNote(null);
    setLastPointHintName('');
    setLastStationBacksight(true);
    // Keep the user's selected observation dates & edges chosen on Screen 1
    setStartPointId('');
    setStartManual(null);
    setStartAzDeg(90);
    setStartAzMin(0);
    setStartAzSec(0);
    setBsPointId('');
    setBsManual(null);
    setUseBsTempAzimuth(false);
    setBsTempAzDeg(0);
    setBsTempAzMin(0);
    setBsTempAzSec(0);
    setEndPointId('');
    setEndManual(null);
    setClosingBsPointId('');
    setClosingBsManual(null);
    setLegs([makeEmptyLeg('')]);
    setClosingDeg(null);
    setClosingMin(null);
    setClosingSec(null);
    setClosingAdoptedObsId(undefined);
    setClosingAdoptedFrom(undefined);
    setManualStartAngle(false);
    setScaleInput(defaultScale.toFixed(6));
    setDistCorrEnabled(false);
    setAvgH(null);
    setAvgInstH(1.5);
    setGeoidN(null);
    setMapScaleM(null);
    setGsiMeta(null);
    setGsiStale(false);
  };

  // Load exact PDF textbook example ("確認用データ")
  const handleLoadSample = () => {
    if (!selectedMethod) return;
    const preset = getSampleForMethod(selectedMethod, lastStationBacksight);
    setCalcError(null);
    setRouteAutoNote(null);
    setSavedNotice(`確認用データ（${preset.label}）を読み込みました`);

    setStartPointId('__MANUAL__');
    setStartManual({...preset.start});
    if (preset.startAz) {
      setStartAzDeg(preset.startAz.deg);
      setStartAzMin(preset.startAz.min);
      setStartAzSec(preset.startAz.sec);
    }
    if (preset.bs) {
      setBsPointId('__MANUAL__');
      setBsManual({...preset.bs});
      setUseBsTempAzimuth(false);
    } else {
      setBsPointId('');
      setBsManual(null);
    }
    if (preset.end) {
      setEndPointId('__MANUAL__');
      setEndManual({...preset.end});
    } else {
      setEndPointId('');
      setEndManual(null);
    }
    if (preset.closingBs) {
      setClosingBsPointId('__MANUAL__');
      setClosingBsManual({...preset.closingBs});
    } else {
      setClosingBsPointId('');
      setClosingBsManual(null);
    }
    if (preset.closingAngle) {
      setClosingDeg(preset.closingAngle.deg);
      setClosingMin(preset.closingAngle.min);
      setClosingSec(preset.closingAngle.sec);
    } else {
      setClosingDeg(null);
      setClosingMin(null);
      setClosingSec(null);
    }
    setClosingAdoptedObsId(undefined);
    setClosingAdoptedFrom(undefined);
    setManualStartAngle(false);
    setLegs(buildSampleDraftLegs(preset));
    setScaleInput(preset.scaleFactor ?? '1.00000000');
    setDistCorrEnabled(false);
  };

  // Build draft snapshot for auto-save / resume
  const buildDraftState = (): TraverseDraftState => ({
    method: selectedMethod ?? 'closed',
    lastStationBacksight,
    useStartAzimuthOnly: useBsTempAzimuth,
    startAzDeg: startAzDeg ?? 0,
    startAzMin: startAzMin ?? 0,
    startAzSec: startAzSec ?? 0,
    startPointId: startPointId || undefined,
    startManual,
    bsPointId: bsPointId || undefined,
    bsManual,
    bsTempAzDeg: bsTempAzDeg ?? 0,
    bsTempAzMin: bsTempAzMin ?? 0,
    bsTempAzSec: bsTempAzSec ?? 0,
    endPointId: endPointId || undefined,
    endManual,
    closingBsPointId: closingBsPointId || undefined,
    closingBsManual,
    legs,
    closingDeg,
    closingMin,
    closingSec,
    closingAdoptedObsId,
    closingAdoptedFrom,
    manualStartAngle,
    scaleInput,
    adjustmentMode: 'compass',
    distributeAngleError: true,
    distCorrEnabled,
    avgH,
    avgInstH,
    geoidN,
    mapScaleM,
    zone,
    geoidModel,
    gsiMeta,
    gsiStale,
    selectedObsDates,
    selectedEdgeIds,
  });

  const handleSaveDraft = () => {
    if (!selectedMethod) return;
    const id = activeDraftId ?? `trd_${Date.now()}`;
    const stamp = nowStamp();
    const rec: TraverseRecord = {
      id,
      method: selectedMethod,
      startPointName: startName || '未設定',
      backsightName: bsName,
      endPointName: endPt?.name,
      closingRatioText: '入力途中',
      closureDx: 0,
      closureDy: 0,
      closureDist: 0,
      totalLength: 0,
      scaleFactor: parseFloat(scaleInput) || 1,
      points: [],
      createdAt: stamp,
      updatedAt: stamp,
      status: 'draft',
      lastStationBacksight,
      draft: buildDraftState(),
    };
    setActiveDraftId(id);
    onSaveHistoryRecord?.(rec);
    setSavedNotice(`一時保存済み ${nowTimeShort()}`);
  };

  const handleResumeHistory = (rec: TraverseRecord) => {
    setSelectedMethod(rec.method);
    setActiveDraftId(rec.id);
    setCalcError(null);
    setSavedNotice(null);

    if (rec.draft) {
      const d = rec.draft;
      setLastStationBacksight(d.lastStationBacksight ?? true);
      setUseBsTempAzimuth(Boolean(d.useStartAzimuthOnly));
      setStartAzDeg(d.startAzDeg ?? 90);
      setStartAzMin(d.startAzMin ?? 0);
      setStartAzSec(d.startAzSec ?? 0);
      setStartPointId(d.startPointId ?? '');
      setStartManual(d.startManual ?? null);
      setBsPointId(d.bsPointId ?? '');
      setBsManual(d.bsManual ?? null);
      setBsTempAzDeg(d.bsTempAzDeg ?? 0);
      setBsTempAzMin(d.bsTempAzMin ?? 0);
      setBsTempAzSec(d.bsTempAzSec ?? 0);
      setEndPointId(d.endPointId ?? '');
      setEndManual(d.endManual ?? null);
      setClosingBsPointId(d.closingBsPointId ?? '');
      setClosingBsManual(d.closingBsManual ?? null);
      setLegs(d.legs && d.legs.length > 0 ? d.legs : [makeEmptyLeg('')]);
      setClosingDeg(d.closingDeg ?? null);
      setClosingMin(d.closingMin ?? null);
      setClosingSec(d.closingSec ?? null);
      setClosingAdoptedObsId(d.closingAdoptedObsId);
      setClosingAdoptedFrom(d.closingAdoptedFrom);
      setManualStartAngle(Boolean(d.manualStartAngle));
      setScaleInput(d.scaleInput ?? defaultScale.toFixed(6));
      setDistCorrEnabled(Boolean(d.distCorrEnabled));
      setAvgH(d.avgH ?? null);
      setAvgInstH(d.avgInstH ?? 1.5);
      setGeoidN(d.geoidN ?? null);
      setMapScaleM(d.mapScaleM ?? null);
      if (d.zone) setZone(d.zone);
      if (d.geoidModel) setGeoidModel(d.geoidModel);
      setGsiMeta(d.gsiMeta ?? null);
      setGsiStale(Boolean(d.gsiStale));
      if (d.selectedEdgeIds) {
        setSelectedEdgeIds(d.selectedEdgeIds);
        const idSet = new Set(d.selectedEdgeIds);
        const derivedDates = new Set<string>();
        for (const e of datedObservedEdges) {
          if (idSet.has(e.id)) derivedDates.add(e.dateKey);
        }
        setSelectedObsDates(
          derivedDates.size > 0 ? Array.from(derivedDates) : d.selectedObsDates ?? []
        );
      } else if (d.selectedObsDates && d.selectedObsDates.length > 0) {
        setSelectedObsDates(d.selectedObsDates);
        const allow = new Set(d.selectedObsDates);
        setSelectedEdgeIds(
          datedObservedEdges.filter((e) => allow.has(e.dateKey)).map((e) => e.id)
        );
      } else {
        setSelectedObsDates([]);
        setSelectedEdgeIds([]);
      }
    }

    if (rec.status === 'draft') {
      setComputed(null);
      setViewMode('input');
    } else {
      setComputed(rec);
      setViewMode('result');
    }
  };

  // Mark adopted observation stale if user changes leg point names
  const updateLeg = (legId: string, patch: Partial<TraverseDraftLeg>) => {
    setLegs((prev) =>
      prev.map((l) => {
        if (l.id !== legId) return l;
        const next = {...l, ...patch};
        if (patch.toName !== undefined && l.adoptedFrom && patch.toName.trim() !== l.adoptedFrom.toName) {
          next.staleWarning = true;
        }
        return next;
      })
    );
  };

  // Auto-suggest initial azimuth for closed(lastPoint) when last leg's previous point is registered
  const trySuggestLastPointAz = () => {
    setCalcError(null);
    if (!startPt) {
      setCalcError('先に始点の既知点を選択してください');
      return;
    }
    if (legs.length < 2) {
      setCalcError('最終点を特定するため、2辺以上の路線を入力してください');
      return;
    }
    const prevName = legs[legs.length - 2]?.toName.trim();
    if (!prevName) {
      setCalcError('最終辺のひとつ前の点名が未入力です');
      return;
    }
    const found = points.find((p) => p.name === prevName);
    if (!found) {
      setCalcError(`最終点「${prevName}」は座標帳に登録されていません`);
      return;
    }
    try {
      const deg = bearingDeg(startPt, found);
      const parts = radToDmsParts((deg * Math.PI) / 180);
      setStartAzDeg(parts.deg);
      setStartAzMin(parts.min);
      setStartAzSec(parts.sec);
      setSavedNotice(`最終点「${prevName}」の登録座標から初期方向角を入力しました`);
    } catch {
      setCalcError('始点と最終点が同一座標のため方向角を計算できません');
    }
  };

  // Run exact calculation engine
  const handleCalculate = () => {
    setCalcError(null);
    if (!selectedMethod) return;

    if (!startPt) {
      setCalcError('始点の座標を選択または入力してください');
      return;
    }

    const isClosedLast = selectedMethod === 'closed' && lastStationBacksight;
    const isClosedExt = selectedMethod === 'closed' && !lastStationBacksight;

    // Distance factor
    let distanceFactor = parseFloat(scaleInput);
    let distCorrRecord: TraverseDistanceCorrection | undefined;
    if (distCorrEnabled) {
      if (avgH === null || geoidN === null || mapScaleM === null) {
        setCalcError('距離補正ONのときは平均標高・ジオイド高・地図の縮尺係数をすべて入力してください');
        return;
      }
      if (avgH < -500 || avgH > 10000) {
        setCalcError('平均標高は -500〜10000m の範囲で入力してください');
        return;
      }
      if (avgInstH < 0 || avgInstH > 100) {
        setCalcError('器械・目標の平均高さは 0〜100m の範囲で入力してください');
        return;
      }
      if (geoidN < -200 || geoidN > 200) {
        setCalcError('ジオイド高は -200〜200m の範囲で入力してください');
        return;
      }
      if (mapScaleM < 0.99 || mapScaleM > 1.01) {
        setCalcError('地図の縮尺係数は 0.99〜1.01 の範囲で入力してください');
        return;
      }
      distanceFactor = computeDistanceCorrectionFactor(avgH, avgInstH, geoidN, mapScaleM);
      distCorrRecord = {
        enabled: true,
        avgH,
        avgInstrumentHeight: avgInstH,
        geoidN,
        mapScaleM,
        zone,
        geoidModel,
        effectiveSf: distanceFactor,
        gsiMeta,
        gsiStale,
      };
    } else if (!Number.isFinite(distanceFactor) || distanceFactor <= 0) {
      setCalcError('縮尺係数を正の数値で入力してください');
      return;
    }

    // Back bearing (deg)
    let backBearingDeg: number | undefined;
    if (isClosedLast) {
      if (!isValidDms(startAzDeg, startAzMin, startAzSec)) {
        setCalcError('初期方向角（始点→最終点）を正しく入力してください');
        return;
      }
      backBearingDeg = startAzDeg! + startAzMin! / 60 + startAzSec! / 3600;
    } else if (selectedMethod === 'two_point') {
      backBearingDeg = undefined;
    } else if (isClosedExt && useBsTempAzimuth) {
      if (!bsName) {
        setCalcError('外部後視点の名前を入力してください');
        return;
      }
      if (!isValidDms(bsTempAzDeg, bsTempAzMin, bsTempAzSec)) {
        setCalcError('外部後視点の方向角（始点→後視点）を正しく入力してください');
        return;
      }
      backBearingDeg = bsTempAzDeg! + bsTempAzMin! / 60 + bsTempAzSec! / 3600;
    } else {
      if (!bsPt) {
        setCalcError('後視点の座標を選択または入力してください');
        return;
      }
      try {
        backBearingDeg = bearingDeg(startPt, bsPt);
      } catch (err) {
        setCalcError(err instanceof Error ? err.message : '後視方向角を計算できません');
        return;
      }
    }

    // End & fore bearing
    let foreBearingDeg: number | undefined;
    if (methodNeedsEnd) {
      if (!endPt) {
        setCalcError('終点の基準点を選択または入力してください');
        return;
      }
    }
    if (selectedMethod === 'connecting') {
      if (!closingBsPt) {
        setCalcError('終点前視の基準点を選択または入力してください');
        return;
      }
      try {
        foreBearingDeg = bearingDeg(endPt!, closingBsPt);
      } catch (err) {
        setCalcError(err instanceof Error ? err.message : '前視方向角を計算できません');
        return;
      }
    }

    // Closing / terminal angle
    let closingAngleDeg: number | undefined;
    if (isClosedExt || selectedMethod === 'connecting') {
      if (!isValidDms(closingDeg, closingMin, closingSec)) {
        setCalcError(
          isClosedExt
            ? '閉合角（始点で最終点→第1点・右回り）を正しく入力してください'
            : '終端角（終点で直前点→前視点・右回り）を正しく入力してください'
        );
        return;
      }
      closingAngleDeg = closingDeg! + closingMin! / 60 + closingSec! / 3600;
    }

    // Validate legs & route closure names
    if (legs.length === 0) {
      setCalcError('観測辺を1本以上追加してください');
      return;
    }
    const calcLegs: Leg[] = [];
    for (let i = 0; i < legs.length; i++) {
      const l = legs[i];
      const ctx = getLegContext(i);
      const to = l.toName.trim();
      if (!to) {
        setCalcError(`第${i + 1}辺の次点の点名を入力してください`);
        return;
      }
      if (l.hd === null || !Number.isFinite(l.hd) || l.hd <= 0) {
        setCalcError(`第${i + 1}辺の水平距離（m）を正の値で入力してください`);
        return;
      }
      let angleDeg = 0;
      if (!(selectedMethod === 'two_point' && i === 0)) {
        if (!isValidDms(l.haDeg, l.haMin, l.haSec)) {
          setCalcError(`第${i + 1}辺の観測角（度・分・秒）を正しく入力してください`);
          return;
        }
        angleDeg = l.haDeg! + l.haMin! / 60 + l.haSec! / 3600;
      }
      calcLegs.push({
        from: ctx.stationName,
        to,
        angleDeg,
        hd: l.hd,
        vd: l.vd !== null && Number.isFinite(l.vd) ? l.vd : null,
      });
    }

    const lastTo = calcLegs[calcLegs.length - 1].to;
    if (selectedMethod === 'closed' && lastTo !== startPt.name) {
      setCalcError(`閉合の最後の次点を始点（${startPt.name}）にしてください`);
      return;
    }
    if (methodNeedsEnd && endPt && lastTo !== endPt.name) {
      setCalcError(`路線の最後の次点を終点（${endPt.name}）にしてください`);
      return;
    }

    const input: TraverseInput = {
      method: selectedMethod,
      closedMethod: (isClosedLast ? 'lastPoint' : 'external') as ClosedMethod,
      start: startPt,
      end: methodNeedsEnd ? endPt : null,
      backBearingDeg,
      foreBearingDeg,
      closingAngleDeg,
      distanceFactor,
      legs: calcLegs,
    };

    try {
      const res = calculateTraverse(input);
      const isOpenOrRadial = selectedMethod === 'open' || selectedMethod === 'radial';
      const closingRatioText = isOpenOrRadial
        ? '補正なし'
        : res.precision === null
        ? '完全閉合'
        : `1 / ${Math.round(res.precision).toLocaleString()}`;

      const calcPoints: TraverseCalculatedPoint[] = res.rows.map((r, i) => {
        const ctx = getLegContext(i);
        return {
          name: r.to,
          azimuthRad: (r.azimuthDeg * Math.PI) / 180,
          rawX: r.rawX,
          rawY: r.rawY,
          rawZ: r.rawZ ?? 0,
          adjX: r.adjX,
          adjY: r.adjY,
          adjZ: r.adjZ ?? 0,
          hd: r.hdScaled,
          rawHd: r.hd,
          vd: r.vd,
          zUnset: r.adjZ === null,
          angleCorrSec: r.angleCorrDeg * 3600,
          corrDx: r.dxCorr,
          corrDy: r.dyCorr,
          corrDz: r.adjZ === null ? null : r.dhCorr,
          fromName: ctx.stationName,
          backsightName: ctx.backsightName,
          turnRad: selectedMethod === 'two_point' && i === 0 ? null : (r.angleDeg * Math.PI) / 180,
          isKnownEnd: r.isKnownEnd,
        };
      });

      const stamp = nowStamp();
      const recId = activeDraftId ?? `tr_${Date.now()}`;
      const record: TraverseRecord = {
        id: recId,
        method: selectedMethod,
        startPointName: startPt.name,
        backsightName: isClosedLast ? legs[legs.length - 2]?.toName.trim() || '' : bsName,
        endPointName: methodNeedsEnd ? endPt?.name : undefined,
        closingBsPointName: selectedMethod === 'connecting' ? closingBsPt?.name : undefined,
        closingRatioText,
        closureDx: res.fx,
        closureDy: res.fy,
        closureDist: res.closure,
        closureDz: res.fz,
        heightComputed: res.rows.every((r) => r.adjZ !== null),
        totalLength: res.total,
        scaleFactor: distanceFactor,
        adjustmentMode: 'compass',
        angleMisclosureComputed: res.angularErrorDeg !== null,
        angleMisclosureSec:
          res.angularErrorDeg !== null ? res.angularErrorDeg * 3600 : undefined,
        angleAdjusted: res.angularErrorDeg !== null,
        rotationRad:
          res.rotationDeg !== null ? normalizeRad((res.rotationDeg * Math.PI) / 180) : null,
        startCoords: {x: startPt.x, y: startPt.y, z: startPt.z},
        endCoords: methodNeedsEnd && endPt ? {x: endPt.x, y: endPt.y, z: endPt.z} : undefined,
        startAzimuthRad:
          backBearingDeg !== undefined ? normalizeRad((backBearingDeg * Math.PI) / 180) : undefined,
        closingAngleRad:
          closingAngleDeg !== undefined ? normalizeRad((closingAngleDeg * Math.PI) / 180) : null,
        lastStationBacksight: selectedMethod === 'closed' ? lastStationBacksight : undefined,
        distanceCorrection: distCorrRecord,
        points: calcPoints,
        createdAt: stamp,
        updatedAt: stamp,
        status: 'computed',
        draft: buildDraftState(),
      };

      setActiveDraftId(recId);
      setComputed(record);
      onSaveHistoryRecord?.(record);
      setViewMode('result');
    } catch (err) {
      setCalcError(err instanceof Error ? err.message : '計算中にエラーが発生しました');
    }
  };

  const handleExportCsv = (rec: TraverseRecord) => {
    const header = [
      '点名',
      '方向角',
      '水平距離(m)',
      '角補正(秒)',
      '補正X(m)',
      '補正Y(m)',
      '補正H(m)',
      'X補正(m)',
      'Y補正(m)',
      'H補正(m)',
    ];
    const rows = rec.points.map((p) => [
      p.name,
      formatDmsText(p.azimuthRad),
      p.hd.toFixed(4),
      p.angleCorrSec !== undefined ? p.angleCorrSec.toFixed(3) : '0.000',
      p.adjX.toFixed(6),
      p.adjY.toFixed(6),
      p.zUnset ? '未計算' : p.adjZ.toFixed(6),
      p.corrDx !== undefined ? p.corrDx.toFixed(6) : '0.000000',
      p.corrDy !== undefined ? p.corrDy.toFixed(6) : '0.000000',
      p.zUnset || p.corrDz === null || p.corrDz === undefined ? '' : p.corrDz.toFixed(6),
    ]);
    const csv = [header, ...rows].map((r) => r.join(',')).join('\r\n');
    triggerFileDownload(`traverse_${rec.id}.csv`, '\uFEFF' + csv, 'text/csv;charset=utf-8');
  };

  // Current diagram & route hint for Screen 2
  const currentDiagram = useMemo(() => {
    if (!selectedMethod) return null;
    if (selectedMethod === 'closed') {
      return lastStationBacksight
        ? {
            img: '/assets/traverse/closed_last.png',
            routeText: '(例) T1(後視T4) → T2 → T3 → T4 → T1',
            bullets: [
              '始点T1の初期座標を選びます。',
              'T1→T4の初期方向角を入力します（T4の座標は不要）。',
              '第1辺にT1の角（T4→T2・右回り）を1回だけ入力します。',
            ],
          }
        : {
            img: '/assets/traverse/closed_ext.png',
            routeText: '(例) T1(後視N1) → T2 → T3 → T4 → T1',
            bullets: [
              '始点T1と、外部後視N1の座標（または方向角）を選びます。',
              '第1辺の観測呼出しでT1（後視N1）→T2を採用すると出発角も入ります。',
              '下部の閉合角欄でT1でのT4→T2の角（右回り）を指定します。',
            ],
          };
    }
    if (selectedMethod === 'open') {
      return {
        img: '/assets/traverse/open.png',
        routeText: '(例) N1(後視) → T1(始点) → T2 → T3 → T4',
        bullets: ['始点T1と後視点N1を選び、観測呼出しまたは手入力で各辺を追加します。'],
      };
    }
    if (selectedMethod === 'connecting') {
      return {
        img: '/assets/traverse/connecting.png',
        routeText: '(例) B1(後視) → B2(始点) → T1 → T2 → T3 → B3(終点) → B4(前視)',
        bullets: [
          '基準点B2・B1・B3・B4の4点を指定します。',
          '最後の辺はT3→B3です。B4方向は下部の終端角に入力します。',
        ],
      };
    }
    if (selectedMethod === 'two_point') {
      return {
        img: '/assets/traverse/two_point.png',
        routeText: '(例) B1(始点) → T1 → T2 → T3 → B2(終点)',
        bullets: ['始点B1と終点B2の2点を指定します。第1辺の角度は対象外です。'],
      };
    }
    if (selectedMethod === 'three_point') {
      return {
        img: '/assets/traverse/three_point.png',
        routeText: '(例) B1(後視) → B2(始点) → T1 → T2 → T3 → B3(終点)',
        bullets: ['始点B2・後視B1・終点B3の3点を指定します（終端角なし）。'],
      };
    }
    return {
      img: '/assets/traverse/radial.png',
      routeText: '(例) N1(後視) / T1→T2, T1→T3, T1→T4',
      bullets: ['毎行、器械点T1・後視N1を共通にして各次点を放射計算します。'],
    };
  }, [selectedMethod, lastStationBacksight]);

  const formatPtButtonValue = (
    pt: {name: string; x: number; y: number; z: number | null} | null,
    fallbackName?: string,
    isDirOnly?: boolean
  ) => {
    if (isDirOnly && fallbackName) {
      return `${fallbackName}（方向角 ${bsTempAzDeg ?? 0}°${String(bsTempAzMin ?? 0).padStart(
        2,
        '0'
      )}′${String(bsTempAzSec ?? 0).padStart(2, '0')}″）`;
    }
    if (pt) {
      return `${pt.name}　X ${pt.x.toFixed(3)}  Y ${pt.y.toFixed(3)}${
        pt.z !== null ? `  H ${pt.z.toFixed(3)}` : ''
      }`;
    }
    return '未選択（タップして選択）';
  };

  // Terminal angle expected context
  const closingContext = useMemo(() => {
    if (selectedMethod === 'closed' && !lastStationBacksight) {
      return {
        stationName: startName,
        backsightName: legs.length >= 2 ? legs[legs.length - 2].toName.trim() : '',
        toName: legs[0]?.toName.trim() || '',
      };
    }
    if (selectedMethod === 'connecting') {
      return {
        stationName: endPt?.name || '',
        backsightName: legs.length >= 2 ? legs[legs.length - 2].toName.trim() : '',
        toName: closingBsPt?.name || '',
      };
    }
    return null;
  }, [selectedMethod, lastStationBacksight, startName, endPt, closingBsPt, legs]);

  const closingStale = Boolean(
    closingAdoptedFrom &&
      closingContext &&
      (closingAdoptedFrom.stationName !== closingContext.stationName ||
        closingAdoptedFrom.toName !== closingContext.toName)
  );

  // =========================================================================
  // SCREEN 1: メニュー & 計算履歴（自動保存）
  // =========================================================================
  if (viewMode === 'menu' || !selectedMethod) {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto scroll-touch bg-slate-50">
        <div className="max-w-3xl mx-auto p-3 space-y-5 pb-10">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">トラバース計算</h2>
              <p className="text-[11px] text-slate-600 mt-0.5">
                観測日を開いて使う点を選択 → 計算方法を選ぶ → 始点・後視点を指定して計算
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowDiagrams(true)}
              className="min-h-[34px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1 shrink-0"
            >
              <HelpCircle className="w-4 h-4" />
              <span>図解</span>
            </button>
          </div>

          {/* Step 1: Select Observation Date -> Expand -> Check Observation Points */}
          <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-xs">
            <TraverseObsSelector
              summaries={fieldbookDateSummaries}
              allEdges={datedObservedEdges}
              knownPoints={points}
              selectedEdgeIds={selectedEdgeIds}
              onChangeSelectedEdgeIds={handleChangeSelectedEdgeIds}
              onOpenPlanPreview={() => setShowObsPlanModal(true)}
            />
          </div>

          {/* Step 2: 6 Method Cards with original icons */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
              <div className="text-xs font-extrabold text-slate-900">
                2. 計算方法を選択
              </div>
              <span
                className={`text-[10.5px] font-bold px-2 py-0.5 rounded-full border ${
                  selectedEdgeIds.length > 0
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-slate-100 border-slate-200 text-slate-500'
                }`}
              >
                {selectedEdgeIds.length > 0
                  ? `選択した観測 ${selectedEdgeIds.length}辺（${selectedObservedPointNames.length}点）を使用`
                  : '観測未選択（手入力・確認用データ可）'}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {METHOD_META.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => startNewMethod(m.id)}
                  className="group rounded-2xl border border-slate-200 bg-white hover:border-sky-600 hover:shadow-md px-2 py-3 text-center transition-all flex flex-col items-center justify-center gap-1.5"
                >
                  <div className="w-12 h-12 flex items-center justify-center group-hover:scale-105 transition-transform">
                    {m.renderIcon()}
                  </div>
                  <div className="text-xs font-extrabold text-slate-900 group-hover:text-sky-800 leading-tight">
                    {m.label}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Auto-saved History List */}
          <TraverseHistoryList
            history={history}
            methodLabelOf={methodLabelOf}
            onResume={handleResumeHistory}
            onDeleteSelected={onDeleteHistoryRecords}
          />

          <TraverseDiagramModal open={showDiagrams} onClose={() => setShowDiagrams(false)} />

          <TraverseObsPlanModal
            open={showObsPlanModal}
            knownPoints={points}
            allEdges={datedObservedEdges}
            selectedEdgeIds={selectedEdgeIds}
            onChangeSelectedEdgeIds={handleChangeSelectedEdgeIds}
            zone={zone}
            onChangeZone={handleChangeZone}
            backgroundMap={backgroundMap}
            onChangeBackgroundMap={onChangeBackgroundMap}
            onClose={() => setShowObsPlanModal(false)}
          />
        </div>
      </div>
    );
  }

  // =========================================================================
  // SCREEN 3: 計算結果
  // =========================================================================
  if (viewMode === 'result' && computed) {
    return (
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-slate-50">
        <div className="shrink-0 bg-white border-b border-slate-200 px-3 py-2">
          <div className="max-w-3xl mx-auto flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setViewMode('menu');
                setSelectedMethod(null);
              }}
              className="min-h-[36px] px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-extrabold text-slate-800 flex items-center gap-0.5"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>メニュー</span>
            </button>
            <h2 className="text-sm font-extrabold text-slate-900 truncate">
              トラバース・{methodLabelOf(computed.method)} 計算結果
            </h2>
            <button
              type="button"
              onClick={() => setShowDiagrams(true)}
              aria-label="図解"
              className="w-9 h-9 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center shrink-0"
            >
              <HelpCircle className="w-4 h-4" />
            </button>
          </div>
        </div>

        <TraverseResultView
          record={computed}
          existingPoints={points}
          methodLabel={methodLabelOf(computed.method)}
          zone={zone}
          onChangeZone={handleChangeZone}
          backgroundMap={backgroundMap}
          onChangeBackgroundMap={onChangeBackgroundMap}
          onRegisterPoints={(pts) => {
            if (onRegisterPointsOnly) {
              onRegisterPointsOnly(pts);
            } else {
              onRegisterCalculatedPoints(pts, computed);
            }
          }}
          onExportCsv={handleExportCsv}
          onEditConditions={() => setViewMode('input')}
        />

        <TraverseDiagramModal open={showDiagrams} onClose={() => setShowDiagrams(false)} />
      </div>
    );
  }

  // =========================================================================
  // SCREEN 2: 方式別 入力画面
  // =========================================================================
  const isClosedLast = selectedMethod === 'closed' && lastStationBacksight;
  const isClosedExt = selectedMethod === 'closed' && !lastStationBacksight;

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-slate-50">
      {/* Header */}
      <div className="shrink-0 bg-white border-b border-slate-200 px-3 py-2">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setViewMode('menu');
              setSelectedMethod(null);
            }}
            className="min-h-[36px] px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-extrabold text-slate-800 flex items-center gap-0.5"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>メニュー</span>
          </button>
          <h2 className="text-sm font-extrabold text-slate-900 truncate">
            トラバース・{methodLabelOf(selectedMethod)}
          </h2>
          <button
            type="button"
            onClick={() => setShowDiagrams(true)}
            className="min-h-[36px] px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1 shrink-0"
          >
            <HelpCircle className="w-4 h-4" />
            <span>図解</span>
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto scroll-touch">
        <div className="max-w-3xl mx-auto p-3 space-y-3 pb-6">

      {/* Closed 2-choice radio (PDF p.7, 40, 52) */}
      {selectedMethod === 'closed' && (
        <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
          <div className="text-xs font-extrabold text-slate-800">
            初期後視点の使い方を選んでください
          </div>
          <label
            className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 cursor-pointer transition-colors ${
              lastStationBacksight
                ? 'border-sky-600 bg-sky-50 text-sky-950 font-extrabold'
                : 'border-slate-200 bg-white text-slate-700 font-bold'
            }`}
          >
            <input
              type="radio"
              name="closedMode"
              checked={lastStationBacksight}
              onChange={() => {
                setLastStationBacksight(true);
                setCalcError(null);
              }}
              className="w-4 h-4 accent-sky-700"
            />
            <span className="text-xs">閉合点を初期後視点にする</span>
          </label>
          <label
            className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 cursor-pointer transition-colors ${
              !lastStationBacksight
                ? 'border-sky-600 bg-sky-50 text-sky-950 font-extrabold'
                : 'border-slate-200 bg-white text-slate-700 font-bold'
            }`}
          >
            <input
              type="radio"
              name="closedMode"
              checked={!lastStationBacksight}
              onChange={() => {
                setLastStationBacksight(false);
                setCalcError(null);
              }}
              className="w-4 h-4 accent-sky-700"
            />
            <span className="text-xs">閉合点を初期後視点としない</span>
          </label>
        </div>
      )}

      {/* Crisp Vector Schematic Diagram */}
      {currentDiagram && (
        <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
          <MethodSchematicDiagram
            method={selectedMethod}
            lastStationBacksight={lastStationBacksight}
          />
          <div className="text-[11px] font-bold text-slate-700">{currentDiagram.routeText}</div>
          <ul className="space-y-0.5 text-[11px] text-slate-600 leading-relaxed">
            {currentDiagram.bullets.map((b, i) => (
              <li key={i}>
                {i + 1}. {b}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Step 1: Selected Observations & Known Points Summary */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
            <CalendarDays className="w-4 h-4 text-sky-700 shrink-0" />
            <span>1. 使用する観測データ・既知点</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowObsPlanModal(true)}
              className="min-h-[30px] px-2.5 rounded-lg border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-900 text-[11px] font-extrabold shrink-0 flex items-center gap-1"
            >
              <MapPin className="w-3.5 h-3.5" />
              <span>平面図で確認</span>
            </button>
            <button
              type="button"
              onClick={() => setShowObsSelectorModal(true)}
              className="min-h-[30px] px-2.5 rounded-lg border border-sky-300 bg-sky-50 hover:bg-sky-100 text-sky-900 text-[11px] font-extrabold shrink-0"
            >
              観測を選び直す
            </button>
          </div>
        </div>

        <div className="rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-2 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-bold text-slate-700">
            <span>
              {allObservedEdges.length > 0
                ? `選択観測: ${allObservedEdges.length}辺（${selectedObservedPointNames.length}点）`
                : '選択観測: なし（手入力・確認用データも可）'}
            </span>
            {selectedDateLabels.length > 0 && (
              <span className="font-mono text-[10.5px] text-slate-500">
                {selectedDateLabels.join(', ')}
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-1">
            {points.map((p) => (
              <span
                key={`kp_${p.id}`}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-mono font-extrabold bg-emerald-50 border border-emerald-300 text-emerald-900"
              >
                <span>△</span>
                <span>{p.name}</span>
              </span>
            ))}
            {selectedUnregisteredPointNames.map((name) => (
              <span
                key={`op_${name}`}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-mono font-extrabold bg-white border border-sky-300 text-sky-900"
              >
                <span>○</span>
                <span>{name}</span>
              </span>
            ))}
            {points.length === 0 && selectedUnregisteredPointNames.length === 0 && (
              <span className="text-[10.5px] font-bold text-slate-400">
                既知点・観測点が未登録です
              </span>
            )}
          </div>
        </div>

        <div className="text-[10.5px] font-bold text-slate-500">
          △ 既知点 {points.length}点 / ○ 選択観測点（座標未登録） {selectedUnregisteredPointNames.length}点　※ 観測元データは変更しません
        </div>
      </div>

      {/* Step 2: Point Selection (Plan Map + Known Points & Selected Observation Points List) */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-extrabold text-slate-900">
            2. 始点・後視点などを選択
          </div>
          <span className="text-[10.5px] font-bold text-slate-500">
            既知点 {points.length}点 / 観測 {selectedObservedPointNames.length}点
          </span>
        </div>

        {/* Primary button: Pick points directly from Plan Map (with background map overlay) */}
        <button
          type="button"
          onClick={() => {
            setMapPickerSingleRole(null);
            setMapPickerOpen(true);
          }}
          className="w-full min-h-[44px] px-3 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm"
        >
          <MapPin className="w-4 h-4 shrink-0" />
          <span>平面図で点を選ぶ（地図重ね対応）</span>
        </button>

        {/* Start point (all methods) */}
        <div className="flex items-stretch gap-1.5">
          <button
            type="button"
            onClick={() => setPointDialogRole('start')}
            className="flex-1 min-w-0 min-h-[46px] px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-sky-50 hover:border-sky-400 flex items-center justify-between gap-2 text-left transition-colors"
          >
            <div className="min-w-0">
              <div className="text-[10.5px] font-bold text-blue-700">始点の既知点</div>
              <div className="text-xs font-mono font-extrabold text-slate-900 truncate">
                {formatPtButtonValue(startPt)}
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
          </button>
          <button
            type="button"
            aria-label="始点を平面図で選ぶ"
            onClick={() => {
              setMapPickerSingleRole('start');
              setMapPickerOpen(true);
            }}
            className="w-11 rounded-xl border border-slate-300 bg-white hover:bg-sky-50 hover:border-sky-400 text-sky-700 flex items-center justify-center shrink-0"
          >
            <MapPin className="w-4 h-4" />
          </button>
        </div>

        {/* Closed(lastPoint): Initial direction angle T1 -> T4 */}
        {isClosedLast && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold text-slate-800">
                初期方向角：始点 → 最終点（北0度・右回り）
              </span>
              {legs.length >= 2 && (
                <button
                  type="button"
                  onClick={trySuggestLastPointAz}
                  className="text-[10.5px] font-bold text-sky-700 hover:underline shrink-0"
                >
                  登録座標から自動入力
                </button>
              )}
            </div>
            <DmsInput
              deg={startAzDeg}
              min={startAzMin}
              sec={startAzSec}
              onChange={({deg, min, sec}) => {
                setStartAzDeg(deg);
                setStartAzMin(min);
                setStartAzSec(sec);
              }}
            />
          </div>
        )}

        {/* Backsight point (all except two_point & closed lastPoint) */}
        {selectedMethod !== 'two_point' && !isClosedLast && (
          <div className="flex items-stretch gap-1.5">
            <button
              type="button"
              onClick={() => setPointDialogRole('bs')}
              className="flex-1 min-w-0 min-h-[46px] px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-sky-50 hover:border-sky-400 flex items-center justify-between gap-2 text-left transition-colors"
            >
              <div className="min-w-0">
                <div className="text-[10.5px] font-bold text-emerald-700">
                  {methodNeedsEnd ? '初点後視の既知点' : '後視点（既知点）'}
                </div>
                <div className="text-xs font-mono font-extrabold text-slate-900 truncate">
                  {formatPtButtonValue(
                    bsPt,
                    bsManual?.name,
                    isClosedExt && useBsTempAzimuth
                  )}
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
            </button>
            <button
              type="button"
              aria-label="後視点を平面図で選ぶ"
              onClick={() => {
                setMapPickerSingleRole('bs');
                setMapPickerOpen(true);
              }}
              className="w-11 rounded-xl border border-slate-300 bg-white hover:bg-sky-50 hover:border-sky-400 text-sky-700 flex items-center justify-center shrink-0"
            >
              <MapPin className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* End point (connecting, two_point, three_point) */}
        {methodNeedsEnd && (
          <div className="flex items-stretch gap-1.5">
            <button
              type="button"
              onClick={() => setPointDialogRole('end')}
              className="flex-1 min-w-0 min-h-[46px] px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-sky-50 hover:border-sky-400 flex items-center justify-between gap-2 text-left transition-colors"
            >
              <div className="min-w-0">
                <div className="text-[10.5px] font-bold text-rose-700">終点の既知点</div>
                <div className="text-xs font-mono font-extrabold text-slate-900 truncate">
                  {formatPtButtonValue(endPt)}
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
            </button>
            <button
              type="button"
              aria-label="終点を平面図で選ぶ"
              onClick={() => {
                setMapPickerSingleRole('end');
                setMapPickerOpen(true);
              }}
              className="w-11 rounded-xl border border-slate-300 bg-white hover:bg-sky-50 hover:border-sky-400 text-sky-700 flex items-center justify-center shrink-0"
            >
              <MapPin className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Fore point (connecting only) */}
        {selectedMethod === 'connecting' && (
          <div className="flex items-stretch gap-1.5">
            <button
              type="button"
              onClick={() => setPointDialogRole('closingBs')}
              className="flex-1 min-w-0 min-h-[46px] px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-sky-50 hover:border-sky-400 flex items-center justify-between gap-2 text-left transition-colors"
            >
              <div className="min-w-0">
                <div className="text-[10.5px] font-bold text-violet-700">終点前視の既知点</div>
                <div className="text-xs font-mono font-extrabold text-slate-900 truncate">
                  {formatPtButtonValue(closingBsPt)}
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
            </button>
            <button
              type="button"
              aria-label="前視点を平面図で選ぶ"
              onClick={() => {
                setMapPickerSingleRole('closingBs');
                setMapPickerOpen(true);
              }}
              className="w-11 rounded-xl border border-slate-300 bg-white hover:bg-sky-50 hover:border-sky-400 text-sky-700 flex items-center justify-center shrink-0"
            >
              <MapPin className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Rebuild route button + status */}
        <button
          type="button"
          onClick={() => runAutoBuildRoute()}
          disabled={!startPt || allObservedEdges.length === 0}
          className="w-full min-h-[38px] rounded-xl border border-teal-300 bg-teal-50 hover:bg-teal-100 disabled:opacity-45 disabled:cursor-not-allowed text-teal-900 text-xs font-extrabold flex items-center justify-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>選択した観測データから路線を自動作成</span>
        </button>
        {(!startPt || allObservedEdges.length === 0) && (
          <p className="text-[10px] font-bold text-slate-500 px-0.5">
            {!startPt
              ? '※ 始点を選択すると路線を自動作成できます'
              : '※ 「観測を選び直す」から観測点を選択すると路線を自動作成できます'}
          </p>
        )}

        {routeAutoNote && (
          <div
            className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold border ${
              routeAutoNote.kind === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            {routeAutoNote.text}
          </div>
        )}
      </div>

      {/* Scale & Distance Correction Card */}
      <DistanceCorrectionCard
        enabled={distCorrEnabled}
        onToggleEnabled={setDistCorrEnabled}
        scaleInput={scaleInput}
        onChangeScaleInput={setScaleInput}
        avgH={avgH}
        onChangeAvgH={setAvgH}
        avgInstH={avgInstH}
        onChangeAvgInstH={setAvgInstH}
        geoidN={geoidN}
        onChangeGeoidN={setGeoidN}
        mapScaleM={mapScaleM}
        onChangeMapScaleM={setMapScaleM}
        zone={zone}
        onChangeZone={handleChangeZone}
        geoidModel={geoidModel}
        onChangeGeoidModel={(m) => {
          setGeoidModel(m);
          if (gsiMeta) setGsiStale(true);
        }}
        gsiMeta={gsiMeta}
        gsiStale={gsiStale}
        onGsiFetched={({geoidN: n, mapScaleM: m, meta}) => {
          setGeoidN(n);
          setMapScaleM(m);
          setGsiMeta(meta);
          setGsiStale(false);
        }}
        startZ={startPt?.z ?? null}
        endZ={endPt?.z ?? null}
        gsiPoints={gsiPoints}
        methodNeedsEnd={methodNeedsEnd}
      />

      {/* Legs Input Cards (PDF p.15, 32, 36, 53-54, 78, 92) */}
      <div className="space-y-2.5">
        {legs.map((leg, idx) => {
          const ctx = getLegContext(idx);
          const isTwoPtFirst = selectedMethod === 'two_point' && idx === 0;
          const isClosedExtAdoptedStart =
            isClosedExt &&
            idx === 0 &&
            leg.angleFromObs &&
            !manualStartAngle &&
            isValidDms(leg.haDeg, leg.haMin, leg.haSec);

          return (
            <div
              key={leg.id}
              className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-extrabold text-slate-900 font-mono">
                    {idx + 1}　{ctx.stationName || '未設定'} → {leg.toName.trim() || '次点'}
                  </div>
                  <div className="text-[11px] font-bold text-slate-600">
                    後視：{isTwoPtFirst ? 'なし' : ctx.backsightName || '未設定'}
                  </div>
                </div>
                {leg.adoptedSourceLabel && (
                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 shrink-0">
                    {leg.adoptedSourceLabel}
                  </span>
                )}
              </div>

              {leg.staleWarning && (
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                  <span>路線の点名が変わりました。観測を選び直してください。</span>
                </div>
              )}

              {/* Next point name */}
              <div>
                <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">
                  次点の点名
                </label>
                <input
                  type="text"
                  value={leg.toName}
                  onChange={(e) => updateLeg(leg.id, {toName: e.target.value})}
                  placeholder="例: T2"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                />
              </div>

              {/* Angle */}
              {isTwoPtFirst ? (
                <div className="rounded-lg bg-slate-100 border border-slate-200 px-3 py-2 text-xs font-bold text-slate-500">
                  初辺角：対象外
                </div>
              ) : isClosedExtAdoptedStart ? (
                <div className="rounded-lg bg-sky-50 border border-sky-200 p-2.5 space-y-1.5">
                  <div className="text-xs font-mono font-extrabold text-sky-950">
                    出発角：{formatDmsText(dmsToRad(leg.haDeg!, leg.haMin!, leg.haSec!))}
                    <span className="font-sans font-bold text-sky-800 ml-1">
                      （観測から取得済み）
                    </span>
                  </div>
                  <div className="text-[10.5px] font-mono text-sky-900">
                    {ctx.stationName}（後視 {ctx.backsightName}）→ {leg.toName}
                    {leg.adoptedSourceLabel ? ` / ${leg.adoptedSourceLabel}` : ''}
                  </div>
                  <button
                    type="button"
                    onClick={() => setManualStartAngle(true)}
                    className="min-h-[32px] px-3 rounded-lg border border-sky-300 bg-white hover:bg-sky-100 text-[11px] font-extrabold text-sky-900"
                  >
                    出発角を手入力
                  </button>
                </div>
              ) : (
                <DmsInput
                  label={
                    isClosedLast && idx === 0
                      ? '初点の閉合角（この1回のみ・右回り）'
                      : isClosedExt && idx === 0
                      ? '出発角：後視方向 → 次点（右回り）'
                      : '後視方向 → 次点の観測角（右回り）'
                  }
                  deg={leg.haDeg}
                  min={leg.haMin}
                  sec={leg.haSec}
                  onChange={({deg, min, sec}) =>
                    updateLeg(leg.id, {haDeg: deg, haMin: min, haSec: sec, angleFromObs: false})
                  }
                />
              )}

              {/* HD & VD */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">
                    水平距離 m
                  </label>
                  <NullableNumericInput
                    value={leg.hd}
                    allowNegative={false}
                    placeholder="水平距離 m"
                    onChange={(v) => updateLeg(leg.id, {hd: v})}
                    className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs text-right"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">
                    高低差 m（省略可）
                  </label>
                  <NullableNumericInput
                    value={leg.vd}
                    placeholder="高低差 m"
                    onChange={(v) => updateLeg(leg.id, {vd: v})}
                    className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs text-right"
                  />
                </div>
              </div>

              {/* 3 inline buttons (PDF p.15, 32) */}
              <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() =>
                    setObsPickerTarget({
                      kind: 'leg',
                      legId: leg.id,
                      stationName: ctx.stationName,
                      backsightName: ctx.backsightName,
                      toName: leg.toName.trim(),
                    })
                  }
                  className="min-h-[38px] rounded-lg border border-slate-300 bg-slate-50 hover:bg-sky-50 hover:border-sky-400 text-[11px] font-extrabold text-slate-800 flex items-center justify-center gap-1"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>観測呼出し</span>
                </button>
                <button
                  type="button"
                  onClick={() => setNamePickerLegId(leg.id)}
                  className="min-h-[38px] rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-[11px] font-extrabold text-slate-800"
                >
                  点名を選択
                </button>
                <button
                  type="button"
                  disabled={legs.length <= 1}
                  onClick={() => setLegs((prev) => prev.filter((item) => item.id !== leg.id))}
                  className="min-h-[38px] rounded-lg border border-slate-300 bg-slate-50 hover:bg-red-50 hover:border-red-300 hover:text-red-700 disabled:opacity-40 text-[11px] font-extrabold text-slate-800 flex items-center justify-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>辺を削除</span>
                </button>
              </div>
            </div>
          );
        })}

        {/* Add Leg button */}
        <button
          type="button"
          onClick={() => setLegs((prev) => [...prev, makeEmptyLeg('')])}
          className="w-full min-h-[44px] rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          <span>辺を追加</span>
        </button>
      </div>

      {/* Terminal closing angle (closed external & connecting, PDF p.36-37) */}
      {(isClosedExt || selectedMethod === 'connecting') && (
        <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
          {closingStale && (
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600" />
              <span>点名が変わりました。終端の観測を選び直してください。</span>
            </div>
          )}
          <DmsInput
            label={
              isClosedExt
                ? '閉合角：始点で最終点 → 第1点（右回り）'
                : '終端角：終点で直前点 → 前視点（右回り）'
            }
            deg={closingDeg}
            min={closingMin}
            sec={closingSec}
            onChange={({deg, min, sec}) => {
              setClosingDeg(deg);
              setClosingMin(min);
              setClosingSec(sec);
              setClosingAdoptedObsId(undefined);
              setClosingAdoptedFrom(undefined);
            }}
          />
          <button
            type="button"
            onClick={() => {
              if (!closingContext) return;
              setObsPickerTarget({
                kind: 'closing',
                stationName: closingContext.stationName,
                backsightName: closingContext.backsightName,
                toName: closingContext.toName,
              });
            }}
            className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-slate-50 hover:bg-sky-50 hover:border-sky-400 text-xs font-extrabold text-slate-800"
          >
            終端の観測を選択
          </button>
        </div>
      )}

      {/* Sample verification data button (PDF: 確認用データ) */}
      <button
        type="button"
        onClick={handleLoadSample}
        className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-slate-100 hover:bg-slate-200 text-xs font-extrabold text-slate-800 flex items-center justify-center gap-1.5"
      >
        <FlaskConical className="w-4 h-4" />
        <span>確認用データ（教材例）を読み込む</span>
      </button>

        </div>
      </div>

      {/* Pinned Error & Saved Notice Banner (always visible above bottom bar) */}
      {(calcError || savedNotice) && (
        <div className="shrink-0 bg-white border-t border-slate-200 px-3 py-2">
          <div className="max-w-3xl mx-auto space-y-1.5">
            {calcError && (
              <div
                role="alert"
                className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs font-extrabold text-red-800 flex items-start justify-between gap-2"
              >
                <div className="flex items-start gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="break-words">{calcError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setCalcError(null)}
                  aria-label="エラーを閉じる"
                  className="p-0.5 text-red-600 hover:text-red-900 shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            {savedNotice && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-900 flex items-center justify-between gap-2">
                <span className="min-w-0 break-words">{savedNotice}</span>
                <button
                  type="button"
                  onClick={() => setSavedNotice(null)}
                  aria-label="通知を閉じる"
                  className="p-0.5 text-emerald-700 hover:text-emerald-950 shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Bottom Action Bar (PDF: 一時保存 / 路線確認 / 計算) */}
      <div className="shrink-0 bg-white border-t border-slate-300 px-3 py-2.5 pb-safe">
        <div className="max-w-3xl mx-auto grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={handleSaveDraft}
            className="min-h-[44px] rounded-xl border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-extrabold flex items-center justify-center gap-1"
          >
            <Save className="w-4 h-4" />
            <span>一時保存</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setRouteConfirmTab('map');
              setShowRouteConfirm(true);
            }}
            className="min-h-[44px] rounded-xl border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-extrabold flex items-center justify-center gap-1"
          >
            <ListChecks className="w-4 h-4" />
            <span>路線確認</span>
          </button>
          <button
            type="button"
            onClick={handleCalculate}
            className="min-h-[44px] rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-extrabold flex items-center justify-center gap-1"
          >
            <Calculator className="w-4 h-4" />
            <span>計算</span>
          </button>
        </div>
      </div>

      {/* Point selection dialog (known points only) */}
      <TraversePointDialog
        open={pointDialogRole !== null}
        title={
          pointDialogRole === 'start'
            ? '始点の既知点'
            : pointDialogRole === 'bs'
            ? methodNeedsEnd
              ? '初点後視の既知点'
              : '後視点（既知点）'
            : pointDialogRole === 'end'
            ? '終点の既知点'
            : '終点前視の既知点'
        }
        subtitle={
          pointDialogRole === 'bs' && isClosedExt
            ? '既知点・選択観測点から選ぶか、方向角を指定して外部後視にできます'
            : '既知点・選択観測点から選択してください（座標未登録点は座標を入力）'
        }
        points={points}
        extraPointNames={selectedObservedPointNames}
        showExtraPoints
        selectedId={
          pointDialogRole === 'start'
            ? startPointId
            : pointDialogRole === 'bs'
            ? bsPointId
            : pointDialogRole === 'end'
            ? endPointId
            : closingBsPointId
        }
        manual={
          pointDialogRole === 'start'
            ? startManual
            : pointDialogRole === 'bs'
            ? bsManual
            : pointDialogRole === 'end'
            ? endManual
            : closingBsManual
        }
        knownOnly
        allowDirectionOnly={pointDialogRole === 'bs' && isClosedExt}
        directionOnly={useBsTempAzimuth}
        startCoords={startPt}
        startName={startName || '始点'}
        bsAzDeg={bsTempAzDeg}
        bsAzMin={bsTempAzMin}
        bsAzSec={bsTempAzSec}
        onSaveToPointBook={onUpsertPoint}
        onConfirm={(res) => {
          let nextStart = startPointId;
          let nextBs = bsPointId;
          let nextEnd = endPointId;
          let nextClosingBs = closingBsPointId;
          if (pointDialogRole === 'start') {
            setStartPointId(res.selectedId);
            setStartManual(res.manual);
            nextStart = res.selectedId;
          } else if (pointDialogRole === 'bs') {
            setBsPointId(res.selectedId);
            setBsManual(res.manual);
            setUseBsTempAzimuth(Boolean(res.useDirectionOnly));
            nextBs = res.selectedId;
            if (res.bsAz) {
              setBsTempAzDeg(res.bsAz.deg);
              setBsTempAzMin(res.bsAz.min);
              setBsTempAzSec(res.bsAz.sec);
            }
          } else if (pointDialogRole === 'end') {
            setEndPointId(res.selectedId);
            setEndManual(res.manual);
            nextEnd = res.selectedId;
          } else if (pointDialogRole === 'closingBs') {
            setClosingBsPointId(res.selectedId);
            setClosingBsManual(res.manual);
            nextClosingBs = res.selectedId;
          }
          if (gsiMeta && (pointDialogRole === 'start' || pointDialogRole === 'end')) {
            setGsiStale(true);
          }
          if (allObservedEdges.length > 0) {
            runAutoBuildRoute({
              startId: nextStart,
              bsId: nextBs,
              endId: nextEnd,
              closingBsId: nextClosingBs,
            });
          }
        }}
        onClose={() => setPointDialogRole(null)}
      />

      {/* Interactive full-screen plan map picker */}
      <TraverseMapPickerModal
        open={mapPickerOpen}
        method={selectedMethod}
        lastStationBacksight={lastStationBacksight}
        knownPoints={points}
        fieldbookEdges={allObservedEdges}
        singleRole={mapPickerSingleRole}
        initialSelection={mapPickerInitialSelection}
        zone={zone}
        onChangeZone={handleChangeZone}
        backgroundMap={backgroundMap}
        onChangeBackgroundMap={onChangeBackgroundMap}
        onCancel={() => {
          setMapPickerOpen(false);
          setMapPickerSingleRole(null);
        }}
        onConfirm={(sel: MapPickerSelection) => {
          setStartPointId(sel.startPointId);
          if (sel.startPointId) setStartManual(null);
          setBsPointId(sel.bsPointId);
          if (sel.bsPointId) {
            setBsManual(null);
            setUseBsTempAzimuth(false);
          }
          setLastPointHintName(sel.lastPointName);
          setEndPointId(sel.endPointId);
          if (sel.endPointId) setEndManual(null);
          setClosingBsPointId(sel.closingBsPointId);
          if (sel.closingBsPointId) setClosingBsManual(null);
          setMapPickerOpen(false);
          setMapPickerSingleRole(null);
          if (allObservedEdges.length > 0) {
            runAutoBuildRoute({
              startId: sel.startPointId,
              bsId: sel.bsPointId,
              lastPtName: sel.lastPointName,
              endId: sel.endPointId,
              closingBsId: sel.closingBsPointId,
            });
          }
        }}
      />

      {/* Quick point name picker for leg toName */}
      {namePickerLegId && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="点名を選択"
          className="fixed inset-0 z-50 bg-slate-900/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setNamePickerLegId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm max-h-[75dvh] rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 flex flex-col overflow-hidden shadow-2xl pb-safe"
          >
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <div className="text-sm font-extrabold text-slate-900">点名を選択</div>
              <button
                type="button"
                onClick={() => setNamePickerLegId(null)}
                aria-label="閉じる"
                className="w-8 h-8 rounded-lg hover:bg-slate-200 flex items-center justify-center text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto scroll-touch divide-y divide-slate-200">
              {allPointNameCandidates.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  登録点・観測点がありません
                </div>
              ) : (
                allPointNameCandidates.map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => {
                      updateLeg(namePickerLegId, {toName: name});
                      setNamePickerLegId(null);
                    }}
                    className="w-full min-h-[48px] px-4 py-3 text-left text-xs font-mono font-extrabold text-slate-900 active:bg-sky-100 hover:bg-sky-50"
                  >
                    {name}
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Observation recall modal */}
      <ObsPickerModal
        open={obsPickerTarget !== null}
        title={obsPickerTarget?.kind === 'closing' ? '終端の観測を選択' : '採用する観測を選択'}
        expectedStation={obsPickerTarget?.stationName ?? ''}
        expectedBacksight={obsPickerTarget?.backsightName ?? ''}
        expectedTo={obsPickerTarget?.toName ?? ''}
        edges={allObservedEdges}
        onCancel={() => setObsPickerTarget(null)}
        onAdopt={(edge) => {
          const dms = radToDmsParts(edge.turnRad);
          if (obsPickerTarget?.kind === 'leg') {
            updateLeg(obsPickerTarget.legId, {
              toName: edge.toName,
              haDeg: dms.deg,
              haMin: dms.min,
              haSec: dms.sec,
              hd: edge.hd,
              vd: edge.vd,
              adoptedObsId: edge.id,
              adoptedFrom: {
                stationName: edge.stationName,
                backsightName: edge.backsightName,
                toName: edge.toName,
              },
              adoptedSourceLabel: `${edge.sourceLabel} ${edge.createdAt.slice(0, 16)}`,
              angleFromObs: true,
              staleWarning: false,
            });
            if (isClosedExt && legs[0]?.id === obsPickerTarget.legId) {
              setManualStartAngle(false);
            }
          } else if (obsPickerTarget?.kind === 'closing') {
            setClosingDeg(dms.deg);
            setClosingMin(dms.min);
            setClosingSec(dms.sec);
            setClosingAdoptedObsId(edge.id);
            setClosingAdoptedFrom({
              stationName: edge.stationName,
              backsightName: edge.backsightName,
              toName: edge.toName,
            });
          }
          setObsPickerTarget(null);
        }}
      />

      {/* Route confirmation modal with interactive Network Map Overlay & Adopted Observation List */}
      {showRouteConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="路線確認・網図"
          className="fixed inset-0 z-50 bg-slate-900/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowRouteConfirm(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-2xl h-[88dvh] sm:h-[82dvh] rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 flex flex-col overflow-hidden shadow-2xl pb-safe"
          >
            <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-slate-900">路線確認・網図</div>
                <div className="text-[10.5px] text-slate-600 truncate">
                  既知点 {points.length}点 · 選択観測 {allObservedEdges.length}辺（第{zone}系）
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowRouteConfirm(false)}
                aria-label="閉じる"
                className="w-8 h-8 rounded-lg hover:bg-slate-200 flex items-center justify-center text-slate-600 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-3 pt-2.5 pb-2 bg-white border-b border-slate-200 shrink-0">
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100">
                <button
                  type="button"
                  onClick={() => setRouteConfirmTab('map')}
                  className={`min-h-[34px] rounded-lg text-xs font-extrabold transition-colors ${
                    routeConfirmTab === 'map'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  網図（地図重ね）
                </button>
                <button
                  type="button"
                  onClick={() => setRouteConfirmTab('list')}
                  className={`min-h-[34px] rounded-lg text-xs font-extrabold transition-colors ${
                    routeConfirmTab === 'list'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  路線・採用観測
                </button>
              </div>
            </div>

            {routeConfirmTab === 'map' ? (
              <div className="flex-1 min-h-0">
                <TraverseNetworkMapView
                  points={preCalcNetworkMap.points}
                  edges={preCalcNetworkMap.edges}
                  zone={zone}
                  onChangeZone={handleChangeZone}
                  backgroundMap={backgroundMap}
                  onChangeBackgroundMap={onChangeBackgroundMap}
                  heightClass="h-full"
                  badgeText="計算前 網図"
                  emptyMessage="既知点または観測点を選ぶと網図が表示されます"
                />
              </div>
            ) : (
              <div className="flex-1 min-h-0 overflow-y-auto scroll-touch p-4 space-y-2.5 text-xs">
                <div className="text-slate-700 leading-relaxed">
                  {currentDiagram?.routeText}
                  {isClosedLast && (
                    <div className="text-[11px] text-sky-800 font-bold mt-1">
                      初点の角は第1辺の1回だけ使用します。
                    </div>
                  )}
                </div>
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                  {legs.map((l, idx) => {
                    const ctx = getLegContext(idx);
                    return (
                      <div key={l.id} className="px-3 py-2 bg-white space-y-0.5 font-mono">
                        <div className="font-extrabold text-slate-900">
                          {idx + 1}. {ctx.stationName || '未設定'} → {l.toName.trim() || '未設定'}
                        </div>
                        <div className="text-[11px] text-slate-600 font-sans">
                          後視：{selectedMethod === 'two_point' && idx === 0 ? 'なし' : ctx.backsightName || '未設定'}　
                          <span className={l.adoptedSourceLabel ? 'text-emerald-700 font-bold' : 'text-slate-500'}>
                            {l.adoptedSourceLabel || '手入力'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50 flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setShowRouteConfirm(false)}
                className="min-h-[40px] px-6 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-extrabold"
              >
                確認
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Re-select fieldbook observations modal */}
      {showObsSelectorModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="使用する観測点を選択"
          className="fixed inset-0 z-50 bg-slate-900/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowObsSelectorModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[88dvh] rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 flex flex-col overflow-hidden shadow-2xl pb-safe"
          >
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2 shrink-0">
              <div>
                <div className="text-sm font-extrabold text-slate-900">
                  観測日を開いて使う観測点を選択
                </div>
                <div className="text-[10.5px] font-bold text-slate-500">
                  選択中 {selectedEdgeIds.length}辺 / {selectedObservedPointNames.length}点
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowObsSelectorModal(false)}
                aria-label="閉じる"
                className="w-8 h-8 rounded-lg hover:bg-slate-200 flex items-center justify-center text-slate-600 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto scroll-touch p-3">
              <TraverseObsSelector
                summaries={fieldbookDateSummaries}
                allEdges={datedObservedEdges}
                knownPoints={points}
                selectedEdgeIds={selectedEdgeIds}
                onChangeSelectedEdgeIds={handleChangeSelectedEdgeIds}
                onOpenPlanPreview={() => setShowObsPlanModal(true)}
                defaultExpandedAll={fieldbookDateSummaries.length <= 2}
                compact
              />
            </div>
            <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setShowObsSelectorModal(false);
                  if (startPointId && selectedEdgeIds.length > 0) {
                    const idSet = new Set(selectedEdgeIds);
                    runAutoBuildRoute({
                      edges: datedObservedEdges.filter((e) => idSet.has(e.id)),
                    });
                  }
                }}
                className="min-h-[40px] px-5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-extrabold"
              >
                この選択で適用
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Observation plan map confirmation modal */}
      <TraverseObsPlanModal
        open={showObsPlanModal}
        knownPoints={points}
        allEdges={datedObservedEdges}
        selectedEdgeIds={selectedEdgeIds}
        onChangeSelectedEdgeIds={handleChangeSelectedEdgeIds}
        zone={zone}
        onChangeZone={handleChangeZone}
        backgroundMap={backgroundMap}
        onChangeBackgroundMap={onChangeBackgroundMap}
        onClose={() => setShowObsPlanModal(false)}
      />

      {/* Diagram reference sheet */}
      <TraverseDiagramModal open={showDiagrams} onClose={() => setShowDiagrams(false)} />
    </div>
  );
};
