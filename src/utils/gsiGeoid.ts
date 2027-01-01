import type {GeoidModelType, TraverseGsiMeta} from '../types/survey';

const XY2BL_URL =
  'https://vldb.gsi.go.jp/sokuchi/surveycalc/surveycalc/xy2bl.pl';
const GEOID2024_URL =
  'https://vldb.gsi.go.jp/sokuchi/surveycalc/geoid/calcgh/cgi/geoidcalc.pl';
const GEOID2011_URL =
  'https://vldb.gsi.go.jp/sokuchi/surveycalc/geoid/calcgh2011/cgi/geoidcalc.pl';

export interface GsiPointInput {
  name: string;
  x: number;
  y: number;
}

export interface GsiFetchResult {
  ok: true;
  geoidN: number;
  mapScaleM: number;
  meta: TraverseGsiMeta;
  perPoint: Array<{
    name: string;
    lat: number;
    lon: number;
    scaleFactor: number;
    geoidHeight: number;
    heightRefConv: number;
    totalN: number;
  }>;
}

export interface GsiFetchError {
  ok: false;
  reason: string;
  isCorsOrNetwork: boolean;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface AndroidGsiBridgeWindow extends Window {
  AndroidS5Bridge?: {
    fetchGsiJson?: (reqId: string, url: string) => void;
  };
  __onAndroidGsiResult?: (reqId: string, payloadJson: string) => void;
}

const pendingAndroidGsi = new Map<
  string,
  {resolve: (val: unknown) => void; reject: (err: Error) => void; timer: ReturnType<typeof setTimeout>}
>();

let androidGsiCounter = 0;

function ensureAndroidGsiCallback() {
  if (typeof window === 'undefined') return;
  const w = window as AndroidGsiBridgeWindow;
  if (!w.__onAndroidGsiResult) {
    w.__onAndroidGsiResult = (reqId: string, payloadJson: string) => {
      const entry = pendingAndroidGsi.get(reqId);
      if (!entry) return;
      pendingAndroidGsi.delete(reqId);
      clearTimeout(entry.timer);
      try {
        const parsed = JSON.parse(payloadJson) as {ok?: boolean; body?: string; error?: string};
        if (parsed.ok && typeof parsed.body === 'string') {
          entry.resolve(JSON.parse(parsed.body));
        } else {
          entry.reject(new Error(parsed.error || 'Android通信エラー'));
        }
      } catch (e) {
        entry.reject(e instanceof Error ? e : new Error('応答JSONの解析に失敗しました'));
      }
    };
  }
}

export function hasAndroidGsiRelay(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as AndroidGsiBridgeWindow;
  return typeof w.AndroidS5Bridge?.fetchGsiJson === 'function';
}

async function fetchJsonViaAndroidBridge(url: string, timeoutMs = 12000): Promise<unknown> {
  ensureAndroidGsiCallback();
  const w = window as AndroidGsiBridgeWindow;
  const reqId = `gsi_${Date.now()}_${++androidGsiCounter}`;
  return new Promise<unknown>((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingAndroidGsi.delete(reqId);
      const err = new Error('timeout');
      err.name = 'AbortError';
      reject(err);
    }, timeoutMs);
    pendingAndroidGsi.set(reqId, {resolve, reject, timer});
    try {
      w.AndroidS5Bridge!.fetchGsiJson!(reqId, url);
    } catch (e) {
      pendingAndroidGsi.delete(reqId);
      clearTimeout(timer);
      reject(e instanceof Error ? e : new Error('Android通信の呼び出しに失敗しました'));
    }
  });
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 10000): Promise<unknown> {
  if (hasAndroidGsiRelay()) {
    return await fetchJsonViaAndroidBridge(url, Math.max(timeoutMs, 12000));
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function toFiniteNumber(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const n = Number(raw);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

// Track last call timestamps to respect GSI rate limits:
// xy2bl & geoid2011: max 10 requests / 10s; geoid2024: max 3 requests / 10s
let lastXy2blAt = 0;
let lastGeoid2024At = 0;
let lastGeoid2011At = 0;

/**
 * Fetches plane-to-latlon scaleFactor and geoid height (N) from GSI APIs serially.
 *
 * Verified live JSON response schemas (2026-12):
 * - xy2bl.pl:
 *   {"OutputData":{"latitude":"35.68451008","longitude":"139.76704407","gridConv":"...","scaleFactor":"0.99990044"}}
 * - geoid2024 (calcgh/cgi/geoidcalc.pl):
 *   {"OutputData":{"latitude":"...","longitude":"...","geoidHeight":"36.7848","HeightReferenceConversion":"0.0000","geoidHeight+HeightReferenceConversion":"36.7848"}}
 * - geoid2011 (calcgh2011/cgi/geoidcalc.pl):
 *   {"OutputData":{"latitude":"...","longitude":"...","geoidHeight":"36.6860"}}
 *
 * Note: vldb.gsi.go.jp sends `Access-Control-Allow-Origin: http://vldb.gsi.go.jp https://vldb.gsi.go.jp`,
 * so direct browser fetches from other origins may fail with CORS TypeError.
 * In that case this function returns `ok: false, isCorsOrNetwork: true` without fabricating values.
 */
export async function fetchGsiGeoidAndScale(
  points: GsiPointInput[],
  zone: number,
  geoidModel: GeoidModelType,
  onProgress?: (msg: string) => void
): Promise<GsiFetchResult | GsiFetchError> {
  if (points.length === 0) {
    return {
      ok: false,
      reason: '取得対象の基準点（始点・終点）がありません',
      isCorsOrNetwork: false,
    };
  }
  if (!Number.isInteger(zone) || zone < 1 || zone > 19) {
    return {
      ok: false,
      reason: '系番号は 1〜19 を指定してください',
      isCorsOrNetwork: false,
    };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      reason: 'オフライン（圏外）のため取得できません。手入力で続行してください。',
      isCorsOrNetwork: true,
    };
  }

  const perPoint: GsiFetchResult['perPoint'] = [];

  try {
    for (let i = 0; i < points.length; i++) {
      const pt = points[i];
      if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
        return {
          ok: false,
          reason: `${pt.name} の座標が無効です`,
          isCorsOrNetwork: false,
        };
      }

      // 1) xy2bl.pl (serial, >=1.1s spacing)
      const xyGap = Date.now() - lastXy2blAt;
      if (lastXy2blAt > 0 && xyGap < 1100) {
        await sleep(1100 - xyGap);
      }
      onProgress?.(`${pt.name} の緯度・経度・縮尺係数を取得中 (${i + 1}/${points.length})...`);
      const xyUrl =
        `${XY2BL_URL}?outputType=json&refFrame=2&zone=${zone}` +
        `&publicX=${pt.x.toFixed(3)}&publicY=${pt.y.toFixed(3)}`;
      lastXy2blAt = Date.now();
      const xyJson = (await fetchJsonWithTimeout(xyUrl)) as {
        OutputData?: Record<string, unknown>;
      };
      const xyOut = xyJson?.OutputData;
      const lat = toFiniteNumber(xyOut?.latitude);
      const lon = toFiniteNumber(xyOut?.longitude);
      const scaleFactor = toFiniteNumber(xyOut?.scaleFactor);
      if (lat === null || lon === null || scaleFactor === null) {
        return {
          ok: false,
          reason: `${pt.name} の縮尺係数・経緯度を取得できませんでした（系番号や座標範囲を確認してください）`,
          isCorsOrNetwork: false,
        };
      }

      // 2) geoidcalc.pl (serial; geoid2024 >=3.5s spacing, geoid2011 >=1.1s spacing)
      if (geoidModel === 'geoid2024') {
        const gap = Date.now() - lastGeoid2024At;
        if (lastGeoid2024At > 0 && gap < 3500) {
          onProgress?.('国土地理院APIの制限に合わせて待機中...');
          await sleep(3500 - gap);
        }
      } else {
        const gap = Date.now() - lastGeoid2011At;
        if (lastGeoid2011At > 0 && gap < 1100) {
          await sleep(1100 - gap);
        }
      }
      onProgress?.(`${pt.name} のジオイド高を取得中 (${i + 1}/${points.length})...`);
      const geoidBase = geoidModel === 'geoid2024' ? GEOID2024_URL : GEOID2011_URL;
      const geoidUrl = `${geoidBase}?outputType=json&latitude=${lat}&longitude=${lon}`;
      if (geoidModel === 'geoid2024') lastGeoid2024At = Date.now();
      else lastGeoid2011At = Date.now();

      const geoidJson = (await fetchJsonWithTimeout(geoidUrl)) as {
        OutputData?: Record<string, unknown>;
      };
      const gOut = geoidJson?.OutputData;
      const geoidHeight = toFiniteNumber(gOut?.geoidHeight);
      if (geoidHeight === null) {
        return {
          ok: false,
          reason: `${pt.name} のジオイド高を取得できませんでした（範囲外または応答エラー）`,
          isCorsOrNetwork: false,
        };
      }

      let heightRefConv = 0;
      let totalN = geoidHeight;
      if (geoidModel === 'geoid2024') {
        heightRefConv = toFiniteNumber(gOut?.HeightReferenceConversion) ?? 0;
        const combined = toFiniteNumber(gOut?.['geoidHeight+HeightReferenceConversion']);
        totalN = combined !== null ? combined : geoidHeight + heightRefConv;
      }

      perPoint.push({
        name: pt.name,
        lat,
        lon,
        scaleFactor,
        geoidHeight,
        heightRefConv,
        totalN,
      });
    }

    const avgN = Number(
      (perPoint.reduce((s, p) => s + p.totalN, 0) / perPoint.length).toFixed(4)
    );
    const avgM = Number(
      (perPoint.reduce((s, p) => s + p.scaleFactor, 0) / perPoint.length).toFixed(8)
    );

    if (!Number.isFinite(avgN) || !Number.isFinite(avgM)) {
      return {
        ok: false,
        reason: '取得値が無効なため反映しませんでした',
        isCorsOrNetwork: false,
      };
    }

    return {
      ok: true,
      geoidN: avgN,
      mapScaleM: avgM,
      perPoint,
      meta: {
        source:
          geoidModel === 'geoid2024'
            ? '国土地理院API（平面直角座標→経緯度 / ジオイド2024）'
            : '国土地理院API（平面直角座標→経緯度 / 日本のジオイド2011）',
        usedPoints: points.map((pt) => ({
          name: pt.name,
          x: Number(pt.x.toFixed(3)),
          y: Number(pt.y.toFixed(3)),
        })),
        zone,
        geoidModel,
        fetchedAt: new Date().toLocaleString('ja-JP'),
        geoidHeight: avgN,
        scaleFactorM: avgM,
      },
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    if (isAbort) {
      return {
        ok: false,
        reason: '国土地理院APIの応答がタイムアウトしました。手入力で続行してください。',
        isCorsOrNetwork: true,
      };
    }
    const isTypeErr = err instanceof TypeError;
    if (isTypeErr) {
      return {
        ok: false,
        reason:
          'ブラウザからの直接通信がCORS制限または通信エラーで遮断されました（国土地理院サーバーは外部オリジンからのブラウザ直接取得を許可していません）。既存の入力値は変更していません。手入力で続行してください。',
        isCorsOrNetwork: true,
      };
    }
    return {
      ok: false,
      reason: `国土地理院APIの取得に失敗しました（${
        err instanceof Error ? err.message : '不明なエラー'
      }）。既存の入力値は変更していません。`,
      isCorsOrNetwork: false,
    };
  }
}
