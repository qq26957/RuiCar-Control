/** 本地日期工具（行程日历 / 云端行程解析共用） */

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** Date / 时间戳 → 本地日期键 YYYY-MM-DD */
export function toDateKey(value: Date | number): string {
  const d = value instanceof Date ? value : new Date(value);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** 本地日期键 YYYY-MM-DD → 本地零点 Date；非法返回 null */
export function parseDateKey(key: string): Date | null {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(key.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 2000 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const date = new Date(y, mo - 1, d);
  if (
    date.getFullYear() !== y ||
    date.getMonth() !== mo - 1 ||
    date.getDate() !== d
  ) {
    return null;
  }
  return date;
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** 生成 [startKey, endKey] 之间的所有日期键（含两端，按升序） */
export function listDateKeys(startKey: string, endKey: string): string[] {
  const start = parseDateKey(startKey);
  const end = parseDateKey(endKey);
  if (!start || !end || start.getTime() > end.getTime()) return [];
  const keys: string[] = [];
  let cursor = start;
  for (let i = 0; i < 400; i++) {
    keys.push(toDateKey(cursor));
    if (cursor.getTime() >= end.getTime()) break;
    cursor = addDays(cursor, 1);
  }
  return keys;
}

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

export function weekdayLabel(date: Date): string {
  return WEEKDAYS[date.getDay()];
}

/** 日期键 → 「12月22日」/「12月22日 周二」 */
export function formatDateCN(key: string, withWeekday = false): string {
  const d = parseDateKey(key);
  if (!d) return key;
  const base = `${d.getMonth() + 1}月${d.getDate()}日`;
  return withWeekday ? `${base} 周${WEEKDAYS[d.getDay()]}` : base;
}

/** 日期键 → 「2026年12月22日」 */
export function formatDateFullCN(key: string): string {
  const d = parseDateKey(key);
  if (!d) return key;
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

/** 时间戳 → HH:mm */
export function formatClock(ts: number | null | undefined): string {
  if (!ts) return "--";
  const d = new Date(ts);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 千分位 + 最多 1 位小数（去掉多余的 .0） */
export function formatNumber(
  value: number | null | undefined,
  digits = 1,
): string {
  if (value === null || value === undefined || !Number.isFinite(value))
    return "--";
  const rounded =
    digits > 0
      ? Math.round(value * 10 ** digits) / 10 ** digits
      : Math.round(value);
  return rounded.toLocaleString("zh-CN", { maximumFractionDigits: digits });
}
