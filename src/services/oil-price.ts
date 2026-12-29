/**
 * 省级地区油价查询（高德 POI 未提供油价时的兜底）。
 *
 * - 数据源：小小 API（xxapi）今日油价，一次返回全国 31 个省级行政区
 * - 高德 POI 本身不提供油价，仅能按车辆所在省份展示当地 92# 汽油零售参考价
 * - 拉取结果缓存在本地 6 小时，避免每次搜索附近加油站都请求第三方接口
 */
import { storage } from "@/utils/storage";

export interface RegionOilPrice {
  /** 省级行政区名（接口原始名称，如「四川省」「北京市」） */
  regionName: string;
  /** 本轮调价日期（接口返回，可能早于请求当天） */
  date: string;
  /** 92 / 95 / 98 号汽油与 0 号柴油价格（元/升） */
  p92: number | null;
  p95: number | null;
  p98: number | null;
  p0: number | null;
}

const API_URL = "https://v2.xxapi.cn/api/oilPrice";
const CACHE_KEY = "chery_oil_price_v1";
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 8000;
// 国内成品油零售价大致 3~15 元/升，超出范围视为无效数据
const PRICE_MIN = 3;
const PRICE_MAX = 15;

interface OilPriceCache {
  savedAt: number;
  items: RegionOilPrice[];
}

let memoryCache: OilPriceCache | null = null;
let refreshPromise: Promise<RegionOilPrice[] | null> | null = null;

function toPrice(value: unknown): number | null {
  const n = Number(value);
  if (!Number.isFinite(n) || n < PRICE_MIN || n > PRICE_MAX) return null;
  return Math.round(n * 100) / 100;
}

/**
 * 归一化省级行政区名：去掉省 / 市 / 自治区等后缀，便于不同来源的名称比对。
 * 例：广西壮族自治区 / 广西 → 广西；北京市 / 北京 → 北京。
 */
function normalizeRegion(name: string): string {
  return name
    .replace(
      /(壮族自治区|回族自治区|维吾尔自治区|自治区|特别行政区|省|市)$/,
      "",
    )
    .trim();
}

/**
 * 从中文地址解析省份与城市（如「四川省成都市武侯区…」→ 四川省 / 成都市）。
 * 直辖市直接视为省级行政区。
 */
export function parseRegionFromAddress(address?: string | null): {
  province: string;
  city: string;
} {
  const text = (address ?? "").replace(/\s+/g, " ").trim();
  if (!text) return { province: "", city: "" };

  const municipality = text.match(/^(北京|上海|天津|重庆)市?/);
  if (municipality) {
    return { province: `${municipality[1]}市`, city: `${municipality[1]}市` };
  }

  const provMatch = text.match(
    /^([\u4e00-\u9fa5]{2,8}?(?:省|自治区|特别行政区))/,
  );
  if (provMatch) {
    const rest = text.slice(provMatch[0].length);
    const cityMatch = rest.match(
      /^([\u4e00-\u9fa5]{2,8}?(?:市|自治州|地区|盟))/,
    );
    return {
      province: provMatch[1],
      city: cityMatch ? cityMatch[1] : "",
    };
  }

  const cityOnly = text.match(/^([\u4e00-\u9fa5]{2,8}?(?:市|自治州|地区|盟))/);
  return { province: "", city: cityOnly ? cityOnly[1] : "" };
}

async function requestOilPriceList(): Promise<RegionOilPrice[] | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(API_URL, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { code?: number; data?: unknown };
    if (Number(body?.code) !== 200 || !Array.isArray(body?.data)) return null;

    const items: RegionOilPrice[] = [];
    for (const row of body.data as Record<string, unknown>[]) {
      const regionName =
        typeof row?.regionName === "string" ? row.regionName.trim() : "";
      if (!regionName) continue;
      items.push({
        regionName,
        date: typeof row?.date === "string" ? row.date : "",
        p92: toPrice(row?.n92),
        p95: toPrice(row?.n95),
        p98: toPrice(row?.n98),
        p0: toPrice(row?.n0),
      });
    }
    return items.length ? items : null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

function refreshOilPriceList(): Promise<RegionOilPrice[] | null> {
  if (!refreshPromise) {
    refreshPromise = requestOilPriceList().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

/** 查询指定省份的当前油价；网络异常或查无该省时返回 null（静默降级） */
export async function getRegionOilPrice(
  province: string,
): Promise<RegionOilPrice | null> {
  const target = normalizeRegion(province);
  if (!target) return null;

  const now = Date.now();
  let cache: OilPriceCache | null = null;
  if (memoryCache && now - memoryCache.savedAt < CACHE_TTL_MS) {
    cache = memoryCache;
  } else {
    const stored = await readCache();
    if (stored) cache = stored;
    if (!cache || now - cache.savedAt >= CACHE_TTL_MS) {
      const fresh = await refreshOilPriceList();
      if (fresh) {
        cache = { savedAt: now, items: fresh };
        memoryCache = cache;
        void storage.set(CACHE_KEY, cache);
      }
    }
  }
  if (!cache) return null;
  return (
    cache.items.find((item) => normalizeRegion(item.regionName) === target) ??
    null
  );
}

/** 格式化为界面展示文案，如「92# 7.89 元/升」；无有效价格时返回 null */
export function formatRegionOilPrice(price: RegionOilPrice): string | null {
  const grade =
    price.p92 != null
      ? "92#"
      : price.p95 != null
        ? "95#"
        : price.p98 != null
          ? "98#"
          : price.p0 != null
            ? "0#"
            : "";
  const value = price.p92 ?? price.p95 ?? price.p98 ?? price.p0;
  if (!grade || value == null) return null;
  return `${grade} ${value.toFixed(2)} 元/升`;
}

/* ------------------------------ 本地缓存 ------------------------------ */

async function readCache(): Promise<OilPriceCache | null> {
  const cached = await storage.get<OilPriceCache | null>(CACHE_KEY, null);
  if (
    cached &&
    typeof cached.savedAt === "number" &&
    Array.isArray(cached.items) &&
    cached.items.length
  ) {
    memoryCache = cached;
    return cached;
  }
  return null;
}
