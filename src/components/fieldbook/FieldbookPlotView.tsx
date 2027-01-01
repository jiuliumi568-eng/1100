import React, {useMemo, useRef, useState} from 'react';
import {Minus, Plus, RotateCcw} from 'lucide-react';

export interface FieldbookPlotNode {
  id: string;
  label: string;
  x: number; // North (X)
  y: number; // East (Y)
  kind: 'station' | 'bs' | 'round' | 'single';
}

interface FieldbookPlotViewProps {
  nodes: FieldbookPlotNode[];
}

interface LabelPlacement {
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
  dominantBaseline: 'middle' | 'hanging' | 'auto';
}

const VIEW_SIZE = 340;
const MIN_ZOOM = 0.8;
const MAX_ZOOM = 16;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function estimateLabelWidth(text: string, fontSize: number): number {
  let w = 0;
  for (const ch of text) {
    // Wide characters (JP/full-width) vs narrow ASCII
    w += ch.charCodeAt(0) > 0xff ? fontSize * 1.0 : fontSize * 0.62;
  }
  return w + fontSize * 0.4;
}

function getLabelBox(p: LabelPlacement, label: string, fontSize: number) {
  const w = estimateLabelWidth(label, fontSize);
  const h = fontSize * 1.25;
  let left = p.x;
  if (p.anchor === 'middle') left = p.x - w / 2;
  else if (p.anchor === 'end') left = p.x - w;
  let top = p.y - h / 2;
  if (p.dominantBaseline === 'hanging') top = p.y;
  else if (p.dominantBaseline === 'auto') top = p.y - h * 0.85;
  return {left, right: left + w, top, bottom: top + h, w, h};
}

function boxesOverlap(
  a: {left: number; right: number; top: number; bottom: number},
  b: {left: number; right: number; top: number; bottom: number},
  pad: number
): boolean {
  return !(
    a.right + pad < b.left ||
    b.right + pad < a.left ||
    a.bottom + pad < b.top ||
    b.bottom + pad < a.top
  );
}

/**
 * Returns the midpoint angle of the largest angular gap between given angles (radians).
 */
function findLargestGapAngle(angles: number[]): number {
  if (angles.length === 0) return -Math.PI / 4;
  const sorted = [...angles]
    .map((a) => {
      let t = a % (Math.PI * 2);
      if (t < 0) t += Math.PI * 2;
      return t;
    })
    .sort((a, b) => a - b);

  let bestGap = -1;
  let bestMid = -Math.PI / 4;
  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i];
    const next = i + 1 < sorted.length ? sorted[i + 1] : sorted[0] + Math.PI * 2;
    const gap = next - cur;
    if (gap > bestGap) {
      bestGap = gap;
      bestMid = cur + gap / 2;
    }
  }
  return bestMid;
}

/** Distance from point P to segment AB */
function distPointToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const vx = bx - ax;
  const vy = by - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-9) return Math.hypot(px - ax, py - ay);
  const t = clamp(((px - ax) * vx + (py - ay) * vy) / lenSq, 0, 1);
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

export const FieldbookPlotView: React.FC<FieldbookPlotViewProps> = ({nodes}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{x: number; y: number}>({x: 0, y: 0});
  const pointersRef = useRef<Map<number, {x: number; y: number}>>(new Map());
  const pinchStartRef = useRef<{
    dist: number;
    zoom: number;
    panX: number;
    panY: number;
    midX: number;
    midY: number;
  } | null>(null);
  const dragStartRef = useRef<{x: number; y: number; panX: number; panY: number} | null>(null);

  const layout = useMemo(() => {
    if (nodes.length === 0) {
      return {
        points: [] as Array<FieldbookPlotNode & {sx: number; sy: number}>,
        stPoint: null as (FieldbookPlotNode & {sx: number; sy: number}) | null,
      };
    }
    const xs = nodes.map((n) => n.y); // East -> SVG X
    const ys = nodes.map((n) => n.x); // North -> SVG Y
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const span = Math.max(maxX - minX, maxY - minY, 10);
    const pad = span * 0.24;
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const scale = VIEW_SIZE / (span + pad * 2);
    const mapped = nodes.map((n) => ({
      ...n,
      sx: VIEW_SIZE / 2 + (n.y - cx) * scale,
      sy: VIEW_SIZE / 2 - (n.x - cy) * scale,
    }));
    return {points: mapped, stPoint: mapped[0]};
  }, [nodes]);

  const invZoom = 1 / zoom;
  const fontSize = 10.5 * invZoom;
  const markerR = 4.6 * invZoom;
  const labelOffset = 10.5 * invZoom;

  // Compute collision-free label placements that stay off sight lines
  const labelPlacements = useMemo(() => {
    const {points, stPoint} = layout;
    const map = new Map<string, LabelPlacement>();
    if (!stPoint || points.length === 0) return map;

    const segments = points.slice(1).map((n) => ({
      ax: stPoint.sx,
      ay: stPoint.sy,
      bx: n.sx,
      by: n.sy,
      id: n.id,
    }));

    const outAngles: number[] = [];
    for (const seg of segments) {
      const len = Math.hypot(seg.bx - seg.ax, seg.by - seg.ay);
      if (len > 1e-4) outAngles.push(Math.atan2(seg.by - seg.ay, seg.bx - seg.ax));
    }

    const placedBoxes: Array<{
      id: string;
      box: {left: number; right: number; top: number; bottom: number};
    }> = [];

    const makePlacement = (sx: number, sy: number, angle: number, dist: number): LabelPlacement => {
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      let anchor: LabelPlacement['anchor'] = 'middle';
      if (dx > 0.3) anchor = 'start';
      else if (dx < -0.3) anchor = 'end';
      let dominantBaseline: LabelPlacement['dominantBaseline'] = 'middle';
      if (dy > 0.45) dominantBaseline = 'hanging';
      else if (dy < -0.45) dominantBaseline = 'auto';
      return {
        x: sx + dx * dist,
        y: sy + dy * dist,
        anchor,
        dominantBaseline,
      };
    };

    const scoreCandidate = (
      p: LabelPlacement,
      nodeId: string,
      label: string
    ): number => {
      const box = getLabelBox(p, label, fontSize);
      const cx = (box.left + box.right) / 2;
      const cy = (box.top + box.bottom) / 2;
      let penalty = 0;

      // Penalize overlapping any sight line (sampled at corners + center + edge midpoints)
      const samplePts = [
        [cx, cy],
        [box.left, box.top],
        [box.right, box.top],
        [box.left, box.bottom],
        [box.right, box.bottom],
        [(box.left + box.right) / 2, box.top],
        [(box.left + box.right) / 2, box.bottom],
      ];
      for (const seg of segments) {
        let minD = Infinity;
        for (const [px, py] of samplePts) {
          const d = distPointToSegment(px, py, seg.ax, seg.ay, seg.bx, seg.by);
          if (d < minD) minD = d;
        }
        const clearance = 3.5 * invZoom;
        if (minD < clearance) {
          penalty += (clearance - minD) * 14 + (seg.id === nodeId ? 8 : 3);
        }
      }

      // Penalize overlapping previously placed labels
      for (const other of placedBoxes) {
        if (boxesOverlap(box, other.box, 2 * invZoom)) {
          penalty += 50;
        }
      }

      // Penalize overlapping any node marker
      for (const n of points) {
        const d = Math.hypot(cx - n.sx, cy - n.sy);
        if (n.id !== nodeId && d < markerR * 2.1) {
          penalty += 25;
        }
      }
      return penalty;
    };

    // Place station label into the widest angular gap first
    {
      const gapAngle = findLargestGapAngle(outAngles);
      const candidateAngles = [
        gapAngle,
        gapAngle + 0.45,
        gapAngle - 0.45,
        gapAngle + Math.PI / 2,
        gapAngle - Math.PI / 2,
        gapAngle + Math.PI,
      ];
      let bestP = makePlacement(stPoint.sx, stPoint.sy, gapAngle, labelOffset * 1.15);
      let bestScore = Infinity;
      for (const ang of candidateAngles) {
        const cand = makePlacement(stPoint.sx, stPoint.sy, ang, labelOffset * 1.15);
        const sc = scoreCandidate(cand, stPoint.id, stPoint.label);
        if (sc < bestScore) {
          bestScore = sc;
          bestP = cand;
        }
      }
      map.set(stPoint.id, bestP);
      placedBoxes.push({id: stPoint.id, box: getLabelBox(bestP, stPoint.label, fontSize)});
    }

    // Place non-station labels extending outward from the station line first, falling back to perpendicular/radial offsets
    for (const n of points.slice(1)) {
      const dx = n.sx - stPoint.sx;
      const dy = n.sy - stPoint.sy;
      const len = Math.hypot(dx, dy);
      const baseAngle = len > 1e-4 ? Math.atan2(dy, dx) : -Math.PI / 4;
      const offsets = [0, 0.55, -0.55, 1.05, -1.05, Math.PI / 2, -Math.PI / 2, 2.2, -2.2];
      const distMults = [1.0, 1.35, 1.8];
      let bestP = makePlacement(n.sx, n.sy, baseAngle, labelOffset);
      let bestScore = Infinity;

      for (const dm of distMults) {
        for (let oi = 0; oi < offsets.length; oi++) {
          const ang = baseAngle + offsets[oi];
          const cand = makePlacement(n.sx, n.sy, ang, labelOffset * dm);
          // Slight preference for staying close to the node and outward along the line
          const sc = scoreCandidate(cand, n.id, n.label) + (dm - 1) * 4 + oi * 0.2;
          if (sc < bestScore) {
            bestScore = sc;
            bestP = cand;
            if (sc < 0.01) break;
          }
        }
        if (bestScore < 0.01) break;
      }

      map.set(n.id, bestP);
      placedBoxes.push({id: n.id, box: getLabelBox(bestP, n.label, fontSize)});
    }

    return map;
  }, [layout, fontSize, invZoom, labelOffset, markerR]);

  const vbSize = VIEW_SIZE / zoom;
  const vbX = VIEW_SIZE / 2 - vbSize / 2 + pan.x;
  const vbY = VIEW_SIZE / 2 - vbSize / 2 + pan.y;

  const clientToSvgScale = () => {
    const el = svgRef.current;
    if (!el) return vbSize / VIEW_SIZE;
    const rect = el.getBoundingClientRect();
    const minSide = Math.max(1, Math.min(rect.width, rect.height));
    return vbSize / minSide;
  };

  const handleWheel: React.WheelEventHandler<HTMLDivElement> = (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.2 : 1 / 1.2;
    setZoom((prev) => clamp(prev * factor, MIN_ZOOM, MAX_ZOOM));
  };

  const handlePointerDown: React.PointerEventHandler<HTMLDivElement> = (e) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, {x: e.clientX, y: e.clientY});
    if (pointersRef.current.size === 1) {
      dragStartRef.current = {x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y};
      pinchStartRef.current = null;
    } else if (pointersRef.current.size === 2) {
      const [p1, p2] = Array.from(pointersRef.current.values());
      pinchStartRef.current = {
        dist: Math.max(1, Math.hypot(p2.x - p1.x, p2.y - p1.y)),
        zoom,
        panX: pan.x,
        panY: pan.y,
        midX: (p1.x + p2.x) / 2,
        midY: (p1.y + p2.y) / 2,
      };
      dragStartRef.current = null;
    }
  };

  const handlePointerMove: React.PointerEventHandler<HTMLDivElement> = (e) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, {x: e.clientX, y: e.clientY});

    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const [p1, p2] = Array.from(pointersRef.current.values());
      const dist = Math.max(1, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      const nextZoom = clamp(
        pinchStartRef.current.zoom * (dist / pinchStartRef.current.dist),
        MIN_ZOOM,
        MAX_ZOOM
      );
      const midX = (p1.x + p2.x) / 2;
      const midY = (p1.y + p2.y) / 2;
      const rect = svgRef.current?.getBoundingClientRect();
      const minSide = rect ? Math.max(1, Math.min(rect.width, rect.height)) : VIEW_SIZE;
      const scale = VIEW_SIZE / nextZoom / minSide;
      setZoom(nextZoom);
      setPan({
        x: pinchStartRef.current.panX - (midX - pinchStartRef.current.midX) * scale,
        y: pinchStartRef.current.panY - (midY - pinchStartRef.current.midY) * scale,
      });
    } else if (pointersRef.current.size === 1 && dragStartRef.current) {
      const scale = clientToSvgScale();
      setPan({
        x: dragStartRef.current.panX - (e.clientX - dragStartRef.current.x) * scale,
        y: dragStartRef.current.panY - (e.clientY - dragStartRef.current.y) * scale,
      });
    }
  };

  const handlePointerUpOrCancel: React.PointerEventHandler<HTMLDivElement> = (e) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchStartRef.current = null;
    if (pointersRef.current.size === 1) {
      const [remaining] = Array.from(pointersRef.current.values());
      dragStartRef.current = {x: remaining.x, y: remaining.y, panX: pan.x, panY: pan.y};
    } else if (pointersRef.current.size === 0) {
      dragStartRef.current = null;
    }
  };

  const handleZoomIn = (e: React.MouseEvent) => {
    e.stopPropagation();
    setZoom((prev) => clamp(prev * 1.4, MIN_ZOOM, MAX_ZOOM));
  };

  const handleZoomOut = (e: React.MouseEvent) => {
    e.stopPropagation();
    setZoom((prev) => clamp(prev / 1.4, MIN_ZOOM, MAX_ZOOM));
  };

  const handleReset = (e: React.MouseEvent) => {
    e.stopPropagation();
    setZoom(1);
    setPan({x: 0, y: 0});
  };

  const {points, stPoint} = layout;

  return (
    <div
      className="flex-1 min-h-0 w-full h-full bg-slate-50 relative overflow-hidden touch-none select-none cursor-grab active:cursor-grabbing"
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
    >
      <svg
        ref={svgRef}
        viewBox={`${vbX} ${vbY} ${vbSize} ${vbSize}`}
        className="w-full h-full block"
      >
        {/* Sight lines drawn first */}
        {stPoint &&
          points.slice(1).map((n) => (
            <line
              key={`ln_${n.id}`}
              x1={stPoint.sx}
              y1={stPoint.sy}
              x2={n.sx}
              y2={n.sy}
              stroke={
                n.kind === 'bs' ? '#EC4899' : n.kind === 'round' ? '#B45309' : '#2563EB'
              }
              strokeWidth={(n.kind === 'bs' ? 1.8 : 1.35) * invZoom}
              strokeDasharray={
                n.kind === 'bs' ? `${4.5 * invZoom} ${3 * invZoom}` : undefined
              }
            />
          ))}

        {/* Markers drawn second */}
        {points.map((n) => (
          <g key={`mk_${n.id}`}>
            {n.kind === 'station' ? (
              <polygon
                points={`${n.sx},${n.sy - 7 * invZoom} ${n.sx - 6 * invZoom},${n.sy + 5 * invZoom} ${n.sx + 6 * invZoom},${n.sy + 5 * invZoom}`}
                fill="#DB2777"
                stroke="#FFFFFF"
                strokeWidth={1.1 * invZoom}
              />
            ) : n.kind === 'bs' ? (
              <rect
                x={n.sx - 4.5 * invZoom}
                y={n.sy - 4.5 * invZoom}
                width={9 * invZoom}
                height={9 * invZoom}
                fill="#EC4899"
                stroke="#FFFFFF"
                strokeWidth={1 * invZoom}
              />
            ) : (
              <circle
                cx={n.sx}
                cy={n.sy}
                r={markerR}
                fill={n.kind === 'round' ? '#D97706' : '#2563EB'}
                stroke="#FFFFFF"
                strokeWidth={1 * invZoom}
              />
            )}
          </g>
        ))}

        {/* Labels drawn on top with halo and non-overlapping offset */}
        {points.map((n) => {
          const lp = labelPlacements.get(n.id);
          if (!lp) return null;
          return (
            <text
              key={`lb_${n.id}`}
              x={lp.x}
              y={lp.y}
              textAnchor={lp.anchor}
              dominantBaseline={lp.dominantBaseline}
              fontSize={fontSize}
              fontWeight="700"
              fill={n.kind === 'station' ? '#9D174D' : '#0F172A'}
              stroke="#F8FAFC"
              strokeWidth={3.6 * invZoom}
              strokeLinejoin="round"
              paintOrder="stroke"
            >
              {n.label}
            </text>
          );
        })}
      </svg>

      {/* Zoom controls (top-right) */}
      <div
        className="absolute top-2 right-2 z-10 flex flex-col gap-1"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={handleZoomIn}
          aria-label="拡大"
          title="拡大"
          className="w-8 h-8 rounded-lg bg-white/95 hover:bg-slate-100 border border-slate-300 shadow-sm flex items-center justify-center text-slate-800"
        >
          <Plus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={handleZoomOut}
          aria-label="縮小"
          title="縮小"
          className="w-8 h-8 rounded-lg bg-white/95 hover:bg-slate-100 border border-slate-300 shadow-sm flex items-center justify-center text-slate-800"
        >
          <Minus className="w-4 h-4" />
        </button>
        {(Math.abs(zoom - 1) > 0.04 || Math.abs(pan.x) > 1 || Math.abs(pan.y) > 1) && (
          <button
            type="button"
            onClick={handleReset}
            aria-label="全体表示"
            title="全体表示"
            className="w-8 h-8 rounded-lg bg-white/95 hover:bg-amber-50 border border-amber-300 shadow-sm flex items-center justify-center text-[#92400E]"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Compact legend (bottom-left, leaves bottom-right free for プロット/図面 switch) */}
      <div
        className="absolute bottom-2 left-2 z-10 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9.5px] font-bold text-slate-600 bg-white/92 px-2 py-1 rounded-lg border border-slate-200 shadow-2xs pointer-events-none max-w-[calc(100%-132px)]"
      >
        <span className="text-[#DB2777]">▲器械</span>
        <span className="text-[#EC4899]">■後視</span>
        <span className="text-[#D97706]">●対回</span>
        <span className="text-[#2563EB]">●単回</span>
        {Math.abs(zoom - 1) > 0.04 && (
          <span className="font-mono text-slate-500">{Math.round(zoom * 100)}%</span>
        )}
      </div>
    </div>
  );
};
