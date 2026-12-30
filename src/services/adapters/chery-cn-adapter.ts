/**
 * 奇瑞汽车直连适配器（国内「奇瑞汽车」App · 云端 API 逆向 · 真车控制）
 *
 * 适配账号绑定在国内「奇瑞汽车」App 的车辆，链路全部来自公开逆向资料：
 *   - q10283245/chery-cloud-sdk（MIT）：NTSP / DTSP 协议与签名
 *   - zyl2135938034-ops/chery-linker：登录链路、车辆列表、车况/车控真车验证
 *   - cumtwjq/chery-arrizo8-ha：账号密码登录加密、DTSP 车况/控制与状态字段语义真车验证
 *
 * 链路：
 *   1. 登录：UAA（https://uaa2c.chery.cn）账号密码登录（AES 挑战加密，短信登录仅作备选）→ accessToken / refreshToken
 *   2. 车辆：BFF（https://mobile-consumer-sapp.chery.cn）GET 车辆列表 → vin / platform / 配置
 *   3. 凭证：BFF getTspSdkToken → sdk_token（JWT）+ userId + dtspUserId
 *   4. platform=0 NTSP：https://app-lioncloud.mychery.com，HMAC-SHA256 签名
 *   5. platform=1 DTSP：https://cloudrivechery.mychery.com:443，SHA-256 信封签名
 *   6. platform=2 STSP：需要 RSA/AES 鉴权，当前不支持（返回明确提示）
 *
 * 说明：
 *   - 车控返回成功仅表示云端已受理（NTSP A00079 / DTSP seq），车辆执行有 10~30 秒延迟；
 *   - 车控请求从不自动重发，避免重复执行物理动作；
 *   - 账号 accessToken / refreshToken / sdk_token 仅保存在本机，用于冷启动恢复与自动续期。
 */
import type {
  CommandResult,
  ControlCommand,
  LoginCredentials,
  LoginResult,
  VehicleAdapter,
} from "@/types/adapter";
import type {
  ChargeMode,
  ChargingState,
  ClimateMode,
  ClimateState,
  DoorState,
  LocationInfo,
  Powertrain,
  SeatState,
  SunroofPos,
  TripRecord,
  TripStats,
  TyreInfo,
  TyreSet,
  TyreStatus,
  VehicleAlert,
  VehicleCapabilities,
  VehicleInfo,
  VehicleStatus,
  WindowPos,
  WindowState,
} from "@/types/vehicle";
import { storage } from "@/utils/storage";
import {
  buildDtspEnvelope,
  CHERY_CN_NTSP_APP_SECRET,
  CHERY_CN_NTSP_BRAND,
  encryptCheryAppText,
  encryptCheryCnPassword,
  ntspSign,
  randomCheryNonce,
} from "@/services/chery-cn-crypto";
import {
  decodeTripBody,
  finalizeTripRecords,
  parseCheryTripPayload,
} from "@/services/chery-cn-trips";
import { listDateKeys } from "@/utils/dates";
import { getAbnormalTyres, TYRE_LOW_KPA, tyreAlertDetail } from "@/utils/tyre";
import {
  isVolt12Abnormal,
  normalizeVolt12,
  volt12AlertDetail,
} from "@/utils/volt12";

/* ------------------------------ 协议常量 ------------------------------ */

const UAA_BASE = "https://uaa2c.chery.cn";
const BFF_BASE = "https://mobile-consumer-sapp.chery.cn";
const NTSP_BASE = "https://app-lioncloud.mychery.com";
const DTSP_BASE = "https://cloudrivechery.mychery.com:443";
const DTSP_CONTROL_PREFIX =
  "/cheryAppControl/vehicleRemoteControl/vehicleCommand/";

const SMS_PATH = "/api/v1/common/mobile/sms";
const LOGIN_PATH = "/api/v1/uaa/mobile/mobile-code-login";
const SECRET_PATH = "/api/v1/common/secret";
const PASSWORD_LOGIN_PATH = "/api/v1/uaa/mobile/token/secret/app";
const REFRESH_PATH = "/api/v1/uaa/oauth/refresh-token";
const CAR_LIST_PATH = "/web/chery/car-service/v2/car-manage/list";
const TSP_TOKEN_PATH = "/web/chery/car-service/v2/car-appsdk/getTspSdkToken";

const SESSION_KEY = "chery:cherycn:session:v1";
const DEVICE_KEY = "chery:cherycn:device:v1";

const DEFAULT_TIMEOUT = 20000;
const CONTROL_TIMEOUT = 25000;
// DTSP 车控：车端休眠时服务端要等 TBOX 唤醒（实测 616 就已接近 25s），
// 参考 sdk-dtsp.md 建议至少 60s，否则客户端会先超时拿不到真实回执
const DTSP_COMMAND_TIMEOUT = 65000;

const APP_HEADERS: Record<string, string> = {
  "User-Agent": "okhttp/5.2.1",
  "Accept-Language": "zh-CN",
  Accept: "application/json, text/plain, */*",
};

/** 官方 App（3.7.4）加密请求的基础头：只含浏览器 CORS 预检允许的字段 */
const ENCRYPTED_APP_HEADERS_CORS: Record<string, string> = {
  "Accept-Language": "zh-CN,zh;q=0.9",
  Accept: "application/json, text/plain, */*",
  "Content-Type": "application/json; charset=UTF-8",
  encryptFlag: "true",
};

/**
 * 官方 App 完整请求头。只有原生容器（CapacitorHttp 不受 CORS 限制）或本地 vite 代理
 * （同源请求 + 代理转发补齐）才能发送；纯浏览器直连云端时发送这些头会被 CORS 预检拦截。
 */
const OFFICIAL_APP_HEADERS: Record<string, string> = {
  "User-Agent": "okhttp/5.2.1",
  agent: "android",
  "request-channel": "app",
  appVersion: "3.7.4",
  appVersionCode: "26052101",
};

/** 是否运行在 Capacitor 原生容器（安卓 App WebView）内 */
function isNativeRuntime(): boolean {
  const cap = (globalThis as any).Capacitor;
  if (!cap) return false;
  try {
    if (typeof cap.isNativePlatform === "function")
      return !!cap.isNativePlatform();
    if (typeof cap.getPlatform === "function")
      return cap.getPlatform() !== "web";
  } catch {
    /* ignore */
  }
  return false;
}

/**
 * 本地网页调试（vite dev / preview）走同源代理 /chery-uaa、/chery-bff：
 * 既能带上完整官方请求头，又避免浏览器跨域 Origin 被云端网关拒绝。
 */
function useWebProxy(): boolean {
  return (
    !isNativeRuntime() &&
    typeof window !== "undefined" &&
    ["localhost", "127.0.0.1", "[::1]", "::1"].includes(
      window.location.hostname,
    )
  );
}

function canSendOfficialHeaders(): boolean {
  return isNativeRuntime() || useWebProxy();
}

function uaaBase(): string {
  return useWebProxy() ? "/chery-uaa" : UAA_BASE;
}

function bffBase(): string {
  return useWebProxy() ? "/chery-bff" : BFF_BASE;
}

function ntspBase(): string {
  return useWebProxy() ? "/chery-ntsp" : NTSP_BASE;
}

function dtspBase(): string {
  return useWebProxy() ? "/chery-dtsp" : DTSP_BASE;
}

function encryptedAppHeaders(): Record<string, string> {
  return canSendOfficialHeaders()
    ? { ...OFFICIAL_APP_HEADERS, ...ENCRYPTED_APP_HEADERS_CORS }
    : { ...ENCRYPTED_APP_HEADERS_CORS };
}

interface CheryCnSession {
  phone: string;
  accessToken: string;
  refreshToken: string;
  accessExpireAt?: number | string | null;
  sdkToken: string;
  sdkUserId: string;
  dtspUserId: string;
  sdkExpireAt?: number | string | null;
  appSecret?: string;
  savedAt: number;
}

type RawVehicle = Record<string, any>;
type Scalar = string | number | boolean;

class CheryCnApiError extends Error {
  code?: string;
  status?: number;

  constructor(message: string, info: { code?: string; status?: number } = {}) {
    super(message);
    this.name = "CheryCnApiError";
    this.code = info.code;
    this.status = info.status;
  }
}

/* ------------------------------ 通用工具 ------------------------------ */

function pickMessage(data: Record<string, any> | null | undefined): string {
  if (!data) return "";
  for (const key of [
    "error",
    "message",
    "msg",
    "resultMessage",
    "description",
  ]) {
    const value = data[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function friendlyUaaError(message: string): string {
  if (!message) return "";
  if (/oauthAccessToken|访问令牌查询失败/i.test(message)) {
    return "登录态已失效，请重新输入手机号和密码登录奇瑞汽车账号";
  }
  if (/slide[._]?verify|滑块/i.test(message)) {
    return "短信验证码触发了滑块人机校验（slide.verify.failed），当前无法在 App 内完成，请改用账号密码登录";
  }
  if (/sms\.captcha\.only\.three/i.test(message)) {
    return "验证码发送过于频繁（1 小时最多 3 条），请稍后再试；已收到的验证码仍可直接登录";
  }
  if (/captcha/i.test(message) || /verification.?code/i.test(message)) {
    return "验证码错误或已过期，请重新获取";
  }
  if (/锁定|多次错误/.test(message)) {
    return /1\s*小时|一小时/.test(message)
      ? "账号因登录密码多次输错已被锁定 1 小时，请稍后重试；可通过官方「奇瑞汽车」App 找回密码或短信验证登录"
      : message;
  }
  if (/password|密码|credential/i.test(message)) {
    return "手机号或密码错误，请检查后重试；忘记密码可在官方「奇瑞汽车」App 内找回";
  }
  return message;
}

function decodeJsonObject(value: unknown): Record<string, any> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, any>;
  }
  if (typeof value === "string" && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, any>;
      }
    } catch {
      /* ignore */
    }
  }
  return null;
}

function normalizeKey(value: string): string {
  return value.replace(/[^A-Za-z0-9]/g, "").toLowerCase();
}

function flattenScalars(
  root: unknown,
  out: Map<string, Scalar> = new Map(),
): Map<string, Scalar> {
  if (!root || typeof root !== "object") return out;
  if (Array.isArray(root)) {
    for (const item of root) flattenScalars(item, out);
    return out;
  }
  for (const [key, value] of Object.entries(root as Record<string, unknown>)) {
    if (value !== null && typeof value === "object") {
      flattenScalars(value, out);
    } else if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      const normalized = normalizeKey(key);
      if (normalized && !out.has(normalized)) out.set(normalized, value);
    }
  }
  return out;
}

function createFinder(fields: Map<string, Scalar>) {
  return (...names: string[]): Scalar | undefined => {
    for (const name of names) {
      const hit = fields.get(normalizeKey(name));
      if (hit !== undefined) return hit;
    }
    for (const name of names) {
      const wanted = normalizeKey(name);
      if (wanted.length < 5) continue;
      for (const [key, value] of fields) {
        if (key.length < 3) continue;
        if (
          (wanted.length >= 5 &&
            (key.endsWith(wanted) || wanted.endsWith(key))) ||
          (wanted.length >= 8 && (key.includes(wanted) || wanted.includes(key)))
        ) {
          return value;
        }
      }
    }
    return undefined;
  };
}

function scalarText(value: Scalar | undefined): string | undefined {
  if (value === undefined) return undefined;
  const text = String(value).trim();
  return text ? text : undefined;
}

function scalarNumber(value: Scalar | undefined): number | undefined {
  const text = scalarText(value);
  if (!text) return undefined;
  const n = Number(text.replace(",", "."));
  return Number.isFinite(n) ? n : undefined;
}

function scalarBool(value: Scalar | undefined): boolean | undefined {
  if (typeof value === "boolean") return value;
  const text = scalarText(value)?.toLowerCase();
  if (!text) return undefined;
  if (["true", "1", "yes", "on", "open", "开启", "是", "在线"].includes(text))
    return true;
  if (
    [
      "false",
      "0",
      "no",
      "off",
      "close",
      "closed",
      "关闭",
      "否",
      "离线",
    ].includes(text)
  ) {
    return false;
  }
  return undefined;
}

function normalizeExpireMs(
  value: number | string | null | undefined,
): number | null {
  if (value === undefined || value === null || value === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).trim());
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n >= 1e12) return n;
  if (n >= 1e9) return n * 1000;
  return null;
}

function isExpiredAt(
  value: number | string | null | undefined,
  marginMs = 30000,
): boolean {
  const ms = normalizeExpireMs(value);
  if (ms === null) return false;
  return ms - marginMs <= Date.now();
}

function isJwtExpired(
  token: string | undefined | null,
  marginMs = 30000,
): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  try {
    const payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = payload + "=".repeat((4 - (payload.length % 4)) % 4);
    const json = JSON.parse(atob(padded));
    const exp = typeof json?.exp === "number" ? json.exp : Number(json?.exp);
    if (!Number.isFinite(exp) || exp <= 0) return false;
    return exp * 1000 - marginMs <= Date.now();
  } catch {
    return false;
  }
}

function parseTimeMs(value: Scalar | undefined): number | undefined {
  if (value === undefined) return undefined;
  const text = String(value).trim();
  if (!text) return undefined;
  if (/^\d+$/.test(text)) {
    const n = Number(text);
    if (!Number.isFinite(n) || n <= 0) return undefined;
    const ms = n >= 1e11 ? n : n >= 1e8 ? n * 1000 : undefined;
    if (ms && ms > 946684800000 && ms < Date.now() + 86400000) return ms;
    return undefined;
  }
  const normalized = text.includes("T") ? text : text.replace(/-/g, "/");
  const parsed = Date.parse(normalized);
  if (Number.isFinite(parsed) && parsed > 946684800000) return parsed;
  return undefined;
}

interface HttpResult {
  status: number;
  ok: boolean;
  data: Record<string, any> | null;
  text: string;
}

async function requestJson(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<HttpResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const text = await res.text();
    let data: Record<string, any> | null = null;
    if (text.trim()) {
      try {
        const parsed = JSON.parse(text);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          data = parsed as Record<string, any>;
        }
      } catch {
        data = null;
      }
    }
    return { status: res.status, ok: res.ok, data, text };
  } catch (err: any) {
    if (err?.name === "AbortError") {
      throw new CheryCnApiError("请求超时，请检查网络后重试");
    }
    throw new CheryCnApiError("无法连接奇瑞云端，请检查网络后重试");
  } finally {
    clearTimeout(timer);
  }
}

async function postEncryptedJson(
  base: string,
  path: string,
  queryText: string,
  method: "GET" | "POST",
  body?: Record<string, unknown>,
): Promise<HttpResult> {
  const encryptedParam = await encryptCheryAppText(queryText);
  const init: RequestInit = { method, headers: encryptedAppHeaders() };
  if (method === "POST") {
    init.body = await encryptCheryAppText(JSON.stringify(body ?? {}));
  }
  return requestJson(
    `${base}${path}?${new URLSearchParams({ encryptParam: encryptedParam }).toString()}`,
    init,
    DEFAULT_TIMEOUT,
  );
}

/** UAA 请求：优先官方加密形态（对齐 chery-cloud-sdk），服务端不识别加密请求时回退明文 */
async function postUaaJson(
  path: string,
  body: Record<string, unknown>,
): Promise<HttpResult> {
  const res = await postEncryptedJson(
    uaaBase(),
    path,
    "terminal=3",
    "POST",
    body,
  );
  if (
    res.status === 400 ||
    res.status === 404 ||
    res.status === 405 ||
    res.status === 415
  ) {
    const plain = await requestJson(
      `${uaaBase()}${path}`,
      {
        method: "POST",
        headers: {
          ...APP_HEADERS,
          "Content-Type": "application/json;charset=UTF-8",
        },
        body: JSON.stringify(body),
      },
      DEFAULT_TIMEOUT,
    );
    if (plain.ok && plain.data) return plain;
  }
  return res;
}

async function uaaPost(
  path: string,
  body: Record<string, unknown>,
): Promise<Record<string, any>> {
  const res = await postUaaJson(path, body);
  const message = friendlyUaaError(pickMessage(res.data));
  if (res.status === 429) {
    throw new CheryCnApiError("操作过于频繁，请稍后再试", { status: 429 });
  }
  if (!res.ok) {
    throw new CheryCnApiError(message || `账号服务异常（HTTP ${res.status}）`, {
      status: res.status,
    });
  }
  if (!res.data) throw new CheryCnApiError("账号服务返回格式错误");
  const status = res.data.status;
  if (
    status !== undefined &&
    status !== null &&
    String(status) !== "200" &&
    String(status) !== "0"
  ) {
    throw new CheryCnApiError(message || `账号服务请求失败（${status}）`);
  }
  return res.data;
}

/* ------------------------------ 车辆列表解析 ------------------------------ */

function collectRawVehicles(element: unknown, out: RawVehicle[]): void {
  if (!element || typeof element !== "object") return;
  if (Array.isArray(element)) {
    for (const item of element) collectRawVehicles(item, out);
    return;
  }
  const obj = element as RawVehicle;
  const vin = obj.vin;
  if (typeof vin === "string" && vin.trim().length === 17) {
    out.push(obj);
  }
  for (const value of Object.values(obj)) {
    if (value && typeof value === "object") collectRawVehicles(value, out);
  }
}

function pickFirstString(raw: RawVehicle, keys: string[]): string {
  for (const key of keys) {
    const value = raw[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value))
      return String(value);
  }
  return "";
}

function detectPowertrain(raw: RawVehicle, name: string): Powertrain {
  const code = String(raw.powerType ?? "").trim();
  if (code === "2") return "PHEV";
  if (code === "3") return "ICE";
  if (code === "1") return "BEV";
  if (/phev|dht|dm-?i|plug|混动|插混/i.test(name)) return "PHEV";
  if (/\bev\b|\bbev\b|纯电|新能源/i.test(name)) return "BEV";
  if (/燃油|汽油|柴油/i.test(name)) return "ICE";
  return "PHEV";
}

function normalizePlatform(raw: RawVehicle | undefined): "0" | "1" | "2" {
  const value = raw?.platform;
  const text =
    value === undefined || value === null ? "" : String(value).trim();
  if (text === "1") return "1";
  if (text === "2") return "2";
  return "0";
}

function rawString(raw: RawVehicle | undefined, key: string): string {
  const value = raw?.[key];
  if (value === undefined || value === null) return "";
  return String(value).trim();
}

/* ------------------------------ 车况解析 ------------------------------ */

function parseWindowPos(value: Scalar | undefined): WindowPos {
  const n = scalarNumber(value);
  if (n === undefined) return "closed";
  if (n === 0 || n === 2) return "closed";
  if (n === 1) return "vent";
  return "open";
}

function convertLegacyTyre(value: number, unitRaw: string): number {
  const unit = unitRaw.trim().toLowerCase();
  if (unit.includes("kpa")) return value;
  if (unit.includes("psi")) return value * 6.894757;
  if (unit.includes("bar")) return value * 100;
  return value > 10 ? value : value * 100;
}

function decimalPrecision(value: Scalar | undefined): number {
  const text = scalarText(value);
  if (!text) return 0;
  const match = /\.(\d+)/.exec(text);
  return match ? match[1].length : 0;
}

/** 同一接口可能同时返回 4 位与 6 位经纬度字段，优先取精度最高的小数位数值 */
function pickCoordinate(
  fields: Map<string, Scalar>,
  keys: string[],
  maxAbs: number,
): number | undefined {
  let best: { value: number; precision: number } | undefined;
  const consider = (raw: Scalar | undefined) => {
    if (raw === undefined) return;
    const value = scalarNumber(raw);
    if (
      value === undefined ||
      !Number.isFinite(value) ||
      Math.abs(value) > maxAbs
    ) {
      return;
    }
    const precision = decimalPrecision(raw);
    if (!best || precision > best.precision) best = { value, precision };
  };
  for (const key of keys) consider(fields.get(key));
  const fuzzySuffix = keys.includes("latitude")
    ? "latitude"
    : keys.includes("longitude")
      ? "longitude"
      : "";
  if (fuzzySuffix) {
    for (const [key, raw] of fields) {
      if (keys.includes(key)) continue;
      if (key.endsWith(fuzzySuffix) || key.includes(fuzzySuffix)) consider(raw);
    }
  }
  return best?.value;
}

function extractLocation(
  fields: Map<string, Scalar>,
  updatedAt: number,
): LocationInfo | null {
  const f = createFinder(fields);
  const lat = pickCoordinate(
    fields,
    ["latitude", "lat", "latdeg", "gpslat", "positionlat"],
    90,
  );
  const lng = pickCoordinate(
    fields,
    [
      "longitude",
      "lon",
      "lng",
      "longdeg",
      "lngdeg",
      "gpslon",
      "gpslng",
      "positionlon",
      "positionlng",
    ],
    180,
  );
  if (lat === undefined || lng === undefined) return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat === 0 && lng === 0) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const address = scalarText(
    f("address", "positionAddress", "locationName", "poiName"),
  );
  return { lat, lng, address, updatedAt };
}

function buildAlerts(status: VehicleStatus): VehicleAlert[] {
  const now = status.updatedAt;
  const alerts: VehicleAlert[] = [];
  if (status.batteryPercent !== null && status.batteryPercent < 20) {
    alerts.push({
      id: "low-battery",
      level: "danger",
      title: "动力电池电量低",
      detail: `当前 ${status.batteryPercent}%`,
      time: now,
    });
  }
  if (
    status.fuelPercent !== null &&
    status.fuelPercent > 0 &&
    status.fuelPercent < 15
  ) {
    alerts.push({
      id: "low-fuel",
      level: "warn",
      title: "燃油不足",
      detail: `当前 ${status.fuelPercent}%`,
      time: now,
    });
  }
  if (!status.locked && !status.engineOn) {
    alerts.push({
      id: "unlocked",
      level: "warn",
      title: "车辆未上锁",
      time: now,
    });
  }
  if (status.trunkOpen) {
    alerts.push({
      id: "trunk-open",
      level: "warn",
      title: "后备箱未关闭",
      time: now,
    });
  }
  if (Object.values(status.windows).some((p) => p !== "closed")) {
    alerts.push({
      id: "window-open",
      level: "warn",
      title: "车窗未完全关闭",
      time: now,
    });
  }
  if (status.sunroof !== "closed") {
    alerts.push({
      id: "sunroof-open",
      level: "warn",
      title: status.sunroof === "tilt" ? "天窗翘起未关闭" : "天窗未关闭",
      time: now,
    });
  }
  if (getAbnormalTyres(status.tyres).length > 0) {
    alerts.push({
      id: "tyre-warn",
      level: "danger",
      title: "轮胎气压异常",
      detail: tyreAlertDetail(status.tyres),
      time: now,
    });
  }
  if (isVolt12Abnormal(status.volt12)) {
    alerts.push({
      id: "low-volt12",
      level: "warn",
      title: "12V 蓄电池电压偏低",
      detail: volt12AlertDetail(status.volt12),
      time: now,
    });
  }
  if (status.charging.active) {
    alerts.push({
      id: "charging",
      level: "info",
      title: "正在充电",
      detail:
        status.charging.powerKw !== null
          ? `当前功率 ${status.charging.powerKw.toFixed(1)} kW`
          : undefined,
      time: now,
    });
  }
  return alerts;
}

/** 云端未直接返回燃油续航时的估算兜底：典型油箱容积（L）与平均油耗（L/100km） */
const FALLBACK_FUEL_TANK_L = 55;
const FALLBACK_FUEL_CONSUMPTION = 8;

/**
 * 按剩余油量百分比与仪表平均油耗估算燃油续航（km）。
 * 仅在云端未返回燃油续航 / 剩余续航字段时使用。
 */
function estimateFuelRangeKm(
  fuelPercent: number,
  averageFuel: number | null,
): number | null {
  if (fuelPercent <= 0) return fuelPercent === 0 ? 0 : null;
  const consumption =
    averageFuel !== null && averageFuel > 0.5 && averageFuel <= 50
      ? averageFuel
      : FALLBACK_FUEL_CONSUMPTION;
  const liters = (fuelPercent / 100) * FALLBACK_FUEL_TANK_L;
  const km = (liters / consumption) * 100;
  if (!Number.isFinite(km) || km < 0) return null;
  return Math.round(km);
}

function buildStatus(
  raw: Record<string, any>,
  vehicle?: VehicleInfo,
): VehicleStatus {
  const fields = flattenScalars(raw);
  const f = createFinder(fields);

  const text = (...names: string[]): string | undefined =>
    scalarText(f(...names));
  const number = (...names: string[]): number | undefined =>
    scalarNumber(f(...names));
  const int = (...names: string[]): number | undefined => {
    const n = number(...names);
    return n === undefined ? undefined : Math.trunc(n);
  };
  const percent = (...names: string[]): number | null => {
    const n = number(...names);
    return n !== undefined && n >= 0 && n <= 100 ? n : null;
  };
  const bool = (...names: string[]): boolean | undefined =>
    scalarBool(f(...names));
  const flag = (...names: string[]): boolean => {
    const n = number(...names);
    if (n !== undefined) return n !== 0;
    return bool(...names) ?? false;
  };

  const updatedAt =
    parseTimeMs(
      f(
        "time",
        "updateTime",
        "dataTime",
        "lastUpdateTime",
        "uploadTime",
        "systemDatetime",
      ),
    ) ?? Date.now();

  // 门锁：国内通用摘要 doorLock 0=已锁 / 1=未锁
  const doorLock = int("doorLock", "doorLockState", "lockState");
  let locked = true;
  if (doorLock === 0) locked = true;
  else if (doorLock === 1) locked = false;
  else
    locked =
      bool("locked", "lockStatus", "centralLockStatus", "doorLockStatus") ??
      true;

  // 车门：0=关闭，非 0=开启（不同车型字段名不同）
  const doorOpen = (...names: string[]): boolean => {
    const value = f(...names);
    const n = scalarNumber(value);
    if (n !== undefined) return n !== 0;
    return scalarBool(value) ?? false;
  };
  const doors: DoorState = {
    fl: doorOpen("frontLeftDoor", "leftFrontDoor", "flDoor"),
    fr: doorOpen("frontRightDoor", "rightFrontDoor", "frDoor"),
    rl: doorOpen(
      "backLeftDoor",
      "leftRearDoor",
      "rearLeftDoor",
      "rlDoor",
      "blDoor",
    ),
    rr: doorOpen(
      "backRightDoor",
      "rightRearDoor",
      "rearRightDoor",
      "rrDoor",
      "brDoor",
    ),
  };

  // 车窗：1=通风 2=关闭 3=完全开启（其他非零视为开启）
  const windows: WindowState = {
    fl: parseWindowPos(
      f("frontLeftWindowState", "leftFrontWindowState", "flWindowState"),
    ),
    fr: parseWindowPos(
      f("frontRightWindowState", "rightFrontWindowState", "frWindowState"),
    ),
    rl: parseWindowPos(
      f("backLeftWindowState", "leftRearWindowState", "blWindowState"),
    ),
    rr: parseWindowPos(
      f("backRightWindowState", "rightRearWindowState", "brWindowState"),
    ),
  };

  // 天窗：1=关闭 2=开启 9/12=翘起
  let sunroof: SunroofPos = "closed";
  const sunroofCode = int("sunroofState");
  if (sunroofCode === 2) sunroof = "open";
  else if (sunroofCode === 9 || sunroofCode === 12) sunroof = "tilt";
  else if (sunroofCode === 0 || sunroofCode === 1) sunroof = "closed";
  else if (sunroofCode !== undefined) sunroof = "open";
  else if (bool("sunRoofAllOpen") === true) sunroof = "open";
  else if (bool("sunRoofRaise") === true) sunroof = "tilt";

  const trunkRaw = f(
    "trunkDoor",
    "trunkDoorState",
    "tailgateDoor",
    "trunkOpen",
    "tailgateOpen",
    "trunkStatus",
  );
  const trunkNum = scalarNumber(trunkRaw);
  const trunkOpen =
    trunkNum !== undefined ? trunkNum !== 0 : (scalarBool(trunkRaw) ?? false);

  // 发动机：0=熄火 1=运行
  const engineCode = int("engineState", "powerOnSts");
  const engineOn =
    engineCode === 1
      ? true
      : engineCode === 0
        ? false
        : (bool("engineOn", "engineStatus") ?? false);

  // 空调：airState 0=开启 1=关闭
  const airCode = int("airState", "airConditionState");
  let climateOn = false;
  if (airCode === 0) climateOn = true;
  else if (airCode === 1) climateOn = false;
  else climateOn = bool("airOn", "climateOn", "acState") ?? false;
  const tempRaw = number(
    "lAreaTemp",
    "rAreaTemp",
    "airTemperature",
    "targetTemperature",
    "hvacTempSetpoint",
  );
  const targetTempC =
    tempRaw !== undefined && tempRaw >= 10 && tempRaw <= 40
      ? Math.round(tempRaw * 10) / 10
      : 24;
  const modeText = text("airMode", "climateMode", "airWindMode") ?? "";
  let climateMode: ClimateMode = "off";
  if (climateOn) {
    if (/heat|暖|hot/i.test(modeText)) climateMode = "heat";
    else if (/cool|冷/i.test(modeText)) climateMode = "cool";
    else climateMode = "auto";
  }
  const climate: ClimateState = {
    on: climateOn,
    mode: climateMode,
    targetTempC,
  };

  // 座椅 0~3
  const seatLevel = (value: Scalar | undefined): number => {
    const n = scalarNumber(value);
    if (n === undefined) return 0;
    const i = Math.trunc(n);
    return i >= 0 && i <= 3 ? i : 0;
  };
  const seatHeat: SeatState = {
    driver: seatLevel(
      f(
        "dSeatHeatingState",
        "mSeatHeatingState",
        "mSeatHeating",
        "driverSeatHeatingState",
      ),
    ),
    passenger: seatLevel(
      f("pSeatHeatingState", "passengerSeatHeatingState", "pSeatHeating"),
    ),
  };
  const seatVent: SeatState = {
    driver: seatLevel(
      f(
        "dSeatVentilateState",
        "mSeatVentilateState",
        "mSeatAiry",
        "driverSeatVentilateState",
      ),
    ),
    passenger: seatLevel(
      f("pSeatVentilateState", "passengerSeatVentilateState", "pSeatAiry"),
    ),
  };

  const steeringWheelHeat = flag(
    "steerWheelHeatState",
    "steeringWheelHeat",
    "steerWheelHeatSwitch",
    "steeringWheelHeatStatus",
  );
  const defrostFront = flag(
    "fWinHeatingState",
    "frontWindshieldHeatState",
    "frontDefrostState",
    "frontDefrosting",
  );
  const defrostRear = flag(
    "rWinHeatingState",
    "backDefrosting",
    "rearDefrostState",
    "backWindowDefrostState",
  );
  const airPurifier = flag(
    "airPur",
    "airPurifierState",
    "airPurification",
    "airCleanState",
  );

  // 哨兵模式：云端原始字段未公开，仅做精确键名容错；缺失返回 null（不臆造状态）
  const exactBool = (...names: string[]): boolean | null => {
    for (const name of names) {
      const value = fields.get(normalizeKey(name));
      if (value === undefined) continue;
      const n = scalarNumber(value);
      if (n === 1) return true;
      if (n === 0) return false;
      const b = scalarBool(value);
      if (b !== undefined) return b;
    }
    return null;
  };
  const sentinelOn = exactBool(
    "sentinelMode",
    "sentinelModeState",
    "sentinelState",
    "sentinelSwitch",
    "sentinelStatus",
  );

  // 充电：chargingGun 1=充电 0=停止
  const gun = int("chargingGun", "chargeGun");
  const chargingActive =
    gun === 1
      ? true
      : gun === 0
        ? false
        : (bool("charging", "chargeStatus", "chargingStatus", "isCharging") ??
          false);
  const chargeComplete =
    bool(
      "chargeComplete",
      "chargingComplete",
      "chargeFinish",
      "chargeFinished",
    ) ?? false;
  const chargeModeText = text("chargeMode", "chargingMode", "chargeType") ?? "";
  let chargeMode: ChargeMode = "none";
  if (chargingActive) {
    chargeMode = /dc|fast|快充/i.test(chargeModeText) ? "dc" : "ac";
  }
  const charging: ChargingState = {
    active: chargingActive,
    complete: chargeComplete,
    mode: chargeMode,
    powerKw:
      number(
        "chargePower",
        "chargingPower",
        "chargePowerKw",
        "chargePowerValue",
      ) ?? null,
    remainingMin:
      number(
        "chargeRemainingTime",
        "remainingChargeTime",
        "chargeRemainTime",
        "chargeTime",
      ) ?? null,
    targetPercent: percent(
      "chargeTargetSoc",
      "chargeLimit",
      "targetSoc",
      "chargeSetSoc",
    ),
  };

  // 胎压：优先显式 kPa 字段，旧字段按 tyreUnit 换算
  const tyreUnitRaw = text("tyreUnit") ?? "";
  const makeTyre = (
    explicitNames: string[],
    legacyNames: string[],
    alarmNames: string[],
  ): TyreInfo => {
    let kpa: number | null = number(...explicitNames) ?? null;
    if (kpa === null) {
      const legacy = number(...legacyNames);
      if (legacy !== undefined) kpa = convertLegacyTyre(legacy, tyreUnitRaw);
    }
    if (kpa !== null && (!Number.isFinite(kpa) || kpa <= 0 || kpa > 700))
      kpa = null;
    const alarm = int(...alarmNames);
    let status: TyreStatus = "unknown";
    if (alarm !== undefined && alarm !== 0) status = "low";
    else if (kpa !== null) status = kpa < TYRE_LOW_KPA ? "low" : "normal";
    return { pressureKpa: kpa, status };
  };
  const tyres: TyreSet = {
    fl: makeTyre(
      [
        "leftFrontTyrekPa",
        "frontLeftTyrePressure",
        "flTirePressure",
        "leftFrontTirePressure",
        "tirePressureFl",
      ],
      ["lFrontTyre"],
      ["lFrontTyreCall"],
    ),
    fr: makeTyre(
      [
        "rightFrontTyrekPa",
        "frontRightTyrePressure",
        "frTirePressure",
        "rightFrontTirePressure",
        "tirePressureFr",
      ],
      ["rFrontTyre"],
      ["rFrontTyreCall"],
    ),
    rl: makeTyre(
      [
        "leftRearTyrekPa",
        "rearLeftTyrePressure",
        "rlTirePressure",
        "leftRearTirePressure",
        "tirePressureRl",
      ],
      ["lRearTyre"],
      ["lRearTyreCall"],
    ),
    rr: makeTyre(
      [
        "rightRearTyrekPa",
        "rearRightTyrePressure",
        "rrTirePressure",
        "rightRearTirePressure",
        "tirePressureRr",
      ],
      ["rRearTyre"],
      ["rRearTyreCall"],
    ),
  };

  const location = extractLocation(fields, updatedAt);

  const batteryPercent = percent(
    "electricitySurplus",
    "soc",
    "batteryPercent",
    "electricPercent",
    "remainingPower",
    "batterySoc",
  );
  const evRangeKm =
    number(
      "electricitymileage",
      "electricitymileageCltc",
      "electricitymileageWltc",
      "pureElectricRange",
      "electricRange",
      "evRange",
      "batteryRange",
      "electricEnduranceMileage",
    ) ?? null;
  const fuelPercent = percent(
    "oilSurplus",
    "fuelPercent",
    "fuelLevel",
    "remainingFuel",
    "oilPercent",
    "fuelLevelPrc",
  );
  // 仪表平均油耗（L/100km）：奇瑞云端字段为 averageFuel，部分车型用其它别名
  const averageFuelRaw = number(
    "averageFuel",
    "avgFuelConsumption",
    "averageFuelConsumption",
    "fuelConsumption",
    "avgOilConsumption",
    "oilConsumption",
  );
  const averageFuel =
    averageFuelRaw !== undefined && averageFuelRaw > 0.5 && averageFuelRaw <= 50
      ? averageFuelRaw
      : null;
  // 奇瑞云端「剩余续航」字段：燃油车即燃油续航；插混车型（T9 实测）也是燃油续航
  // （e.g. 582 + 纯电 15 = hhMileage 597），不能因为存在纯电续航就跳过
  const mileageSurplus = number(
    "mileageSurplus",
    "remainingRange",
    "residualRange",
    "remainingMileage",
  );
  const powertrain = vehicle?.powertrain ?? "PHEV";

  // 燃油续航：优先显式字段 → 云端剩余续航 → 按油量与平均油耗估算
  let fuelRangeKm: number | null = null;
  const explicitFuelRange = number(
    "fuelRange",
    "fuelEnduranceMileage",
    "oilEnduranceMileage",
  );
  if (explicitFuelRange !== undefined && explicitFuelRange > 0) {
    fuelRangeKm = explicitFuelRange;
  } else if (
    mileageSurplus !== undefined &&
    mileageSurplus > 0 &&
    powertrain !== "BEV"
  ) {
    fuelRangeKm = mileageSurplus;
  } else if (powertrain !== "BEV" && fuelPercent !== null) {
    fuelRangeKm = estimateFuelRangeKm(fuelPercent, averageFuel);
  }

  const status: VehicleStatus = {
    online: bool("online", "onlineStatus", "isOnline") ?? true,
    updatedAt,
    batteryPercent,
    evRangeKm,
    fuelPercent,
    fuelRangeKm,
    odometerKm:
      number("odometer", "totalMileage", "mileage", "travelMileage") ?? null,
    outsideTempC:
      number(
        "exteriorTemperature",
        "outdoorTemperature",
        "outsideTemperature",
        "outCarTemperature",
      ) ?? null,
    cabinTempC:
      number(
        "inCarTemperature",
        "interiorTemperature",
        "insideTemperature",
        "incarTemperature",
      ) ?? null,
    volt12: normalizeVolt12(
      number(
        "batteryVoltage",
        "lowVoltageBattery",
        "voltage12v",
        "12vVoltage",
        "lowPressureVoltage",
      ),
    ),
    speedKmh: number("speedCar", "speed", "vehicleSpeed") ?? null,
    doors,
    windows,
    sunroof,
    trunkOpen,
    engineOn,
    locked,
    climate,
    seatHeat,
    seatVent,
    steeringWheelHeat,
    defrostFront,
    defrostRear,
    airPurifier,
    charging,
    tyres,
    alerts: [],
    location,
    sentinelOn,
  };
  status.alerts = buildAlerts(status);
  return status;
}

/* ------------------------------ 控制指令映射 ------------------------------ */

interface WireRequest {
  path: string;
  params: Record<string, unknown>;
}

function formatTemperature(value: number | undefined, fixed = false): string {
  const n = typeof value === "number" && Number.isFinite(value) ? value : 24;
  if (fixed) return n.toFixed(1);
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

function clampSeatLevel(level: number | undefined): string {
  const n =
    typeof level === "number" && Number.isFinite(level) ? Math.trunc(level) : 0;
  return String(Math.min(3, Math.max(0, n)));
}

/** "HH:mm" → 一天内分钟数（无效返回 null） */
function parseHhMmToMinute(value: string | undefined): number | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/**
 * 预约充电计划 → NTSP chargeAppointControl 参数。
 * 注意：wire 层 timeConsuming 就是分钟数，不再 ×60；cycleData 为星期 1..7。
 */
function buildChargeScheduleParams(
  enabled: boolean,
  plan: ControlCommand["chargeSchedule"],
): Record<string, unknown> | null {
  if (!plan) return enabled ? null : { mainSwitch: 0 };
  const startMinute = parseHhMmToMinute(plan.startTime);
  if (startMinute === null) return enabled ? null : { mainSwitch: 0 };
  const duration = Math.round(plan.durationMin);
  if (enabled && (!Number.isFinite(duration) || duration <= 0)) return null;
  const weekdays = Array.from(
    new Set(
      plan.weekdays.filter(
        (day) => Number.isInteger(day) && day >= 1 && day <= 7,
      ),
    ),
  ).sort((a, b) => a - b);
  const targetSoc = Math.max(50, Math.min(100, Math.round(plan.targetSoc)));
  return {
    mainSwitch: enabled ? 1 : 0,
    chargeAppointPlans: [
      {
        switchStatus: enabled ? 1 : 0,
        startTime: startMinute,
        timeConsuming: Math.max(1, duration),
        // 缺省 cycleData 按原映射填空数组；这里默认每天
        cycleData: weekdays.length ? weekdays : [1, 2, 3, 4, 5, 6, 7],
        targetSoc,
      },
    ],
  };
}

function ntspAirType(raw: RawVehicle | undefined): string {
  const value = rawString(raw, "airType");
  return value !== "" ? value : "0";
}

function ntspSunroofType(raw: RawVehicle | undefined): string {
  const value = rawString(raw, "sunroofType");
  return value !== "" ? value : "0";
}

function dtspAirType(raw: RawVehicle | undefined): number {
  const value = Number(rawString(raw, "airType"));
  return Number.isFinite(value) && value > 0 ? Math.trunc(value) : 1;
}

function dtspSunroofType(raw: RawVehicle | undefined): string | null {
  const value = rawString(raw, "sunroofType");
  if (!/^\d+$/.test(value)) return null;
  return Number(value) > 0 ? value : null;
}

function buildNtspAction(
  command: ControlCommand,
  raw: RawVehicle | undefined,
): WireRequest | null {
  const seatDriver = command.seat !== "passenger";
  switch (command.action) {
    case "lock":
      return { path: "/asc/v1/vc/lockControl", params: { lockType: "0" } };
    case "unlock":
      return { path: "/asc/v1/vc/lockControl", params: { lockType: "1" } };
    case "trunkOpen":
      return {
        path: "/asc/v1/vc/tailgateControl",
        params: { controlType: "1" },
      };
    case "trunkClose":
      return {
        path: "/asc/v1/vc/tailgateControl",
        params: { controlType: "0" },
      };
    case "findCar":
      return { path: "/asc/v1/vc/findCar", params: { controlType: 3 } };
    case "windowsClose":
      return { path: "/asc/v1/vc/windowControl", params: { controlType: "0" } };
    case "windowsVent":
      return { path: "/asc/v1/vc/windowControl", params: { controlType: "2" } };
    case "windowsOpen":
      return { path: "/asc/v1/vc/windowControl", params: { controlType: "1" } };
    case "sunroofClose":
      return {
        path: "/asc/v1/vc/skylightControl",
        params: { skylightType: ntspSunroofType(raw), controlType: "0" },
      };
    case "sunroofOpen":
      return {
        path: "/asc/v1/vc/skylightControl",
        params: { skylightType: ntspSunroofType(raw), controlType: "1" },
      };
    case "sunroofTilt":
      return {
        path: "/asc/v1/vc/skylightControl",
        params: { skylightType: ntspSunroofType(raw), controlType: "2" },
      };
    case "engineOn":
      return {
        path: "/asc/v1/vc/engineControl",
        params: { controlType: "1", times: 15 },
      };
    case "engineOff":
      return {
        path: "/asc/v1/vc/engineControl",
        params: { controlType: "0", times: 15 },
      };
    case "climateOn":
      return {
        path: "/asc/v1/vc/airControl",
        params: {
          airType: ntspAirType(raw),
          airControlType: "1",
          temperature: "24",
          times: "15",
        },
      };
    case "climateOff":
      return {
        path: "/asc/v1/vc/airControl",
        params: { airType: ntspAirType(raw), airControlType: "0" },
      };
    case "setClimateTemp":
      return {
        path: "/asc/v1/vc/airControl",
        params: {
          airType: ntspAirType(raw),
          airControlType: "1",
          temperature: formatTemperature(command.temperature),
          times: "15",
        },
      };
    case "defrostFrontOn":
      return {
        path: "/asc/v1/vc/frontWindshieldControl",
        params: { frontWindshieldHeat: "1", times: 15 },
      };
    case "defrostFrontOff":
      return {
        path: "/asc/v1/vc/frontWindshieldControl",
        params: { frontWindshieldHeat: "0" },
      };
    case "defrostRearOn":
      return {
        path: "/asc/v1/vc/rear/window/defrosting",
        params: { controlType: 1 },
      };
    case "defrostRearOff":
      return {
        path: "/asc/v1/vc/rear/window/defrosting",
        params: { controlType: 0 },
      };
    case "seatHeat":
      return {
        path: "/asc/v1/vc/seatControl",
        params: {
          [seatDriver ? "mSeatHeating" : "pSeatHeating"]: clampSeatLevel(
            command.level,
          ),
        },
      };
    case "seatVent":
      return {
        path: "/asc/v1/vc/seatControl",
        params: {
          [seatDriver ? "mSeatAiry" : "pSeatAiry"]: clampSeatLevel(
            command.level,
          ),
        },
      };
    case "steeringHeatOn":
      return {
        path: "/asc/v1/vc/steeringWheelControl",
        params: { controlType: "1" },
      };
    case "steeringHeatOff":
      return {
        path: "/asc/v1/vc/steeringWheelControl",
        params: { controlType: "0" },
      };
    case "airPurifyOn":
      return {
        path: "/asc/v1/vc/airControl",
        params: { airType: ntspAirType(raw), airPurControlType: "1" },
      };
    case "airPurifyOff":
      return {
        path: "/asc/v1/vc/airControl",
        params: { airType: ntspAirType(raw), airPurControlType: "0" },
      };
    case "quickHeatOn":
      return {
        path: "/asc/v1/vc/heatingControl",
        params: { mainSwitch: 1, duration: 15 },
      };
    case "quickHeatOff":
      return {
        path: "/asc/v1/vc/heatingControl",
        params: { mainSwitch: 0, duration: 15 },
      };
    case "quickCoolOn":
      return {
        path: "/asc/v1/vc/coolingControl",
        params: { mainSwitch: 1, duration: 15 },
      };
    case "quickCoolOff":
      return {
        path: "/asc/v1/vc/coolingControl",
        params: { mainSwitch: 0, duration: 15 },
      };
    case "chargeStart":
      return {
        path: "/asc/v1/vc/chargeStartStopControl",
        params: { controlType: "1" },
      };
    case "chargeStop":
      return {
        path: "/asc/v1/vc/chargeStartStopControl",
        params: { controlType: "0" },
      };
    case "sentinelOn":
      return {
        path: "/asc/v1/vc/sentinel/mode",
        params: { controlType: 1 },
      };
    case "sentinelOff":
      return {
        path: "/asc/v1/vc/sentinel/mode",
        params: { controlType: 0 },
      };
    case "chargeScheduleOn": {
      const params = buildChargeScheduleParams(true, command.chargeSchedule);
      return params
        ? { path: "/asc/v1/vc/chargeAppointControl", params }
        : null;
    }
    case "chargeScheduleOff": {
      const params = buildChargeScheduleParams(false, command.chargeSchedule);
      return params
        ? { path: "/asc/v1/vc/chargeAppointControl", params }
        : null;
    }
    default:
      return null;
  }
}

function buildDtspAction(
  command: ControlCommand,
  raw: RawVehicle | undefined,
): WireRequest | null {
  const p = DTSP_CONTROL_PREFIX;
  const seatDriver = command.seat !== "passenger";
  switch (command.action) {
    case "lock":
      return { path: `${p}doorState`, params: { doorState: "0" } };
    case "unlock":
      return { path: `${p}doorState`, params: { doorState: "1" } };
    case "trunkOpen":
      return {
        path: `${p}liftgateOperateState`,
        params: { liftgateOperateState: "1" },
      };
    case "trunkClose":
      return {
        path: `${p}liftgateOperateState`,
        params: { liftgateOperateState: "0" },
      };
    case "findCar":
      return { path: `${p}findCar`, params: {} };
    case "windowsClose":
      return { path: `${p}windowState`, params: { windowState: "0" } };
    case "windowsVent":
      return { path: `${p}windowState`, params: { windowState: "1" } };
    case "windowsOpen":
      return { path: `${p}windowState`, params: { windowState: "3" } };
    case "sunroofClose":
    case "sunroofOpen":
    case "sunroofTilt": {
      const type = dtspSunroofType(raw);
      if (!type) return null;
      const operate =
        command.action === "sunroofClose"
          ? "0"
          : command.action === "sunroofOpen"
            ? "1"
            : "2";
      return {
        path: `${p}sunroofOperateState`,
        params: {
          sunroofType: type,
          sunroofOperateState: operate,
          sunroofState: "11",
        },
      };
    }
    case "engineOn":
      return {
        path: `${p}engineState`,
        params: { engineState: "1", engineTime: 15 },
      };
    case "engineOff":
      return {
        path: `${p}engineState`,
        params: { engineState: "0", engineTime: 15 },
      };
    case "climateOn":
      return {
        path: `${p}airState`,
        params: {
          airType: dtspAirType(raw),
          airState: 1,
          airTemperature: "24",
          airTime: "15",
        },
      };
    case "climateOff":
      // 部分 DTSP 车辆拒绝只带开关的关闭请求，需要补上温度与时长
      return {
        path: `${p}airState`,
        params: {
          airType: dtspAirType(raw),
          airState: 0,
          airTemperature: "24",
          airTime: "10",
        },
      };
    case "setClimateTemp":
      return {
        path: `${p}airState`,
        params: {
          airType: dtspAirType(raw),
          airState: 1,
          airTemperature: formatTemperature(command.temperature, true),
          airTime: "15",
        },
      };
    case "defrostFrontOn":
      return { path: `${p}airState`, params: { fWinHeatingState: "1" } };
    case "defrostFrontOff":
      return { path: `${p}airState`, params: { fWinHeatingState: "0" } };
    case "defrostRearOn":
      return { path: `${p}airState`, params: { rWinHeatingState: "1" } };
    case "defrostRearOff":
      return { path: `${p}airState`, params: { rWinHeatingState: "0" } };
    case "seatHeat":
      return {
        path: `${p}airState`,
        params: {
          [seatDriver ? "dSeatHeatingState" : "pSeatHeatingState"]:
            clampSeatLevel(command.level),
        },
      };
    case "seatVent":
      return {
        path: `${p}airState`,
        params: {
          [seatDriver ? "dSeatVentilateState" : "pSeatVentilateState"]:
            clampSeatLevel(command.level),
        },
      };
    case "airPurifyOn":
      return { path: `${p}airState`, params: { airPurification: "1" } };
    case "airPurifyOff":
      return { path: `${p}airState`, params: { airPurification: "0" } };
    // 哨兵模式（DTSP）：suffix=sentinelSwitch、字段 switchState 已实测确认
    // （缺字段 401、非法值 9 返回 1001）；switchState="1" 通过参数校验并进入车端调度
    // （实车休眠返回 616 车辆唤醒失败，未能验证最终执行与 "0" 关闭）
    case "sentinelOn":
      return { path: `${p}sentinelSwitch`, params: { switchState: "1" } };
    case "sentinelOff":
      return { path: `${p}sentinelSwitch`, params: { switchState: "0" } };
    default:
      return null;
  }
}

/* ------------------------------ 适配器实现 ------------------------------ */

export async function sendCheryCnLoginCode(
  phone: string,
): Promise<LoginResult> {
  const mobile = phone.replace(/\D/g, "");
  if (mobile.length !== 11) {
    return { ok: false, message: "请输入 11 位手机号" };
  }
  try {
    await uaaPost(SMS_PATH, { mobile, template: "login" });
    return { ok: true, message: "验证码已发送，请查收短信" };
  } catch (err: any) {
    return { ok: false, message: err?.message ?? "验证码发送失败，请稍后再试" };
  }
}

export class CheryCnAdapter implements VehicleAdapter {
  readonly type = "chery-cn" as const;
  readonly name = "奇瑞汽车直连（国内）";
  readonly description =
    "手机号 + 账号密码登录国内「奇瑞汽车」App 云端，直连控车（内置 NTSP / DTSP 签名）";
  readonly requiresAuth = true;

  private session: CheryCnSession | null = null;
  private phone = "";
  private vehicles: VehicleInfo[] = [];
  private rawByVin = new Map<string, RawVehicle>();
  private lastStateByVin = new Map<string, Record<string, any>>();
  private lastSeqMs = 0;
  private refreshTask: Promise<void> | null = null;

  /* ---------------------------- 本地会话存储 ---------------------------- */

  private async loadSession(): Promise<CheryCnSession | null> {
    const saved = await storage.get<CheryCnSession | null>(SESSION_KEY, null);
    if (!saved || typeof saved !== "object") return null;
    return {
      phone: String(saved.phone ?? ""),
      accessToken: String(saved.accessToken ?? ""),
      refreshToken: String(saved.refreshToken ?? ""),
      accessExpireAt: saved.accessExpireAt ?? null,
      sdkToken: String(saved.sdkToken ?? ""),
      sdkUserId: String(saved.sdkUserId ?? ""),
      dtspUserId: String(saved.dtspUserId ?? ""),
      sdkExpireAt: saved.sdkExpireAt ?? null,
      appSecret: saved.appSecret,
      savedAt: Number(saved.savedAt ?? 0),
    };
  }

  private async saveSession(session: CheryCnSession): Promise<void> {
    this.session = session;
    await storage.set(SESSION_KEY, session);
  }

  private async getDeviceId(): Promise<string> {
    const saved = await storage.get<string>(DEVICE_KEY, "");
    if (typeof saved === "string" && saved) return saved;
    const id = randomCheryNonce(16).toLowerCase();
    await storage.set(DEVICE_KEY, id);
    return id;
  }

  /* ---------------------------- 登录态与续期 ---------------------------- */

  private async refreshAccessToken(): Promise<void> {
    if (this.refreshTask) return this.refreshTask;
    this.refreshTask = this.doRefreshAccessToken().finally(() => {
      this.refreshTask = null;
    });
    return this.refreshTask;
  }

  private async doRefreshAccessToken(): Promise<void> {
    const s = this.session;
    if (!s?.refreshToken) {
      throw new CheryCnApiError(
        "登录已过期，请重新输入手机号和密码登录奇瑞汽车账号",
        { status: 401 },
      );
    }
    // arrizo8 真车验证：刷新请求不带 client_id；若被拒绝再按官方 SDK 带 client_id 重试
    const refreshOk = (r: HttpResult) =>
      r.ok &&
      !!r.data &&
      (r.data.status === undefined ||
        r.data.status === null ||
        String(r.data.status) === "200" ||
        String(r.data.status) === "0");
    let res = await postUaaJson(REFRESH_PATH, {
      grant_type: "refresh_token",
      refresh_token: s.refreshToken,
    });
    if (
      !refreshOk(res) &&
      res.status !== 401 &&
      res.status !== 403 &&
      res.status !== 429
    ) {
      const withClientId = await postUaaJson(REFRESH_PATH, {
        client_id: "bigapp",
        grant_type: "refresh_token",
        refresh_token: s.refreshToken,
      });
      if (refreshOk(withClientId)) res = withClientId;
    }
    if (res.status === 401 || res.status === 403) {
      throw new CheryCnApiError(
        "登录已过期，请重新输入手机号和密码登录奇瑞汽车账号",
        { status: 401 },
      );
    }
    if (res.status === 429) {
      throw new CheryCnApiError("请求过于频繁，请稍后再试", { status: 429 });
    }
    const message = friendlyUaaError(pickMessage(res.data));
    if (!res.ok || !res.data) {
      if (res.status >= 400 && res.status < 500) {
        throw new CheryCnApiError(
          "登录已过期，请重新输入手机号和密码登录奇瑞汽车账号",
          { status: 401 },
        );
      }
      throw new CheryCnApiError(message || "刷新登录态失败，请稍后重试", {
        status: res.status,
      });
    }
    const status = res.data.status;
    if (
      status !== undefined &&
      status !== null &&
      String(status) !== "200" &&
      String(status) !== "0"
    ) {
      // 刷新令牌被服务端拒绝（如 uaa.oauthAccessToken.find.fail / 访问令牌查询失败）即视为登录态失效
      throw new CheryCnApiError(
        "登录已过期，请重新输入手机号和密码登录奇瑞汽车账号",
        {
          status: 401,
        },
      );
    }
    const data = (res.data.data ?? {}) as Record<string, any>;
    const access = String(data.access_token ?? data.accessToken ?? "").trim();
    if (!access) {
      throw new CheryCnApiError(
        "登录已过期，请重新输入手机号和密码登录奇瑞汽车账号",
        { status: 401 },
      );
    }
    const refresh = String(
      data.refresh_token ?? data.refreshToken ?? s.refreshToken,
    );
    await this.saveSession({
      ...s,
      accessToken: access,
      refreshToken: refresh,
      accessExpireAt: data.expireAt ?? data.expiresAt ?? data.expire_at ?? null,
      sdkToken: "",
      sdkExpireAt: null,
      savedAt: Date.now(),
    });
  }

  /** 上次成功的 BFF 请求形态索引（0 官方加密 / 1 仅查询参数 / 2 查询+Bearer / 3 仅 Bearer） */
  private bffAuthPreferred = 0;

  private parseAppResponse<T>(res: HttpResult): T {
    const message = friendlyUaaError(pickMessage(res.data));
    const bizStatus = res.data?.status;
    if (res.status === 429) {
      throw new CheryCnApiError("请求过于频繁，请稍后再试", { status: 429 });
    }
    if (!res.ok) {
      throw new CheryCnApiError(
        message || `奇瑞车服务异常（HTTP ${res.status}）`,
        {
          status: res.status,
        },
      );
    }
    if (!res.data) throw new CheryCnApiError("奇瑞车服务返回格式错误");
    if (
      bizStatus !== undefined &&
      bizStatus !== null &&
      String(bizStatus) !== "200" &&
      String(bizStatus) !== "0"
    ) {
      throw new CheryCnApiError(
        message || `奇瑞车服务请求失败（${bizStatus}）`,
      );
    }
    return res.data.data as T;
  }

  private async appRequest<T = any>(
    method: "GET" | "POST",
    path: string,
    opts: {
      body?: Record<string, unknown>;
      query?: Record<string, string>;
      retry?: boolean;
    } = {},
  ): Promise<T> {
    // 依次尝试：官方 App 的加密请求（encryptFlag/encryptParam，对齐 chery-cloud-sdk）→
    // 明文仅 access_token 查询参数（chery-arrizo8-ha）→ 查询+Bearer → 仅 Bearer（chery-linker）。
    // 成功后记住可用形态，避免多余的 401。
    const allModes: Array<{
      id: "encrypted" | "query" | "both" | "header";
      useQueryToken?: boolean;
      useAuthHeader?: boolean;
    }> = [
      { id: "encrypted" },
      { id: "query", useQueryToken: true, useAuthHeader: false },
      { id: "both", useQueryToken: true, useAuthHeader: true },
      { id: "header", useQueryToken: false, useAuthHeader: true },
    ];
    const preferred = Math.min(
      Math.max(this.bffAuthPreferred, 0),
      allModes.length - 1,
    );
    const ordered = [
      ...allModes.slice(preferred),
      ...allModes.slice(0, preferred),
    ];
    let lastUnauthorized: HttpResult | null = null;
    let refreshError = "";
    const tried: string[] = [];
    for (let round = 0; round < 2; round++) {
      for (const mode of ordered) {
        if (!this.session?.accessToken) {
          throw new CheryCnApiError(
            "登录已过期，请重新输入手机号和密码登录奇瑞汽车账号",
            {
              status: 401,
            },
          );
        }
        const token = this.session.accessToken;
        const headers: Record<string, string> = { ...APP_HEADERS };
        let bodyText: string | undefined;
        let url: string;
        if (mode.id === "encrypted") {
          // 官方 App（3.7.4）会把明文查询串与服务端约定格式的请求体分别 AES-CBC 加密
          const pairs: Array<[string, string]> = [
            ["access_token", token],
            ["terminal", "3"],
            ...Object.entries(opts.query ?? {}),
          ];
          const queryText = pairs.map(([k, v]) => `${k}=${v}`).join("&");
          const encryptedParam = await encryptCheryAppText(queryText);
          url = `${bffBase()}${path}?${new URLSearchParams({ encryptParam: encryptedParam }).toString()}`;
          Object.assign(headers, encryptedAppHeaders());
          if (method === "POST") {
            bodyText = await encryptCheryAppText(
              JSON.stringify(opts.body ?? {}),
            );
          }
        } else {
          const query: Record<string, string> = {
            terminal: "3",
            ...(opts.query ?? {}),
          };
          if (mode.useQueryToken) query.access_token = token;
          if (mode.useAuthHeader) headers.Authorization = `Bearer ${token}`;
          if (method === "POST") {
            headers["Content-Type"] = "application/json;charset=UTF-8";
            bodyText = JSON.stringify(opts.body ?? {});
          }
          url = `${bffBase()}${path}?${new URLSearchParams(query).toString()}`;
        }
        const init: RequestInit = { method, headers };
        if (bodyText !== undefined) init.body = bodyText;
        const res = await requestJson(url, init, DEFAULT_TIMEOUT);
        const unauthorized =
          res.status === 401 ||
          res.status === 403 ||
          (res.data?.status !== undefined &&
            res.data?.status !== null &&
            String(res.data.status) === "401");
        tried.push(`${mode.id}:${res.status}`);
        // 加密形态被服务端以协议错误拒绝时（不识别 encryptParam / 密文体），继续尝试明文形态
        const protocolRejected =
          mode.id === "encrypted" && [400, 404, 405, 415].includes(res.status);
        if (!unauthorized && !protocolRejected) {
          this.bffAuthPreferred = allModes.indexOf(mode);
          return this.parseAppResponse<T>(res);
        }
        lastUnauthorized = res;
      }
      // 各形态均 401：若仍可刷新令牌，续期后再试一轮（续期失败不掩盖车辆服务的 401 详情）
      if (round === 0 && opts.retry !== false && this.session?.refreshToken) {
        try {
          await this.refreshAccessToken();
        } catch (err: any) {
          refreshError =
            typeof err?.message === "string" ? err.message.trim() : "";
          break;
        }
        continue;
      }
      break;
    }
    const bffDetail =
      pickMessage(lastUnauthorized?.data) ||
      `HTTP ${lastUnauthorized?.status ?? 401}`;
    const detail = refreshError
      ? `${bffDetail}；令牌续期失败：${refreshError}`
      : bffDetail;
    console.warn("[chery-cn] 车辆服务鉴权失败", {
      path,
      detail,
      tried,
      refreshError,
      officialHeaders: canSendOfficialHeaders(),
      webProxy: useWebProxy(),
    });
    throw new CheryCnApiError(`车辆服务未认可登录凭证（${detail}）`, {
      status: 401,
    });
  }

  private async ensureSdk(force = false): Promise<void> {
    if (!this.session) {
      throw new CheryCnApiError(
        "登录已过期，请重新输入手机号和密码登录奇瑞汽车账号",
        { status: 401 },
      );
    }
    const s = this.session;
    if (!force && s.sdkToken) {
      const expired = isExpiredAt(s.sdkExpireAt) || isJwtExpired(s.sdkToken);
      if (!expired) return;
    }
    if (!s.accessToken) {
      throw new CheryCnApiError(
        "登录已过期，请重新输入手机号和密码登录奇瑞汽车账号",
        { status: 401 },
      );
    }
    const data = await this.appRequest<Record<string, any>>(
      "POST",
      TSP_TOKEN_PATH,
      {
        body: this.phone ? { phone: this.phone } : {},
      },
    );
    const sdkToken = String(
      data?.sdk_token ?? data?.tspSdkToken ?? data?.tspToken ?? "",
    ).trim();
    if (!sdkToken) {
      throw new CheryCnApiError(
        "未获取到车辆凭证，请重新登录奇瑞汽车账号（账号可能未绑定车辆）",
      );
    }
    const sdkUserId = String(data?.userId ?? data?.dtspUserId ?? "").trim();
    const dtspUserId = String(data?.dtspUserId ?? data?.userId ?? "").trim();
    await this.saveSession({
      ...s,
      sdkToken,
      sdkUserId,
      dtspUserId,
      sdkExpireAt:
        data?.sdk_token_expire ?? data?.sdkExpireAt ?? data?.expireAt ?? null,
      appSecret:
        typeof data?.appSecret === "string" ? data.appSecret : s.appSecret,
      savedAt: Date.now(),
    });
  }

  private async ensureReady(): Promise<void> {
    if (!this.session) {
      const saved = await this.loadSession();
      if (saved) {
        this.session = saved;
        if (saved.phone) this.phone = saved.phone;
      }
    }
    if (!this.session?.accessToken && !this.session?.refreshToken) {
      throw new CheryCnApiError(
        "登录已过期，请重新输入手机号和密码登录奇瑞汽车账号",
        { status: 401 },
      );
    }
    const s = this.session!;
    if (isExpiredAt(s.accessExpireAt) || isJwtExpired(s.accessToken)) {
      if (!s.refreshToken) {
        throw new CheryCnApiError(
          "登录已过期，请重新输入手机号和密码登录奇瑞汽车账号",
          { status: 401 },
        );
      }
      await this.refreshAccessToken();
    }
    await this.ensureSdk(false);
  }

  /* ---------------------------- 登录 / 登出 / 车辆 ---------------------------- */

  async login(credentials: LoginCredentials): Promise<LoginResult> {
    const phone = (credentials.phone ?? "").replace(/\D/g, "");
    const password = credentials.password ?? "";
    this.phone = phone;
    let stage:
      | "sms-login"
      | "restore"
      | "password-login"
      | "vehicle-list"
      | "tsp-token" = "password-login";
    try {
      const smsCode = (credentials.smsCode ?? "").trim();
      let prepared = false;
      if (smsCode) {
        stage = "sms-login";
        if (phone.length !== 11)
          return { ok: false, message: "请输入 11 位手机号" };
        if (smsCode.length < 4)
          return { ok: false, message: "请输入完整的短信验证码" };
        const deviceId = await this.getDeviceId();
        const root = await uaaPost(LOGIN_PATH, {
          mobile: phone,
          verificationCode: smsCode,
          source: 20,
          deviceModel: "CheryControl",
          deviceType: "android",
          deviceId,
        });
        const data = (root.data ?? {}) as Record<string, any>;
        const access = String(
          data.accessToken ?? data.access_token ?? "",
        ).trim();
        if (!access)
          return { ok: false, message: "登录成功但未返回账号凭证，请重试" };
        await this.saveSession({
          phone,
          accessToken: access,
          refreshToken: String(data.refreshToken ?? data.refresh_token ?? ""),
          accessExpireAt: data.expireAt ?? null,
          sdkToken: "",
          sdkUserId: "",
          dtspUserId: "",
          sdkExpireAt: null,
          savedAt: Date.now(),
        });
      } else {
        // 优先用本机会话快照恢复（冷启动免登录）；快照失效（401 / 刷新失败）时自动回退账号密码登录
        let restored = false;
        const saved = await this.loadSession();
        if (saved && (saved.accessToken || saved.refreshToken)) {
          if (!(phone && saved.phone && phone !== saved.phone)) {
            this.session = saved;
            if (saved.phone) this.phone = saved.phone;
            try {
              stage = "restore";
              if (
                isExpiredAt(saved.accessExpireAt) ||
                isJwtExpired(saved.accessToken)
              ) {
                if (!saved.refreshToken) {
                  throw new CheryCnApiError(
                    "登录已过期，请重新输入手机号和密码登录奇瑞汽车账号",
                    {
                      status: 401,
                    },
                  );
                }
                await this.refreshAccessToken();
              }
              stage = "tsp-token";
              await this.ensureSdk(false);
              stage = "vehicle-list";
              await this.fetchVehicles();
              if (!this.vehicles.length) {
                throw new CheryCnApiError("账号下未找到已绑定车辆");
              }
              restored = true;
              prepared = true;
            } catch (err: any) {
              // 快照失效：清理本地旧会话（如刷新令牌已被服务端回收 / 互挤下线）
              if (err?.status === 401) {
                this.session = null;
                await storage.remove(SESSION_KEY);
              }
              if (!password) throw err;
            }
          }
        }
        if (!restored) {
          if (!password) {
            return {
              ok: false,
              message: phone
                ? "请填写奇瑞汽车账号登录密码（短信验证码可能触发滑块校验，建议使用密码登录）"
                : "请输入手机号和账号登录密码",
            };
          }
          const loginPhone = phone || this.phone;
          if (loginPhone.length !== 11)
            return { ok: false, message: "请输入 11 位手机号" };
          this.phone = loginPhone;
          stage = "password-login";
          await this.passwordLogin(loginPhone, password);
          stage = "tsp-token";
          await this.ensureSdk(false);
          stage = "vehicle-list";
          await this.fetchVehicles();
          if (!this.vehicles.length)
            return { ok: false, message: "账号下未找到已绑定车辆" };
          prepared = true;
        }
      }

      if (!prepared) {
        stage = "tsp-token";
        await this.ensureSdk(false);
        stage = "vehicle-list";
        await this.fetchVehicles();
        if (!this.vehicles.length)
          return { ok: false, message: "账号下未找到已绑定车辆" };
      }
      const vehicles = this.vehicles;
      const names = vehicles.map((v) => v.name).join("、");
      return {
        ok: true,
        message: `奇瑞汽车登录成功：${names}`,
        token: this.session?.accessToken,
      };
    } catch (err: any) {
      if (err?.status === 401) {
        // 登录态未被云端认可：清理本地无效会话，并按失败阶段给出可定位的提示
        this.session = null;
        await storage.remove(SESSION_KEY);
        const detail =
          typeof err?.message === "string" ? err.message.trim() : "";
        console.warn("[chery-cn] 登录失败诊断", { stage, detail });
        if (stage === "password-login") {
          const extra = detail && !/密码/.test(detail) ? `（${detail}）` : "";
          return {
            ok: false,
            message:
              `登录失败：手机号或登录密码未通过账号校验${extra}。` +
              "请确认输入的是「奇瑞汽车」App 账号登录密码（忘记密码可在官方「奇瑞汽车」App 内找回）。",
          };
        }
        if (stage === "tsp-token" || stage === "vehicle-list") {
          const stepName = stage === "tsp-token" ? "获取车辆凭证" : "车辆列表";
          return {
            ok: false,
            message:
              `登录失败：车辆服务未认可登录凭证（${stepName}阶段${detail ? `：${detail}` : "返回 401"}）。` +
              "请稍后重试；若持续失败，请将本提示反馈给开发者。",
          };
        }
        if (stage === "sms-login") {
          return {
            ok: false,
            message: `登录失败：短信验证码未通过校验${detail ? `（${detail}）` : ""}，请重新获取验证码或改用账号密码登录。`,
          };
        }
        return {
          ok: false,
          message: `登录失败：登录态已失效${detail ? `（${detail}）` : ""}，请重新输入手机号和密码登录。`,
        };
      }
      return {
        ok: false,
        message: err?.message ?? "奇瑞汽车登录失败，请稍后重试",
      };
    }
  }

  /** 账号密码登录（UAA AES 加密挑战，无需短信验证码 / 滑块校验） */
  private async passwordLogin(phone: string, password: string): Promise<void> {
    const secret = await uaaPost(SECRET_PATH, {
      algorithm: "aes",
      username: phone,
    });
    const challenge = (secret.data ?? {}) as Record<string, any>;
    const params = decodeJsonObject(challenge.data) ?? challenge;
    const random = String(params.random ?? "").trim();
    const iv = String(params.iv ?? "").trim();
    if (!random || !iv) {
      throw new CheryCnApiError("账号服务未返回登录加密参数，请稍后重试");
    }
    const encrypted = await encryptCheryCnPassword(password, random, iv);
    // 对齐官方 App 3.7.4（chery-cloud-sdk）的密码登录请求体；arrizo8 精简版三字段也可通过校验
    const deviceId = await this.getDeviceId();
    const root = await uaaPost(PASSWORD_LOGIN_PATH, {
      username: phone,
      password: encrypted,
      client_id: "bigapp",
      source: 20,
      deviceCode: "Google",
      deviceType: "android",
      deviceId,
    });
    const data = (root.data ?? {}) as Record<string, any>;
    const access = String(data.accessToken ?? data.access_token ?? "").trim();
    if (!access) throw new CheryCnApiError("登录成功但未返回账号凭证，请重试");
    await this.saveSession({
      phone,
      accessToken: access,
      refreshToken: String(data.refreshToken ?? data.refresh_token ?? ""),
      accessExpireAt: data.expireAt ?? null,
      sdkToken: "",
      sdkUserId: "",
      dtspUserId: "",
      sdkExpireAt: null,
      savedAt: Date.now(),
    });
  }

  async logout(): Promise<void> {
    this.session = null;
    this.phone = "";
    this.vehicles = [];
    this.rawByVin.clear();
    this.lastStateByVin.clear();
    this.refreshTask = null;
    await storage.remove(SESSION_KEY);
  }

  private async fetchVehicles(): Promise<VehicleInfo[]> {
    const data = await this.appRequest("GET", CAR_LIST_PATH, {
      query: { mergeAuthFlag: "1", ntspUrlFlag: "1" },
    });
    const raws: RawVehicle[] = [];
    collectRawVehicles(data, raws);
    const seen = new Set<string>();
    const unique = raws.filter((raw) => {
      const vin = String(raw.vin).trim();
      if (seen.has(vin)) return false;
      seen.add(vin);
      return true;
    });
    unique.sort(
      (a, b) =>
        (Number(b.isDefault) === 1 ? 1 : 0) -
        (Number(a.isDefault) === 1 ? 1 : 0),
    );

    this.rawByVin.clear();
    this.vehicles = unique.map((raw) => {
      const vin = String(raw.vin).trim();
      const name =
        pickFirstString(raw, [
          "standardName",
          "nickName",
          "vehicleName",
          "insideName",
          "outsideStandardName",
          "carName",
        ]) || "奇瑞汽车";
      const plate = pickFirstString(raw, [
        "licensenum",
        "plateNum",
        "plateNo",
        "licensePlate",
      ]);
      const color = pickFirstString(raw, [
        "colorName",
        "vehicleColor",
        "color",
      ]);
      const image = pickFirstString(raw, [
        "imageUrl",
        "picture",
        "carImgUrl",
        "imgUrl",
      ]);
      const info: VehicleInfo = {
        id: vin,
        vin,
        name,
        brand: "奇瑞",
        model: name,
        plate,
        color,
        image: image || undefined,
        powertrain: detectPowertrain(raw, name),
        deviceSn: pickFirstString(raw, ["tboxSn", "deviceSn", "sn"]),
      };
      this.rawByVin.set(vin, raw);
      return info;
    });
    return this.vehicles;
  }

  async listVehicles(): Promise<VehicleInfo[]> {
    if (this.vehicles.length) return this.vehicles;
    await this.ensureReady();
    return this.fetchVehicles();
  }

  private rawForVehicle(vehicle: VehicleInfo): RawVehicle | undefined {
    return this.rawByVin.get(vehicle.id) ?? this.rawByVin.get(vehicle.vin);
  }

  /* ---------------------------- NTSP / DTSP 请求 ---------------------------- */

  private describeNtspError(code: string, message: string): string {
    switch (code) {
      case "A00877":
        return "请求签名验证失败（A00877），请稍后重试或重新登录";
      case "A00082":
        return "已有指令正在下发，请稍后再试（A00082）";
      default:
        return (
          message ||
          (code ? `奇瑞云端请求失败（${code}）` : "奇瑞云端未返回结果码")
        );
    }
  }

  private describeDtspError(code: string, message: string): string {
    switch (code) {
      case "999":
        return "车辆凭证或用户标识失效（999），请重新登录奇瑞汽车账号";
      case "616":
        return "车辆唤醒失败（616），车辆可能处于深度休眠，请稍后重试";
      case "401":
        return message
          ? `请求参数不被车辆支持（401）：${message}`
          : "请求参数不被车辆支持（401），该车型可能不支持此功能";
      default:
        return message || `奇瑞云端请求失败（${code || "未知错误"}）`;
    }
  }

  private async ntspPost(
    path: string,
    body: Record<string, unknown>,
    acceptedCodes: string[],
  ): Promise<{ code: string; body: unknown }> {
    await this.ensureSdk(false);
    if (!this.session?.sdkToken) {
      throw new CheryCnApiError("未获取到车辆凭证，请重新登录奇瑞汽车账号");
    }
    const timestamp = String(Date.now());
    const nonce = randomCheryNonce(32);
    const sign = await ntspSign(
      body,
      CHERY_CN_NTSP_APP_SECRET,
      nonce,
      timestamp,
      CHERY_CN_NTSP_BRAND,
    );
    const headers: Record<string, string> = {
      ...APP_HEADERS,
      Authorization: this.session.sdkToken,
      timestamp,
      nonce,
      "x-App-Id": CHERY_CN_NTSP_BRAND,
      "x-App-Sys": "Android",
      "x-App-Sys-Version": "33",
      "x-Mobile-Model": "Pixel 5",
      "Content-Type": "application/json;charset=UTF-8",
      sign,
    };
    if (this.session.sdkUserId) headers.userId = this.session.sdkUserId;
    const res = await requestJson(
      `${ntspBase()}${path}?terminal=3`,
      { method: "POST", headers, body: JSON.stringify(body) },
      CONTROL_TIMEOUT,
    );
    if (res.status === 401 || res.status === 403) {
      throw new CheryCnApiError(
        "车辆凭证已失效，请重新输入手机号和密码登录奇瑞汽车账号",
        {
          status: res.status,
        },
      );
    }
    if (res.status === 429) {
      throw new CheryCnApiError("请求过于频繁，请稍后再试", { status: 429 });
    }
    if (!res.ok) {
      throw new CheryCnApiError(`奇瑞云端服务异常（HTTP ${res.status}）`, {
        status: res.status,
      });
    }
    if (!res.data) throw new CheryCnApiError("奇瑞云端返回格式错误");
    const code = String(res.data.code ?? "");
    const message = String(
      res.data.message ?? res.data.msg ?? res.data.description ?? "",
    ).trim();
    if (!acceptedCodes.includes(code)) {
      throw new CheryCnApiError(this.describeNtspError(code, message), {
        code,
      });
    }
    return { code, body: res.data.body };
  }

  /**
   * DTSP 原始请求：返回已解码的任意 JSON 结构（data 可能是对象、数组或字符串）。
   * 行程接口（oneDay）历史上返回过字符串化的数组，不能用 decodeJsonObject 丢弃。
   */
  private async dtspPostRaw(
    path: string,
    innerBody: Record<string, unknown>,
    timeoutMs: number = CONTROL_TIMEOUT,
  ): Promise<{ code: string; body: unknown }> {
    await this.ensureSdk(false);
    const userId = this.session?.dtspUserId || "";
    if (!userId || !this.session?.sdkToken) {
      throw new CheryCnApiError(
        "未获取到 DTSP 用户标识，请重新登录奇瑞汽车账号",
      );
    }
    const envelope = await buildDtspEnvelope(innerBody);
    const res = await requestJson(
      `${dtspBase()}${path}`,
      {
        method: "POST",
        headers: {
          ...APP_HEADERS,
          userId,
          access_token: this.session.sdkToken,
          timestamp: String(Date.now()),
          nonce: randomCheryNonce(32),
          "Content-Type": "application/json; charset=UTF-8",
        },
        body: JSON.stringify(envelope),
      },
      timeoutMs,
    );
    if (res.status === 401 || res.status === 403) {
      throw new CheryCnApiError(
        "车辆凭证已失效，请重新输入手机号和密码登录奇瑞汽车账号",
        {
          status: res.status,
        },
      );
    }
    if (res.status === 429) {
      throw new CheryCnApiError("请求过于频繁，请稍后再试", { status: 429 });
    }
    if (!res.ok) {
      throw new CheryCnApiError(`奇瑞云端服务异常（HTTP ${res.status}）`, {
        status: res.status,
      });
    }
    if (!res.data) throw new CheryCnApiError("奇瑞云端返回格式错误");
    const code = String(res.data.resultCode ?? "");
    const message = String(
      res.data.resultMessage ?? res.data.message ?? res.data.msg ?? "",
    ).trim();
    if (code !== "200" && code !== "0") {
      throw new CheryCnApiError(this.describeDtspError(code, message), {
        code,
      });
    }
    return { code, body: decodeTripBody(res.data.data) };
  }

  private async dtspPost(
    path: string,
    innerBody: Record<string, unknown>,
    timeoutMs?: number,
  ): Promise<{ code: string; data: Record<string, any> | null }> {
    const res = await this.dtspPostRaw(path, innerBody, timeoutMs);
    return { code: res.code, data: decodeJsonObject(res.body) };
  }

  private nextSeq(vin: string): string {
    const nowMs = Math.max(Date.now(), this.lastSeqMs + 1);
    this.lastSeqMs = nowMs;
    return `${vin}-${nowMs}`;
  }

  /* ---------------------------- 车况 / 能力 / 定位 ---------------------------- */

  async getStatus(vehicle: VehicleInfo): Promise<VehicleStatus> {
    await this.ensureReady();
    let raw = this.rawForVehicle(vehicle);
    if (!raw) {
      await this.fetchVehicles();
      raw = this.rawForVehicle(vehicle);
    }
    const platform = normalizePlatform(raw);
    if (platform === "2") {
      throw new Error("该车辆使用 STSP 平台，当前版本暂不支持，敬请期待");
    }

    let statusRaw: Record<string, any> | null = null;
    if (platform === "1") {
      const res = await this.dtspPost(
        "/cheryAppData/vehicleRealtimeData/getVehicleConditionData",
        {
          vin: vehicle.vin,
        },
      );
      statusRaw = decodeJsonObject(res.data);
    } else {
      const res = await this.ntspPost("/asd/v1/rt/data", { vin: vehicle.vin }, [
        "000000",
      ]);
      statusRaw = decodeJsonObject(res.body);
    }
    if (!statusRaw) throw new Error("云端未返回车况数据");
    this.lastStateByVin.set(vehicle.id, statusRaw);
    return buildStatus(statusRaw, vehicle);
  }

  async getCapabilities(vehicle: VehicleInfo): Promise<VehicleCapabilities> {
    let raw = this.rawForVehicle(vehicle);
    if (!raw) {
      try {
        await this.ensureReady();
        await this.fetchVehicles();
        raw = this.rawForVehicle(vehicle);
      } catch {
        /* 使用默认能力 */
      }
    }
    const platform = normalizePlatform(raw);
    const isNtsp = platform === "0";
    const isDtsp = platform === "1";
    const isEv = vehicle.powertrain === "BEV";
    const isIce = vehicle.powertrain === "ICE";
    const remote = isNtsp || isDtsp;
    return {
      sunroof: isNtsp ? true : isDtsp ? dtspSunroofType(raw) !== null : false,
      seatHeat: remote,
      seatVent: remote,
      steeringWheelHeat: isNtsp,
      airPurifier: remote,
      quickClimate: isNtsp,
      engine: !isEv && remote,
      charging: !isIce && isNtsp,
      fuel: !isEv,
      // 哨兵：NTSP 已映射；DTSP 已实测确认 sentinelSwitch/switchState 到车端调度阶段
      // （车端执行回执尚未验证，因测试车休眠返回 616）
      // 预约充电：仅 NTSP 已映射协议（参数枚举尚未实车验证）
      sentinel: isNtsp || isDtsp,
      chargeSchedule: !isIce && isNtsp,
    };
  }

  async getLocation(vehicle: VehicleInfo): Promise<LocationInfo | null> {
    try {
      await this.ensureReady();
      let raw = this.rawForVehicle(vehicle);
      if (!raw) {
        await this.fetchVehicles();
        raw = this.rawForVehicle(vehicle);
      }
      const platform = normalizePlatform(raw);
      if (platform === "2") return null;

      if (platform === "0") {
        try {
          const res = await this.ntspPost(
            "/asd/v1/vehicle/location",
            { vin: vehicle.vin },
            ["000000"],
          );
          const body = decodeJsonObject(res.body);
          if (body) {
            const updatedAt = Date.now();
            const loc = extractLocation(flattenScalars(body), updatedAt);
            if (loc) {
              this.lastStateByVin.set(vehicle.id, body);
              return loc;
            }
          }
        } catch {
          /* 定位接口失败时回退到车况缓存 */
        }
      }

      const cached = this.lastStateByVin.get(vehicle.id);
      if (cached) {
        const loc = extractLocation(flattenScalars(cached), Date.now());
        if (loc) return loc;
      }
      const status = await this.getStatus(vehicle);
      return status.location ?? null;
    } catch {
      return null;
    }
  }

  /* ---------------------------- 行程记录 / 行驶统计 ---------------------------- */

  async getTrips(
    vehicle: VehicleInfo,
    startDate: string,
    endDate: string,
  ): Promise<TripRecord[]> {
    await this.ensureReady();
    let raw = this.rawForVehicle(vehicle);
    if (!raw) {
      await this.fetchVehicles();
      raw = this.rawForVehicle(vehicle);
    }
    const platform = normalizePlatform(raw);
    if (platform === "2") {
      throw new CheryCnApiError(
        "该车辆使用 STSP 平台，当前版本暂不支持查询行驶记录，敬请期待",
      );
    }

    const collected: TripRecord[] = [];
    let firstError: unknown = null;
    let successCount = 0;
    // 多个接口 / 多天查询：任一成功即展示已取得的数据，全部失败才抛错
    const attempt = async <T>(task: () => Promise<T>): Promise<T | null> => {
      try {
        const result = await task();
        successCount += 1;
        return result;
      } catch (err) {
        if (!firstError) firstError = err;
        return null;
      }
    };

    if (platform === "1") {
      // DTSP：逐日查询单日行程（协议见 chery-cloud-sdk docs/trip-records.md）
      const days = listDateKeys(startDate, endDate);
      for (const date of days) {
        const res = await attempt(() =>
          this.dtspPostRaw("/cheryAppData/vehicleTripRecord/oneDay", {
            vin: vehicle.vin,
            searchDate: date,
          }),
        );
        if (!res) continue;
        collected.push(...parseCheryTripPayload(res.body, { date }));
      }
      // 最近一段行程详情：当单日接口未返回明细时补充
      const last = await attempt(() =>
        this.dtspPostRaw("/cheryAppData/vehicleTripRecord/lastTimeDetailed", {
          vin: vehicle.vin,
        }),
      );
      if (last) collected.push(...parseCheryTripPayload(last.body));
    } else {
      // NTSP：周列表（可能仅为日汇总）+ 最近行程详情
      const weekly = await attempt(() =>
        this.ntspPost("/asd/v1/vehicle/drive/record", { vin: vehicle.vin }, [
          "000000",
        ]),
      );
      if (weekly) {
        collected.push(...parseCheryTripPayload(decodeTripBody(weekly.body)));
      }
      const last = await attempt(() =>
        this.ntspPost(
          "/asd/v1/vehicle/drive/record/last/detail",
          { vin: vehicle.vin },
          ["000000"],
        ),
      );
      if (last) {
        collected.push(...parseCheryTripPayload(decodeTripBody(last.body)));
      }
    }

    if (successCount === 0 && firstError) throw firstError;
    return finalizeTripRecords(collected, startDate, endDate);
  }

  async getTripStats(vehicle: VehicleInfo): Promise<TripStats> {
    await this.ensureReady();
    let status: VehicleStatus | null = null;
    let statusError: unknown = null;
    try {
      status = await this.getStatus(vehicle);
    } catch (err) {
      statusError = err;
    }
    let raw = this.rawForVehicle(vehicle);
    if (!raw) {
      try {
        await this.fetchVehicles();
        raw = this.rawForVehicle(vehicle);
      } catch {
        /* 允许仅依赖车况数据 */
      }
    }

    // 车况原始字段优先，车辆列表原始字段作为补充
    const fields = new Map<string, Scalar>();
    const stateRaw = this.lastStateByVin.get(vehicle.id) ?? null;
    if (stateRaw) flattenScalars(stateRaw, fields);
    if (raw) flattenScalars(raw, fields);

    // 精确键名匹配：纯电 / 混动累计里程与保养里程没有公开标准字段，
    // 只接受语义明确的键名，避免把「纯电续航 electricitymileage」误当累计里程
    const exact = (...names: string[]): number | null => {
      for (const name of names) {
        const value = fields.get(normalizeKey(name));
        if (value === undefined) continue;
        const n = scalarNumber(value);
        if (n !== undefined && Number.isFinite(n) && n >= 0) return n;
      }
      return null;
    };

    const powertrain = vehicle.powertrain;
    let totalKm: number | null =
      status?.odometerKm ??
      exact(
        "totalMileage",
        "odometer",
        "totalOdometer",
        "travelMileage",
        "mileage",
      );
    let evKm = exact(
      "evMileage",
      "evTotalMileage",
      "totalEvMileage",
      "evOdometer",
      "evTravelMileage",
      "electricMileage",
      "electricTotalMileage",
      "electricityTotalMileage",
      "totalElectricMileage",
      "pureElectricMileage",
      "pureElectricTotalMileage",
      "batteryMileage",
      "evDistanceTotal",
    );
    let hybridKm = exact(
      "hevMileage",
      "hevTotalMileage",
      "totalHevMileage",
      "hevOdometer",
      "hevTravelMileage",
      "hybridMileage",
      "hybridTotalMileage",
      "totalHybridMileage",
      "fuelMileage",
      "fuelTotalMileage",
      "totalFuelMileage",
      "oilMileage",
      "totalOilMileage",
      "engineMileage",
      "mixMileage",
      "fuelTravelMileage",
    );
    const maintenanceKm = exact(
      "lastMaintenanceMileage",
      "lastMaintainMileage",
      "lastMaintenanceOdometer",
      "lastMaintainOdometer",
      "lastMaintenanceKm",
      "lastMaintainKm",
      "maintenanceMileage",
      "maintainMileage",
      "maintenanceKm",
      "maintainKm",
      "maintenanceOdometer",
      "maintainOdometer",
      "serviceMileage",
      "lastServiceMileage",
      "lastServiceOdometer",
      "upkeepMileage",
    );
    let maintenanceDate: number | null = null;
    for (const name of [
      "lastMaintenanceDate",
      "lastMaintenanceTime",
      "lastMaintainDate",
      "lastMaintainTime",
      "maintenanceDate",
      "maintainDate",
      "maintenanceTime",
      "maintainTime",
      "lastServiceDate",
      "lastServiceTime",
    ]) {
      const ms = parseTimeMs(fields.get(normalizeKey(name)));
      if (ms !== undefined) {
        maintenanceDate = ms;
        break;
      }
    }

    // 按动力类型与总数推导（仅当其余数据足以支撑时）
    if (totalKm === null && evKm !== null && hybridKm !== null) {
      totalKm = evKm + hybridKm;
    }
    if (powertrain === "BEV") {
      if (evKm === null && totalKm !== null) evKm = totalKm;
      if (hybridKm === null) hybridKm = 0;
    } else if (powertrain === "ICE") {
      if (evKm === null) evKm = 0;
      if (hybridKm === null && totalKm !== null) hybridKm = totalKm;
    } else if (totalKm !== null && totalKm > 0) {
      if (evKm === null && hybridKm !== null && hybridKm <= totalKm + 1) {
        evKm = Math.max(0, totalKm - hybridKm);
      }
      if (hybridKm === null && evKm !== null && evKm <= totalKm + 1) {
        hybridKm = Math.max(0, totalKm - evKm);
      }
    }

    if (
      statusError &&
      totalKm === null &&
      evKm === null &&
      hybridKm === null &&
      maintenanceKm === null
    ) {
      throw statusError;
    }

    return {
      totalKm,
      evKm,
      hybridKm,
      maintenanceKm,
      maintenanceDate,
      updatedAt: Date.now(),
    };
  }

  /* ---------------------------- 远程控制 ---------------------------- */

  async sendCommand(
    vehicle: VehicleInfo,
    command: ControlCommand,
  ): Promise<CommandResult> {
    try {
      await this.ensureReady();
    } catch (err: any) {
      return {
        ok: false,
        message: err?.message ?? "登录态校验失败，请重新登录",
      };
    }

    let raw = this.rawForVehicle(vehicle);
    if (!raw) {
      try {
        await this.fetchVehicles();
        raw = this.rawForVehicle(vehicle);
      } catch {
        /* 允许继续，按默认 NTSP 处理 */
      }
    }
    const platform = normalizePlatform(raw);
    if (platform === "2") {
      return {
        ok: false,
        message: "该车辆使用 STSP 平台，当前版本暂不支持远程控制",
      };
    }

    try {
      if (platform === "1") {
        if (command.action.startsWith("sunroof") && !dtspSunroofType(raw)) {
          return { ok: false, message: "车辆未配置可远程控制的天窗" };
        }
        const wire = buildDtspAction(command, raw);
        if (!wire) {
          return { ok: false, message: "该指令在当前车辆平台（DTSP）暂不支持" };
        }
        const userId = this.session?.dtspUserId || "";
        if (!userId) {
          return {
            ok: false,
            message: "未获取到 DTSP 用户标识，请重新登录奇瑞汽车账号",
          };
        }
        const res = await this.dtspPost(
          wire.path,
          {
            userId,
            vin: vehicle.vin,
            ...wire.params,
          },
          DTSP_COMMAND_TIMEOUT,
        );
        const seq =
          typeof res.data?.seq === "string" ? res.data.seq.trim() : "";
        if (!seq) {
          return {
            ok: false,
            code: res.code,
            message: "云端未返回指令序列号，指令结果未知，请稍后刷新车况确认",
          };
        }
        return {
          ok: true,
          code: res.code || "200",
          deviceAck: false,
          message: "指令已受理，车辆将在 10~30 秒内执行",
        };
      }

      const wire = buildNtspAction(command, raw);
      if (!wire) {
        return { ok: false, message: "该指令在当前车辆平台暂不支持" };
      }
      const seq = this.nextSeq(vehicle.vin);
      try {
        await this.ntspPost(
          wire.path,
          { clientType: 1, seq, vin: vehicle.vin, ...wire.params },
          ["A00079"],
        );
      } catch (err: any) {
        if (err instanceof CheryCnApiError) {
          if (err.code === "A00082") {
            return {
              ok: false,
              code: err.code,
              message: "已有指令正在下发，请稍后再试",
            };
          }
          if (err.code === "A00877") {
            return {
              ok: false,
              code: err.code,
              message: "请求签名验证失败（A00877），请稍后重试或重新登录",
            };
          }
          if (err.status === 401 || err.status === 403) {
            return {
              ok: false,
              code: String(err.status),
              message:
                "登录态已失效，请重新登录（为防止误操作，指令未自动重发）",
            };
          }
          return { ok: false, code: err.code, message: err.message };
        }
        throw err;
      }
      return {
        ok: true,
        code: "A00079",
        deviceAck: false,
        message: "指令已下发（A00079），车辆将在 10~30 秒内执行",
      };
    } catch (err: any) {
      return { ok: false, message: err?.message ?? "指令发送失败，请稍后重试" };
    }
  }
}

export const cheryCnAdapter = new CheryCnAdapter();
