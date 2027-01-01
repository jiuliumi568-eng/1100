import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Layers, X} from 'lucide-react';
import type {BackgroundMapType} from '../../types/survey';
import {planeRectToLatLon} from '../../utils/japanGeo';
import {buildBgTileUrl, MAX_TILE_ZOOM_BY_TYPE} from '../../utils/offlineTileCache';
import {
  IconFitAllColor,
  IconZoomInColor,
  IconZoomOutColor,
} from '../SokurimoIcons';

export interface NetworkMapPoint {
  name: string;
  x: number;
  y: number;
  kind: 'known' | 'observed' | 'calculated' | 'start' | 'bs' | 'end' | 'closingBs' | 'lastPoint';
  badge?: string;
  subLabel?: string;
}

export interface NetworkMapEdge {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  kind: 'observed' | 'route' | 'bs' | 'fore';
  label?: string;
}

export interface TraverseNetworkMapViewProps {
  points: NetworkMapPoint[];
  edges: NetworkMapEdge[];
  zone: number;
  onChangeZone?: (nextZone: number) => void;
  backgroundMap?: BackgroundMapType;
  onChangeBackgroundMap?: (nextMap: BackgroundMapType) => void;
  /** Height class when embedded inline (e.g. 'h-80'); use 'h-full' inside full-screen modal. */
  heightClass?: string;
  emptyMessage?: string;
  badgeText?: string;
  showOpacityControl?: boolean;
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

function latLonToNorm(latDeg: number, lonDeg: number): {nx: number; ny: number} {
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, latDeg));
  const latRad = (clampedLat * Math.PI) / 180;
  return {
    nx: (lonDeg + 180) / 360,
    ny: (1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2,
  };
}

function pointStyleOf(kind: NetworkMapPoint['kind']): {
  fill: string;
  stroke: string;
  text: string;
  haloBg: string;
  isTriangle: boolean;
  isDashed: boolean;
} {
  switch (kind) {
    case 'start':
      return {fill: '#1D4ED8', stroke: '#FFFFFF', text: '#1D4ED8', haloBg: '#DBEAFE', isTriangle: true, isDashed: false};
    case 'bs':
      return {fill: '#059669', stroke: '#FFFFFF', text: '#047857', haloBg: '#D1FAE5', isTriangle: true, isDashed: false};
    case 'end':
      return {fill: '#E11D48', stroke: '#FFFFFF', text: '#BE123C', haloBg: '#FFE4E6', isTriangle: true, isDashed: false};
    case 'closingBs':
      return {fill: '#7C3AED', stroke: '#FFFFFF', text: '#6D28D9', haloBg: '#EDE9FE', isTriangle: true, isDashed: false};
    case 'lastPoint':
      return {fill: '#0F766E', stroke: '#FFFFFF', text: '#0F766E', haloBg: '#CCFBF1', isTriangle: false, isDashed: false};
    case 'known':
      return {fill: '#B45309', stroke: '#FFFFFF', text: '#0F172A', haloBg: '#FEF3C7', isTriangle: true, isDashed: false};
    case 'calculated':
      return {fill: '#0F766E', stroke: '#FFFFFF', text: '#0F766E', haloBg: '#CCFBF1', isTriangle: false, isDashed: false};
    case 'observed':
    default:
      return {fill: '#0F172A', stroke: '#FFFFFF', text: '#0F172A', haloBg: '#E2E8F0', isTriangle: false, isDashed: false};
  }
}

export const TraverseNetworkMapView: React.FC<TraverseNetworkMapViewProps> = ({
  points,
  edges,
  zone,
  onChangeZone,
  backgroundMap,
  onChangeBackgroundMap,
  heightClass = 'h-80',
  emptyMessage = '表示できる点がありません',
  badgeText,
  showOpacityControl = true,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [viewSize, setViewSize] = useState({w: 360, h: 320});
  const [localBg, setLocalBg] = useState<BackgroundMapType>(backgroundMap ?? 'gsi_pale');
  const [tileOpacity, setTileOpacity] = useState<number>(0.85);
  const [controlsOpen, setControlsOpen] = useState(false);

  const activeBg: BackgroundMapType = backgroundMap ?? localBg;
  const setBg = (next: BackgroundMapType) => {
    setLocalBg(next);
    onChangeBackgroundMap?.(next);
  };

  // Zoom-invariant normalized Web Mercator center (prevents zoom drift!)
  const [normCenter, setNormCenter] = useState<{nx: number; ny: number}>(() =>
    latLonToNorm(36.0, 139.833)
  );
  const [mapZoom, setMapZoom] = useState<number>(15);
  const hasFittedRef = useRef(false);

  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origNx: number;
    origNy: number;
  }>({active: false, startX: 0, startY: 0, origNx: 0.5, origNy: 0.5});
  const pinchRef = useRef<{
    active: boolean;
    startDist: number;
    startZoom: number;
    focusNx: number;
    focusNy: number;
  }>({active: false, startDist: 0, startZoom: 15, focusNx: 0.5, focusNy: 0.5});
  const pointersRef = useRef<Map<number, {x: number; y: number}>>(new Map());

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) setViewSize({w: r.width, h: r.height});
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Precompute lat/lon for all points & edges
  const geoPoints = useMemo(
    () =>
      points
        .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
        .map((p) => ({
          ...p,
          geo: planeRectToLatLon(p.x, p.y, zone),
        })),
    [points, zone]
  );

  const geoEdges = useMemo(
    () =>
      edges
        .filter(
          (e) =>
            Number.isFinite(e.fromX) &&
            Number.isFinite(e.fromY) &&
            Number.isFinite(e.toX) &&
            Number.isFinite(e.toY)
        )
        .map((e) => ({
          ...e,
          fromGeo: planeRectToLatLon(e.fromX, e.fromY, zone),
          toGeo: planeRectToLatLon(e.toX, e.toY, zone),
        })),
    [edges, zone]
  );

  // Detect small arbitrary/local coordinates (informational notice only)
  const looksLikeLocalCoords = useMemo(() => {
    if (geoPoints.length === 0) return false;
    return geoPoints.every((p) => Math.abs(p.x) < 5000 && Math.abs(p.y) < 5000);
  }, [geoPoints]);

  // Compute fitted center & zoom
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

  const handleResetView = useCallback(() => {
    const fit = computeFitView(viewSize.w, viewSize.h);
    setNormCenter(fit.center);
    setMapZoom(fit.zoom);
  }, [computeFitView, viewSize.w, viewSize.h]);

  // Auto-fit once on initial mount/size or when zone changes
  const prevZoneRef = useRef(zone);
  useEffect(() => {
    if (geoPoints.length === 0) return;
    if (!hasFittedRef.current || prevZoneRef.current !== zone) {
      hasFittedRef.current = true;
      prevZoneRef.current = zone;
      const fit = computeFitView(viewSize.w, viewSize.h);
      setNormCenter(fit.center);
      setMapZoom(fit.zoom);
    }
  }, [geoPoints.length, zone, viewSize.w, viewSize.h, computeFitView]);

  const worldSize = TILE_SIZE * Math.pow(2, mapZoom);
  const centerWx = normCenter.nx * worldSize;
  const centerWy = normCenter.ny * worldSize;

  const toScreen = (lat: number, lon: number) => {
    const n = latLonToNorm(lat, lon);
    return {
      sx: viewSize.w / 2 + (n.nx * worldSize - centerWx),
      sy: viewSize.h / 2 + (n.ny * worldSize - centerWy),
    };
  };

  // Visible background map tiles
  const visibleTiles = useMemo(() => {
    if (activeBg === 'grid') return [];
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
  }, [activeBg, mapZoom, centerWx, centerWy, viewSize.w, viewSize.h]);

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

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, select, input')) return;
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
      return;
    }
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origNx: normCenter.nx,
      origNy: normCenter.ny,
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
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
      setNormCenter({
        nx: dragRef.current.origNx - dx / worldSize,
        ny: dragRef.current.origNy - dy / worldSize,
      });
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current.active = false;
    if (pointersRef.current.size === 0) dragRef.current.active = false;
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const rect = containerRef.current?.getBoundingClientRect();
    const sx = e.clientX - (rect?.left ?? 0);
    const sy = e.clientY - (rect?.top ?? 0);
    zoomAtScreenPoint(mapZoom + (e.deltaY < 0 ? 0.5 : -0.5), sx, sy);
  };

  return (
    <div
      ref={containerRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onWheel={handleWheel}
      className={`relative w-full ${heightClass} overflow-hidden touch-none select-none bg-[#F8FAFC] cursor-grab active:cursor-grabbing`}
    >
      {/* Background tile layer */}
      {activeBg !== 'grid' ? (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{opacity: tileOpacity}}
        >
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

      {/* Traverse Network SVG Overlay */}
      <svg
        width={viewSize.w}
        height={viewSize.h}
        className="relative z-[1] block w-full h-full pointer-events-none"
      >
        <defs>
          <marker id="tnm-obs-arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4.5" markerHeight="4.5" orient="auto">
            <path d="M 0 1 L 9 5 L 0 9 z" fill="#475569" />
          </marker>
          <marker id="tnm-route-arr" viewBox="0 0 10 10" refX="8.2" refY="5" markerWidth="6.2" markerHeight="6.2" orient="auto">
            <path d="M 0 1 L 9.5 5 L 0 9 z" fill="#0F766E" />
          </marker>
          <marker id="tnm-bs-arr" viewBox="0 0 10 10" refX="8.2" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto">
            <path d="M 0 1 L 9 5 L 0 9 z" fill="#059669" />
          </marker>
          <marker id="tnm-fore-arr" viewBox="0 0 10 10" refX="8.2" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto">
            <path d="M 0 1 L 9 5 L 0 9 z" fill="#7C3AED" />
          </marker>
        </defs>

        {/* North arrow */}
        <g transform="translate(20, 28)">
          <circle cx="0" cy="0" r="14" fill="#FFFFFF" fillOpacity="0.88" stroke="#CBD5E1" strokeWidth="1" />
          <line x1="0" y1="8" x2="0" y2="-4" stroke="#0F172A" strokeWidth="2" />
          <polygon points="0,-9 -3.5,-2.5 3.5,-2.5" fill="#0F172A" />
          <text x="0" y="12.5" textAnchor="middle" fontSize="6.5" fontWeight="900" fill="#0F172A">
            N
          </text>
        </g>

        {/* Observed edges (matching SurveyPlanMap radiation rays) */}
        {geoEdges
          .filter((e) => e.kind === 'observed')
          .map((e, idx) => {
            const p1 = toScreen(e.fromGeo.lat, e.fromGeo.lon);
            const p2 = toScreen(e.toGeo.lat, e.toGeo.lon);
            return (
              <line
                key={`obs_${idx}`}
                x1={p1.sx}
                y1={p1.sy}
                x2={p2.sx}
                y2={p2.sy}
                stroke="#475569"
                strokeWidth={1.35}
                strokeDasharray="5 4"
                strokeLinecap="round"
                strokeOpacity={0.8}
                markerEnd="url(#tnm-obs-arr)"
              />
            );
          })}

        {/* Dashed reference lines: BS & Fore */}
        {geoEdges
          .filter((e) => e.kind === 'bs' || e.kind === 'fore')
          .map((e, idx) => {
            const p1 = toScreen(e.fromGeo.lat, e.fromGeo.lon);
            const p2 = toScreen(e.toGeo.lat, e.toGeo.lon);
            const isBs = e.kind === 'bs';
            return (
              <g key={`ref_${idx}`}>
                <line
                  x1={p1.sx}
                  y1={p1.sy}
                  x2={p2.sx}
                  y2={p2.sy}
                  stroke="#FFFFFF"
                  strokeWidth="5"
                  strokeOpacity="0.75"
                />
                <line
                  x1={p1.sx}
                  y1={p1.sy}
                  x2={p2.sx}
                  y2={p2.sy}
                  stroke={isBs ? '#059669' : '#7C3AED'}
                  strokeWidth="2.6"
                  strokeDasharray="6 4"
                  markerEnd={isBs ? 'url(#tnm-bs-arr)' : 'url(#tnm-fore-arr)'}
                />
              </g>
            );
          })}

        {/* Main route legs (thick teal numbered lines) */}
        {geoEdges
          .filter((e) => e.kind === 'route')
          .map((e, idx) => {
            const p1 = toScreen(e.fromGeo.lat, e.fromGeo.lon);
            const p2 = toScreen(e.toGeo.lat, e.toGeo.lon);
            const mx = (p1.sx + p2.sx) / 2;
            const my = (p1.sy + p2.sy) / 2;
            return (
              <g key={`rt_${idx}`}>
                <line
                  x1={p1.sx}
                  y1={p1.sy}
                  x2={p2.sx}
                  y2={p2.sy}
                  stroke="#FFFFFF"
                  strokeWidth="6.2"
                  strokeOpacity="0.88"
                />
                <line
                  x1={p1.sx}
                  y1={p1.sy}
                  x2={p2.sx}
                  y2={p2.sy}
                  stroke="#0F766E"
                  strokeWidth="3.4"
                  markerEnd="url(#tnm-route-arr)"
                />
                {e.label && (
                  <>
                    <circle cx={mx} cy={my} r="9" fill="#0F766E" stroke="#FFFFFF" strokeWidth="1.6" />
                    <text
                      x={mx}
                      y={my + 3.5}
                      textAnchor="middle"
                      fontSize="9.5"
                      fontWeight="900"
                      fill="#FFFFFF"
                    >
                      {e.label}
                    </text>
                  </>
                )}
              </g>
            );
          })}

        {/* Points (exact SurveyPlanMap marker sizes & label typography) */}
        {geoPoints.map((pt, idx) => {
          const {sx, sy} = toScreen(pt.geo.lat, pt.geo.lon);
          const st = pointStyleOf(pt.kind);
          const isRole = Boolean(pt.badge);
          const isEmphasized = isRole || pt.kind === 'calculated' || pt.kind === 'lastPoint';
          const labelOffsetY = st.isTriangle || isRole ? 19 : 16;
          return (
            <g key={`pt_${pt.name}_${idx}`} transform={`translate(${sx},${sy})`}>
              {isRole && (
                <circle
                  r="11.5"
                  fill={st.fill}
                  fillOpacity={0.22}
                  stroke={st.fill}
                  strokeWidth="2.2"
                />
              )}
              {st.isTriangle ? (
                <polygon
                  points={isRole ? '0,-7 6.2,4.8 -6.2,4.8' : '0,-6 5.2,4.2 -5.2,4.2'}
                  fill={st.fill}
                  stroke={st.stroke}
                  strokeWidth={isRole ? 1.3 : 1.2}
                  strokeLinejoin="round"
                />
              ) : (
                <circle
                  r={isEmphasized ? 4.2 : 3.4}
                  fill={st.fill}
                  stroke={st.stroke}
                  strokeWidth="1.3"
                />
              )}
              {pt.badge && (
                <text
                  x="11"
                  y="-9"
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight="800"
                  fontFamily='"JetBrains Mono", "Plus Jakarta Sans", "Noto Sans JP", sans-serif'
                  fill={st.text}
                  stroke="rgba(255,255,255,0.92)"
                  strokeWidth="2.6"
                  strokeLinejoin="round"
                  paintOrder="stroke"
                >
                  {pt.badge}
                </text>
              )}
              <text
                x="0"
                y={labelOffsetY}
                textAnchor="middle"
                fontSize={isRole ? 15.5 : 14}
                fontWeight="700"
                fontFamily='"JetBrains Mono", "Plus Jakarta Sans", "Noto Sans JP", sans-serif'
                letterSpacing="0.01em"
                fill={st.text}
                stroke="rgba(255,255,255,0.92)"
                strokeWidth="2.8"
                strokeLinejoin="round"
                paintOrder="stroke"
              >
                {pt.name}
              </text>
              {pt.subLabel && (
                <text
                  x="0"
                  y={labelOffsetY + 13}
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight="700"
                  fontFamily='"JetBrains Mono", "Plus Jakarta Sans", "Noto Sans JP", sans-serif'
                  fill="#334155"
                  stroke="rgba(255,255,255,0.92)"
                  strokeWidth="2.6"
                  strokeLinejoin="round"
                  paintOrder="stroke"
                >
                  {pt.subLabel}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {/* Top-right Map Layer Toggle & Fit All (matching SurveyPlanMap layout!) */}
      <div className="absolute top-2.5 right-2 z-[3] flex flex-col items-end gap-1.5">
        <div className="flex items-center gap-1.5">
          {badgeText && (
            <span className="px-2 py-1 rounded-lg bg-white/92 border border-amber-300 text-[10.5px] font-extrabold text-slate-800 shadow-sm">
              {badgeText}
            </span>
          )}
          <button
            type="button"
            onClick={() => setControlsOpen((v) => !v)}
            aria-label="背景地図・レイヤー"
            title="背景地図・レイヤー"
            className={`w-9 h-9 rounded-xl border shadow-md flex items-center justify-center shrink-0 ${
              controlsOpen
                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                : 'bg-white/95 border-amber-300 text-slate-900 hover:bg-[#FEF9C3]'
            }`}
          >
            <Layers className="w-4 h-4 shrink-0" />
          </button>
        </div>

        <button
          type="button"
          onClick={handleResetView}
          aria-label="全体表示"
          title="全体表示"
          className="w-9 h-9 rounded-xl border border-amber-300 bg-white/95 hover:bg-[#FEF9C3] text-slate-900 shadow-md flex items-center justify-center shrink-0"
        >
          <IconFitAllColor className="w-4 h-4 shrink-0" />
        </button>

        {controlsOpen && (
          <div className="bg-white/97 backdrop-blur-xs border-2 border-[#EAB308] rounded-xl p-2.5 shadow-2xl space-y-2 w-56">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-extrabold text-slate-900">背景地図</span>
              <button
                type="button"
                onClick={() => setControlsOpen(false)}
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

            {showOpacityControl && activeBg !== 'grid' && (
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

      {/* Empty State */}
      {geoPoints.length === 0 && (
        <div className="absolute inset-0 z-[2] flex items-center justify-center p-4 pointer-events-none">
          <div className="bg-white/95 border border-slate-200 rounded-xl px-4 py-3 text-xs font-bold text-slate-600 text-center shadow-sm">
            {emptyMessage}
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
      <div className="absolute right-2.5 bottom-7 z-[2] flex flex-col gap-1 items-end pointer-events-none max-w-[calc(100%-70px)]">
        {looksLikeLocalCoords && activeBg !== 'grid' && geoPoints.length > 0 && (
          <div className="bg-amber-50/95 border border-amber-300 rounded-md px-2 py-0.5 text-[9.5px] font-bold text-amber-900 shadow-2xs">
            任意座標のため第{zone}系原点付近に表示中
          </div>
        )}
        <div className="bg-white/92 border border-slate-200 rounded-lg px-2 py-1 text-[9.5px] font-bold text-slate-700 flex flex-wrap items-center justify-end gap-2 shadow-sm">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block w-0 h-0 border-l-[4px] border-l-transparent border-r-[4px] border-r-transparent border-b-[7px] border-b-[#B45309]" />
            既知点
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block w-2 h-2 rounded-full bg-slate-900" />
            観測点
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block w-3.5 h-[3px] rounded bg-teal-700" />
            路線
          </span>
        </div>
      </div>

      {/* Map Attribution */}
      {activeBg !== 'grid' && (
        <div className="absolute inset-x-0 bottom-0 z-[2] bg-white/80 px-2 py-0.5 text-[9px] text-slate-600 text-right pointer-events-none">
          {activeBg === 'osm' ? '© OpenStreetMap contributors' : '出典：国土地理院'} · 第{zone}系
        </div>
      )}
    </div>
  );
};
