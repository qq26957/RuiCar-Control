/**
 * CarLinko 直连适配器（云端 API 逆向 · 真车控制）
 *
 * 直接连接奇瑞集团海外车联网 CarLinko 云（Jaecoo / Omoda / Exeed / Chery）：
 *   REST: https://cqr-api-{region}.hzhjcl.com
 *
 * 协议全部来自 GitHub 开源项目 GodrezJr2/openlinko 的逆向成果（Blutter 反汇编 Flutter
 * libapp.so + 真车抓包验证）：
 *   - 登录：POST /user/login（账号密码 + HMAC-SHA256 签名），返回 token
 *   - 签名：signature = Base64(HMAC-SHA256("mYj3fzMpn77bir66", 按键名排序的紧凑 JSON))
 *           见 services/carlinko-crypto.ts
 *   - 车辆：GET /user/vehicle → vehicleId / deviceId(deviceSn) / vin / 配置与车图
 *   - 账号：GET /user/info → data.id（uid，加密控制帧需要）
 *   - 遥测：GET /user/vehicle/state/{vehicleId} → 73~79 字节 hex blob（与 WS action:6 相同）
 *   - 在线：GET /user/vehicle/isOnline/{vehicleId}
 *   - 定位：POST /maps/deviceLocate {sn, showAddress:0}
 *   - 控制：POST /user/vehicle/remoteControl {vehicleId, deviceSn, data, timeOut:20}
 *           74xxxx 指令必须 AES-128-ECB 加密（帧内含 VIN + uid），回执在响应 data：
 *           <deviceSn>__74<CMD><STATE><RESULT>，RESULT=00 表示车辆已执行。
 *
 * token 过期（9997 等）时用保存的账号密码自动重新登录一次；自动登录带失败退避，
 * 避免对账号造成高频重试。
 */
import type {
  CommandResult,
  ControlCommand,
  LoginCredentials,
  LoginResult,
  VehicleAdapter,
} from "@/types/adapter";
import type {
  LocationInfo,
  Powertrain,
  VehicleAlert,
  VehicleCapabilities,
  VehicleInfo,
  VehicleStatus,
} from "@/types/vehicle";
import { explainAckByte, resolveOpcode } from "@/services/control-codes";
import { decodeCarLinkoBlob } from "@/services/telemetry-decoder";
import {
  buildControlPayload,
  getDeviceProfile,
  signCarLinko,
} from "@/services/carlinko-crypto";

export const CARLINKO_REGIONS = [
  { code: "sea", label: "东南亚 sea" },
  { code: "emea", label: "欧洲/中东/非洲 emea" },
  { code: "me", label: "中东 me" },
  { code: "saf", label: "南非 saf" },
  { code: "vn", label: "越南 vn" },
] as const;

const DEFAULT_TIMEOUT = 15000;
const CONTROL_TIMEOUT = 30000;
const RELOGIN_44_AGE = 60 * 60 * 1000;

/** 登录态失效类返回码（与 openlinko 保持一致） */
const STALE_TOKEN_CODES = new Set([
  "9997",
  "40001",
  "40003",
  "401",
  "1001",
  "1002",
]);

interface ApiEnvelope<T = any> {
  code: string;
  msg?: string;
  data?: T;
}

interface RawVehicle {
  [key: string]: any;
}

function parseJsonObject(value: unknown): Record<string, any> {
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
  return {};
}

function parseTpmsScale(cfg: Record<string, any>): number {
  const formula = String(cfg.appKpaFormula ?? cfg.webTirePressureFormula ?? "");
  const m = formula.match(/\*\s*([0-9]+(?:\.[0-9]+)?)/);
  const n = m ? Number(m[1]) : NaN;
  return Number.isFinite(n) && n > 0 ? n : 1.373;
}

function detectPowertrain(cfg: Record<string, any>, model: string): Powertrain {
  const fuel = cfg.fuelConsumption;
  const power = cfg.powerConsumption;
  if (fuel === true && power !== false) return "PHEV";
  if (power === true && fuel === false) return "BEV";
  if (cfg.Engine === false) return "BEV";
  if (/phev|dht|csh|dm-i|plug/i.test(model)) return "PHEV";
  if (/\bev\b|\bbev\b/i.test(model)) return "BEV";
  return "PHEV";
}

function seatMaxLevel(flag: unknown, list: unknown): number {
  if (!flag || !Array.isArray(list)) return 0;
  let max = 0;
  list.forEach((ok, idx) => {
    if (ok) max = Math.max(max, idx + 1);
  });
  return max;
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
  const winOpen = Object.values(status.windows).some((p) => p !== "closed");
  if (winOpen)
    alerts.push({
      id: "window-open",
      level: "info",
      title: "车窗未完全关闭",
      time: now,
    });
  const lowTyre = Object.values(status.tyres).some(
    (t) => t.status === "low" || t.status === "incompatible",
  );
  if (lowTyre)
    alerts.push({
      id: "tyre-warn",
      level: "warn",
      title: "轮胎气压异常",
      time: now,
    });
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

export class CarLinkoAdapter implements VehicleAdapter {
  readonly type = "carlinko" as const;
  readonly name = "CarLinko 直连";
  readonly description =
    "输入 CarLinko 账号密码，直连云端控制真实车辆（内置逆向签名与指令加密）";
  readonly requiresAuth = true;

  private region = "sea";
  private token = "";
  private tokenAt = 0;
  private email = "";
  private password = "";
  private vehicleId = "";
  private deviceSn = "";
  private vin = "";
  private userId = "";
  private vehicles: VehicleInfo[] = [];
  private rawById = new Map<string, RawVehicle>();

  /** 自动重新登录失败后的退避时间 */
  private loginFails = 0;
  private loginNextAt = 0;
  private lastLoginError = "";

  private get apiBase() {
    return `https://cqr-api-${this.region}.hzhjcl.com`;
  }

  private canRelogin() {
    return Boolean(this.email && this.password);
  }

  /* ------------------------------ HTTP 基础 ------------------------------ */

  private async call(
    path: string,
    opts: {
      method?: "GET" | "POST";
      body?: Record<string, unknown>;
      token?: string;
      /** 是否将 body 一并纳入签名（deviceLocate 只签 timestamp） */
      signBody?: boolean;
      /** 签名时是否把值全部转字符串（登录为 true，remoteControl/deviceLocate 为 false） */
      stringifyValues?: boolean;
      timeoutMs?: number;
    } = {},
  ): Promise<ApiEnvelope> {
    const method = opts.method ?? "GET";
    const timestamp = String(Date.now());
    const signParams: Record<string, unknown> =
      opts.body && opts.signBody !== false
        ? { ...opts.body, timestamp }
        : { timestamp };
    const signature = await signCarLinko(
      signParams,
      opts.stringifyValues ?? true,
    );

    const headers: Record<string, string> = {
      timestamp,
      signature,
      "user-agent": "Dart/3.10 (dart:io)",
      language: "en",
    };
    if (opts.body) headers["content-type"] = "application/json";
    if (opts.token) headers.token = opts.token;

    const controller = new AbortController();
    const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT;
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${this.apiBase}${path}`, {
        method,
        headers,
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        signal: controller.signal,
      });
      const text = await res.text();
      let json: any;
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error(
          `云端返回了非 JSON 数据（HTTP ${res.status}），请检查区域是否与账号匹配`,
        );
      }
      if (!json || typeof json !== "object") {
        throw new Error("云端返回数据格式异常");
      }
      return {
        code: String(json.code ?? ""),
        msg: typeof json.msg === "string" ? json.msg : undefined,
        data: json.data,
      };
    } catch (err: any) {
      if (err?.name === "AbortError") {
        throw new Error("请求 CarLinko 云端超时，请检查手机网络后重试");
      }
      if (
        err instanceof Error &&
        err.message &&
        !/failed to fetch|networkerror|load failed|fetch/i.test(err.message)
      ) {
        throw err;
      }
      throw new Error("无法连接 CarLinko 云端，请检查网络连接是否正常");
    } finally {
      clearTimeout(timer);
    }
  }

  /** 携带 token 请求；若返回登录失效码则用账号密码自动重新登录并重试一次 */
  private async authedCall(
    path: string,
    opts: {
      method?: "GET" | "POST";
      body?: Record<string, unknown>;
      signBody?: boolean;
      stringifyValues?: boolean;
      timeoutMs?: number;
    } = {},
  ): Promise<ApiEnvelope> {
    if (!this.token) throw new Error("尚未登录 CarLinko");
    let env = await this.call(path, { ...opts, token: this.token });
    if (STALE_TOKEN_CODES.has(env.code) && this.canRelogin()) {
      await this.relogin();
      env = await this.call(path, { ...opts, token: this.token });
    }
    return env;
  }

  private describeError(env: ApiEnvelope, action: string): string {
    switch (env.code) {
      case "9997":
      case "40001":
      case "40003":
      case "401":
      case "1001":
      case "1002":
        return `${action}失败：登录态已失效，请重新登录`;
      case "50043":
        return "车辆网络不佳或处于深度休眠，请稍后重试";
      case "50008":
        return "车辆不在线（可能处于深度休眠）";
      default:
        return `${action}失败（${env.code}${env.msg ? `：${env.msg}` : ""}）`;
    }
  }

  /* ------------------------------ 登录相关 ------------------------------ */

  private async doLogin(): Promise<void> {
    if (!this.canRelogin()) throw new Error("缺少 CarLinko 账号或密码");
    if (Date.now() < this.loginNextAt) {
      const seconds = Math.ceil((this.loginNextAt - Date.now()) / 1000);
      throw new Error(
        `登录失败次数过多，请 ${seconds} 秒后再试${this.lastLoginError ? `（${this.lastLoginError}）` : ""}`,
      );
    }
    try {
      const profile = await getDeviceProfile();
      const now = String(Date.now());
      const timeZone =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Jakarta";
      const body = {
        account: this.email,
        password: this.password,
        method: "PASSWORD",
        appType: "APP",
        osType: "ANDROID",
        appName: "CarLinko",
        appVersion: "1.12.0",
        osVersion: profile.osVersion,
        language: "en",
        timeZone,
        phoneBrand: profile.phoneBrand,
        phoneModel: profile.phoneModel,
        md5: "",
        verifyCode: "",
        dateTime: now,
      };
      const env = await this.call("/user/login", {
        method: "POST",
        body,
        signBody: true,
        stringifyValues: true,
      });
      if (env.code !== "0000") {
        const detail =
          env.code === "10012"
            ? "账号不存在"
            : env.msg || "请检查账号密码与区域";
        throw new Error(`CarLinko 登录失败（${env.code}）：${detail}`);
      }
      const data: any = env.data;
      const token =
        typeof data === "string"
          ? data
          : data && typeof data === "object"
            ? (data.token ?? data.accessToken ?? data.access_token)
            : "";
      if (!token || typeof token !== "string") {
        throw new Error("登录成功但云端未返回 token，请稍后重试");
      }
      this.token = token;
      this.tokenAt = Date.now();
      this.loginFails = 0;
      this.loginNextAt = 0;
      this.lastLoginError = "";
    } catch (err: any) {
      this.loginFails += 1;
      const waitSec = Math.min(60 * 2 ** (this.loginFails - 1), 30 * 60);
      this.loginNextAt = Date.now() + waitSec * 1000;
      this.lastLoginError = err?.message ?? "登录失败";
      throw err;
    }
  }

  private async relogin(): Promise<void> {
    if (!this.canRelogin()) {
      throw new Error("登录态已失效，请重新登录");
    }
    // 自动续期：不清除退避状态，避免账号被高频重试
    await this.doLogin();
  }

  private async fetchUserId(): Promise<void> {
    const env = await this.authedCall("/user/info", { method: "GET" });
    if (env.code === "0000" && env.data && typeof env.data === "object") {
      const id = (env.data as any).id;
      if (id !== undefined && id !== null && id !== "") {
        this.userId = String(id);
      }
    }
  }

  private mapVehicle(v: RawVehicle): VehicleInfo {
    const id = String(v.vehicleId ?? v.id ?? "");
    this.rawById.set(id, v);
    const cfg = parseJsonObject(v.vehicleControlConfig);
    const imgCfg = parseJsonObject(v.vehicleImgConfig);
    const imgConfigs = parseJsonObject(v.vehicleImgConfigs);
    const firstColorImg = Object.values(imgConfigs).find(
      (x) => x && typeof x === "object",
    ) as Record<string, any> | undefined;
    const image =
      (typeof imgCfg.Front === "string" && imgCfg.Front) ||
      (firstColorImg && typeof firstColorImg.Front === "string"
        ? firstColorImg.Front
        : undefined);
    const brand = String(v.brand ?? v.vehicleBrand ?? "奇瑞");
    const model = String(
      v.model ?? v.oldModel ?? v.vehicleModel ?? "CarLinko 车辆",
    );
    const yearRaw = Number(v.year ?? v.modelYear);
    return {
      id,
      vin: String(v.vin ?? v.vehicleVin ?? ""),
      name: model || brand,
      brand,
      model,
      plate: String(v.licenseNumber ?? v.plate ?? ""),
      color: String(v.vehicleColor ?? v.color ?? ""),
      image: image || undefined,
      powertrain: detectPowertrain(cfg, model),
      deviceSn: String(v.deviceId ?? v.deviceSn ?? v.device_sn ?? ""),
      year: Number.isFinite(yearRaw) && yearRaw > 0 ? yearRaw : undefined,
    };
  }

  private async fetchVehicles(): Promise<VehicleInfo[]> {
    const env = await this.authedCall("/user/vehicle", { method: "GET" });
    if (env.code !== "0000") {
      throw new Error(this.describeError(env, "获取车辆列表"));
    }
    const rawList: RawVehicle[] = Array.isArray(env.data)
      ? env.data
      : env.data
        ? [env.data]
        : [];
    this.rawById.clear();
    const vehicles = rawList
      .filter((v) => v && (v.vehicleId !== undefined || v.id !== undefined))
      .map((v) => this.mapVehicle(v));
    this.vehicles = vehicles;
    return vehicles;
  }

  /* ------------------------------ 适配器接口 ------------------------------ */

  async login(creds: LoginCredentials): Promise<LoginResult> {
    const region = creds.region ?? "sea";
    if (!CARLINKO_REGIONS.some((r) => r.code === region)) {
      return { ok: false, message: "不支持的区域代码" };
    }
    this.region = region;
    this.email = (creds.email ?? "").trim();
    this.password = creds.password ?? "";
    const manualToken = creds.token?.trim() ?? "";
    const manualVehicleId = creds.vehicleId?.trim() ?? "";
    const manualDeviceSn = creds.deviceSn?.trim() ?? "";

    // 每次手动登录重置失败退避
    this.loginFails = 0;
    this.loginNextAt = 0;
    this.lastLoginError = "";
    this.vehicles = [];
    this.rawById.clear();
    this.userId = "";
    this.vin = "";

    if (this.email && this.password) {
      try {
        await this.doLogin();
      } catch (err: any) {
        return { ok: false, message: err?.message ?? "CarLinko 登录失败" };
      }
    } else if (manualToken) {
      this.token = manualToken;
      this.tokenAt = Date.now();
      this.vehicleId = manualVehicleId;
      this.deviceSn = manualDeviceSn;
    } else {
      return {
        ok: false,
        message: "请填写 CarLinko 账号和密码（或展开高级选项填写 Token）",
      };
    }

    try {
      const vehicles = await this.fetchVehicles();
      if (!vehicles.length) {
        return { ok: false, message: "该 CarLinko 账号下未发现已绑定车辆" };
      }
      // 手动指定 vehicleId 时优先选中它
      const chosen =
        (manualVehicleId && vehicles.find((v) => v.id === manualVehicleId)) ||
        vehicles[0];
      this.vehicleId = chosen.id;
      this.deviceSn = chosen.deviceSn || manualDeviceSn;
      this.vin = chosen.vin || "";
    } catch (err: any) {
      // 手动 Token 场景允许只填 vehicleId + deviceSn 直接使用
      if (manualToken && manualVehicleId && manualDeviceSn) {
        this.vehicles = [
          {
            id: manualVehicleId,
            vin: "",
            name: "我的奇瑞（CarLinko）",
            brand: "奇瑞",
            model: "CarLinko 车辆",
            plate: "",
            color: "",
            powertrain: "PHEV",
            deviceSn: manualDeviceSn,
          },
        ];
        return {
          ok: true,
          message:
            "已使用手动 Token 登录（未校验账号与车辆信息，Token 过期后需重新填写）",
          token: this.token,
        };
      }
      return {
        ok: false,
        message: err?.message ?? "获取 CarLinko 车辆列表失败",
      };
    }

    try {
      await this.fetchUserId();
    } catch {
      /* userId 仅加密指令时需要，读取失败不阻塞登录，下发指令时会重试 */
    }

    return {
      ok: true,
      message: `CarLinko 登录成功：${this.vehicles[0]?.name ?? "已连接车辆"}`,
      token: this.token,
    };
  }

  async logout(): Promise<void> {
    this.token = "";
    this.tokenAt = 0;
    this.email = "";
    this.password = "";
    this.vehicleId = "";
    this.deviceSn = "";
    this.vin = "";
    this.userId = "";
    this.vehicles = [];
    this.rawById.clear();
    this.loginFails = 0;
    this.loginNextAt = 0;
    this.lastLoginError = "";
  }

  async listVehicles(): Promise<VehicleInfo[]> {
    if (!this.vehicles.length) await this.fetchVehicles();
    return [...this.vehicles];
  }

  private syncVehicle(vehicle: VehicleInfo) {
    this.vehicleId = vehicle.id || this.vehicleId;
    const raw = this.rawById.get(vehicle.id);
    this.deviceSn =
      vehicle.deviceSn ||
      (raw ? String(raw.deviceId ?? raw.deviceSn ?? "") : "") ||
      this.deviceSn;
    this.vin = vehicle.vin || (raw ? String(raw.vin ?? "") : "") || this.vin;
  }

  async getCapabilities(vehicle: VehicleInfo): Promise<VehicleCapabilities> {
    const raw = this.rawById.get(vehicle.id);
    const cfg = raw ? parseJsonObject(raw.vehicleControlConfig) : {};
    const hasConfig = Object.keys(cfg).length > 0;
    const ac = parseJsonObject(cfg["A/C"]);
    if (!hasConfig) {
      return {
        sunroof: true,
        seatHeat: true,
        seatVent: true,
        steeringWheelHeat: true,
        airPurifier: true,
        quickClimate: true,
        engine: vehicle.powertrain !== "BEV",
        charging: vehicle.powertrain !== "ICE",
        fuel: vehicle.powertrain !== "BEV",
      };
    }
    const heatOn = ac.DriverHeater || ac.AssistantHeater;
    const ventOn = ac.DriverVent || ac.AssistantVent;
    return {
      sunroof: Boolean(cfg.Sunroof ?? cfg.SunroofTilting),
      seatHeat:
        seatMaxLevel(heatOn, ac.LeftHeaterList) > 0 ||
        seatMaxLevel(heatOn, ac.RightHeaterList) > 0,
      seatVent:
        seatMaxLevel(ventOn, ac.LeftVentList) > 0 ||
        seatMaxLevel(ventOn, ac.RightVentList) > 0,
      steeringWheelHeat: Boolean(cfg.SteeringWheelHeater),
      airPurifier: Boolean(ac.AirPurification),
      quickClimate: Boolean(ac.RapidCool || ac.RapidHeat),
      engine:
        cfg.Engine !== undefined
          ? Boolean(cfg.Engine)
          : vehicle.powertrain !== "BEV",
      charging:
        cfg.ChargingManagement !== undefined
          ? Boolean(cfg.ChargingManagement)
          : vehicle.powertrain !== "ICE",
      fuel:
        cfg.fuelConsumption !== undefined
          ? Boolean(cfg.fuelConsumption)
          : vehicle.powertrain !== "BEV",
    };
  }

  async getStatus(vehicle: VehicleInfo): Promise<VehicleStatus> {
    this.syncVehicle(vehicle);
    const vid = encodeURIComponent(this.vehicleId || vehicle.id);
    const env = await this.authedCall(`/user/vehicle/state/${vid}`, {
      method: "GET",
    });
    if (env.code !== "0000") {
      throw new Error(this.describeError(env, "读取车辆状态"));
    }
    const data: any = env.data;
    const hex =
      typeof data === "string"
        ? data
        : data && typeof data === "object"
          ? (data.raw ?? data.hex ?? data.data ?? "")
          : "";
    if (typeof hex !== "string" || hex.length < 60) {
      throw new Error("云端未返回有效遥测数据（车辆可能处于深度休眠）");
    }

    const raw = this.rawById.get(vehicle.id);
    const cfg = raw ? parseJsonObject(raw.vehicleControlConfig) : {};
    const d = decodeCarLinkoBlob(hex, { tpmsScale: parseTpmsScale(cfg) });

    let online = true;
    try {
      const onlineEnv = await this.authedCall(`/user/vehicle/isOnline/${vid}`, {
        method: "GET",
      });
      if (onlineEnv.code === "0000") {
        online =
          onlineEnv.data === true ||
          onlineEnv.data === 1 ||
          onlineEnv.data === "true";
      }
    } catch {
      /* 在线状态查询失败不影响遥测展示 */
    }

    const now = Date.now();
    const status: VehicleStatus = {
      online,
      updatedAt: now,
      batteryPercent: d.batteryPercent,
      evRangeKm: d.evRangeKm,
      fuelPercent: d.fuelPercent,
      // PHEV 的表显续航字段（70-71）是燃油续航；BEV 时它就是 EV 续航
      fuelRangeKm:
        vehicle.powertrain === "PHEV" && d.fuelPercent && d.fuelPercent > 0
          ? d.headlineRangeKm
          : null,
      odometerKm: d.odometerKm,
      outsideTempC: null,
      cabinTempC: null,
      volt12: d.volt12,
      speedKmh: d.speedKmh,
      doors: d.doors,
      windows: d.windows,
      sunroof: d.sunroof,
      trunkOpen: d.trunkOpen,
      engineOn: d.hvState >= 2,
      locked: d.locked,
      climate: {
        on: d.acOn,
        mode: d.acOn ? "cool" : "off",
        targetTempC: d.acTempC ?? 24,
      },
      seatHeat: { driver: d.seatHeat.driver, passenger: d.seatHeat.passenger },
      seatVent: { driver: d.seatVent.driver, passenger: d.seatVent.passenger },
      steeringWheelHeat: d.steeringWheelHeat,
      defrostFront: d.defrostFront,
      defrostRear: false,
      airPurifier: d.airPurifier,
      charging: {
        active: d.chargeState === 1,
        complete: d.chargeState === 2,
        mode: d.chargeMode,
        powerKw: d.chargePowerKw,
        remainingMin: d.chargeRemainingMin,
        targetPercent: null,
      },
      tyres: {
        fl: {
          pressureKpa: d.tyres.fl.pressureKpa,
          status: d.tyres.fl.status,
        },
        fr: {
          pressureKpa: d.tyres.fr.pressureKpa,
          status: d.tyres.fr.status,
        },
        rl: {
          pressureKpa: d.tyres.rl.pressureKpa,
          status: d.tyres.rl.status,
        },
        rr: {
          pressureKpa: d.tyres.rr.pressureKpa,
          status: d.tyres.rr.status,
        },
      },
      alerts: [],
      location: null,
    };
    status.alerts = buildAlerts(status);
    return status;
  }

  async getLocation(vehicle: VehicleInfo): Promise<LocationInfo | null> {
    this.syncVehicle(vehicle);
    const sn = this.deviceSn || vehicle.deviceSn;
    if (!sn) return null;
    // showAddress 标志是反的：0 返回逆地理编码地址，1 只返回坐标
    // 该接口签名只包含 timestamp（与 openlinko logger 一致）
    const env = await this.authedCall("/maps/deviceLocate", {
      method: "POST",
      body: { sn, showAddress: 0 },
      signBody: false,
      stringifyValues: false,
    });
    if (env.code !== "0000") return null;
    const data: any = env.data;
    if (!data || typeof data !== "object") return null;
    const lat = Number(data.lat ?? data.latitude);
    const lng = Number(data.lng ?? data.lon ?? data.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (lat === 0 && lng === 0) return null;
    return {
      lat,
      lng,
      address:
        typeof data.address === "string" && data.address
          ? data.address
          : undefined,
      updatedAt: Date.now(),
    };
  }

  private tailOf(env: ApiEnvelope): string {
    const reply = String(env.data ?? "");
    return (reply.split("__").pop() || "").toUpperCase();
  }

  private isFrameRejected(opcode: string, env: ApiEnvelope): boolean {
    if (
      env.code !== "0000" ||
      !opcode.startsWith("74") ||
      opcode.length !== 6
    ) {
      return false;
    }
    const tail = this.tailOf(env);
    return tail.startsWith("74") && tail.length === 4;
  }

  private async sendControlOnce(data: string): Promise<ApiEnvelope> {
    const body = {
      vehicleId: this.vehicleId,
      deviceSn: this.deviceSn,
      data,
      timeOut: 20,
    };
    return this.authedCall("/user/vehicle/remoteControl", {
      method: "POST",
      body,
      signBody: true,
      // timeOut 必须保持数字类型参与签名，否则服务端校验签名失败
      stringifyValues: false,
      timeoutMs: CONTROL_TIMEOUT,
    });
  }

  private interpretControlReply(
    opcode: string,
    env: ApiEnvelope,
  ): CommandResult {
    if (env.code !== "0000") {
      return {
        ok: false,
        code: env.code,
        deviceAck: false,
        message: this.describeError(env, "下发指令"),
      };
    }
    const tail = this.tailOf(env);
    if (opcode.startsWith("74") && opcode.length === 6) {
      // 裸 74RR：T-Box 拒绝了指令帧本身（例如 7404）
      if (tail.startsWith("74") && tail.length === 4) {
        return {
          ok: false,
          code: tail.slice(2, 4),
          deviceAck: true,
          message: `车控系统拒绝了指令帧（0x${tail.slice(2, 4)}），请确认车辆 T-Box 固件与账号权限`,
        };
      }
      // 完整回执：<deviceSn>__74<CMD><STATE><RESULT>
      if (tail.startsWith(opcode) && tail.length >= 8) {
        const resultByte = tail.slice(6, 8);
        if (resultByte === "00") {
          return {
            ok: true,
            code: "00",
            deviceAck: true,
            message: "车辆已执行",
          };
        }
        if (resultByte === "44") {
          return {
            ok: false,
            code: "44",
            deviceAck: false,
            message:
              "无操作权限：该账号未被车辆 T-Box 授权（请使用车主或已授权账号）",
          };
        }
        return {
          ok: false,
          code: resultByte,
          deviceAck: false,
          message: explainAckByte(resultByte),
        };
      }
    }
    return {
      ok: true,
      code: "0000",
      deviceAck: false,
      message: "指令已发送到车辆，正在等待车辆执行",
    };
  }

  async sendCommand(
    vehicle: VehicleInfo,
    command: ControlCommand,
  ): Promise<CommandResult> {
    const opcode = resolveOpcode(command);
    if (!opcode) {
      return {
        ok: false,
        message:
          command.action === "chargeStart"
            ? "公开逆向文档尚未确认「开始充电」指令码，请使用官方 App 或充电桩启动充电"
            : "该指令暂不支持 CarLinko 直连下发",
      };
    }
    this.syncVehicle(vehicle);
    if (!this.vehicleId || !this.deviceSn) {
      return {
        ok: false,
        message: "缺少 vehicleId / deviceSn，请重新登录 CarLinko",
      };
    }

    const plain = opcode.toUpperCase();
    try {
      // 74xxxx 执行类指令：用 VIN + userId 构造 AES-128-ECB 加密帧
      let data = plain;
      let encrypted = false;
      if (plain.startsWith("74")) {
        if (!this.userId) {
          try {
            await this.fetchUserId();
          } catch {
            /* ignore */
          }
        }
        if (this.vin && this.userId) {
          try {
            data = await buildControlPayload(plain, this.vin, this.userId);
            encrypted = true;
          } catch {
            data = plain;
          }
        }
      }

      let env = await this.sendControlOnce(data);

      // 加密帧被 T-Box 拒绝（旧固件要求明文）时回退明文重试一次
      if (encrypted && this.isFrameRejected(plain, env)) {
        env = await this.sendControlOnce(plain);
        encrypted = false;
      }

      let result = this.interpretControlReply(plain, env);

      // 0x44 且 token 较旧：可能是会话太久导致，被拒前未执行任何动作，可重新登录后重发一次
      if (
        result.code === "44" &&
        Date.now() - this.tokenAt > RELOGIN_44_AGE &&
        this.canRelogin()
      ) {
        try {
          await this.relogin();
          const retryData = encrypted
            ? await buildControlPayload(plain, this.vin, this.userId)
            : plain;
          env = await this.sendControlOnce(retryData);
          result = this.interpretControlReply(plain, env);
        } catch {
          /* 保留首次结果 */
        }
      }
      return result;
    } catch (err: any) {
      return { ok: false, message: err?.message ?? "指令发送失败" };
    }
  }
}

export const carLinkoAdapter = new CarLinkoAdapter();
