import type {TraverseDraftLeg, TraverseMethod} from '../types/survey';
import type {ObsEdgeCandidate} from '../components/traverse/ObsPickerModal';
import {radToDmsParts} from './traverseCalc';

export interface AutoRouteResult {
  legs: TraverseDraftLeg[];
  edges: ObsEdgeCandidate[];
  closingEdge?: ObsEdgeCandidate;
  summary: string;
  complete: boolean;
}

function preferRoundSort(edges: ObsEdgeCandidate[]): ObsEdgeCandidate[] {
  return [...edges].sort((a, b) => {
    if (a.source !== b.source) return a.source === 'round' ? -1 : 1;
    return 0;
  });
}

/**
 * Finds the best continuous traverse route from recorded TS observations.
 * - For `radial`: returns all outgoing rays from `startName` (excluding `bsName`).
 * - For `closed`: finds a loop `startName -> ... -> startName` (at least 2 legs) via BFS.
 * - For `connecting` / `two_point` / `three_point`: finds shortest path `startName -> ... -> endName`.
 * - For `open`: greedily follows longest non-revisiting chain from `startName`.
 *
 * When `preferredNames` is provided, edges whose endpoints are inside it are prioritized
 * without breaking paths that pass through intermediate non-control station points.
 */
export function buildAutoRouteFromObservations(params: {
  method: TraverseMethod;
  startName: string;
  bsName?: string;
  endName?: string;
  closingBsName?: string;
  lastStationBacksight: boolean;
  edges: ObsEdgeCandidate[];
  preferredNames?: Set<string>;
}): AutoRouteResult | null {
  const {
    method,
    startName,
    bsName = '',
    endName = '',
    closingBsName = '',
    lastStationBacksight,
    edges,
    preferredNames,
  } = params;
  const st = startName.trim();
  if (!st || edges.length === 0) return null;

  const byStation = new Map<string, ObsEdgeCandidate[]>();
  for (const e of edges) {
    if (!e.stationName || !e.toName || e.stationName === e.toName) continue;
    const list = byStation.get(e.stationName) ?? [];
    list.push(e);
    byStation.set(e.stationName, list);
  }

  const scoreEdge = (e: ObsEdgeCandidate): number => {
    let s = e.source === 'round' ? 10 : 0;
    if (preferredNames && preferredNames.size > 0) {
      if (preferredNames.has(e.toName)) s += 5;
      if (preferredNames.has(e.stationName)) s += 2;
    }
    return s;
  };

  const getSortedOutgoing = (cur: string, expectedBs: string) => {
    const raw = byStation.get(cur) ?? [];
    const bsMatched = expectedBs
      ? raw.filter((e) => !e.backsightName || e.backsightName === expectedBs)
      : raw;
    const list = bsMatched.length > 0 ? bsMatched : raw;
    return [...list].sort((a, b) => scoreEdge(b) - scoreEdge(a));
  };

  const edgeToLeg = (e: ObsEdgeCandidate, idx: number): TraverseDraftLeg => {
    const p = radToDmsParts(e.turnRad);
    const isTwoPtFirst = method === 'two_point' && idx === 0;
    return {
      id: `auto_${e.id}_${idx}`,
      toName: e.toName,
      haDeg: isTwoPtFirst ? null : p.deg,
      haMin: isTwoPtFirst ? null : p.min,
      haSec: isTwoPtFirst ? null : p.sec,
      hd: e.hd,
      vd: e.vd,
      adoptedObsId: e.id,
      adoptedFrom: {
        stationName: e.stationName,
        backsightName: e.backsightName,
        toName: e.toName,
      },
      adoptedSourceLabel: e.sourceLabel,
      angleFromObs: !isTwoPtFirst,
    };
  };

  if (method === 'radial') {
    const raw = preferRoundSort(byStation.get(st) ?? []);
    if (raw.length === 0) return null;
    const filtered = bsName ? raw.filter((e) => e.toName !== bsName) : raw;
    const chosen = filtered.length > 0 ? filtered : raw;
    // Deduplicate by destination keeping preferred edge (round first)
    const seen = new Set<string>();
    const unique: ObsEdgeCandidate[] = [];
    for (const e of chosen) {
      if (seen.has(e.toName)) continue;
      seen.add(e.toName);
      unique.push(e);
    }
    return {
      legs: unique.map(edgeToLeg),
      edges: unique,
      complete: true,
      summary: `${st} から放射 ${unique.length}点`,
    };
  }

  let path: ObsEdgeCandidate[] = [];
  let complete = false;

  if (method === 'closed' || (endName.trim() && (method === 'connecting' || method === 'two_point' || method === 'three_point'))) {
    const goal = method === 'closed' ? st : endName.trim();
    const minSteps = method === 'closed' ? 2 : 1;

    // BFS with path state capped to keep mobile performance instant
    const queue: Array<{cur: string; prevBs: string; path: ObsEdgeCandidate[]; visited: Set<string>}> = [
      {cur: st, prevBs: bsName, path: [], visited: new Set([st])},
    ];
    let expansions = 0;
    const MAX_EXPANSIONS = 600;
    let bestPartial: ObsEdgeCandidate[] = [];

    while (queue.length > 0 && expansions < MAX_EXPANSIONS) {
      const node = queue.shift()!;
      expansions += 1;
      if (node.path.length > bestPartial.length) {
        bestPartial = node.path;
      }
      if (node.path.length >= 16) continue;

      const outgoing = getSortedOutgoing(node.cur, node.prevBs);
      for (const e of outgoing) {
        if (e.toName === goal && node.path.length + 1 >= minSteps) {
          path = [...node.path, e];
          complete = true;
          break;
        }
        if (node.visited.has(e.toName)) continue;
        if (method === 'closed' && e.toName === bsName) continue;
        const nextVisited = new Set(node.visited);
        nextVisited.add(e.toName);
        queue.push({
          cur: e.toName,
          prevBs: node.cur,
          path: [...node.path, e],
          visited: nextVisited,
        });
      }
      if (complete) break;
    }

    if (!complete && bestPartial.length > 0) {
      path = bestPartial;
    }
  } else {
    // Open traverse: follow longest preferred non-revisiting chain
    const visited = new Set<string>([st]);
    let cur = st;
    let prevBs = bsName;
    for (let step = 0; step < 25; step++) {
      const cands = getSortedOutgoing(cur, prevBs).filter(
        (e) => !visited.has(e.toName) && e.toName !== bsName
      );
      if (cands.length === 0) break;
      const next = cands[0];
      path.push(next);
      visited.add(next.toName);
      prevBs = cur;
      cur = next.toName;
    }
    complete = path.length > 0;
  }

  if (path.length === 0) return null;

  // Lookup closing / ending angle if applicable
  let closingEdge: ObsEdgeCandidate | undefined;
  if (method === 'closed' && !lastStationBacksight && path.length >= 2) {
    const lastStation = path[path.length - 2].toName;
    const secondPoint = path[0].toName;
    const cands = preferRoundSort(byStation.get(st) ?? []);
    closingEdge =
      cands.find(
        (e) => e.toName === secondPoint && e.backsightName === lastStation
      ) ??
      cands.find((e) => e.toName === secondPoint);
  } else if (method === 'connecting' && endName.trim() && closingBsName.trim() && path.length >= 1) {
    const lastStation = path.length >= 2 ? path[path.length - 2].toName : st;
    const cands = preferRoundSort(byStation.get(endName.trim()) ?? []);
    closingEdge =
      cands.find(
        (e) => e.toName === closingBsName.trim() && e.backsightName === lastStation
      ) ??
      cands.find((e) => e.toName === closingBsName.trim());
  }

  const names = [st, ...path.map((e) => e.toName)];
  return {
    legs: path.map(edgeToLeg),
    edges: path,
    closingEdge,
    complete,
    summary: `${names.join(' → ')}（${path.length}辺）`,
  };
}
