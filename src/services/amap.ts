/**
 * 高德地图 JS API 2.0 封装
 *
 * - 地图脚本按设置页保存的「Web 端（JS API）Key + 安全密钥」动态加载
 * - 附近加油站 / 充电站：AMap.PlaceSearch 周边搜索（分类码 010100 / 011100）
 * - 驾车 / 步行路线：AMap.Driving / AMap.Walking 规划结果返回业务层绘制
 *
 * 高德 JS API 没有官方类型包，这里对 AMap 实例使用宽松类型，
 * 对业务侧数据结构（站点、路线）保持强类型。
 */

export type FuelKind = "fuel" | "charge";

export const FUEL_KIND_META: Record<
  FuelKind,
  { label: string; verb: string; typeCode: string; typeName: string }
> = {
  fuel: {
    label: "加油站",
    verb: "去加油",
    typeCode: "010100",
    typeName: "加油站",
  },
  charge: {
    label: "充电站",
    verb: "去充电",
    typeCode: "011100",
    typeName: "充电站",
  },
};

export interface AmapConfig {
  key: string;
  securityCode: string;
}

export interface NearbyStation {
  id: string;
  name: string;
  kind: FuelKind;
  address: string;
  tel: string;
  typeName: string;
  lat: number;
  lng: number;
  /** 与车辆位置的直线距离（米），高德未返回时为 null */
  distanceM: number | null;
  /** 油价（元/升）或电价（元/度）文案；高德 POI 未提供时为 null */
  priceText: string | null;
}

export interface RouteSummary {
  distanceM: number;
  durationSec: number;
}

export interface DrivingHandle {
  clear: () => void;
}

export interface RoutePoint {
  lat: number;
  lng: number;
}

export interface WalkingStep {
  instruction: string;
  distanceM: number;
  durationSec: number;
  path: RoutePoint[];
}

export interface WalkingRoute {
  summary: RouteSummary;
  steps: WalkingStep[];
  /** 整条步行路线的连续轨迹点（GCJ-02） */
  path: RoutePoint[];
}

export function normalizeAmapConfig(
  key?: string | null,
  securityCode?: string | null,
): AmapConfig {
  return {
    key: (key ?? "").trim(),
    securityCode: (securityCode ?? "").trim(),
  };
}

/* ------------------------------ 脚本加载 ------------------------------ */

const PLUGIN_LIST = [
  "AMap.PlaceSearch",
  "AMap.Driving",
  "AMap.Walking",
  "AMap.Geocoder",
];
const SCRIPT_ATTR = "data-amap-loader";

let loadedScriptKey = "";
let loadingKey = "";
let loadingPromise: Promise<any> | null = null;

export function loadAmap(config: AmapConfig): Promise<any> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.reject(new Error("当前环境不支持高德地图"));
  }
  const key = config.key;
  if (!key) return Promise.reject(new Error("尚未配置高德地图 Key"));

  const w = window as any;
  if (w.AMap && (loadedScriptKey === key || !loadedScriptKey)) {
    loadedScriptKey = key;
    return Promise.resolve(w.AMap);
  }
  if (loadingPromise && loadingKey === key) return loadingPromise;

  // Key 变化：移除旧脚本并重新加载
  document
    .querySelectorAll(`script[${SCRIPT_ATTR}="1"]`)
    .forEach((el) => el.remove());
  try {
    delete w.AMap;
  } catch {
    w.AMap = undefined;
  }

  loadingKey = key;
  // 安全密钥必须在脚本加载前写入全局配置
  w._AMapSecurityConfig = config.securityCode
    ? { securityJsCode: config.securityCode }
    : {};

  loadingPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.setAttribute(SCRIPT_ATTR, "1");
    script.async = true;
    script.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(key)}&plugin=${PLUGIN_LIST.join(",")}`;

    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      fn();
    };
    const timer = window.setTimeout(() => {
      finish(() => {
        loadingPromise = null;
        script.remove();
        reject(new Error("高德地图加载超时，请检查网络连接"));
      });
    }, 15000);

    script.onload = () => {
      finish(() => {
        loadingPromise = null;
        if (w.AMap) {
          loadedScriptKey = key;
          resolve(w.AMap);
        } else {
          reject(
            new Error(
              "高德 Key 无效，请确认设置中填写的是「Web 端（JS API）」Key 且已启用",
            ),
          );
        }
      });
    };
    script.onerror = () => {
      finish(() => {
        loadingPromise = null;
        script.remove();
        reject(new Error("高德地图脚本加载失败，请检查网络或 Key"));
      });
    };
    document.head.appendChild(script);
  });
  return loadingPromise;
}

/** 确保高德插件已就绪（脚本已带 plugin 参数，此处做兜底） */
export function ensureAmapPlugins(amap: any, names: string[]): Promise<void> {
  if (!amap || typeof amap.plugin !== "function") return Promise.resolve();
  const missing = names.filter((name) => {
    const short = name.replace(/^AMap\./, "");
    return typeof amap[short] === "undefined";
  });
  if (!missing.length) return Promise.resolve();
  return new Promise((resolve) => {
    try {
      amap.plugin(missing, () => resolve());
    } catch {
      resolve();
    }
  });
}

/* ------------------------------ 逆地理编码 ------------------------------ */

/**
 * 坐标 → 所在省/市（AMap.Geocoder）。
 * 用于高德 POI 拿不到油价时，按车辆所在省份查询当地油价。
 */
export async function reverseGeocodeRegion(
  amap: any,
  lat: number,
  lng: number,
): Promise<{ province: string; city: string } | null> {
  await ensureAmapPlugins(amap, ["AMap.Geocoder"]);
  if (typeof amap?.Geocoder !== "function") return null;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: { province: string; city: string } | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(value);
    };
    // 插件异常时可能不回调，兜底超时
    const timer = window.setTimeout(() => finish(null), 3000);
    try {
      const geocoder = new amap.Geocoder({ radius: 500 });
      geocoder.getAddress([lng, lat], (status: string, result: any) => {
        if (status !== "complete") {
          finish(null);
          return;
        }
        const comp = result?.regeocode?.addressComponent ?? {};
        const province =
          typeof comp.province === "string" ? comp.province.trim() : "";
        // 直辖市没有 city 字段（可能为空数组）
        const city = typeof comp.city === "string" ? comp.city.trim() : "";
        if (!province && !city) {
          finish(null);
          return;
        }
        finish({ province, city });
      });
    } catch {
      finish(null);
    }
  });
}

/* ------------------------------ 附近站点 ------------------------------ */

function cleanText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.join("、").slice(0, 60);
  return String(value).trim();
}

function formatPriceNumber(n: number, kind: FuelKind): string | null {
  if (!Number.isFinite(n)) return null;
  if (kind === "fuel") {
    // 国内汽油零售价大致 4~12 元/升，超出范围视为无关数值
    if (n < 4 || n > 12) return null;
    return `${Math.round(n * 100) / 100} 元/升`;
  }
  // 充电电价（含服务费）大致 0.2~5 元/度
  if (n < 0.2 || n > 5) return null;
  return `${Math.round(n * 100) / 100} 元/度`;
}

/**
 * 从高德 POI 扩展字段（biz_ext / business / 顶层字段）尽力解析当前油价或电价。
 * 高德周边搜索并非所有站点都带价格，拿不到时返回 null，由列表按需展示。
 */
function extractStationPrice(poi: any, kind: FuelKind): string | null {
  if (!poi || typeof poi !== "object") return null;
  const unit = kind === "fuel" ? "元/升" : "元/度";
  // 仅接受字段名明确表示油/电单价的数值：
  // 高德 biz_ext.cost 是人均价（常见值为 7 左右），并非油价，误用会导致所有加油站都显示成同一个 7 元/升
  const keyRe =
    kind === "fuel"
      ? /^(?:price|oil_?price|fuel_?price|gas_?price)$/i
      : /^(?:price|charge_?price|electric_?price|kwh_?price|ele_?price)$/i;
  const unitRe =
    kind === "fuel"
      ? /(\d+(?:\.\d+)?(?:\s*[-~至]\s*\d+(?:\.\d+)?)?)\s*元\s*\/?\s*(?:升|L)/i
      : /(\d+(?:\.\d+)?(?:\s*[-~至]\s*\d+(?:\.\d+)?)?)\s*元\s*\/?\s*(?:度|kWh)/i;

  const inspect = (value: unknown, keyHint: string): string | null => {
    if (value === null || value === undefined) return null;
    if (Array.isArray(value)) {
      for (const item of value) {
        const hit = inspect(item, keyHint);
        if (hit) return hit;
      }
      return null;
    }
    if (typeof value === "object") return null;
    const text = String(value).trim();
    if (!text) return null;
    const explicit = text.match(unitRe);
    if (explicit) return `${explicit[1].replace(/\s+/g, "")} ${unit}`;
    if (!keyRe.test(keyHint)) return null;
    const n = Number(text.replace(",", "."));
    return Number.isFinite(n) ? formatPriceNumber(n, kind) : null;
  };

  const sources: Record<string, unknown>[] = [];
  if (poi.biz_ext && typeof poi.biz_ext === "object") {
    sources.push(poi.biz_ext as Record<string, unknown>);
  }
  if (poi.business && typeof poi.business === "object") {
    sources.push(poi.business as Record<string, unknown>);
  }
  sources.push(poi as Record<string, unknown>);

  for (const src of sources) {
    for (const [key, value] of Object.entries(src)) {
      const hit = inspect(value, key);
      if (hit) return hit;
    }
  }
  return null;
}

function lastTypeName(value: unknown, fallback: string): string {
  const text = cleanText(value);
  if (!text) return fallback;
  const parts = text
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
  return parts[parts.length - 1] || fallback;
}

function humanizeAmapError(info: string): string {
  const code = (info || "").toUpperCase();
  if (code.includes("INVALID_USER_SCODE") || code.includes("USER_SCODE")) {
    return "高德安全密钥无效，请到设置中核对与 Key 配对的安全密钥";
  }
  if (code.includes("USERKEY") || code.includes("INVALID_USER_KEY")) {
    return "高德 Key 无效或类型不符，请确认是「Web 端（JS API）」Key";
  }
  if (
    code.includes("OVER_LIMIT") ||
    code.includes("ACCESS_TOO_FREQUENT") ||
    code.includes("DAILY_QUERY")
  ) {
    return "高德接口调用过于频繁，请稍后再试";
  }
  if (code.includes("SERVICE_NOT_AVAILABLE") || code.includes("TIMEOUT")) {
    return "高德服务暂时不可用，请稍后重试";
  }
  return "查询失败，请稍后重试";
}

export async function searchNearbyStations(
  amap: any,
  opts: { kind: FuelKind; lat: number; lng: number; radius?: number },
): Promise<NearbyStation[]> {
  await ensureAmapPlugins(amap, ["AMap.PlaceSearch"]);
  const meta = FUEL_KIND_META[opts.kind];
  const radius = Math.min(Math.max(opts.radius ?? 5000, 500), 50000);

  return new Promise((resolve, reject) => {
    if (typeof amap?.PlaceSearch !== "function") {
      reject(new Error("高德地图搜索插件未就绪，请稍后重试"));
      return;
    }
    let search: any;
    try {
      search = new amap.PlaceSearch({
        type: meta.typeCode,
        pageSize: 15,
        pageIndex: 1,
        extensions: "all",
      });
    } catch {
      reject(new Error("高德地图搜索插件初始化失败"));
      return;
    }

    search.searchNearBy(
      "",
      [opts.lng, opts.lat],
      radius,
      (status: string, result: any) => {
        if (status === "no_data") {
          resolve([]);
          return;
        }
        if (status !== "complete") {
          const info =
            typeof result === "string" ? result : cleanText(result?.info);
          reject(new Error(humanizeAmapError(info)));
          return;
        }
        if (result?.info && result.info !== "OK") {
          reject(new Error(humanizeAmapError(cleanText(result.info))));
          return;
        }

        const pois: any[] = Array.isArray(result?.poiList?.pois)
          ? result.poiList.pois
          : [];
        const list: NearbyStation[] = [];
        for (const p of pois) {
          const loc = p?.location;
          const lng = Number(
            typeof loc?.lng === "number"
              ? loc.lng
              : typeof loc?.getLng === "function"
                ? loc.getLng()
                : NaN,
          );
          const lat = Number(
            typeof loc?.lat === "number"
              ? loc.lat
              : typeof loc?.getLat === "function"
                ? loc.getLat()
                : NaN,
          );
          if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
          const rawDist = Number(p?.distance);
          list.push({
            id: cleanText(p?.id) || `${lng.toFixed(6)},${lat.toFixed(6)}`,
            name: cleanText(p?.name) || meta.label,
            kind: opts.kind,
            address: cleanText(p?.address),
            tel: cleanText(p?.tel),
            typeName: lastTypeName(p?.typeName, meta.label),
            lat,
            lng,
            distanceM:
              Number.isFinite(rawDist) && rawDist >= 0 ? rawDist : null,
            priceText: extractStationPrice(p, opts.kind),
          });
        }
        list.sort(
          (a, b) =>
            (a.distanceM ?? Number.POSITIVE_INFINITY) -
            (b.distanceM ?? Number.POSITIVE_INFINITY),
        );
        resolve(list);
      },
    );
  });
}

/* ------------------------------ 驾车路线 ------------------------------ */

export async function planDrivingRoute(
  amap: any,
  map: any,
  start: { lat: number; lng: number },
  end: { lat: number; lng: number },
): Promise<{ summary: RouteSummary; handle: DrivingHandle }> {
  await ensureAmapPlugins(amap, ["AMap.Driving"]);
  return new Promise((resolve, reject) => {
    if (typeof amap?.Driving !== "function") {
      reject(new Error("高德路线规划插件未就绪，请稍后重试"));
      return;
    }
    let driving: any;
    try {
      driving = new amap.Driving({
        map,
        autoFitView: true,
        hideMarkers: true,
        showTraffic: true,
        policy: amap.DrivingPolicy?.LEAST_TIME ?? 0,
      });
    } catch {
      reject(new Error("高德路线规划插件初始化失败"));
      return;
    }

    const handle: DrivingHandle = {
      clear: () => {
        try {
          driving.clear();
        } catch {
          /* ignore */
        }
      },
    };

    driving.search(
      [start.lng, start.lat],
      [end.lng, end.lat],
      {},
      (status: string, result: any) => {
        if (status === "complete") {
          const route = Array.isArray(result?.routes) ? result.routes[0] : null;
          const distanceM = Number(route?.distance);
          const durationSec = Number(route?.time);
          if (!Number.isFinite(distanceM) || distanceM <= 0) {
            handle.clear();
            reject(new Error("未获取到可用的驾车路线"));
            return;
          }
          resolve({
            summary: {
              distanceM,
              durationSec:
                Number.isFinite(durationSec) && durationSec > 0
                  ? durationSec
                  : 0,
            },
            handle,
          });
          return;
        }
        handle.clear();
        if (status === "no_data") {
          reject(new Error("未找到可用的驾车路线"));
          return;
        }
        const info =
          typeof result === "string" ? result : cleanText(result?.info);
        reject(new Error(humanizeAmapError(info)));
      },
    );
  });
}

/* ------------------------------ 步行路线 ------------------------------ */

function readRoutePoint(value: any): RoutePoint | null {
  if (!value) return null;
  if (Array.isArray(value)) {
    const lng = Number(value[0]);
    const lat = Number(value[1]);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
    return { lat, lng };
  }
  const lng = Number(
    typeof value.lng === "number"
      ? value.lng
      : typeof value.getLng === "function"
        ? value.getLng()
        : NaN,
  );
  const lat = Number(
    typeof value.lat === "number"
      ? value.lat
      : typeof value.getLat === "function"
        ? value.getLat()
        : NaN,
  );
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  return { lat, lng };
}

function dedupeRoutePoints(points: RoutePoint[]): RoutePoint[] {
  const result: RoutePoint[] = [];
  for (const p of points) {
    const prev = result[result.length - 1];
    if (
      prev &&
      Math.abs(prev.lat - p.lat) < 1e-7 &&
      Math.abs(prev.lng - p.lng) < 1e-7
    ) {
      continue;
    }
    result.push(p);
  }
  return result;
}

function extractWalkingRoute(
  raw: any,
  start: RoutePoint,
  end: RoutePoint,
): WalkingRoute | null {
  if (!raw || typeof raw !== "object") return null;
  const rawSteps: any[] = Array.isArray(raw.steps) ? raw.steps : [];
  const steps: WalkingStep[] = [];
  const mergedPath: RoutePoint[] = [];

  for (const s of rawSteps) {
    const rawPath: any[] = Array.isArray(s?.path) ? s.path : [];
    const path = dedupeRoutePoints(
      rawPath.map(readRoutePoint).filter((p): p is RoutePoint => p !== null),
    );
    steps.push({
      instruction: cleanText(s?.instruction) || "沿道路步行",
      distanceM: Math.max(0, Number(s?.distance) || 0),
      durationSec: Math.max(0, Number(s?.time) || 0),
      path,
    });
    mergedPath.push(...path);
  }

  const path = dedupeRoutePoints(mergedPath);
  const distanceM = Number(raw.distance);
  const durationSec = Number(raw.time);
  if (!Number.isFinite(distanceM) || distanceM <= 0) return null;

  return {
    summary: {
      distanceM,
      durationSec:
        Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0,
    },
    steps,
    path: path.length >= 2 ? path : [start, end],
  };
}

export async function planWalkingRoute(
  amap: any,
  map: any,
  start: RoutePoint,
  end: RoutePoint,
): Promise<WalkingRoute> {
  await ensureAmapPlugins(amap, ["AMap.Walking"]);
  return new Promise((resolve, reject) => {
    if (typeof amap?.Walking !== "function") {
      reject(new Error("高德步行路线插件未就绪，请稍后重试"));
      return;
    }
    let walking: any;
    try {
      walking = new amap.Walking({
        map,
        hideMarkers: true,
        autoFitView: false,
      });
    } catch {
      reject(new Error("高德步行路线插件初始化失败"));
      return;
    }

    const clearPluginOverlay = () => {
      try {
        walking?.clear?.();
      } catch {
        /* ignore */
      }
    };

    walking.search(
      [start.lng, start.lat],
      [end.lng, end.lat],
      (status: string, result: any) => {
        if (status === "complete") {
          const rawRoute = Array.isArray(result?.routes)
            ? result.routes[0]
            : null;
          const route = extractWalkingRoute(rawRoute, start, end);
          // 路线改由页面自行绘制（便于实时进度与重新规划），先清理插件默认覆盖物
          clearPluginOverlay();
          if (!route) {
            reject(new Error("未获取到可用的步行路线"));
            return;
          }
          resolve(route);
          return;
        }
        clearPluginOverlay();
        if (status === "no_data") {
          reject(new Error("未找到可用的步行路线"));
          return;
        }
        const info =
          typeof result === "string" ? result : cleanText(result?.info);
        reject(new Error(humanizeAmapError(info)));
      },
    );
  });
}
