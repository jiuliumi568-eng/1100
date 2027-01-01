import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Check,
  CheckSquare,
  Eye,
  EyeOff,
  Layers,
  Square,
  X,
} from 'lucide-react';
import type {BackgroundMapType, SurveyPoint} from '../../types/survey';
import {GIS_PALETTE} from '../../utils/gisExchange';
import {planeRectToLatLon} from '../../utils/japanGeo';
import {buildBgTileUrl, MAX_TILE_ZOOM_BY_TYPE} from '../../utils/offlineTileCache';
import {formatDmsText} from '../../utils/traverseCalc';
import {
  buildMapPointsWithEstimates,
  type DatedObsEdge,
  type EstimatedPointPos,
} from '../../utils/traverseRouteBuilder';
import {
  IconFitAllColor,
  IconZoomInColor,
  IconZoomOutColor,
} from '../SokurimoIcons';

export interface TraverseObsPlanModalProps {
  open: boolean;
  knownPoints: SurveyPoint[];
  allEdges: DatedObsEdge[];
  selectedEdgeIds: string[];
  onChangeSelectedEdgeIds: (nextIds: string[]) => void;
  zone: number;
  onChangeZone?: (nextZone: number) => void;
  backgroundMap?: BackgroundMapType;
  onChangeBackgroundMap?: (nextMap: BackgroundMapType) => void;
  onClose: () => void;
}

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

/** Normalized Web Mercator coordinates in [0, 1] x [0, 1] (zoom-invariant!). */
function latLonToNorm(latDeg: number, lonDeg: number): {nx: number; ny: number} {
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, latDeg));
  const latRad = (clampedLat * Math.PI) / 180;
  return {
    nx: (lonDeg + 180) / 360,
    ny: (1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2,
  };
}

interface StationGroup {
  stationName: string;
  backsightNames: string[];
  edges: DatedObsEdge[];
}

export const TraverseObsPlanModal: React.FC<TraverseObsPlanModalProps> = ({
  open,
  knownPoints,
  allEdges,
  selectedEdgeIds,
  onChangeSelectedEdgeIds,
  zone,
  onChangeZone,
  backgroundMap,
  onChangeBackgroundMap,
  onClose,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [viewSize, setViewSize] = useState({w: 360, h: 480});

  // Background map layer state
  const [localBg, setLocalBg] = useState<BackgroundMapType>(backgroundMap ?? 'gsi_pale');
  const [tileOpacity, setTileOpacity] = useState<number>(0.85);
  const [layersOpen, setLayersOpen] = useState(false);
  const activeBg: BackgroundMapType = backgroundMap ?? localBg;
  const setBg = (next: BackgroundMapType) => {
    setLocalBg(next);
    onChangeBackgroundMap?.(next);
  };

  // Station visibility, colors, and radiation rays (matching SurveyPlanMap UX)
  const [stationMenuOpen, setStationMenuOpen] = useState(false);
  const [hiddenStations, setHiddenStations] = useState<string[]>([]);
  const [rayStations, setRayStations] = useState<string[]>([]);
  const [stationColorOverrides, setStationColorOverrides] = useState<Record<string, string>>({});
  const [colorPickerStation, setColorPickerStation] = useState<string | null>(null);
  const [preserveDefaultColors, setPreserveDefaultColors] = useState(false);
  const [showKnownPoints, setShowKnownPoints] = useState(true);
  const [onlySelectedPoints, setOnlySelectedPoints] = useState(false);

  // Per-point visibility & color customization
  const [hiddenPointNames, setHiddenPointNames] = useState<string[]>([]);
  const [pointColorOverrides, setPointColorOverrides] = useState<Record<string, string>>({});
  const [selectedMapPoint, setSelectedMapPoint] = useState<string | null>(null);

  // Zoom-invariant normalized Web Mercator viewport (prevents zoom drift from center!)
  const [normCenter, setNormCenter] = useState<{nx: number; ny: number}>(() =>
    latLonToNorm(36.0, 139.833)
  );
  const [mapZoom, setMapZoom] = useState<number>(15);
  const hasFittedRef = useRef(false);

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

  const selectedSet = useMemo(() => new Set(selectedEdgeIds), [selectedEdgeIds]);

  const stationGroups = useMemo<StationGroup[]>(() => {
    const map = new Map<string, {backsightSet: Set<string>; edges: DatedObsEdge[]}>();
    for (const e of allEdges) {
      if (!e.stationName) continue;
      let entry = map.get(e.stationName);
      if (!entry) {
        entry = {backsightSet: new Set(), edges: []};
        map.set(e.stationName, entry);
      }
      if (e.backsightName) entry.backsightSet.add(e.backsightName);
      entry.edges.push(e);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b, 'ja'))
      .map(([stationName, data]) => ({
        stationName,
        backsightNames: Array.from(data.backsightSet),
        edges: data.edges,
      }));
  }, [allEdges]);

  const mapPoints = useMemo<EstimatedPointPos[]>(
    () => buildMapPointsWithEstimates(knownPoints, allEdges),
    [knownPoints, allEdges]
  );

  const computeFitView = useCallback(
    (w: number, h: number) => {
      if (mapPoints.length === 0) {
        return {center: latLonToNorm(36.0, 139.833), zoom: 15};
      }
      const norms = mapPoints.map((p) => {
        const g = planeRectToLatLon(p.x, p.y, zone);
        return latLonToNorm(g.lat, g.lon);
      });
      const minNx = Math.min(...norms.map((n) => n.nx));
      const maxNx = Math.max(...norms.map((n) => n.nx));
      const minNy = Math.min(...norms.map((n) => n.ny));
      const maxNy = Math.max(...norms.map((n) => n.ny));
      const center = {nx: (minNx + maxNx) / 2, ny: (minNy + maxNy) / 2};

      const spanNx = maxNx - minNx;
      const spanNy = maxNy - minNy;
      if (mapPoints.length === 1 || (spanNx < 1e-9 && spanNy < 1e-9)) {
        return {center, zoom: 17};
      }

      const pad = 68;
      const availW = Math.max(80, w - pad * 2);
      const availH = Math.max(80, h - pad * 2);
      const zx = spanNx > 0 ? Math.log2(availW / (TILE_SIZE * spanNx)) : MAX_ZOOM;
      const zy = spanNy > 0 ? Math.log2(availH / (TILE_SIZE * spanNy)) : MAX_ZOOM;
      const zoom = Math.min(18.5, Math.max(MIN_ZOOM, Math.min(zx, zy)));
      return {center, zoom};
    },
    [mapPoints, zone]
  );

  const handleFitAll = useCallback(() => {
    const fit = computeFitView(viewSize.w, viewSize.h);
    setNormCenter(fit.center);
    setMapZoom(fit.zoom);
  }, [computeFitView, viewSize.w, viewSize.h]);

  // Measure container
  useEffect(() => {
    if (!open || !containerRef.current) return;
    const measure = () => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewSize({w: rect.width, h: rect.height});
        if (!hasFittedRef.current) {
          hasFittedRef.current = true;
          const fit = computeFitView(rect.width, rect.height);
          setNormCenter(fit.center);
          setMapZoom(fit.zoom);
        }
      }
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [open, computeFitView]);

  // Reset open state & default ray stations
  const prevZoneRef = useRef(zone);
  useEffect(() => {
    if (!open) {
      hasFittedRef.current = false;
      return;
    }
    setLayersOpen(false);
    setSelectedMapPoint(null);
    setColorPickerStation(null);
    const withSelected = stationGroups
      .filter((g) => g.edges.some((e) => selectedSet.has(e.id)))
      .map((g) => g.stationName);
    setRayStations(
      withSelected.length > 0 ? withSelected : stationGroups.map((g) => g.stationName)
    );
    // Re-fit only on open or zone change
    if (prevZoneRef.current !== zone) {
      prevZoneRef.current = zone;
      const fit = computeFitView(viewSize.w, viewSize.h);
      setNormCenter(fit.center);
      setMapZoom(fit.zoom);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, zone]);

  // Android back closes modal
  useEffect(() => {
    if (!open) return;
    const onBack = (e: Event) => {
      e.preventDefault();
      if (selectedMapPoint) setSelectedMapPoint(null);
      else if (stationMenuOpen) setStationMenuOpen(false);
      else if (layersOpen) setLayersOpen(false);
      else onClose();
    };
    window.addEventListener('s5-android-back', onBack);
    return () => window.removeEventListener('s5-android-back', onBack);
  }, [open, selectedMapPoint, stationMenuOpen, layersOpen, onClose]);

  const stationColorByName = useMemo(() => {
    const m = new Map<string, string>();
    stationGroups.forEach((g, idx) => {
      m.set(
        g.stationName,
        stationColorOverrides[g.stationName] ?? GIS_PALETTE[idx % GIS_PALETTE.length]
      );
    });
    return m;
  }, [stationGroups, stationColorOverrides]);

  const pointByName = useMemo(() => {
    const m = new Map<string, EstimatedPointPos>();
    for (const p of mapPoints) m.set(p.name, p);
    return m;
  }, [mapPoints]);

  const selectedPointNameSet = useMemo(() => {
    const s = new Set<string>();
    for (const e of allEdges) {
      if (!selectedSet.has(e.id)) continue;
      if (e.stationName) s.add(e.stationName);
      if (e.backsightName) s.add(e.backsightName);
      if (e.toName) s.add(e.toName);
    }
    return s;
  }, [allEdges, selectedSet]);

  const observedByStationsMap = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const e of allEdges) {
      if (!e.toName || !e.stationName) continue;
      const arr = m.get(e.toName) ?? [];
      if (!arr.includes(e.stationName)) arr.push(e.stationName);
      m.set(e.toName, arr);
    }
    return m;
  }, [allEdges]);

  const hiddenStationSet = useMemo(() => new Set(hiddenStations), [hiddenStations]);
  const hiddenPointSet = useMemo(() => new Set(hiddenPointNames), [hiddenPointNames]);
  const rayStationSet = useMemo(() => new Set(rayStations), [rayStations]);
  const stationNameSet = useMemo(
    () => new Set(stationGroups.map((g) => g.stationName)),
    [stationGroups]
  );

  const isPointVisible = (pt: EstimatedPointPos): boolean => {
    if (hiddenPointSet.has(pt.name)) return false;
    const isSelected = selectedPointNameSet.has(pt.name);
    if (onlySelectedPoints && !isSelected) return false;
    if (pt.isKnown && !showKnownPoints) {
      const isObservedOrStation =
        stationNameSet.has(pt.name) || observedByStationsMap.has(pt.name);
      if (!isObservedOrStation) return false;
    }
    const ownerStations = new Set<string>(observedByStationsMap.get(pt.name) ?? []);
    if (stationNameSet.has(pt.name)) ownerStations.add(pt.name);
    if (ownerStations.size > 0 && !pt.isKnown) {
      const anyVisible = Array.from(ownerStations).some((st) => !hiddenStationSet.has(st));
      if (!anyVisible) return false;
    }
    return true;
  };

  const getPointColor = (pt: EstimatedPointPos): string => {
    const custom = pointColorOverrides[pt.name];
    if (custom) return custom;
    if (preserveDefaultColors) {
      return pt.isKnown ? '#047857' : selectedPointNameSet.has(pt.name) ? '#0284C7' : '#64748B';
    }
    if (stationColorByName.has(pt.name)) return stationColorByName.get(pt.name)!;
    const obsStations = observedByStationsMap.get(pt.name) ?? [];
    const visSt = obsStations.find((s) => !hiddenStationSet.has(s)) ?? obsStations[0];
    if (visSt && stationColorByName.has(visSt)) return stationColorByName.get(visSt)!;
    return pt.isKnown ? '#047857' : '#64748B';
  };

  const looksLikeLocalCoords = useMemo(() => {
    if (mapPoints.length === 0) return false;
    return mapPoints.every((p) => Math.abs(p.x) < 5000 && Math.abs(p.y) < 5000);
  }, [mapPoints]);

  const worldSize = TILE_SIZE * Math.pow(2, mapZoom);
  const centerWx = normCenter.nx * worldSize;
  const centerWy = normCenter.ny * worldSize;

  const toScreen = (x: number, y: number) => {
    const geo = planeRectToLatLon(x, y, zone);
    const n = latLonToNorm(geo.lat, geo.lon);
    return {
      sx: viewSize.w / 2 + (n.nx * worldSize - centerWx),
      sy: viewSize.h / 2 + (n.ny * worldSize - centerWy),
    };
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

  if (!open) return null;

  const allRaysOn =
    stationGroups.length > 0 && stationGroups.every((g) => rayStationSet.has(g.stationName));

  const toggleStationVisible = (name: string) => {
    setHiddenStations((prev) =>
      prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]
    );
  };

  const toggleStationRay = (name: string) => {
    setRayStations((prev) =>
      prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]
    );
  };

  const toggleEdge = (edgeId: string) => {
    if (selectedSet.has(edgeId)) {
      onChangeSelectedEdgeIds(selectedEdgeIds.filter((id) => id !== edgeId));
    } else {
      onChangeSelectedEdgeIds([...selectedEdgeIds, edgeId]);
    }
  };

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

  const handleTapAt = (clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const tx = clientX - rect.left;
    const ty = clientY - rect.top;

    let bestName: string | null = null;
    let bestDist = 32;
    for (const pt of mapPoints) {
      if (!isPointVisible(pt)) continue;
      const {sx, sy} = toScreen(pt.x, pt.y);
      const d = Math.hypot(sx - tx, sy - ty);
      if (d < bestDist) {
        bestDist = d;
        bestName = pt.name;
      }
    }
    setSelectedMapPoint(bestName);
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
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
      if (Math.hypot(dx, dy) >= 10) dragRef.current.moved = true;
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
      // ignore
    }
    const wasPinching = pinchRef.current.active;
    const wasMoved = dragRef.current.moved;
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current.active = false;
    if (pointersRef.current.size === 0) {
      dragRef.current.active = false;
      if (!wasPinching && !wasMoved) {
        handleTapAt(e.clientX, e.clientY);
      }
    }
  };

  const inspectedPt = selectedMapPoint ? pointByName.get(selectedMapPoint) ?? null : null;
  const inspectedEdges = inspectedPt
    ? allEdges.filter((e) => e.stationName === inspectedPt.name || e.toName === inspectedPt.name)
    : [];
  const visiblePoints = mapPoints.filter(isPointVisible);

  // Build unique radiation rays grouped by station
  const renderedRays: Array<{
    key: string;
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
    color: string;
    hd: number;
    isSelected: boolean;
  }> = [];
  const seenRay = new Set<string>();
  for (const e of allEdges) {
    if (!rayStationSet.has(e.stationName) || hiddenStationSet.has(e.stationName)) continue;
    if (onlySelectedPoints && !selectedSet.has(e.id)) continue;
    const fromPt = pointByName.get(e.stationName);
    const toPt = pointByName.get(e.toName);
    if (!fromPt || !toPt || hiddenPointSet.has(fromPt.name) || hiddenPointSet.has(toPt.name)) {
      continue;
    }
    const key = `${e.stationName}=>${e.toName}`;
    if (seenRay.has(key)) continue;
    seenRay.add(key);
    const color = preserveDefaultColors
      ? selectedSet.has(e.id)
        ? '#0284C7'
        : '#94A3B8'
      : stationColorByName.get(e.stationName) ?? '#D97706';
    renderedRays.push({
      key,
      fromX: fromPt.x,
      fromY: fromPt.y,
      toX: toPt.x,
      toY: toPt.y,
      color,
      hd: e.hd,
      isSelected: selectedSet.has(e.id),
    });
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="選択点の平面図確認"
      className="fixed inset-0 z-50 bg-white flex flex-col overflow-hidden"
    >
      {/* Top Header */}
      <div className="shrink-0 bg-slate-900 text-white px-3 py-2.5 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-extrabold truncate">選択点の平面図確認</div>
          <div className="text-[10.5px] text-slate-300 truncate">
            選択中 {selectedEdgeIds.length}辺 / {selectedPointNameSet.size}点 · 点をタップして色・表示・選択を変更
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="閉じる"
          className="w-9 h-9 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center shrink-0"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Main Map Area */}
      <div
        ref={containerRef}
        onWheel={(e) => {
          e.preventDefault();
          const rect = containerRef.current?.getBoundingClientRect();
          const sx = e.clientX - (rect?.left ?? 0);
          const sy = e.clientY - (rect?.top ?? 0);
          zoomAtScreenPoint(mapZoom + (e.deltaY < 0 ? 0.5 : -0.5), sx, sy);
        }}
        className="flex-1 min-h-0 relative bg-[#F8FAFC] overflow-hidden touch-none select-none"
      >
        {/* Background Tiles */}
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

        {/* SVG Overlay */}
        <svg
          width={viewSize.w}
          height={viewSize.h}
          className="relative z-[1] block w-full h-full cursor-grab active:cursor-grabbing"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          {/* North arrow */}
          <g transform="translate(20, 26)">
            <circle cx="0" cy="0" r="14" fill="#FFFFFF" fillOpacity="0.9" stroke="#CBD5E1" strokeWidth="1" />
            <line x1="0" y1="8" x2="0" y2="-4" stroke="#0F172A" strokeWidth="2" />
            <polygon points="0,-9 -3.5,-2.5 3.5,-2.5" fill="#0F172A" />
            <text x="0" y="12.5" textAnchor="middle" fontSize="6.5" fontWeight="900" fill="#0F172A">
              N
            </text>
          </g>

          {/* Radiation rays per station (exact SurveyPlanMap style) */}
          {renderedRays.length > 0 && (
            <g pointerEvents="none" opacity={0.85}>
              {renderedRays.map((ray) => {
                const p1 = toScreen(ray.fromX, ray.fromY);
                const p2 = toScreen(ray.toX, ray.toY);
                const mx = (p1.sx + p2.sx) / 2;
                const my = (p1.sy + p2.sy) / 2;
                const showDist = Math.hypot(p2.sx - p1.sx, p2.sy - p1.sy) >= 56;
                return (
                  <g key={ray.key}>
                    <line
                      x1={p1.sx}
                      y1={p1.sy}
                      x2={p2.sx}
                      y2={p2.sy}
                      stroke={ray.color}
                      strokeWidth={ray.isSelected ? 1.35 : 1.1}
                      strokeDasharray="5 4"
                      strokeLinecap="round"
                      strokeOpacity={ray.isSelected ? 1 : 0.48}
                    />
                    {showDist && ray.isSelected && (
                      <text
                        x={mx}
                        y={my - 4}
                        textAnchor="middle"
                        fontSize="11"
                        fontWeight="700"
                        fontFamily='"JetBrains Mono", "Plus Jakarta Sans", "Noto Sans JP", sans-serif'
                        fill={ray.color}
                        stroke="rgba(255,255,255,0.92)"
                        strokeWidth="2.8"
                        strokeLinejoin="round"
                        paintOrder="stroke"
                      >
                        {ray.hd.toFixed(1)}m
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Station origin badges for active rays (exact SurveyPlanMap style) */}
              {stationGroups
                .filter(
                  (g) =>
                    rayStationSet.has(g.stationName) &&
                    !hiddenStationSet.has(g.stationName) &&
                    !hiddenPointSet.has(g.stationName)
                )
                .map((g) => {
                  const stPt = pointByName.get(g.stationName);
                  if (!stPt) return null;
                  const s = toScreen(stPt.x, stPt.y);
                  const stColor = preserveDefaultColors
                    ? '#D97706'
                    : stationColorByName.get(g.stationName) ?? '#D97706';
                  return (
                    <g key={`ray-origin-${g.stationName}`} transform={`translate(${s.sx},${s.sy})`}>
                      <polygon
                        points="0,-9 -8,6 8,6"
                        fill="#FFFFFF"
                        stroke={stColor}
                        strokeWidth={2}
                      />
                      <circle cx={0} cy={1} r={2} fill={stColor} />
                    </g>
                  );
                })}
            </g>
          )}

          {/* Points (exact SurveyPlanMap marker sizes & label typography) */}
          {visiblePoints.map((pt) => {
            const {sx, sy} = toScreen(pt.x, pt.y);
            const hasCustomColor = Boolean(pointColorOverrides[pt.name]);
            const stColor = getPointColor(pt);
            const isSelected = selectedPointNameSet.has(pt.name);
            const isInspected = selectedMapPoint === pt.name;
            const isStation = stationNameSet.has(pt.name);
            const useOverride = !preserveDefaultColors || hasCustomColor;
            const markerColor = useOverride ? stColor : undefined;
            const labelFill =
              isInspected
                ? stColor
                : useOverride
                ? stColor
                : isStation
                ? '#92400E'
                : '#0F172A';
            const fontSize = isInspected || isStation ? 15.5 : 14;
            const labelOffsetY = isStation || pt.isKnown || isInspected || isSelected ? 19 : 16;

            return (
              <g
                key={`pt_${pt.name}`}
                transform={`translate(${sx},${sy})`}
                opacity={isSelected || pt.isKnown || isStation ? 1 : 0.72}
              >
                {isInspected && (
                  <circle
                    r="11.5"
                    fill={stColor}
                    fillOpacity={0.24}
                    stroke={stColor}
                    strokeWidth="2.2"
                  />
                )}
                {isSelected && !isInspected && (
                  <circle
                    r="10"
                    fill={stColor}
                    fillOpacity={0.18}
                    stroke={stColor}
                    strokeWidth="1.8"
                  />
                )}
                {isStation ? (
                  <polygon
                    points="0,-7 6.2,4.8 -6.2,4.8"
                    fill={markerColor || '#EAB308'}
                    stroke={markerColor ? '#FFFFFF' : '#0F172A'}
                    strokeWidth="1.3"
                  />
                ) : pt.isKnown ? (
                  <polygon
                    points="0,-6 5.2,4.2 -5.2,4.2"
                    fill={markerColor || '#B45309'}
                    stroke="#FFFFFF"
                    strokeWidth="1.2"
                  />
                ) : (
                  <circle
                    r={isSelected || hasCustomColor ? 4.2 : 3.4}
                    fill={markerColor || '#0F172A'}
                    stroke="#FFFFFF"
                    strokeWidth="1.3"
                  />
                )}
                <text
                  x="0"
                  y={labelOffsetY}
                  textAnchor="middle"
                  fontSize={fontSize}
                  fontWeight="700"
                  fontFamily='"JetBrains Mono", "Plus Jakarta Sans", "Noto Sans JP", sans-serif'
                  letterSpacing="0.01em"
                  fill={labelFill}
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

        {/* Top-left Quick Filter Chips */}
        <div className="absolute top-2.5 left-12 z-[3] flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setOnlySelectedPoints((v) => !v)}
            className={`h-8 px-2.5 rounded-xl border text-[10.5px] font-extrabold shadow-md ${
              onlySelectedPoints
                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                : 'bg-white/95 border-amber-300 text-slate-800 hover:bg-[#FEF9C3]'
            }`}
          >
            {onlySelectedPoints ? '選択点のみ' : '全点表示'}
          </button>

          {hiddenPointNames.length > 0 && (
            <button
              type="button"
              onClick={() => setHiddenPointNames([])}
              className="h-8 px-2.5 rounded-xl border border-amber-300 bg-white/95 hover:bg-[#FEF9C3] text-[10.5px] font-extrabold text-slate-800 shadow-md flex items-center gap-1"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>非表示 {hiddenPointNames.length}点</span>
            </button>
          )}
        </div>

        {/* Top-RIGHT Utility Icon Stack (matching SurveyPlanMap exact layout!) */}
        <div className="absolute top-2.5 right-2 z-[3] flex flex-col items-end gap-1.5">
          {/* Background map layers toggle */}
          <button
            type="button"
            onClick={() => {
              setLayersOpen((v) => !v);
              setStationMenuOpen(false);
            }}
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

          {/* Fit All button */}
          <button
            type="button"
            onClick={handleFitAll}
            aria-label="全体表示"
            title="全体表示"
            className="w-9 h-9 rounded-xl border border-amber-300 bg-white/95 hover:bg-[#FEF9C3] text-slate-900 shadow-md flex items-center justify-center shrink-0"
          >
            <IconFitAllColor className="w-4 h-4 shrink-0" />
          </button>

          {/* Station Visibility / Colors / Rays button (exact icon from SurveyPlanMap!) */}
          <button
            type="button"
            onClick={() => {
              setStationMenuOpen((v) => !v);
              setLayersOpen(false);
            }}
            aria-label="器械点別 表示・放射線"
            title="器械点別 表示・放射線"
            className={`w-9 h-9 rounded-xl border shadow-md flex items-center justify-center shrink-0 relative ${
              stationMenuOpen || hiddenStations.length > 0 || rayStations.length > 0
                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                : 'bg-white/95 border-amber-300 text-slate-900 hover:bg-[#FEF9C3]'
            }`}
          >
            <svg viewBox="0 0 20 20" className="w-4 h-4 shrink-0" aria-hidden="true">
              <line x1="10" y1="11" x2="3" y2="3" stroke="currentColor" strokeWidth="1.6" strokeDasharray="2 1.5" />
              <line x1="10" y1="11" x2="17" y2="4" stroke="currentColor" strokeWidth="1.6" strokeDasharray="2 1.5" />
              <line x1="10" y1="11" x2="16" y2="16" stroke="currentColor" strokeWidth="1.6" strokeDasharray="2 1.5" />
              <polygon points="10,7.5 6.5,14.5 13.5,14.5" fill="#FDE047" stroke="currentColor" strokeWidth="1.3" />
            </svg>
            {(hiddenStations.length > 0 || rayStations.length > 0) && (
              <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-sky-600 border border-white" />
            )}
          </button>

          {/* Layers Popover */}
          {layersOpen && (
            <div className="bg-white/97 backdrop-blur-xs border-2 border-[#EAB308] rounded-xl p-2.5 shadow-2xl space-y-2 w-56 mt-0.5">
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

        {/* Station Visibility / Colors / Rays Modal Dialog (matching SurveyPlanMap style!) */}
        {stationMenuOpen && (
          <div
            onClick={() => setStationMenuOpen(false)}
            className="absolute inset-0 z-[4] bg-slate-900/30 flex items-center justify-center p-3"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[420px] max-h-[75%] rounded-xl bg-white border-2 border-[#EAB308] shadow-2xl p-2.5 flex flex-col gap-2 overflow-hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-1 shrink-0">
                <span className="text-[11px] font-extrabold text-[#92400E] flex items-center gap-1">
                  <span>器械点別 表示・色・放射線</span>
                  <span className="font-mono text-[10px] text-slate-500">({stationGroups.length})</span>
                </span>
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setHiddenStations([]);
                      setShowKnownPoints(true);
                    }}
                    className="px-1.5 py-0.5 rounded border border-slate-200 bg-slate-100 hover:bg-slate-200 text-[9.5px] font-bold text-slate-700"
                  >
                    全表示
                  </button>
                  <button
                    type="button"
                    onClick={() => setHiddenStations(stationGroups.map((g) => g.stationName))}
                    className="px-1.5 py-0.5 rounded border border-slate-200 bg-slate-100 hover:bg-slate-200 text-[9.5px] font-bold text-slate-700"
                  >
                    全非表示
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setRayStations(allRaysOn ? [] : stationGroups.map((g) => g.stationName))
                    }
                    className={`px-1.5 py-0.5 rounded border text-[9.5px] font-extrabold ${
                      allRaysOn
                        ? 'bg-sky-100 border-sky-400 text-sky-900'
                        : 'bg-slate-50 border-slate-300 text-slate-600'
                    }`}
                  >
                    {allRaysOn ? '放射線全消' : '放射線全表示'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreserveDefaultColors((v) => !v)}
                    className={`px-1.5 py-0.5 rounded border text-[9.5px] font-extrabold ${
                      preserveDefaultColors
                        ? 'bg-slate-800 border-slate-900 text-white'
                        : 'bg-slate-50 border-slate-300 text-slate-600'
                    }`}
                  >
                    {preserveDefaultColors ? '通常色' : '色分けON'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setStationMenuOpen(false)}
                    aria-label="閉じる"
                    className="w-5.5 h-5.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 flex items-center justify-center shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto scroll-touch space-y-1.5 pr-0.5">
                <div className="px-2 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setShowKnownPoints((v) => !v)}
                    className="flex items-center gap-1.5 text-left min-w-0"
                  >
                    <span
                      className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                        showKnownPoints
                          ? 'bg-emerald-700 border-emerald-800 text-white'
                          : 'bg-white border-slate-300'
                      }`}
                    >
                      {showKnownPoints && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </span>
                    <span className="text-[11px] font-extrabold text-emerald-950 truncate">
                      未観測の既知点（△）
                    </span>
                  </button>
                  <span className="text-[10px] font-bold text-emerald-800 shrink-0">
                    {knownPoints.length}点
                  </span>
                </div>

                {stationGroups.map((grp) => {
                  const color = stationColorByName.get(grp.stationName) ?? '#64748B';
                  const isVis = !hiddenStationSet.has(grp.stationName);
                  const isRayOn = rayStationSet.has(grp.stationName);
                  const selCount = grp.edges.filter((e) => selectedSet.has(e.id)).length;
                  const isPickingColor = colorPickerStation === grp.stationName;

                  return (
                    <div
                      key={grp.stationName}
                      className={`rounded-lg border p-1.5 space-y-1.5 transition-colors ${
                        isVis
                          ? 'bg-slate-50/90 border-slate-200'
                          : 'bg-slate-50/40 border-slate-200/70 opacity-70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <button
                          type="button"
                          onClick={() => toggleStationVisible(grp.stationName)}
                          className="flex items-center gap-1.5 flex-1 min-w-0 text-left"
                        >
                          <span
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                              isVis ? 'border-slate-700 text-white' : 'bg-white border-slate-300'
                            }`}
                            style={isVis ? {backgroundColor: color} : undefined}
                          >
                            {isVis && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                          </span>
                          <span className="min-w-0 flex-1 leading-tight">
                            <span
                              className={`block text-[11px] font-mono font-extrabold truncate ${
                                isVis ? 'text-slate-900' : 'text-slate-400 line-through'
                              }`}
                            >
                              器械点: {grp.stationName}
                            </span>
                            <span className="block text-[9.5px] font-bold text-slate-500 truncate">
                              {grp.backsightNames.length > 0
                                ? `後視 ${grp.backsightNames.join('/')} · `
                                : ''}
                              選択 {selCount}/{grp.edges.length}辺
                            </span>
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setColorPickerStation(isPickingColor ? null : grp.stationName)
                          }
                          title={`${grp.stationName}の色を変更`}
                          className="w-6 h-6 rounded-md border border-slate-300 bg-white flex items-center justify-center shrink-0 hover:bg-slate-100"
                        >
                          <span
                            className="w-3.5 h-3.5 rounded-full border border-slate-400"
                            style={{backgroundColor: color}}
                          />
                        </button>

                        <button
                          type="button"
                          onClick={() => toggleStationRay(grp.stationName)}
                          aria-pressed={isRayOn}
                          className={`h-6 px-1.5 rounded-md border text-[9.5px] font-extrabold shrink-0 ${
                            isRayOn
                              ? 'text-white border-transparent'
                              : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-100'
                          }`}
                          style={isRayOn ? {backgroundColor: color} : undefined}
                        >
                          放射線
                        </button>
                      </div>

                      {isPickingColor && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-200 px-0.5">
                          <span className="text-[9.5px] font-bold text-slate-600">色:</span>
                          {GIS_PALETTE.map((swatch) => (
                            <button
                              key={swatch}
                              type="button"
                              aria-label={`色を${swatch}に変更`}
                              onClick={() => {
                                setStationColorOverrides((prev) => ({
                                  ...prev,
                                  [grp.stationName]: swatch,
                                }));
                                setPreserveDefaultColors(false);
                                setColorPickerStation(null);
                              }}
                              className={`w-5 h-5 rounded-full border-2 transition-transform hover:scale-110 ${
                                color === swatch ? 'border-slate-900 scale-110' : 'border-white shadow-sm'
                              }`}
                              style={{backgroundColor: swatch}}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Bottom-LEFT Zoom Controls (exact SurveyPlanMap layout!) */}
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
        {!inspectedPt && (
          <div className="absolute right-2.5 bottom-7 z-[2] flex flex-col gap-1 items-end pointer-events-none max-w-[calc(100%-70px)]">
            {looksLikeLocalCoords && activeBg !== 'grid' && mapPoints.length > 0 && (
              <div className="bg-amber-50/95 border border-amber-300 rounded-md px-2 py-0.5 text-[9.5px] font-bold text-amber-900 shadow-2xs">
                任意座標のため第{zone}系原点付近に表示中
              </div>
            )}
            <div className="bg-white/92 border border-slate-200 rounded-lg px-2 py-1 text-[9.5px] font-bold text-slate-700 flex flex-wrap items-center justify-end gap-2 shadow-sm">
              <span className="inline-flex items-center gap-1">
                <span className="inline-block w-0 h-0 border-l-[4.5px] border-l-transparent border-r-[4.5px] border-r-transparent border-b-[8px] border-b-[#EAB308]" />
                器械点
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block w-0 h-0 border-l-[4px] border-l-transparent border-r-[4px] border-r-transparent border-b-[7px] border-b-[#B45309]" />
                既知点
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block w-2 h-2 rounded-full bg-slate-900" />
                観測点
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block w-3.5 border-t-[1.5px] border-dashed border-amber-600" />
                放射線
              </span>
            </div>
          </div>
        )}

        {/* Tapped Point Inspector Card */}
        {inspectedPt && (
          <div className="absolute left-15 right-2.5 bottom-7 sm:left-auto sm:right-3 sm:w-80 z-[5] bg-white rounded-2xl border-2 border-amber-300 shadow-2xl overflow-hidden">
            <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className="w-3 h-3 rounded-full shrink-0 border border-slate-400"
                  style={{backgroundColor: getPointColor(inspectedPt)}}
                />
                <span className="text-xs font-mono font-extrabold text-slate-900 truncate">
                  {inspectedPt.name}
                </span>
                <span
                  className={`text-[9.5px] font-extrabold px-1.5 py-0.5 rounded border shrink-0 ${
                    inspectedPt.isKnown
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-sky-50 border-sky-200 text-sky-800'
                  }`}
                >
                  {inspectedPt.isKnown ? '既知点' : '観測点(推定)'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMapPoint(null)}
                aria-label="詳細を閉じる"
                className="p-0.5 text-slate-500 hover:text-slate-900 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 space-y-2 text-xs">
              <div className="font-mono text-[10.5px] text-slate-600">
                X {inspectedPt.x.toFixed(3)} / Y {inspectedPt.y.toFixed(3)}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10.5px] font-bold text-slate-700 mr-0.5">点の色:</span>
                {GIS_PALETTE.map((swatch) => {
                  const active = pointColorOverrides[inspectedPt.name] === swatch;
                  return (
                    <button
                      key={swatch}
                      type="button"
                      onClick={() =>
                        setPointColorOverrides((prev) => ({...prev, [inspectedPt.name]: swatch}))
                      }
                      className={`w-5 h-5 rounded-full border-2 transition-transform hover:scale-110 ${
                        active ? 'border-slate-900 scale-110' : 'border-white shadow-sm'
                      }`}
                      style={{backgroundColor: swatch}}
                    />
                  );
                })}
                {pointColorOverrides[inspectedPt.name] && (
                  <button
                    type="button"
                    onClick={() =>
                      setPointColorOverrides((prev) => {
                        const next = {...prev};
                        delete next[inspectedPt.name];
                        return next;
                      })
                    }
                    className="text-[10px] font-bold text-slate-500 hover:text-slate-900 ml-1"
                  >
                    戻す
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setHiddenPointNames((prev) =>
                    prev.includes(inspectedPt.name)
                      ? prev.filter((n) => n !== inspectedPt.name)
                      : [...prev, inspectedPt.name]
                  );
                  setSelectedMapPoint(null);
                }}
                className="w-full min-h-[34px] px-3 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-[11px] font-extrabold text-slate-800 flex items-center justify-center gap-1.5"
              >
                <EyeOff className="w-3.5 h-3.5" />
                <span>この点を一時的に非表示</span>
              </button>

              {inspectedEdges.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10.5px] font-extrabold text-slate-700">
                    関連する観測（タップで選択切替）
                  </div>
                  <div className="max-h-28 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {inspectedEdges.map((edge) => {
                      const checked = selectedSet.has(edge.id);
                      return (
                        <button
                          key={edge.id}
                          type="button"
                          onClick={() => toggleEdge(edge.id)}
                          className={`w-full px-2.5 py-1.5 flex items-center gap-2 text-left ${
                            checked ? 'bg-sky-50' : 'bg-white hover:bg-slate-50'
                          }`}
                        >
                          {checked ? (
                            <CheckSquare className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                          ) : (
                            <Square className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="font-mono text-[10.5px] font-extrabold text-slate-900 truncate">
                              {edge.stationName} → {edge.toName}
                            </div>
                            <div className="font-mono text-[9.5px] text-slate-500">
                              {formatDmsText(edge.turnRad)} · {edge.hd.toFixed(2)}m
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Map Attribution */}
        {activeBg !== 'grid' && (
          <div className="absolute inset-x-0 bottom-0 z-[2] bg-white/80 px-2 py-0.5 text-[9px] text-slate-600 text-right pointer-events-none">
            {activeBg === 'osm' ? '© OpenStreetMap contributors' : '出典：国土地理院'} · 第{zone}系
          </div>
        )}
      </div>

      {/* Bottom Footer */}
      <div className="shrink-0 bg-white border-t border-slate-300 px-3 py-2.5 pb-safe flex items-center justify-between gap-2">
        <div className="text-[11px] font-bold text-slate-700 truncate">
          選択中 {selectedEdgeIds.length}辺 / {selectedPointNameSet.size}点（観測元データ変更なし）
        </div>
        <button
          type="button"
          onClick={onClose}
          className="min-h-[40px] px-5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-extrabold shrink-0"
        >
          閉じる
        </button>
      </div>
    </div>
  );
};
