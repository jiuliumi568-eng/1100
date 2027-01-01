import {
  ObsDataset,
  RawObservation,
  RoundObservationRecord,
  SurveyJob,
  SurveyPoint,
} from '../types/survey';
import {
  buildObsDateSummaries,
  createObsDateContext,
  extractDateKey,
  getObservationDateKey,
  getPointDateKey,
  getRoundDateKey,
  getTodayDateKey,
  ObsDateResolverContext,
  UNKNOWN_OBS_DATE_KEY,
} from './obsDates';

export function formatObsDatasetName(index: number): string {
  return `観測データ${Math.max(1, Math.floor(index))}`;
}

export function getNextObsDatasetName(datasets: ObsDataset[]): string {
  let maxNum = 0;
  for (const ds of datasets) {
    const m = ds.name.trim().match(/^観測データ\s*(\d+)$/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  const fallback = datasets.length + 1;
  return formatObsDatasetName(Math.max(maxNum + 1, fallback));
}

export function createObsDataset(params?: {
  id?: string;
  name?: string;
  dateKey?: string;
  note?: string;
  existing?: ObsDataset[];
}): ObsDataset {
  const dateKey = extractDateKey(params?.dateKey) ?? getTodayDateKey();
  const name =
    params?.name?.trim() || getNextObsDatasetName(params?.existing ?? []);
  const id =
    params?.id ||
    `obsds_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    id,
    name,
    dateKey,
    createdAt: new Date().toISOString(),
    ...(params?.note?.trim() ? {note: params.note.trim()} : {}),
  };
}

function deriveLegacyObsDatasets(
  job: SurveyJob,
  ctx?: ObsDateResolverContext
): ObsDataset[] {
  const dateCtx = ctx ?? createObsDateContext(job);
  const summaries = buildObsDateSummaries(job, dateCtx);
  const recordedDateKeys = summaries
    .filter((s) => s.observations > 0 || s.rounds > 0)
    .map((s) => s.dateKey);

  const uniqueKeys =
    recordedDateKeys.length > 0
      ? Array.from(new Set(recordedDateKeys))
      : [
          extractDateKey(job.obsDate) ??
            extractDateKey(job.createdAt) ??
            getTodayDateKey(),
        ];

  // Chronological order so oldest date is 観測データ1, next is 観測データ2, etc.
  const ordered = uniqueKeys.sort((a, b) => {
    if (a === UNKNOWN_OBS_DATE_KEY && b === UNKNOWN_OBS_DATE_KEY) return 0;
    if (a === UNKNOWN_OBS_DATE_KEY) return 1;
    if (b === UNKNOWN_OBS_DATE_KEY) return -1;
    return a.localeCompare(b);
  });

  return ordered.map((dk, idx) => ({
    id: `ds_date_${dk}`,
    name: formatObsDatasetName(idx + 1),
    dateKey: dk === UNKNOWN_OBS_DATE_KEY ? getTodayDateKey() : dk,
    createdAt: job.createdAt || new Date().toISOString(),
  }));
}

/**
 * Returns the job's observation datasets (explicit if saved, or derived chronologically
 * from existing observations/rounds for backwards compatibility with legacy jobs).
 */
export function getResolvedObsDatasets(
  job: SurveyJob,
  ctx?: ObsDateResolverContext
): ObsDataset[] {
  if (Array.isArray(job.obsDatasets) && job.obsDatasets.length > 0) {
    return job.obsDatasets;
  }
  return deriveLegacyObsDatasets(job, ctx);
}

export function getActiveObsDataset(
  job: SurveyJob,
  datasets?: ObsDataset[]
): ObsDataset {
  const list = datasets && datasets.length > 0 ? datasets : getResolvedObsDatasets(job);
  if (job.activeObsDatasetId) {
    const found = list.find((ds) => ds.id === job.activeObsDatasetId);
    if (found) return found;
  }
  const jobDateKey = extractDateKey(job.obsDate);
  if (jobDateKey) {
    const matched = [...list].reverse().find((ds) => ds.dateKey === jobDateKey);
    if (matched) return matched;
  }
  return list[list.length - 1];
}

/**
 * Materializes derived datasets onto a job before mutation (create / rename / date edit),
 * preserving existing links without destructively rewriting historical observations.
 */
export function materializeObsDatasets(job: SurveyJob): {
  obsDatasets: ObsDataset[];
  activeObsDatasetId: string;
} {
  const list = getResolvedObsDatasets(job);
  const active = getActiveObsDataset(job, list);
  return {
    obsDatasets: list.map((ds) => ({...ds})),
    activeObsDatasetId: active.id,
  };
}

function resolveDatasetIdByDate(
  dateKey: string,
  datasets: ObsDataset[]
): string {
  const byDate = datasets.find((ds) => ds.dateKey === dateKey);
  if (byDate) return byDate.id;
  return datasets[0]?.id ?? '';
}

export function getObservationDatasetId(
  obs: RawObservation,
  datasets: ObsDataset[],
  ctx: ObsDateResolverContext
): string {
  if (obs.obsDatasetId && datasets.some((ds) => ds.id === obs.obsDatasetId)) {
    return obs.obsDatasetId;
  }
  return resolveDatasetIdByDate(getObservationDateKey(obs, ctx), datasets);
}

export function getPointDatasetId(
  pt: SurveyPoint,
  datasets: ObsDataset[],
  ctx: ObsDateResolverContext
): string {
  if (pt.obsDatasetId && datasets.some((ds) => ds.id === pt.obsDatasetId)) {
    return pt.obsDatasetId;
  }
  return resolveDatasetIdByDate(getPointDateKey(pt, ctx), datasets);
}

export function getRoundDatasetId(
  rec: RoundObservationRecord,
  datasets: ObsDataset[],
  ctx: ObsDateResolverContext
): string {
  if (rec.obsDatasetId && datasets.some((ds) => ds.id === rec.obsDatasetId)) {
    return rec.obsDatasetId;
  }
  return resolveDatasetIdByDate(getRoundDateKey(rec, ctx), datasets);
}

export interface ObsDatasetStats {
  datasetId: string;
  observations: number;
  points: number;
  rounds: number;
  total: number;
}

export function buildObsDatasetStats(
  job: SurveyJob,
  datasets?: ObsDataset[],
  ctx?: ObsDateResolverContext
): ObsDatasetStats[] {
  const dateCtx = ctx ?? createObsDateContext(job);
  const list = datasets && datasets.length > 0 ? datasets : getResolvedObsDatasets(job, dateCtx);
  const map = new Map<string, ObsDatasetStats>();
  for (const ds of list) {
    map.set(ds.id, {
      datasetId: ds.id,
      observations: 0,
      points: 0,
      rounds: 0,
      total: 0,
    });
  }
  for (const obs of job.observations) {
    const id = getObservationDatasetId(obs, list, dateCtx);
    const s = map.get(id);
    if (s) {
      s.observations += 1;
      s.total += 1;
    }
  }
  for (const pt of job.points) {
    const id = getPointDatasetId(pt, list, dateCtx);
    const s = map.get(id);
    if (s) {
      s.points += 1;
      s.total += 1;
    }
  }
  for (const r of job.rounds ?? []) {
    const id = getRoundDatasetId(r, list, dateCtx);
    const s = map.get(id);
    if (s) {
      s.rounds += 1;
      s.total += 1;
    }
  }
  return list.map((ds) => map.get(ds.id)!);
}
