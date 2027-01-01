import type {
  RawObservation,
  RoundObservationRecord,
  StationSetup,
  SurveyPoint,
  TraverseMethod,
} from '../types/survey';
import {
  extractDateKey,
  formatDateKeyLabel,
  getTodayDateKey,
  sortDateKeysDesc,
  UNKNOWN_OBS_DATE_KEY,
} from './obsDates';
import type {ObsEdgeCandidate} from '../components/traverse/ObsPickerModal';

export interface DatedObsEdge extends ObsEdgeCandidate {
  dateKey: string;
}

export interface FieldbookDateSummary {
  dateKey: string;
  label: string;
  roundRecordCount: number;
  roundEdgeCount: number;
  obsEdgeCount: number;
  totalEdgeCount: number;
  stationNames: string[];
}

export interface StationLookup {
  bySession: Map<string, StationSetup>;
  byName: Map<string, StationSetup>;
}

function parseEpochFromId(id: string | undefined): string | null {
  if (!id) return null;
  const m = id.match(/(?:^|_)(\d{12,14})(?:_|$)/);
  if (!m) return null;
  const ms = Number(m[1]);
  if (!Number.isFinite(ms)) return null;
  const year = new Date(ms).getFullYear();
  if (year < 2000 || year > 2100) return null;
  return getTodayDateKey(ms);
}

export function resolveRoundDateKey(
  rec: RoundObservationRecord,
  lookup: StationLookup
): string {
  const fromCreatedAt = extractDateKey(rec.createdAt);
  if (fromCreatedAt) return fromCreatedAt;

  if (rec.stationSessionId) {
    const st = lookup.bySession.get(rec.stationSessionId);
    const fromSetup = extractDateKey(st?.setupAt);
    if (fromSetup) return fromSetup;
  }

  const fromId = parseEpochFromId(rec.id);
  if (fromId) return fromId;

  const fromSessionId = parseEpochFromId(rec.stationSessionId);
  if (fromSessionId) return fromSessionId;

  return UNKNOWN_OBS_DATE_KEY;
}

export function resolveObsDateKey(
  obs: RawObservation,
  lookup: StationLookup,
  pointDateById: Map<string, string>
): string {
  const fromObsDate = extractDateKey(obs.obsDate);
  if (fromObsDate) return fromObsDate;

  const fromTs = extractDateKey(obs.timestamp);
  if (fromTs) return fromTs;

  if (obs.stationSessionId) {
    const st = lookup.bySession.get(obs.stationSessionId);
    const fromSetup = extractDateKey(st?.setupAt);
    if (fromSetup) return fromSetup;
  }

  if (obs.pointId) {
    const fromPt = pointDateById.get(obs.pointId);
    if (fromPt) return fromPt;
  }

  const fromId = parseEpochFromId(obs.id);
  if (fromId) return fromId;

  return UNKNOWN_OBS_DATE_KEY;
}

export function buildFieldbookDateSummaries(
  edges: DatedObsEdge[],
  rounds: RoundObservationRecord[],
  lookup: StationLookup
): FieldbookDateSummary[] {
  const map = new Map<
    string,
    {
      roundIds: Set<string>;
      roundEdges: number;
      obsEdges: number;
      stations: Set<string>;
    }
  >();

  const ensure = (dk: string) => {
    let entry = map.get(dk);
    if (!entry) {
      entry = {
        roundIds: new Set(),
        roundEdges: 0,
        obsEdges: 0,
        stations: new Set(),
      };
      map.set(dk, entry);
    }
    return entry;
  };

  for (const r of rounds) {
    if (!r.entries || r.entries.length === 0) continue;
    const dk = resolveRoundDateKey(r, lookup);
    const entry = ensure(dk);
    entry.roundIds.add(r.id);
    if (r.stationName) entry.stations.add(r.stationName);
  }

  for (const e of edges) {
    const entry = ensure(e.dateKey);
    if (e.source === 'round') entry.roundEdges += 1;
    else entry.obsEdges += 1;
    if (e.stationName) entry.stations.add(e.stationName);
  }

  return sortDateKeysDesc(map.keys()).map((dk) => {
    const entry = map.get(dk)!;
    return {
      dateKey: dk,
      label: formatDateKeyLabel(dk),
      roundRecordCount: entry.roundIds.size,
      roundEdgeCount: entry.roundEdges,
      obsEdgeCount: entry.obsEdges,
      totalEdgeCount: entry.roundEdges + entry.obsEdges,
      stationNames: Array.from(entry.stations).sort((a, b) => a.localeCompare(b, 'ja')),
    };
  });
}

/**
 * Pick the best edge matching station -> to (optionally matching backsight).
 * Prefers round observations (対回観測) over single observations, then most recent.
 */
export function pickBestEdge(
  edges: DatedObsEdge[],
  stationName: string,
  toName: string,
  backsightName?: string
): DatedObsEdge | null {
  const st = stationName.trim();
  const to = toName.trim();
  const bs = (backsightName ?? '').trim();
  if (!st || !to) return null;

  const exact = edges.filter((e) => e.stationName === st && e.toName === to);
  if (exact.length === 0) return null;

  const scored = exact.map((e) => {
    let score = 0;
    if (bs && e.backsightName === bs) score += 100;
    else if (bs && e.backsightName && e.backsightName !== bs) score -= 40;
    if (e.source === 'round') score += 30;
    if (e.roundCount && e.roundCount > 1) score += Math.min(10, e.roundCount);
    return {e, score};
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.e ?? null;
}

/**
 * Pick the best edge for a terminal/closing angle (closed external or connecting).
 */
export function pickClosingEdge(
  edges: DatedObsEdge[],
  stationName: string,
  backsightName: string,
  toName: string
): DatedObsEdge | null {
  return pickBestEdge(edges, stationName, toName, backsightName);
}

/**
 * Build an adjacency map (station -> list of unique target names) from selected-date edges.
 */
function buildAdjacency(edges: DatedObsEdge[]): Map<string, Set<string>> {
  const adj = new Map<string, Set<string>>();
  for (const e of edges) {
    if (!e.stationName || !e.toName || e.stationName === e.toName) continue;
    let set = adj.get(e.stationName);
    if (!set) {
      set = new Set();
      adj.set(e.stationName, set);
    }
    set.add(e.toName);
  }
  return adj;
}

export interface AutoRouteResult {
  /** Sequence of node names including start (e.g. ['T1', 'T2', 'T3', 'T4', 'T1']) */
  nodePath: string[];
  /** Ordered edges for each leg */
  edges: DatedObsEdge[];
  /** Optional closing/terminal angle edge (closed external / connecting) */
  closingEdge: DatedObsEdge | null;
  /** Optional warning message if no complete route was found */
  warning?: string;
}

/**
 * Automatically assemble a traverse route strictly from the selected-date fieldbook edges
 * and the selected known point names.
 */
export function autoBuildTraverseRoute(params: {
  method: TraverseMethod;
  lastStationBacksight: boolean;
  startName: string;
  bsName?: string;
  lastPointName?: string;
  endName?: string;
  closingBsName?: string;
  edges: DatedObsEdge[];
}): AutoRouteResult {
  const {
    method,
    lastStationBacksight,
    startName,
    bsName = '',
    lastPointName = '',
    endName = '',
    closingBsName = '',
    edges,
  } = params;

  const st = startName.trim();
  const bs = bsName.trim();
  const end = endName.trim();
  const lastPt = lastPointName.trim();
  const closingBs = closingBsName.trim();

  if (!st) {
    return {nodePath: [], edges: [], closingEdge: null, warning: '始点を選択してください'};
  }
  if (edges.length === 0) {
    return {
      nodePath: [],
      edges: [],
      closingEdge: null,
      warning: '選択した観測日に電子野帳の観測データがありません',
    };
  }

  const adj = buildAdjacency(edges);

  // RADIAL: all outgoing edges from start (excluding backsight)
  if (method === 'radial') {
    const targets = Array.from(adj.get(st) ?? []).filter((t) => t !== bs && t !== st);
    targets.sort((a, b) => a.localeCompare(b, 'ja'));
    const chosen: DatedObsEdge[] = [];
    for (const t of targets) {
      const e = pickBestEdge(edges, st, t, bs);
      if (e) chosen.push(e);
    }
    if (chosen.length === 0) {
      return {
        nodePath: [st],
        edges: [],
        closingEdge: null,
        warning: `選択日の電子野帳に「${st}」からの観測辺が見つかりません`,
      };
    }
    return {nodePath: [st, ...chosen.map((e) => e.toName)], edges: chosen, closingEdge: null};
  }

  // CLOSED: cycle start -> ... -> start (length >= 3 edges)
  if (method === 'closed') {
    // BFS for shortest simple cycle returning to st (excluding external bs)
    const queue: Array<string[]> = [];
    const firstNeighbors = Array.from(adj.get(st) ?? []).filter(
      (n) => n !== st && (lastStationBacksight || n !== bs)
    );
    // Avoid stepping directly into lastPt on leg 1 if we know lastPt
    const orderedFirst = firstNeighbors.sort((a, b) => {
      if (lastPt && a === lastPt) return 1;
      if (lastPt && b === lastPt) return -1;
      return a.localeCompare(b, 'ja');
    });
    for (const n of orderedFirst) {
      queue.push([st, n]);
    }

    let bestPath: string[] | null = null;
    let fallbackPath: string[] | null = null;
    const maxLen = 18;
    let safety = 0;

    while (queue.length > 0 && safety < 4000) {
      safety += 1;
      const path = queue.shift()!;
      const cur = path[path.length - 1];
      const neighbors = Array.from(adj.get(cur) ?? []);

      if (path.length >= 4 && neighbors.includes(st)) {
        const candidate = [...path, st];
        const prev = path[path.length - 1];
        if (!lastStationBacksight || !lastPt || prev === lastPt) {
          bestPath = candidate;
          break;
        }
        if (!fallbackPath) fallbackPath = candidate;
      }

      if (path.length >= maxLen) continue;
      for (const next of neighbors) {
        if (next === st) continue;
        if (!lastStationBacksight && next === bs) continue;
        if (path.includes(next)) continue;
        queue.push([...path, next]);
      }
    }

    const nodePath = bestPath ?? fallbackPath;
    if (!nodePath) {
      return {
        nodePath: [st],
        edges: [],
        closingEdge: null,
        warning: `選択日の電子野帳で「${st}」から一周して戻る閉合路線が見つかりません`,
      };
    }

    const chosen: DatedObsEdge[] = [];
    for (let i = 0; i < nodePath.length - 1; i++) {
      const from = nodePath[i];
      const to = nodePath[i + 1];
      const legBs =
        i === 0
          ? lastStationBacksight
            ? nodePath[nodePath.length - 2]
            : bs
          : nodePath[i - 1];
      const e = pickBestEdge(edges, from, to, legBs);
      if (e) chosen.push(e);
    }

    let closingEdge: DatedObsEdge | null = null;
    if (!lastStationBacksight && nodePath.length >= 4) {
      closingEdge = pickClosingEdge(edges, st, nodePath[nodePath.length - 2], nodePath[1]);
    }

    return {nodePath, edges: chosen, closingEdge};
  }

  // CONNECTING / TWO_POINT / THREE_POINT: shortest simple path start -> ... -> end
  if (method === 'connecting' || method === 'two_point' || method === 'three_point') {
    if (!end) {
      return {nodePath: [st], edges: [], closingEdge: null, warning: '終点を選択してください'};
    }
    const queue: Array<string[]> = [[st]];
    const visited = new Set<string>([st]);
    let foundPath: string[] | null = null;
    let safety = 0;

    while (queue.length > 0 && safety < 4000) {
      safety += 1;
      const path = queue.shift()!;
      const cur = path[path.length - 1];
      if (cur === end && path.length >= 2) {
        foundPath = path;
        break;
      }
      if (path.length >= 20) continue;
      const neighbors = Array.from(adj.get(cur) ?? []).sort((a, b) => a.localeCompare(b, 'ja'));
      for (const next of neighbors) {
        if (next === bs && next !== end) continue;
        if (next === closingBs && next !== end) continue;
        if (path.includes(next)) continue;
        if (next !== end && visited.has(next)) continue;
        if (next !== end) visited.add(next);
        queue.push([...path, next]);
      }
    }

    if (!foundPath) {
      return {
        nodePath: [st],
        edges: [],
        closingEdge: null,
        warning: `選択日の電子野帳で「${st}」→「${end}」を結ぶ路線が見つかりません`,
      };
    }

    const chosen: DatedObsEdge[] = [];
    for (let i = 0; i < foundPath.length - 1; i++) {
      const from = foundPath[i];
      const to = foundPath[i + 1];
      const legBs =
        method === 'two_point' && i === 0 ? '' : i === 0 ? bs : foundPath[i - 1];
      const e = pickBestEdge(edges, from, to, legBs);
      if (e) chosen.push(e);
    }

    let closingEdge: DatedObsEdge | null = null;
    if (method === 'connecting' && closingBs && foundPath.length >= 2) {
      closingEdge = pickClosingEdge(
        edges,
        end,
        foundPath[foundPath.length - 2],
        closingBs
      );
    }

    return {nodePath: foundPath, edges: chosen, closingEdge};
  }

  // OPEN: longest simple path starting from start (avoiding backsight)
  let bestOpen: string[] = [st];
  const dfs = (path: string[]) => {
    if (path.length > bestOpen.length) bestOpen = [...path];
    if (path.length >= 16) return;
    const cur = path[path.length - 1];
    const neighbors = Array.from(adj.get(cur) ?? []).filter(
      (n) => n !== bs && !path.includes(n)
    );
    for (const next of neighbors) {
      dfs([...path, next]);
    }
  };
  dfs([st]);

  if (bestOpen.length < 2) {
    return {
      nodePath: [st],
      edges: [],
      closingEdge: null,
      warning: `選択日の電子野帳に「${st}」から続く観測辺が見つかりません`,
    };
  }

  const chosen: DatedObsEdge[] = [];
  for (let i = 0; i < bestOpen.length - 1; i++) {
    const from = bestOpen[i];
    const to = bestOpen[i + 1];
    const legBs = i === 0 ? bs : bestOpen[i - 1];
    const e = pickBestEdge(edges, from, to, legBs);
    if (e) chosen.push(e);
  }

  return {nodePath: bestOpen, edges: chosen, closingEdge: null};
}

export interface EstimatedPointPos {
  name: string;
  x: number;
  y: number;
  isKnown: boolean;
  point?: SurveyPoint;
}

/**
 * Compute real positions for known points and approximate BFS positions for
 * unregistered fieldbook-observed points so they can be shown on the plan map.
 */
export function buildMapPointsWithEstimates(
  knownPoints: SurveyPoint[],
  edges: DatedObsEdge[]
): EstimatedPointPos[] {
  const byName = new Map<string, EstimatedPointPos>();
  for (const p of knownPoints) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    byName.set(p.name, {name: p.name, x: p.x, y: p.y, isKnown: true, point: p});
  }

  const allObservedNames = new Set<string>();
  for (const e of edges) {
    if (e.stationName) allObservedNames.add(e.stationName);
    if (e.backsightName) allObservedNames.add(e.backsightName);
    if (e.toName) allObservedNames.add(e.toName);
  }

  // BFS estimate using known coordinates + BS azimuth + turnRad + hd
  let changed = true;
  let pass = 0;
  while (changed && pass < 8) {
    changed = false;
    pass += 1;
    for (const e of edges) {
      if (!e.stationName || !e.toName || e.hd <= 0) continue;
      const stPos = byName.get(e.stationName);
      if (!stPos || byName.has(e.toName)) continue;

      const bsPos = e.backsightName ? byName.get(e.backsightName) : undefined;
      if (bsPos) {
        const dx = bsPos.x - stPos.x;
        const dy = bsPos.y - stPos.y;
        if (Math.hypot(dx, dy) > 1e-6) {
          const bsAz = Math.atan2(dy, dx);
          const az = bsAz + e.turnRad;
          byName.set(e.toName, {
            name: e.toName,
            x: stPos.x + e.hd * Math.cos(az),
            y: stPos.y + e.hd * Math.sin(az),
            isKnown: false,
          });
          changed = true;
        }
      }
    }
  }

  // Place any still-unplaced observed points in a neat ring around centroid (fallback)
  const placed = Array.from(byName.values());
  const missing = Array.from(allObservedNames).filter((n) => !byName.has(n));
  if (missing.length > 0) {
    const cx = placed.length > 0 ? placed.reduce((s, p) => s + p.x, 0) / placed.length : 0;
    const cy = placed.length > 0 ? placed.reduce((s, p) => s + p.y, 0) / placed.length : 0;
    let maxR = 20;
    for (const p of placed) {
      maxR = Math.max(maxR, Math.hypot(p.x - cx, p.y - cy));
    }
    const ringR = maxR * 0.7 + 15;
    missing.forEach((name, idx) => {
      const ang = (idx / missing.length) * Math.PI * 2;
      byName.set(name, {
        name,
        x: cx + ringR * Math.cos(ang),
        y: cy + ringR * Math.sin(ang),
        isKnown: false,
      });
    });
  }

  return Array.from(byName.values());
}
