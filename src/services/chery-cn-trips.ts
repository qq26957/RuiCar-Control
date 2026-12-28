/**
 * 奇瑞云端行程记录解析（防御式，不臆造数据）
 *
 * 协议依据（chery-cloud-sdk docs/trip-records.md）：
 *   - NTSP 周列表：POST /asd/v1/vehicle/drive/record，body { vin }，原始 JSON 的 dataList；
 *   - NTSP 最近行程详情：POST /asd/v1/vehicle/drive/record/last/detail，body { vin }；
 *   - DTSP 单日行程：POST /cheryAppData/vehicleTripRecord/oneDay，body { vin, searchDate }；
 *   - DTSP 最近行程详情：POST /cheryAppData/vehicleTripRecord/lastTimeDetailed，body { vin }。
 * 已观察字段：startTime / endTime / distance / mileage / points(lon, lat)；
 * 周列表项可能只是当日汇总（distanceSum / consumeTimeSum）。
 * 不同车型 / 平台的字段名与嵌套层级可能不同，这里递归查找并做多字段别名兼容。
 */
import type { TripRecord } from "@/types/vehicle";
import { parseDateKey, toDateKey } from "@/utils/dates";

type AnyObj = Record<string, any>;

interface LatLng {
  lat: number;
  lng: number;
}

const norm = (value: string) =>
  value.replace(/[^A-Za-z0-9]/g, "").toLowerCase();
const round1 = (n: number) => Math.round(n * 10) / 10;

export const TRIP_START_KEYS = [
  "startTime",
  "beginTime",
  "startTimestamp",
  "startAt",
  "departureTime",
  "startDatetime",
  "beginDatetime",
  "startTimeStr",
  "beginTimeStr",
  "startDate",
  "beginDate",
  "startDateStr",
];
export const TRIP_END_KEYS = [
  "endTime",
  "finishTime",
  "stopTime",
  "endTimestamp",
  "endAt",
  "arrivalTime",
  "endDatetime",
  "finishDatetime",
  "endTimeStr",
  "finishTimeStr",
  "endDate",
  "endDateStr",
];
const TRIP_DATE_KEYS = [
  "date",
  "day",
  "dateStr",
  "recordDate",
  "tripDate",
  "searchDate",
  "travelDate",
];
const TRIP_DISTANCE_KEYS = [
  "distance",
  "distanceKm",
  "travelDistance",
  "drivingDistance",
  "tripDistance",
  "mileage",
  "mileageKm",
  "travelMileage",
  "tripMileage",
  "drivingMileage",
  "totalDistance",
  "distanceValue",
];
const TRIP_SUMMARY_KEYS = [
  "distanceSum",
  "mileageSum",
  "totalDistanceSum",
  "distanceTotal",
  "sumDistance",
];
const TRIP_EV_KEYS = [
  "evMileage",
  "electricMileage",
  "evDistance",
  "electricDistance",
  "pureElectricMileage",
  "evTravelMileage",
  "electricTravelMileage",
  "pureElectricDistance",
];
const TRIP_FUEL_KEYS = [
  "fuelMileage",
  "oilMileage",
  "hevMileage",
  "hybridMileage",
  "engineMileage",
  "fuelDistance",
  "hevDistance",
  "hybridDistance",
  "fuelTravelMileage",
];
const TRIP_START_ADDRESS_KEYS = [
  "startAddress",
  "startAddr",
  "beginAddress",
  "beginAddr",
  "startLocation",
  "startPlace",
  "startPoiName",
  "startPoi",
  "startPositionAddress",
  "departureAddress",
  "fromAddress",
  "startPointName",
  "startName",
  "originAddress",
  "originName",
  "startLocationName",
  "startDetailAddress",
];
const TRIP_END_ADDRESS_KEYS = [
  "endAddress",
  "endAddr",
  "stopAddress",
  "stopAddr",
  "endLocation",
  "endPlace",
  "endPoiName",
  "endPoi",
  "endPositionAddress",
  "arrivalAddress",
  "destinationAddress",
  "destination",
  "toAddress",
  "endPointName",
  "endName",
  "destAddress",
  "endLocationName",
  "endDetailAddress",
];
const TRIP_POINT_KEYS = [
  "points",
  "trackPoints",
  "tracks",
  "gpsPoints",
  "positions",
  "track",
  "pointList",
  "path",
  "coordinates",
  "locationPoints",
  "tripTrack",
  "trackList",
];
const TRIP_START_POINT_KEYS = [
  "startPoint",
  "startLocation",
  "startPosition",
  "beginPoint",
  "beginLocation",
  "startCoordinate",
  "startCoordinates",
  "fromPoint",
  "departurePoint",
  "startPos",
];
const TRIP_END_POINT_KEYS = [
  "endPoint",
  "endLocation",
  "endPosition",
  "stopPoint",
  "stopLocation",
  "endCoordinate",
  "endCoordinates",
  "toPoint",
  "arrivalPoint",
  "destinationPoint",
  "endPos",
];

/** 轨迹点数组键（递归遍历时跳过，避免把点对象误当行程） */
const POINT_KEYS_NORM = new Set(TRIP_POINT_KEYS.map(norm));

function pickValue(obj: AnyObj, keys: string[]): unknown {
  let map: Map<string, unknown> | null = null;
  for (const [key, value] of Object.entries(obj)) {
    if (value === null || value === undefined) continue;
    const nk = norm(key);
    if (!nk) continue;
    if (!map) map = new Map();
    if (!map.has(nk)) map.set(nk, value);
  }
  if (!map) return undefined;
  for (const key of keys) {
    const hit = map.get(norm(key));
    if (hit !== undefined) return hit;
  }
  return undefined;
}

function toNum(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const raw = value.trim().replace(/,/g, "");
    if (!raw) return null;
    const match = /^-?\d+(?:\.\d+)?/.exec(raw);
    if (!match) return null;
    const n = Number(match[0]);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

const MIN_TRIP_TIME = new Date(2000, 0, 1).getTime();

function fromNumericTime(n: number): number | null {
  if (!Number.isFinite(n) || n <= 0) return null;
  const ms = n >= 1e12 ? n : n >= 1e9 ? n * 1000 : null;
  if (ms === null) return null;
  if (ms < MIN_TRIP_TIME || ms > Date.now() + 2 * 86400000) return null;
  return ms;
}

/** 解析行程时间：时间戳（秒/毫秒）与常见日期时间字符串 */
export function parseTripTime(value: unknown): number | null {
  if (typeof value === "number") return fromNumericTime(value);
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || text === "0" || text === "null" || text === "undefined")
    return null;
  if (/^\d{9,14}$/.test(text)) return fromNumericTime(Number(text));
  const dateOnly = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(text);
  if (dateOnly) {
    const key = `${dateOnly[1]}-${dateOnly[2].padStart(2, "0")}-${dateOnly[3].padStart(2, "0")}`;
    const d = parseDateKey(key);
    return d ? d.getTime() : null;
  }
  const hasZone = text.includes("T") || /([zZ]|[+-]\d{2}:?\d{2})$/.test(text);
  const normalized = hasZone ? text : text.replace(/-/g, "/");
  const parsed = Date.parse(normalized);
  if (!Number.isFinite(parsed)) return null;
  if (parsed < MIN_TRIP_TIME || parsed > Date.now() + 2 * 86400000) return null;
  return parsed;
}

/** 行程起止时刻不接受纯日期（避免把查询周期的 startDate/endDate 当成行程时刻） */
function parseTripMoment(value: unknown): number | null {
  if (
    typeof value === "string" &&
    /^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(value.trim())
  ) {
    return null;
  }
  return parseTripTime(value);
}

function normalizeDateText(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value).trim();
  if (!text) return null;
  const direct = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(text);
  if (direct) {
    const key = `${direct[1]}-${direct[2].padStart(2, "0")}-${direct[3].padStart(2, "0")}`;
    return parseDateKey(key) ? key : null;
  }
  if (/^\d{10,13}$/.test(text)) {
    const ms = fromNumericTime(Number(text));
    return ms ? toDateKey(ms) : null;
  }
  return null;
}

function toTextDeep(value: unknown): string {
  if (typeof value === "string") {
    const text = value.trim();
    return text && text !== "null" && text !== "undefined" ? text : "";
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const obj = value as AnyObj;
    for (const key of [
      "address",
      "formattedAddress",
      "addressName",
      "locationName",
      "name",
      "title",
      "poiName",
      "positionAddress",
      "detailAddress",
      "text",
      "label",
    ]) {
      const text = toTextDeep(pickValue(obj, [key]));
      if (text) return text;
    }
  }
  return "";
}

function validLatLng(lat: number | null, lng: number | null): LatLng | null {
  if (lat === null || lng === null) return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (lat === 0 && lng === 0) return null;
  return { lat, lng };
}

/** 两个数字 → 经纬度（国内经度 > 90，可据此区分 lng,lat 与 lat,lng） */
function tupleToPoint(a: number | null, b: number | null): LatLng | null {
  if (a === null || b === null) return null;
  if (Math.abs(a) > 90 && Math.abs(b) <= 90) return validLatLng(b, a);
  if (Math.abs(b) > 90 && Math.abs(a) <= 90) return validLatLng(a, b);
  return validLatLng(a, b);
}

function pointFromAny(value: unknown): LatLng | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    const text = value.trim();
    if (!text) return null;
    if (text.startsWith("{") || text.startsWith("[")) {
      try {
        return pointFromAny(JSON.parse(text));
      } catch {
        return null;
      }
    }
    const nums = text.match(/-?\d+(?:\.\d+)?/g);
    if (!nums || nums.length < 2) return null;
    return tupleToPoint(Number(nums[0]), Number(nums[1]));
  }
  if (Array.isArray(value)) {
    if (value.length < 2) return null;
    return tupleToPoint(toNum(value[0]), toNum(value[1]));
  }
  if (typeof value === "object") {
    const obj = value as AnyObj;
    const lat = toNum(pickValue(obj, ["lat", "latitude", "latDeg", "y"]));
    const lng = toNum(
      pickValue(obj, ["lng", "lon", "longitude", "lngDeg", "longDeg", "x"]),
    );
    return validLatLng(lat, lng);
  }
  return null;
}

function pointsFromAny(value: unknown): LatLng[] {
  if (value === null || value === undefined) return [];
  const out: LatLng[] = [];
  const pushPoint = (p: LatLng | null) => {
    if (p && out.length < 600) out.push(p);
  };
  if (typeof value === "string") {
    const text = value.trim();
    if (!text) return out;
    if (text.startsWith("[") || text.startsWith("{")) {
      try {
        return pointsFromAny(JSON.parse(text));
      } catch {
        /* 继续按分隔符解析 */
      }
    }
    const chunks = text
      .split(/[;|\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const chunk of chunks) pushPoint(pointFromAny(chunk));
    return out;
  }
  const visit = (node: unknown, depth: number) => {
    if (node === null || node === undefined || depth > 4 || out.length >= 600)
      return;
    if (Array.isArray(node)) {
      const single = pointFromAny(node);
      if (single) {
        pushPoint(single);
        return;
      }
      for (const item of node) visit(item, depth + 1);
      return;
    }
    if (typeof node === "object") {
      const p = pointFromAny(node);
      if (p) {
        pushPoint(p);
        return;
      }
      for (const child of Object.values(node as AnyObj))
        visit(child, depth + 1);
    }
  };
  visit(value, 0);
  return out;
}

function readSidePoint(obj: AnyObj, side: "start" | "end"): LatLng | null {
  const direct =
    side === "start"
      ? validLatLng(
          toNum(
            pickValue(obj, [
              "startLat",
              "startLatitude",
              "beginLat",
              "beginLatitude",
              "fromLat",
              "departureLat",
              "startLatValue",
            ]),
          ),
          toNum(
            pickValue(obj, [
              "startLng",
              "startLon",
              "startLongitude",
              "beginLng",
              "beginLon",
              "fromLng",
              "departureLng",
              "startLonValue",
            ]),
          ),
        )
      : validLatLng(
          toNum(
            pickValue(obj, [
              "endLat",
              "endLatitude",
              "stopLat",
              "stopLatitude",
              "toLat",
              "arrivalLat",
              "destinationLat",
              "endLatValue",
            ]),
          ),
          toNum(
            pickValue(obj, [
              "endLng",
              "endLon",
              "endLongitude",
              "stopLng",
              "stopLon",
              "toLng",
              "arrivalLng",
              "destinationLng",
              "endLonValue",
            ]),
          ),
        );
  if (direct) return direct;
  const keys = side === "start" ? TRIP_START_POINT_KEYS : TRIP_END_POINT_KEYS;
  for (const key of keys) {
    const point = pointFromAny(pickValue(obj, [key]));
    if (point) return point;
  }
  return null;
}

function pickDistance(obj: AnyObj): number | null {
  const values = TRIP_DISTANCE_KEYS.map((key) =>
    toNum(pickValue(obj, [key])),
  ).filter((v): v is number => v !== null && v >= 0);
  if (!values.length) return null;
  const positive = values.filter((v) => v > 0);
  const pool = positive.length ? positive : values;
  // 同时存在本次里程与累计里程字段时，取较小值作为本次行程里程
  return Math.min(...pool);
}

function parseTripItem(
  obj: AnyObj,
  fallbackDate: string | undefined,
): TripRecord | null {
  const startTime = parseTripMoment(pickValue(obj, TRIP_START_KEYS));
  const endTime = parseTripMoment(pickValue(obj, TRIP_END_KEYS));
  const dateText = normalizeDateText(pickValue(obj, TRIP_DATE_KEYS));
  const hasTime = startTime !== null || endTime !== null;

  if (!hasTime) {
    // 仅当日汇总（日期 + 汇总里程），无起止明细
    const dateKey = dateText ?? fallbackDate ?? null;
    if (!dateKey) return null;
    const sum = toNum(pickValue(obj, TRIP_SUMMARY_KEYS)) ?? pickDistance(obj);
    if (sum === null) return null;
    return {
      id: `summary-${dateKey}`,
      date: dateKey,
      startTime: null,
      endTime: null,
      distanceKm: round1(Math.max(0, sum)),
      summaryOnly: true,
    };
  }

  const dateKey =
    (startTime !== null ? toDateKey(startTime) : dateText) ??
    fallbackDate ??
    (endTime !== null ? toDateKey(endTime) : null);
  if (!dateKey) return null;

  const distance = pickDistance(obj) ?? 0;
  const points = pointsFromAny(pickValue(obj, TRIP_POINT_KEYS));
  const startPoint = readSidePoint(obj, "start") ?? points[0] ?? null;
  const endPoint =
    readSidePoint(obj, "end") ?? points[points.length - 1] ?? null;
  const startAddress =
    toTextDeep(pickValue(obj, TRIP_START_ADDRESS_KEYS)) || undefined;
  const endAddress =
    toTextDeep(pickValue(obj, TRIP_END_ADDRESS_KEYS)) || undefined;
  const ev = toNum(pickValue(obj, TRIP_EV_KEYS));
  const fuel = toNum(pickValue(obj, TRIP_FUEL_KEYS));
  const rounded = round1(Math.max(0, distance));

  return {
    id: `trip-${dateKey}-${startTime ?? "s"}-${endTime ?? "e"}-${rounded.toFixed(2)}`,
    date: dateKey,
    startTime: startTime ?? null,
    endTime: endTime ?? null,
    distanceKm: rounded,
    startAddress,
    endAddress,
    startLat: startPoint?.lat ?? null,
    startLng: startPoint?.lng ?? null,
    endLat: endPoint?.lat ?? null,
    endLng: endPoint?.lng ?? null,
    evDistanceKm: ev !== null ? round1(Math.max(0, ev)) : null,
    fuelDistanceKm: fuel !== null ? round1(Math.max(0, fuel)) : null,
  };
}

function mergeTripRecord(target: TripRecord, incoming: TripRecord): void {
  if (!target.startAddress && incoming.startAddress)
    target.startAddress = incoming.startAddress;
  if (!target.endAddress && incoming.endAddress)
    target.endAddress = incoming.endAddress;
  if (
    (target.startLat ?? null) === null &&
    (incoming.startLat ?? null) !== null
  )
    target.startLat = incoming.startLat;
  if (
    (target.startLng ?? null) === null &&
    (incoming.startLng ?? null) !== null
  )
    target.startLng = incoming.startLng;
  if ((target.endLat ?? null) === null && (incoming.endLat ?? null) !== null)
    target.endLat = incoming.endLat;
  if ((target.endLng ?? null) === null && (incoming.endLng ?? null) !== null)
    target.endLng = incoming.endLng;
  if (target.startTime === null && incoming.startTime !== null)
    target.startTime = incoming.startTime;
  if (target.endTime === null && incoming.endTime !== null)
    target.endTime = incoming.endTime;
  if (
    (target.evDistanceKm ?? null) === null &&
    (incoming.evDistanceKm ?? null) !== null
  ) {
    target.evDistanceKm = incoming.evDistanceKm;
  }
  if (
    (target.fuelDistanceKm ?? null) === null &&
    (incoming.fuelDistanceKm ?? null) !== null
  ) {
    target.fuelDistanceKm = incoming.fuelDistanceKm;
  }
}

function tripDedupeKey(record: TripRecord): string {
  return record.summaryOnly
    ? `summary:${record.date}`
    : `${record.date}|${record.startTime ?? ""}|${record.endTime ?? ""}|${record.distanceKm.toFixed(2)}`;
}

/** 解析任意奇瑞行程接口响应，返回其中可识别的行程 / 日汇总 */
export function parseCheryTripPayload(
  payload: unknown,
  opts: { date?: string } = {},
): TripRecord[] {
  const map = new Map<string, TripRecord>();
  const order: string[] = [];

  const add = (record: TripRecord) => {
    if (!record.date) return;
    if (!Number.isFinite(record.distanceKm) || record.distanceKm <= 0) return;
    if (record.distanceKm > 5000) return;
    const key = tripDedupeKey(record);
    const existing = map.get(key);
    if (existing) {
      mergeTripRecord(existing, record);
      return;
    }
    map.set(key, record);
    order.push(key);
  };

  const visit = (node: unknown, depth: number) => {
    if (node === null || node === undefined || depth > 7) return;
    if (typeof node !== "object") return;
    if (Array.isArray(node)) {
      const limit = Math.min(node.length, 1000);
      for (let i = 0; i < limit; i++) visit(node[i], depth + 1);
      return;
    }
    const obj = node as AnyObj;
    const before = map.size;
    for (const [key, value] of Object.entries(obj)) {
      if (value === null || typeof value !== "object") continue;
      if (POINT_KEYS_NORM.has(norm(key))) continue;
      visit(value, depth + 1);
    }
    const record = parseTripItem(obj, opts.date);
    if (!record) return;
    // 日汇总容器若已从子列表得到明细，则忽略汇总自身
    if (record.summaryOnly && map.size > before) return;
    add(record);
  };

  visit(decodeTripBody(payload), 0);
  return order.map((key) => map.get(key)!).filter(Boolean);
}

/** 跨来源合并、按日期范围过滤并排序（时间升序，日汇总在有明细时丢弃） */
export function finalizeTripRecords(
  records: TripRecord[],
  startDate: string,
  endDate: string,
): TripRecord[] {
  const map = new Map<string, TripRecord>();
  for (const record of records) {
    if (!record.date || record.date < startDate || record.date > endDate)
      continue;
    if (!Number.isFinite(record.distanceKm) || record.distanceKm < 0) continue;
    if (record.distanceKm > 5000) continue;
    const key = tripDedupeKey(record);
    const existing = map.get(key);
    if (existing) mergeTripRecord(existing, record);
    else map.set(key, { ...record });
  }
  const all = [...map.values()];
  const detailDates = new Set(
    all.filter((r) => !r.summaryOnly).map((r) => r.date),
  );
  const result = all.filter((r) => !(r.summaryOnly && detailDates.has(r.date)));
  result.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.summaryOnly !== b.summaryOnly) return a.summaryOnly ? 1 : -1;
    return (a.startTime ?? 0) - (b.startTime ?? 0);
  });
  return result;
}

/** 响应 body 可能是 JSON 字符串 / 对象 / 数组，统一解码 */
export function decodeTripBody(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const text = value.trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return value;
  }
}
