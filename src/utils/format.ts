/** 通用格式化工具 */

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** 绝对时间：今天只显示时分，否则显示月-日 时:分 */
export function formatTime(ts: number | null | undefined): string {
  if (!ts) return "--";
  const d = new Date(ts);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  if (sameDay) return hm;
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${hm}`;
}

/** 相对时间：刚刚 / 3 分钟前 / 2 小时前 */
export function formatRelative(ts: number | null | undefined): string {
  if (!ts) return "--";
  const diff = Math.max(0, Date.now() - ts);
  const sec = Math.floor(diff / 1000);
  if (sec < 10) return "刚刚";
  if (sec < 60) return `${sec} 秒前`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} 分钟前`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour} 小时前`;
  const day = Math.floor(hour / 24);
  return `${day} 天前`;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function formatTemp(v: number | null | undefined): string {
  if (v === null || v === undefined) return "--";
  const fixed = Math.round(v * 2) / 2;
  return Number.isInteger(fixed) ? `${fixed}°` : `${fixed.toFixed(1)}°`;
}

export function formatKm(v: number | null | undefined): string {
  if (v === null || v === undefined) return "--";
  return `${Math.round(v)} km`;
}

export function formatPressure(kpa: number | null | undefined): string {
  if (kpa === null || kpa === undefined) return "--";
  return `${(kpa / 100).toFixed(2)} bar`;
}

/** Haversine 球面距离（km） */
export function distanceKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.sin(dLng / 2) ** 2 * Math.cos(lat1) * Math.cos(lat2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** 生成短 ID */
export function uid(prefix = ""): string {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

/** 延迟 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 防御式读取对象字段 */
export function pick<T = any>(obj: any, ...keys: string[]): T | undefined {
  let cur = obj;
  for (const key of keys) {
    if (cur === null || cur === undefined) return undefined;
    cur = cur[key];
  }
  return cur as T;
}
