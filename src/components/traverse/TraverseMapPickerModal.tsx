import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Check, Layers, Undo2, X} from 'lucide-react';
import type {BackgroundMapType, SurveyPoint, TraverseMethod} from '../../types/survey';
import {planeRectToLatLon} from '../../utils/japanGeo';
import {buildBgTileUrl, MAX_TILE_ZOOM_BY_TYPE} from '../../utils/offlineTileCache';
import {
  autoBuildTraverseRoute,
  buildMapPointsWithEstimates,
  type DatedObsEdge,
  type EstimatedPointPos,
} from '../../utils/traverseRouteBuilder';
import {
  IconFitAllColor,
  IconZoomInColor,
  IconZoomOutColor,
} from '../SokurimoIcons';

const TILE_SIZE = 256;
const MIN_ZOOM = 5;
const MAX_ZOOM = 20.5;

const BG_OPTIONS: Array<{id: BackgroundMapType; label: string}> = [
  {id: 'gsi_pale', label: '淡色'},
  {id: 'gsi_photo', label: '航空写真'},
  {id: 'gsi_std', label: '標準'},
  {id: 'gsi_blank', label: '白地図'},
  {id: 'osm', label: 'OSM'},
  {id: 'grid', label: 'グリッド'},
];

function latLonToNorm(latDeg: number, lonDeg: number): {nx: number; ny: number} {
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, latDeg));
  const latRad = (clampedLat * Math.PI) / 180;
  return {
    nx: (lonDeg + 180) / 360,
    ny: (1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2,
  };
}

export type MapPickRole = 'start' | 'bs' | 'lastPoint' | 'end' | 'closingBs';

export interface MapPickerSelection {
  startPointId: string;
  bsPointId: string;
  lastPointName: string;
  endPointId: string;
  closingBsPointId: string;
}

export interface TraverseMapPickerModalProps {
  open: boolean;
  method: TraverseMethod;
  lastStationBacksight: boolean;
  knownPoints: SurveyPoint[];
  fieldbookEdges: DatedObsEdge[];
  initialSelection: MapPickerSelection;
  /** If set, only pick this single role and confirm immediately upon selection/決定. */
  singleRole?: MapPickRole | null;
  zone?: number;
  onChangeZone?: (nextZone: number) => void;
  backgroundMap?: BackgroundMapType;
  onChangeBackgroundMap?: (nextMap: BackgroundMapType) => void;
  onConfirm: (selection: MapPickerSelection) => void;
  onCancel: () => void;
}

const ROLE_META: Record<
  MapPickRole,
  {label: string; badge: string; color: string; bg: string; border: string; text: string}
> = {
  start: {
    label: '始点',
    badge: '始',
    color: '#1D4ED8',
    bg: '#DBEAFE',
    border: 'border-blue-600',
    text: 'text-blue-800',
  },
  bs: {
    label: '後視点',
    badge: '後',
    color: '#059669',
    bg: '#D1FAE5',
    border: 'border-emerald-600',
    text: 'text-emerald-800',
  },
  lastPoint: {
    label: '最終点',
    badge: '終',
    color: '#0F766E',
    bg: '#CCFBF1',
    border: 'border-teal-600',
    text: 'text-teal-800',
  },
  end: {
    label: '終点',
    badge: '終',
    color: '#E11D48',
    bg: '#FFE4E6',
    border: 'border-rose-600',
    text: 'text-rose-800',
  },
  closingBs: {
    label: '前視点',
    badge: '前',
    color: '#7C3AED',
    bg: '#EDE9FE',
    border: 'border-violet-600',
    text: 'text-violet-800',
  },
};

function getRoleOrder(method: TraverseMethod, lastStationBacksight: boolean): MapPickRole[] {
  if (method === 'closed') {
    return lastStationBacksight ? ['start', 'lastPoint'] : ['start', 'bs'];
  }
  if (method === 'connecting') return ['start', 'bs', 'end', 'closingBs'];
  if (method === 'two_point') return ['start', 'end'];
  if (method === 'three_point') return ['start', 'bs', 'end'];
  return ['start', 'bs']; // open & radial
}

export const TraverseMapPickerModal: React.FC<TraverseMapPickerModalProps> = ({
  open,
  method,
  lastStationBacksight,
  knownPoints,
  fieldbookEdges,
  initialSelection,
  singleRole = null,
  zone = 2,
  onChangeZone,
  backgroundMap,
  onChangeBackgroundMap,
  onConfirm,
  onCancel,
}) => {
  const roleOrder = useMemo(
    () => (singleRole ? [singleRole] : getRoleOrder(method, lastStationBacksight)),
    [method, lastStationBacksight, singleRole]
  );

  const [draft, setDraft] = useState<MapPickerSelection>(initialSelection);
  const [activeStepIdx, setActiveStepIdx] = useState<number>(0);
  const [historyStack, setHistoryStack] = useState<MapPickerSelection[]>([]);
  const [candidates, setCandidates] = useState<EstimatedPointPos[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Background map layer state
  const [localBg, setLocalBg] = useState<BackgroundMapType>(backgroundMap ?? 'gsi_pale');
  const [tileOpacity, setTileOpacity] = useState<number>(0.85);
  const [layersOpen, setLayersOpen] = useState(false);
  const activeBg: BackgroundMapType = backgroundMap ?? localBg;
  const setBg = (next: BackgroundMapType) => {
    setLocalBg(next);
    onChangeBackgroundMap?.(next);
  };

  // Zoom-invariant normalized Web Mercator center (prevents zoom drift)
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [viewSize, setViewSize] = useState({w: 360, h: 460});
  const [normCenter, setNormCenter] = useState<{nx: number; ny: number}>(() =>
    latLonToNorm(36.0, 139.833)
  );
  const [mapZoom, setMapZoom] = useState<number>(15);
  const hasFittedRef = useRef(false);
  const hasMeasuredRef = useRef(false);

  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    origNx: number;
    origNy: number;
  }>({active: false, moved: false, startX: 0, startY: 0, origNx: 0.5, origNy: 0.5});
  const pinchRef = useRef<{
    active: boolean;
    startDist: number;
    startZoom: number;
    focusNx: number;
    focusNy: number;
  }>({active: false, startDist: 0, startZoom: 15, focusNx: 0.5, focusNy: 0.5});
  const pointersRef = useRef<Map<number, {x: number; y: number}>>(new Map());

  const wasOpenRef = useRef(false);
  const prevConfigKeyRef = useRef('');

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      prevConfigKeyRef.current = '';
      hasFittedRef.current = false;
      hasMeasuredRef.current = false;
      return;
    }
    const configKey = `${method}|${lastStationBacksight ? 1 : 0}|${singleRole ?? ''}`;
    if (wasOpenRef.current && prevConfigKeyRef.current === configKey) {
      return;
    }
    wasOpenRef.current = true;
    prevConfigKeyRef.current = configKey;
    hasFittedRef.current = false;
    setDraft(initialSelection);
    setHistoryStack([]);
    setCandidates(null);
    setNotice(null);
    setLayersOpen(false);
    if (singleRole) {
      setActiveStepIdx(0);
    } else {
      const order = getRoleOrder(method, lastStationBacksight);
      const firstEmpty = order.findIndex((r) => {
        if (r === 'start') return !initialSelection.startPointId;
        if (r === 'bs') return !initialSelection.bsPointId;
        if (r === 'lastPoint') return !initialSelection.lastPointName;
        if (r === 'end') return !initialSelection.endPointId;
        return !initialSelection.closingBsPointId;
      });
      setActiveStepIdx(firstEmpty >= 0 ? firstEmpty : 0);
    }
  }, [open, initialSelection, method, lastStationBacksight, singleRole]);

  // Measure container
  useEffect(() => {
    if (!open || !containerRef.current) return;
    const el = containerRef.current;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        hasMeasuredRef.current = true;
        setViewSize({w: rect.width, h: rect.height});
      }
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [open]);

  // Android back cancels without modifying selection
  useEffect(() => {
    if (!open) return;
    const onBack = (e: Event) => {
      e.preventDefault();
      if (candidates) {
        setCandidates(null);
      } else {
        onCancel();
      }
    };
    window.addEventListener('s5-android-back', onBack);
    return () => window.removeEventListener('s5-android-back', onBack);
  }, [open, candidates, onCancel]);

  const mapPoints = useMemo(
    () => buildMapPointsWithEstimates(knownPoints, fieldbookEdges),
    [knownPoints, fieldbookEdges]
  );

  const pointByName = useMemo(() => {
    const m = new Map<string, EstimatedPointPos>();
    for (const p of mapPoints) m.set(p.name, p);
    return m;
  }, [mapPoints]);

  const getRoleName = (sel: MapPickerSelection, role: MapPickRole): string => {
    if (role === 'start') return knownPoints.find((p) => p.id === sel.startPointId)?.name ?? '';
    if (role === 'bs') return knownPoints.find((p) => p.id === sel.bsPointId)?.name ?? '';
    if (role === 'lastPoint') return sel.lastPointName;
    if (role === 'end') return knownPoints.find((p) => p.id === sel.endPointId)?.name ?? '';
    return knownPoints.find((p) => p.id === sel.closingBsPointId)?.name ?? '';
  };

  const getRoleId = (sel: MapPickerSelection, role: MapPickRole): string => {
    if (role === 'start') return sel.startPointId;
    if (role === 'bs') return sel.bsPointId;
    if (role === 'end') return sel.endPointId;
    if (role === 'closingBs') return sel.closingBsPointId;
    return '';
  };

  const isRoleFilled = (sel: MapPickerSelection, role: MapPickRole): boolean => {
    if (role === 'lastPoint') return Boolean(sel.lastPointName.trim());
    return Boolean(getRoleId(sel, role));
  };

  // Bounds & Web Mercator coordinate transform (Japanese survey X=North/up, Y=East/right)
  const geoPoints = useMemo(
    () =>
      mapPoints.map((pt) => ({
        name: pt.name,
        x: pt.x,
        y: pt.y,
        geo: planeRectToLatLon(pt.x, pt.y, zone),
      })),
    [mapPoints, zone]
  );

  const looksLikeLocalCoords = useMemo(() => {
    if (mapPoints.length === 0) return false;
    return mapPoints.every((p) => Math.abs(p.x) < 5000 && Math.abs(p.y) < 5000);
  }, [mapPoints]);

  const computeFitView = useCallback(
    (w: number, h: number) => {
      if (geoPoints.length === 0) {
        return {center: latLonToNorm(36.0, 139.833), zoom: 15};
      }
      const norms = geoPoints.map((p) => latLonToNorm(p.geo.lat, p.geo.lon));
      const minNx = Math.min(...norms.map((n) => n.nx));
      const maxNx = Math.max(...norms.map((n) => n.nx));
      const minNy = Math.min(...norms.map((n) => n.ny));
      const maxNy = Math.max(...norms.map((n) => n.ny));
      const center = {nx: (minNx + maxNx) / 2, ny: (minNy + maxNy) / 2};
      const spanNx = maxNx - minNx;
      const spanNy = maxNy - minNy;
      if (geoPoints.length === 1 || (spanNx < 1e-9 && spanNy < 1e-9)) {
        return {center, zoom: 17};
      }
      const pad = 64;
      const availW = Math.max(80, w - pad * 2);
      const availH = Math.max(80, h - pad * 2);
      const zx = spanNx > 0 ? Math.log2(availW / (TILE_SIZE * spanNx)) : MAX_ZOOM;
      const zy = spanNy > 0 ? Math.log2(availH / (TILE_SIZE * spanNy)) : MAX_ZOOM;
      return {center, zoom: Math.min(18.5, Math.max(MIN_ZOOM, Math.min(zx, zy)))};
    },
    [geoPoints]
  );

  const handleFitAll = useCallback(() => {
    const fit = computeFitView(viewSize.w, viewSize.h);
    setNormCenter(fit.center);
    setMapZoom(fit.zoom);
  }, [computeFitView, viewSize.w, viewSize.h]);

  const prevZoneRef = useRef(zone);
  useEffect(() => {
    if (!open || geoPoints.length === 0) return;
    if (!hasMeasuredRef.current) return;
    if (!hasFittedRef.current || prevZoneRef.current !== zone) {
      hasFittedRef.current = true;
      prevZoneRef.current = zone;
      const fit = computeFitView(viewSize.w, viewSize.h);
      setNormCenter(fit.center);
      setMapZoom(fit.zoom);
    }
  }, [open, geoPoints.length, zone, viewSize.w, viewSize.h, computeFitView]);

  const worldSize = TILE_SIZE * Math.pow(2, mapZoom);
  const centerWx = normCenter.nx * worldSize;
  const centerWy = normCenter.ny * worldSize;

  const projection = useMemo(() => {
    const toScreen = (x: number, y: number) => {
      const geo = planeRectToLatLon(x, y, zone);
      const n = latLonToNorm(geo.lat, geo.lon);
      return {
        sx: viewSize.w / 2 + (n.nx * worldSize - centerWx),
        sy: viewSize.h / 2 + (n.ny * worldSize - centerWy),
      };
    };
    return {toScreen};
  }, [zone, worldSize, viewSize.w, viewSize.h, centerWx, centerWy]);

  const zoomAtScreenPoint = (nextZoomRaw: number, screenX: number, screenY: number) => {
    const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoomRaw));
    if (nextZoom === mapZoom) return;
    const newWorldSize = TILE_SIZE * Math.pow(2, nextZoom);
    const focusNx = normCenter.nx + (screenX - viewSize.w / 2) / worldSize;
    const focusNy = normCenter.ny + (screenY - viewSize.h / 2) / worldSize;
    setMapZoom(nextZoom);
    setNormCenter({
      nx: focusNx - (screenX - viewSize.w / 2) / newWorldSize,
      ny: focusNy - (screenY - viewSize.h / 2) / newWorldSize,
    });
  };

  const visibleTiles = useMemo(() => {
    if (!open || activeBg === 'grid') return [];
    const maxTileZ = MAX_TILE_ZOOM_BY_TYPE[activeBg] ?? 18;
    const tileZ = Math.min(maxTileZ, Math.max(MIN_ZOOM, Math.round(mapZoom)));
    const tileScale = Math.pow(2, mapZoom - tileZ);
    const renderedSize = TILE_SIZE * tileScale;
    const n = Math.pow(2, tileZ);

    const leftWorld = centerWx - viewSize.w / 2;
    const topWorld = centerWy - viewSize.h / 2;
    const rightWorld = leftWorld + viewSize.w;
    const bottomWorld = topWorld + viewSize.h;

    const txMin = Math.max(0, Math.floor(leftWorld / renderedSize));
    const txMax = Math.min(n - 1, Math.floor(rightWorld / renderedSize));
    const tyMin = Math.max(0, Math.floor(topWorld / renderedSize));
    const tyMax = Math.min(n - 1, Math.floor(bottomWorld / renderedSize));

    const tiles: Array<{key: string; url: string; left: number; top: number; size: number}> = [];
    const maxCount = 64;
    for (let ty = tyMin; ty <= tyMax; ty++) {
      for (let tx = txMin; tx <= txMax; tx++) {
        if (tiles.length >= maxCount) break;
        const url = buildBgTileUrl(activeBg, tileZ, tx, ty);
        if (!url) continue;
        tiles.push({
          key: `${activeBg}_${tileZ}_${tx}_${ty}`,
          url,
          left: -leftWorld + tx * renderedSize,
          top: -topWorld + ty * renderedSize,
          size: renderedSize + 0.6,
        });
      }
      if (tiles.length >= maxCount) break;
    }
    return tiles;
  }, [open, activeBg, mapZoom, centerWx, centerWy, viewSize.w, viewSize.h]);

  // Unique fieldbook edge pairs for faint network overlay
  const fieldbookPairs = useMemo(() => {
    const seen = new Set<string>();
    const pairs: Array<{from: string; to: string; isRound: boolean}> = [];
    for (const e of fieldbookEdges) {
      if (!e.stationName || !e.toName || e.stationName === e.toName) continue;
      const key = `${e.stationName}=>${e.toName}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push({from: e.stationName, to: e.toName, isRound: e.source === 'round'});
    }
    return pairs;
  }, [fieldbookEdges]);

  // Live auto-route preview inside map
  const routePreview = useMemo(() => {
    const startName = getRoleName(draft, 'start');
    if (!startName) return null;
    const bsName = getRoleName(draft, 'bs');
    const lastPointName = getRoleName(draft, 'lastPoint');
    const endName = getRoleName(draft, 'end');
    const closingBsName = getRoleName(draft, 'closingBs');
    if (
      (method === 'connecting' || method === 'two_point' || method === 'three_point') &&
      !endName
    ) {
      return null;
    }
    return autoBuildTraverseRoute({
      method,
      lastStationBacksight,
      startName,
      bsName,
      lastPointName,
      endName,
      closingBsName,
      edges: fieldbookEdges,
    });
  }, [draft, method, lastStationBacksight, fieldbookEdges, knownPoints]);

  if (!open) return null;

  const activeRole = roleOrder[Math.min(activeStepIdx, roleOrder.length - 1)];
  const activeMeta = ROLE_META[activeRole];
  const allRequiredFilled = roleOrder.every((r) =>
    r === 'lastPoint' ? true : isRoleFilled(draft, r)
  );

  const isPointSelectableForRole = (pt: EstimatedPointPos, role: MapPickRole): {ok: boolean; reason?: string} => {
    if (role !== 'lastPoint' && !pt.isKnown) {
      return {ok: false, reason: '座標未登録の観測点は選べません（既知点を選択）'};
    }
    // Disallow duplicate roles
    for (const r of roleOrder) {
      if (r === role) continue;
      const existingName = getRoleName(draft, r);
      if (existingName && existingName === pt.name) {
        return {ok: false, reason: `すでに${ROLE_META[r].label}に選択されています`};
      }
    }
    // Also check roles outside singleRole mode
    if (singleRole) {
      const fullOrder = getRoleOrder(method, lastStationBacksight);
      for (const r of fullOrder) {
        if (r === role) continue;
        const existingName = getRoleName(draft, r);
        if (existingName && existingName === pt.name) {
          return {ok: false, reason: `すでに${ROLE_META[r].label}に選択されています`};
        }
      }
    }
    return {ok: true};
  };

  const applySelectedPoint = (pt: EstimatedPointPos) => {
    const check = isPointSelectableForRole(pt, activeRole);
    if (!check.ok) {
      setNotice(check.reason ?? 'この点は選択できません');
      return;
    }
    setNotice(null);
    setCandidates(null);
    setHistoryStack((prev) => [...prev, draft]);

    const next: MapPickerSelection = {...draft};
    if (activeRole === 'start' && pt.point) next.startPointId = pt.point.id;
    else if (activeRole === 'bs' && pt.point) next.bsPointId = pt.point.id;
    else if (activeRole === 'lastPoint') next.lastPointName = pt.name;
    else if (activeRole === 'end' && pt.point) next.endPointId = pt.point.id;
    else if (activeRole === 'closingBs' && pt.point) next.closingBsPointId = pt.point.id;

    setDraft(next);

    if (!singleRole && activeStepIdx < roleOrder.length - 1) {
      setActiveStepIdx(activeStepIdx + 1);
    }
  };

  const handleUndo = () => {
    if (historyStack.length === 0) return;
    const prev = historyStack[historyStack.length - 1];
    setHistoryStack((s) => s.slice(0, -1));
    setDraft(prev);
    if (!singleRole && activeStepIdx > 0) {
      setActiveStepIdx(activeStepIdx - 1);
    }
    setNotice(null);
  };

  const handleTapAt = (clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const tx = clientX - rect.left;
    const ty = clientY - rect.top;

    // Hit radius >= 28px in screen pixels
    const hitRadius = 32;
    const hits: Array<{pt: EstimatedPointPos; dist: number}> = [];
    for (const pt of mapPoints) {
      const {sx, sy} = projection.toScreen(pt.x, pt.y);
      const d = Math.hypot(sx - tx, sy - ty);
      if (d <= hitRadius) {
        hits.push({pt, dist: d});
      }
    }
    hits.sort((a, b) => a.dist - b.dist);

    if (hits.length === 0) return;
    if (hits.length === 1) {
      applySelectedPoint(hits[0].pt);
      return;
    }
    // Disambiguate nearby points (preferring selectable ones first)
    const selectableHits = hits.filter((h) => isPointSelectableForRole(h.pt, activeRole).ok);
    if (selectableHits.length === 1) {
      applySelectedPoint(selectableHits[0].pt);
      return;
    }
    setCandidates(hits.map((h) => h.pt));
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture errors on browsers/webviews that disallow it
    }
    pointersRef.current.set(e.pointerId, {x: e.clientX, y: e.clientY});

    if (pointersRef.current.size === 2) {
      const rect = containerRef.current?.getBoundingClientRect();
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2 - (rect?.left ?? 0);
      const midY = (pts[0].y + pts[1].y) / 2 - (rect?.top ?? 0);
      pinchRef.current = {
        active: true,
        startDist: dist,
        startZoom: mapZoom,
        focusNx: normCenter.nx + (midX - viewSize.w / 2) / worldSize,
        focusNy: normCenter.ny + (midY - viewSize.h / 2) / worldSize,
      };
      dragRef.current.active = false;
      dragRef.current.moved = true;
      return;
    }

    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      origNx: normCenter.nx,
      origNy: normCenter.ny,
    };
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, {x: e.clientX, y: e.clientY});

    if (pinchRef.current.active && pointersRef.current.size >= 2) {
      const rect = containerRef.current?.getBoundingClientRect();
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2 - (rect?.left ?? 0);
      const midY = (pts[0].y + pts[1].y) / 2 - (rect?.top ?? 0);
      if (pinchRef.current.startDist > 5) {
        const nextZoom = Math.min(
          MAX_ZOOM,
          Math.max(MIN_ZOOM, pinchRef.current.startZoom + Math.log2(dist / pinchRef.current.startDist))
        );
        const newWorldSize = TILE_SIZE * Math.pow(2, nextZoom);
        setMapZoom(nextZoom);
        setNormCenter({
          nx: pinchRef.current.focusNx - (midX - viewSize.w / 2) / newWorldSize,
          ny: pinchRef.current.focusNy - (midY - viewSize.h / 2) / newWorldSize,
        });
      }
      return;
    }

    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      if (Math.hypot(dx, dy) >= 10) {
        dragRef.current.moved = true;
      }
      if (dragRef.current.moved) {
        setNormCenter({
          nx: dragRef.current.origNx - dx / worldSize,
          ny: dragRef.current.origNy - dy / worldSize,
        });
      }
    }
  };

  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors if capture was already dropped
    }
    const wasPinching = pinchRef.current.active;
    const wasMoved = dragRef.current.moved;
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchRef.current.active = false;
    }
    if (pointersRef.current.size === 0) {
      dragRef.current.active = false;
      if (!wasPinching && !wasMoved) {
        handleTapAt(e.clientX, e.clientY);
      }
    }
  };

  // Determine which role badge each point currently holds
  const assignedRolesByName = new Map<string, MapPickRole>();
  const displayOrder = getRoleOrder(method, lastStationBacksight);
  for (const r of displayOrder) {
    const name = getRoleName(draft, r);
    if (name) assignedRolesByName.set(name, r);
  }

  const startPos = pointByName.get(getRoleName(draft, 'start'));
  const bsPos = pointByName.get(getRoleName(draft, 'bs'));
  const endPos = pointByName.get(getRoleName(draft, 'end'));
  const closingBsPos = pointByName.get(getRoleName(draft, 'closingBs'));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="平面図で点を選択"
      className="fixed inset-0 z-50 bg-white flex flex-col overflow-hidden"
    >
      {/* Top Bar: Step Prompt + Selected Chips */}
      <div className="shrink-0 bg-slate-900 text-white px-3 pt-2.5 pb-2.5 space-y-2 shadow-md">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-base font-extrabold leading-tight flex items-center gap-2">
              <span
                className="inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-black text-white shrink-0"
                style={{backgroundColor: activeMeta.color}}
              >
                {activeMeta.badge}
              </span>
              <span className="truncate">
                {singleRole
                  ? `${activeMeta.label}をタップ`
                  : `${activeStepIdx + 1}/${roleOrder.length} ${activeMeta.label}をタップ`}
              </span>
            </div>
            <div className="text-[11px] text-slate-300 mt-0.5">
              {activeRole === 'lastPoint'
                ? '既知点または観測点をタップ（任意）'
                : '既知点（△）のみ選択できます'}
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="閉じる"
            className="w-9 h-9 rounded-lg bg-slate-800 hover:bg-slate-700 text-white flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Role Chips (tap to re-pick just that point) */}
        <div className="flex flex-wrap gap-1.5">
          {roleOrder.map((r, idx) => {
            const meta = ROLE_META[r];
            const name = getRoleName(draft, r);
            const active = idx === activeStepIdx;
            return (
              <button
                key={r}
                type="button"
                onClick={() => {
                  setActiveStepIdx(idx);
                  setNotice(null);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border flex items-center gap-1 transition-all ${
                  active
                    ? 'bg-white text-slate-950 border-white shadow'
                    : name
                    ? 'bg-slate-800 text-white border-slate-600'
                    : 'bg-slate-800/50 text-slate-300 border-slate-700 border-dashed'
                }`}
              >
                <span
                  className="inline-flex items-center justify-center w-4 h-4 rounded-full text-[10px] font-black text-white"
                  style={{backgroundColor: meta.color}}
                >
                  {meta.badge}
                </span>
                <span>{meta.label}:</span>
                <span className="font-mono">{name || '未選択'}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Notice Strip */}
      {(notice ||
        routePreview?.warning ||
        knownPoints.length === 0 ||
        fieldbookEdges.length === 0) && (
        <div
          className={`shrink-0 px-3 py-1.5 text-[11px] font-bold border-b ${
            notice || knownPoints.length === 0 || fieldbookEdges.length === 0
              ? 'bg-amber-50 text-amber-900 border-amber-200'
              : 'bg-slate-50 text-slate-600 border-slate-200'
          }`}
        >
          {notice ||
            (knownPoints.length === 0
              ? '座標帳に既知点が登録されていません。先に既知点を登録してください。'
              : fieldbookEdges.length === 0
              ? '選択した観測データがありません（既知点のみ表示しています）。'
              : routePreview?.warning)}
        </div>
      )}

      {/* Interactive Map + SVG Canvas */}
      <div
        ref={containerRef}
        onWheel={(e) => {
          e.preventDefault();
          const rect = containerRef.current?.getBoundingClientRect();
          const sx = rect ? e.clientX - rect.left : viewSize.w / 2;
          const sy = rect ? e.clientY - rect.top : viewSize.h / 2;
          zoomAtScreenPoint(mapZoom + (e.deltaY < 0 ? 0.5 : -0.5), sx, sy);
        }}
        className="flex-1 min-h-0 relative bg-[#F8FAFC] overflow-hidden touch-none select-none"
      >
        {/* Background tile layer */}
        {activeBg !== 'grid' ? (
          <div className="absolute inset-0 pointer-events-none" style={{opacity: tileOpacity}}>
            {visibleTiles.map((t) => (
              <img
                key={t.key}
                src={t.url}
                alt=""
                draggable={false}
                className="absolute max-w-none"
                style={{
                  left: `${t.left}px`,
                  top: `${t.top}px`,
                  width: `${t.size}px`,
                  height: `${t.size}px`,
                }}
              />
            ))}
          </div>
        ) : (
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              backgroundImage:
                'linear-gradient(to right, rgba(148,163,184,0.22) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.22) 1px, transparent 1px)',
              backgroundSize: '40px 40px',
            }}
          />
        )}

        <svg
          width={viewSize.w}
          height={viewSize.h}
          className="relative z-[1] block w-full h-full cursor-grab active:cursor-grabbing"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <defs>
            <marker id="mp-edge-arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4.5" markerHeight="4.5" orient="auto">
              <path d="M 0 1 L 9 5 L 0 9 z" fill="#94A3B8" />
            </marker>
            <marker id="mp-route-arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M 0 1 L 9.5 5 L 0 9 z" fill="#0F766E" />
            </marker>
            <marker id="mp-bs-arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto">
              <path d="M 0 1 L 9 5 L 0 9 z" fill="#059669" />
            </marker>
            <marker id="mp-fore-arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto">
              <path d="M 0 1 L 9 5 L 0 9 z" fill="#7C3AED" />
            </marker>
          </defs>

          {/* Subtle north arrow */}
          <g transform="translate(20, 28)">
            <circle cx="0" cy="0" r="14" fill="#FFFFFF" fillOpacity="0.88" stroke="#CBD5E1" strokeWidth="1" />
            <line x1="0" y1="8" x2="0" y2="-4" stroke="#0F172A" strokeWidth="2" />
            <polygon points="0,-9 -3.5,-2.5 3.5,-2.5" fill="#0F172A" />
            <text x="0" y="12.5" textAnchor="middle" fontSize="6.5" fontWeight="900" fill="#0F172A">
              N
            </text>
          </g>

          {/* Observed edges from selected fieldbook date(s) (matching SurveyPlanMap rays) */}
          {fieldbookPairs.map((pair, idx) => {
            const a = pointByName.get(pair.from);
            const b = pointByName.get(pair.to);
            if (!a || !b) return null;
            const p1 = projection.toScreen(a.x, a.y);
            const p2 = projection.toScreen(b.x, b.y);
            return (
              <line
                key={`fe_${idx}`}
                x1={p1.sx}
                y1={p1.sy}
                x2={p2.sx}
                y2={p2.sy}
                stroke={pair.isRound ? '#475569' : '#94A3B8'}
                strokeWidth={pair.isRound ? 1.35 : 1.1}
                strokeDasharray="5 4"
                strokeLinecap="round"
                strokeOpacity={0.78}
                markerEnd="url(#mp-edge-arr)"
              />
            );
          })}

          {/* Dashed reference lines: Start->BS and End->ClosingBS */}
          {startPos && bsPos && (() => {
            const p1 = projection.toScreen(startPos.x, startPos.y);
            const p2 = projection.toScreen(bsPos.x, bsPos.y);
            return (
              <line
                x1={p1.sx}
                y1={p1.sy}
                x2={p2.sx}
                y2={p2.sy}
                stroke="#059669"
                strokeWidth="2.4"
                strokeDasharray="6 4"
                markerEnd="url(#mp-bs-arr)"
              />
            );
          })()}
          {endPos && closingBsPos && (() => {
            const p1 = projection.toScreen(endPos.x, endPos.y);
            const p2 = projection.toScreen(closingBsPos.x, closingBsPos.y);
            return (
              <line
                x1={p1.sx}
                y1={p1.sy}
                x2={p2.sx}
                y2={p2.sy}
                stroke="#7C3AED"
                strokeWidth="2.4"
                strokeDasharray="6 4"
                markerEnd="url(#mp-fore-arr)"
              />
            );
          })()}

          {/* Auto-assembled route preview with numbered segments */}
          {routePreview && routePreview.edges.length > 0 &&
            routePreview.edges.map((edge, idx) => {
              const a = pointByName.get(edge.stationName);
              const b = pointByName.get(edge.toName);
              if (!a || !b) return null;
              const p1 = projection.toScreen(a.x, a.y);
              const p2 = projection.toScreen(b.x, b.y);
              const mx = (p1.sx + p2.sx) / 2;
              const my = (p1.sy + p2.sy) / 2;
              return (
                <g key={`rp_${idx}`}>
                  <line
                    x1={p1.sx}
                    y1={p1.sy}
                    x2={p2.sx}
                    y2={p2.sy}
                    stroke="#0F766E"
                    strokeWidth="3.2"
                    markerEnd="url(#mp-route-arr)"
                  />
                  <circle cx={mx} cy={my} r="8.5" fill="#0F766E" stroke="#FFFFFF" strokeWidth="1.5" />
                  <text
                    x={mx}
                    y={my + 3.5}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontWeight="900"
                    fill="#FFFFFF"
                  >
                    {idx + 1}
                  </text>
                </g>
              );
            })}

          {/* All Points (exact SurveyPlanMap marker sizes & label typography) */}
          {mapPoints.map((pt) => {
            const {sx, sy} = projection.toScreen(pt.x, pt.y);
            const assigned = assignedRolesByName.get(pt.name);
            const roleMeta = assigned ? ROLE_META[assigned] : null;
            const selectable = isPointSelectableForRole(pt, activeRole).ok;
            const labelOffsetY = pt.isKnown || roleMeta ? 19 : 16;

            return (
              <g
                key={`pt_${pt.name}`}
                transform={`translate(${sx},${sy})`}
                opacity={selectable || roleMeta ? 1 : 0.45}
              >
                {/* Role halo ring */}
                {roleMeta && (
                  <circle
                    r="11.5"
                    fill={roleMeta.color}
                    fillOpacity={0.22}
                    stroke={roleMeta.color}
                    strokeWidth="2.2"
                  />
                )}
                {pt.isKnown ? (
                  <polygon
                    points={roleMeta ? '0,-7 6.2,4.8 -6.2,4.8' : '0,-6 5.2,4.2 -5.2,4.2'}
                    fill={roleMeta ? roleMeta.color : '#B45309'}
                    stroke="#FFFFFF"
                    strokeWidth={roleMeta ? 1.3 : 1.2}
                    strokeLinejoin="round"
                  />
                ) : (
                  <circle
                    r={roleMeta ? 4.2 : 3.4}
                    fill={roleMeta ? roleMeta.color : '#0F172A'}
                    stroke="#FFFFFF"
                    strokeWidth="1.3"
                  />
                )}
                {roleMeta && (
                  <text
                    x="11"
                    y="-9"
                    textAnchor="middle"
                    fontSize="10.5"
                    fontWeight="800"
                    fontFamily='"JetBrains Mono", "Plus Jakarta Sans", "Noto Sans JP", sans-serif'
                    fill={roleMeta.color}
                    stroke="rgba(255,255,255,0.92)"
                    strokeWidth="2.6"
                    strokeLinejoin="round"
                    paintOrder="stroke"
                  >
                    {roleMeta.badge}
                  </text>
                )}
                <text
                  x="0"
                  y={labelOffsetY}
                  textAnchor="middle"
                  fontSize={roleMeta ? 15.5 : 14}
                  fontWeight="700"
                  fontFamily='"JetBrains Mono", "Plus Jakarta Sans", "Noto Sans JP", sans-serif'
                  letterSpacing="0.01em"
                  fill={roleMeta ? roleMeta.color : pt.isKnown ? '#0F172A' : '#334155'}
                  stroke="rgba(255,255,255,0.92)"
                  strokeWidth="2.8"
                  strokeLinejoin="round"
                  paintOrder="stroke"
                >
                  {pt.name}
                </text>
              </g>
            );
          })}
        </svg>

        {/* Empty state */}
        {mapPoints.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center p-6 pointer-events-none">
            <div className="bg-white/95 border border-slate-200 rounded-xl px-4 py-3 text-center text-xs font-bold text-slate-600 shadow-sm">
              既知点・観測点がありません。先に座標帳へ既知点を登録してください。
            </div>
          </div>
        )}

        {/* Top-right Map Layer Toggle & Fit All (matching SurveyPlanMap layout) */}
        <div className="absolute top-2.5 right-2 z-[3] flex flex-col items-end gap-1.5">
          <button
            type="button"
            onClick={() => setLayersOpen((v) => !v)}
            aria-label="背景地図・レイヤー"
            title="背景地図・レイヤー"
            className={`w-9 h-9 rounded-xl border shadow-md flex items-center justify-center shrink-0 ${
              layersOpen
                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                : 'bg-white/95 border-amber-300 text-slate-900 hover:bg-[#FEF9C3]'
            }`}
          >
            <Layers className="w-4 h-4 shrink-0" />
          </button>
          <button
            type="button"
            onClick={handleFitAll}
            aria-label="全体表示"
            title="全体表示"
            className="w-9 h-9 rounded-xl border border-amber-300 bg-white/95 hover:bg-[#FEF9C3] text-slate-900 shadow-md flex items-center justify-center shrink-0"
          >
            <IconFitAllColor className="w-4 h-4 shrink-0" />
          </button>

          {layersOpen && (
            <div className="bg-white/97 backdrop-blur-xs border-2 border-[#EAB308] rounded-xl p-2.5 shadow-2xl space-y-2 w-56">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-extrabold text-slate-900">背景地図</span>
                <button
                  type="button"
                  onClick={() => setLayersOpen(false)}
                  aria-label="閉じる"
                  className="p-0.5 text-slate-500 hover:text-slate-900"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1">
                {BG_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setBg(opt.id)}
                    className={`py-1.5 px-1 rounded-lg border text-[10.5px] font-extrabold transition-colors ${
                      activeBg === opt.id
                        ? 'bg-sky-700 border-sky-800 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-sky-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {activeBg !== 'grid' && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] font-bold text-slate-600">
                    <span>地図の濃さ</span>
                    <span className="font-mono">{Math.round(tileOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.25}
                    max={1}
                    step={0.05}
                    value={tileOpacity}
                    onChange={(e) => setTileOpacity(parseFloat(e.target.value))}
                    className="w-full accent-sky-700 h-1.5"
                  />
                </div>
              )}
              {onChangeZone && (
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200">
                  <span className="text-[10px] font-bold text-slate-600 shrink-0">座標系</span>
                  <select
                    value={zone}
                    onChange={(e) => onChangeZone(Number(e.target.value))}
                    className="h-7 px-1.5 rounded border border-slate-300 bg-white text-[11px] font-bold text-slate-900"
                  >
                    {Array.from({length: 19}, (_, i) => i + 1).map((z) => (
                      <option key={z} value={z}>
                        第{z}系
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom-LEFT Zoom Controls (matching SurveyPlanMap layout) */}
        <div className="absolute left-2 bottom-7 z-[3] flex flex-col items-start gap-1.5">
          <button
            type="button"
            onClick={() => zoomAtScreenPoint(mapZoom + 0.75, viewSize.w / 2, viewSize.h / 2)}
            aria-label="拡大"
            title="拡大"
            className="w-11 h-11 flex items-center justify-center rounded-xl border-2 border-amber-300 bg-white/95 text-slate-900 shadow-lg hover:bg-[#FEF9C3] active:bg-[#FEF08A] shrink-0"
          >
            <IconZoomInColor className="w-5 h-5 pointer-events-none" />
          </button>
          <button
            type="button"
            onClick={() => zoomAtScreenPoint(mapZoom - 0.75, viewSize.w / 2, viewSize.h / 2)}
            aria-label="縮小"
            title="縮小"
            className="w-11 h-11 flex items-center justify-center rounded-xl border-2 border-amber-300 bg-white/95 text-slate-900 shadow-lg hover:bg-[#FEF9C3] active:bg-[#FEF08A] shrink-0"
          >
            <IconZoomOutColor className="w-5 h-5 pointer-events-none" />
          </button>
        </div>

        {/* Bottom-RIGHT Legend + Local Coord Hint */}
        <div className="absolute right-2.5 bottom-7 z-[2] flex flex-col gap-1 items-end pointer-events-none max-w-[calc(100%-70px)]">
          {looksLikeLocalCoords && activeBg !== 'grid' && mapPoints.length > 0 && (
            <div className="bg-amber-50/95 border border-amber-300 rounded-md px-2 py-0.5 text-[9.5px] font-bold text-amber-900 shadow-2xs">
              任意座標のため第{zone}系原点付近に表示中
            </div>
          )}
          <div className="bg-white/92 border border-slate-200 rounded-lg px-2.5 py-1.5 text-[10px] font-bold text-slate-700 flex items-center gap-2.5 shadow-sm">
            <span className="inline-flex items-center gap-1">
              <span className="inline-block w-0 h-0 border-l-[4px] border-l-transparent border-r-[4px] border-r-transparent border-b-[7px] border-b-[#B45309]" />
              既知点
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="inline-block w-2 h-2 rounded-full bg-slate-900" />
              観測点
            </span>
          </div>
        </div>

        {/* Map Attribution */}
        {activeBg !== 'grid' && (
          <div className="absolute inset-x-0 bottom-0 z-[2] bg-white/80 px-2 py-0.5 text-[9px] text-slate-600 text-right pointer-events-none">
            {activeBg === 'osm' ? '© OpenStreetMap contributors' : '出典：国土地理院'} · 第{zone}系
          </div>
        )}

        {/* Nearby point disambiguation popup */}
        {candidates && (
          <div
            className="absolute inset-x-3 bottom-16 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-80 bg-white rounded-2xl border border-slate-300 shadow-2xl overflow-hidden z-10"
          >
            <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-extrabold text-slate-900">
                近くの点を選択（{activeMeta.label}）
              </span>
              <button
                type="button"
                onClick={() => setCandidates(null)}
                className="p-1 text-slate-500 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-48 overflow-y-auto divide-y divide-slate-200">
              {candidates.map((pt) => {
                const check = isPointSelectableForRole(pt, activeRole);
                return (
                  <button
                    key={pt.name}
                    type="button"
                    disabled={!check.ok}
                    onClick={() => applySelectedPoint(pt)}
                    className="w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 text-xs hover:bg-sky-50 disabled:opacity-45 disabled:hover:bg-white"
                  >
                    <span className="font-mono font-extrabold text-slate-900">{pt.name}</span>
                    <span className="text-[10.5px] font-bold text-slate-500">
                      {check.ok ? (pt.isKnown ? '既知点' : '観測点') : check.reason}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Action Bar */}
      <div className="shrink-0 bg-white border-t border-slate-300 px-3 py-2.5 pb-safe">
        <div className="max-w-3xl mx-auto grid grid-cols-3 gap-2">
          <button
            type="button"
            disabled={historyStack.length === 0}
            onClick={handleUndo}
            className="min-h-[44px] rounded-xl border border-slate-300 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-900 text-xs font-extrabold flex items-center justify-center gap-1"
          >
            <Undo2 className="w-4 h-4" />
            <span>1つ戻る</span>
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-extrabold"
          >
            キャンセル
          </button>
          <button
            type="button"
            disabled={!allRequiredFilled}
            onClick={() => onConfirm(draft)}
            className="min-h-[44px] rounded-xl bg-sky-700 hover:bg-sky-800 disabled:bg-slate-300 disabled:text-slate-500 text-white text-xs font-extrabold flex items-center justify-center gap-1"
          >
            <Check className="w-4 h-4" />
            <span>決定</span>
          </button>
        </div>
      </div>
    </div>
  );
};
