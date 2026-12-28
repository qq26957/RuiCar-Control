/**
 * OpenLinko 网关适配器（推荐的真实控车方式）
 *
 * OpenLinko（https://github.com/GodrezJr2/openlinko）是一个开源的奇瑞集团
 * 海外车联网（CarLinko：Jaecoo / Omoda / Chery / Exeed）自托管服务。
 * 它在服务端完成登录、请求签名、遥测解码与指令下发，并对外暴露 REST 契约：
 *
 *   GET  /api/summary   车辆状态汇总（含遥测解码结果）
 *   POST /api/control   { data: "<hex opcode>", timeOut: 20 }
 *                        -> { ok, code, msg, result, reason }
 *   GET  /api/location  { enabled, lat, lng, ts, age_s, moving }
 *   POST /api/login     { password }（面板密码保护时）
 *
 * 本适配器把 /api/summary 的字段做防御式归一化（兼容多种命名风格），
 * 若你的 OpenLinko 版本字段有差异，只需调整 normalizeSummary 中的映射。
 */
import type {
  CommandResult,
  ControlCommand,
  LoginCredentials,
  LoginResult,
  VehicleAdapter,
} from "@/types/adapter";
import type {
  ClimateMode,
  LocationInfo,
  TyreInfo,
  TyreSet,
  VehicleAlert,
  VehicleCapabilities,
  VehicleInfo,
  VehicleStatus,
  WindowPos,
  SunroofPos,
} from "@/types/vehicle";
import { explainAckByte, resolveOpcode } from "@/services/control-codes";

const REQUEST_TIMEOUT = 15000;

/* ---------------------------- 字段归一化工具 ---------------------------- */

function firstDefined<T>(...vals: (T | undefined | null)[]): T | undefined {
  for (const v of vals) {
    if (v !== undefined && v !== null) return v;
  }
  return undefined;
}

function asNumber(...vals: unknown[]): number | null {
  for (const v of vals) {
    if (v === undefined || v === null || v === "") continue;
    const n = typeof v === "number" ? v : Number(v);
    if (!Number.isNaN(n)) return n;
  }
  return null;
}

function asBool(...vals: unknown[]): boolean | undefined {
  for (const v of vals) {
    if (v === undefined || v === null) continue;
    if (typeof v === "boolean") return v;
    if (typeof v === "number") return v !== 0;
    if (typeof v === "string") {
      const s = v.toLowerCase();
      if (["true", "open", "on", "yes", "1", "locked"].includes(s)) return true;
      if (["false", "closed", "off", "no", "0", "unlocked"].includes(s))
        return false;
    }
  }
  return undefined;
}

function asString(...vals: unknown[]): string | undefined {
  for (const v of vals) {
    if (typeof v === "string" && v.length) return v;
  }
  return undefined;
}

function toWindowPos(v: unknown): WindowPos {
  if (typeof v === "boolean") return v ? "open" : "closed";
  if (typeof v === "number")
    return v === 0 ? "closed" : v === 2 ? "vent" : "open";
  if (typeof v === "string") {
    const s = v.toLowerCase();
    if (["open", "opened", "1"].includes(s)) return "open";
    if (["vent", "tilt", "partial", "partially_open", "half", "2"].includes(s))
      return "vent";
    return "closed";
  }
  return "closed";
}

function toSunroofPos(v: unknown): SunroofPos {
  if (typeof v === "boolean") return v ? "open" : "closed";
  if (typeof v === "number")
    return v === 8 ? "open" : v === 11 ? "tilt" : "closed";
  if (typeof v === "string") {
    const s = v.toLowerCase();
    if (["open", "opened", "slid"].includes(s)) return "open";
    if (["tilt", "tilted", "vent"].includes(s)) return "tilt";
    return "closed";
  }
  return "closed";
}

function normalizeAlerts(raw: unknown, now: number): VehicleAlert[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 30).map((item, idx) => {
    if (typeof item === "string") {
      return { id: `gw-${idx}`, level: "info", title: item, time: now };
    }
    const a = item as Record<string, any>;
    const levelRaw = String(a.level ?? a.severity ?? "info").toLowerCase();
    const level =
      levelRaw === "danger" || levelRaw === "error" || levelRaw === "critical"
        ? "danger"
        : levelRaw === "warn" || levelRaw === "warning"
          ? "warn"
          : "info";
    return {
      id: String(a.id ?? `gw-${idx}`),
      level,
      title: String(a.title ?? a.name ?? a.message ?? "车辆提示"),
      detail: a.detail ?? a.description ?? undefined,
      time: asNumber(a.time, a.ts) ?? now,
    };
  });
}

function normalizeDoors(doorsRaw: any, root: any) {
  const d = doorsRaw ?? {};
  const openList: string[] = Array.isArray(root?.doors_open)
    ? root.doors_open.map((x: any) => String(x).toLowerCase())
    : Array.isArray(d.open)
      ? d.open.map((x: any) => String(x).toLowerCase())
      : [];
  const has = (...names: string[]) => names.some((n) => openList.includes(n));
  return {
    fl:
      asBool(d.fl, d.front_left, d.driver, d.left_front) ??
      has("fl", "front_left", "driver"),
    fr:
      asBool(d.fr, d.front_right, d.passenger, d.right_front) ??
      has("fr", "front_right", "passenger"),
    rl:
      asBool(d.rl, d.rear_left, d.left_rear) ??
      has("rl", "rear_left", "left_rear"),
    rr:
      asBool(d.rr, d.rear_right, d.right_rear) ??
      has("rr", "rear_right", "right_rear"),
  };
}

function normalizeWindows(winRaw: any, root: any) {
  const w = winRaw ?? {};
  const list: any[] = Array.isArray(root?.windows_open)
    ? root.windows_open
    : Array.isArray(w.open)
      ? w.open
      : [];
  const fromList = (idx: number) =>
    list[idx] !== undefined ? toWindowPos(list[idx]) : undefined;
  return {
    fl: toWindowPos(
      firstDefined(w.fl, w.front_left, w.driver, fromList(0), "closed"),
    ),
    fr: toWindowPos(
      firstDefined(w.fr, w.front_right, w.passenger, fromList(1), "closed"),
    ),
    rl: toWindowPos(firstDefined(w.rl, w.rear_left, fromList(2), "closed")),
    rr: toWindowPos(firstDefined(w.rr, w.rear_right, fromList(3), "closed")),
  };
}

function normalizeTyre(v: any): TyreInfo {
  if (v === null || v === undefined)
    return { pressureKpa: null, status: "unknown" };
  if (typeof v === "number") return { pressureKpa: v, status: "normal" };
  const pressure = asNumber(
    v.pressureKpa,
    v.pressure_kpa,
    v.kpa,
    v.pressure,
    v.bar,
  );
  const statusRaw = String(v.status ?? "").toLowerCase();
  const status =
    statusRaw === "low" ||
    statusRaw === "insufficient" ||
    statusRaw === "under_inflated"
      ? "low"
      : statusRaw === "incompatible"
        ? "incompatible"
        : statusRaw === "normal" || pressure !== null
          ? "normal"
          : "unknown";
  return { pressureKpa: pressure, status };
}

function normalizeTyres(raw: any): TyreSet {
  const t = raw ?? {};
  return {
    fl: normalizeTyre(firstDefined(t.fl, t.front_left, t.driver)),
    fr: normalizeTyre(firstDefined(t.fr, t.front_right, t.passenger)),
    rl: normalizeTyre(firstDefined(t.rl, t.rear_left)),
    rr: normalizeTyre(firstDefined(t.rr, t.rear_right)),
  };
}

function normalizeSeat(raw: any): { driver: number; passenger: number } {
  if (typeof raw === "number") return { driver: raw, passenger: 0 };
  if (Array.isArray(raw)) {
    return { driver: Number(raw[0]) || 0, passenger: Number(raw[1]) || 0 };
  }
  return {
    driver: Number(raw?.driver ?? raw?.left ?? 0) || 0,
    passenger: Number(raw?.passenger ?? raw?.right ?? 0) || 0,
  };
}

function normalizeClimateMode(raw: unknown, on: boolean): ClimateMode {
  const s = typeof raw === "string" ? raw.toLowerCase() : "";
  if (s.includes("heat")) return "heat";
  if (s.includes("cool")) return "cool";
  if (s.includes("auto")) return "auto";
  return on ? "cool" : "off";
}

/* ---------------------------- 请求封装 ---------------------------- */

export class GatewayError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "GatewayError";
  }
}

export class OpenLinkoAdapter implements VehicleAdapter {
  readonly type = "openlinko" as const;
  readonly name = "OpenLinko 网关";
  readonly description = "连接自建的 OpenLinko 服务，控制你的真实奇瑞集团车辆";
  readonly requiresAuth = true;

  private baseUrl = "";
  private dashboardPassword = "";

  /** 归一化 /api/summary（或任意兼容形状）为 VehicleStatus */
  private normalizeSummary(data: any, vehicle: VehicleInfo): VehicleStatus {
    const root = data?.summary ?? data?.data ?? data ?? {};
    const v = root.vehicle ?? data?.vehicle ?? {};
    const battery = root.battery ?? {};
    const chargingRaw = root.charging ?? root.charge ?? {};
    const climateRaw = root.climate ?? root.ac ?? root.hvac ?? {};
    const fuel = root.fuel ?? {};
    const now = Date.now();

    const batteryPercent = asNumber(
      battery.percent,
      battery.pct,
      battery.soc,
      battery.level,
      root.battery_percent,
      root.battery_pct,
      root.soc,
      typeof root.battery === "number" ? root.battery : undefined,
    );
    const evRangeKm = asNumber(
      battery.range_km,
      battery.range,
      root.ev_range_km,
      root.range_km,
      typeof root.range === "number" ? root.range : undefined,
    );
    const chargingActive =
      asBool(
        chargingRaw.active,
        chargingRaw.charging,
        root.charging_active,
        root.is_charging,
      ) ?? false;
    const chargeModeRaw = String(
      chargingRaw.mode ?? chargingRaw.connector ?? "",
    ).toLowerCase();

    const climateOn =
      asBool(climateRaw.on, climateRaw.active, root.ac_on, root.climate_on) ??
      false;
    const climateTarget =
      asNumber(
        climateRaw.target_temp_c,
        climateRaw.target_temp,
        climateRaw.target,
        climateRaw.setpoint,
        root.ac_target_temp,
        root.climate_target_temp,
      ) ?? 24;

    const locked =
      asBool(root.locked, root.is_locked, root.lock_state, root.lock) ?? true;

    const locRaw = root.location ?? data?.location ?? null;
    const location: LocationInfo | null =
      locRaw && asNumber(locRaw.lat) !== null && asNumber(locRaw.lng) !== null
        ? {
            lat: asNumber(locRaw.lat)!,
            lng: asNumber(locRaw.lng)!,
            address: asString(locRaw.address),
            updatedAt: asNumber(locRaw.ts, locRaw.updated_at) ?? now,
            ageSec: asNumber(locRaw.age_s),
            moving: asBool(locRaw.moving),
          }
        : null;

    const lastUpdate = asNumber(
      root.updated_at,
      root.updatedAt,
      root.last_update,
      root.ts,
      typeof root.updated === "number" ? root.updated : undefined,
    );

    return {
      online: asBool(root.online, root.is_online, root.awake) ?? true,
      updatedAt: lastUpdate
        ? lastUpdate < 1e12
          ? lastUpdate * 1000
          : lastUpdate
        : now,
      batteryPercent,
      evRangeKm,
      fuelPercent: asNumber(
        fuel.percent,
        fuel.pct,
        fuel.level,
        root.fuel_percent,
        root.fuel_pct,
      ),
      fuelRangeKm: asNumber(fuel.range_km, fuel.range, root.fuel_range_km),
      odometerKm: asNumber(root.odometer_km, root.odometer, root.odo),
      outsideTempC: asNumber(
        root.outside_temp_c,
        root.outside_temp,
        root.outsideTemp,
        root.ambient_temp,
      ),
      cabinTempC: asNumber(
        root.cabin_temp_c,
        root.cabin_temp,
        root.inside_temp,
      ),
      volt12: asNumber(
        root.volt12,
        root.volt_12,
        root.battery_12v,
        root.aux_volt,
      ),
      speedKmh: asNumber(root.speed_kmh, root.speed),
      doors: normalizeDoors(root.doors, root),
      windows: normalizeWindows(root.windows, root),
      sunroof: toSunroofPos(root.sunroof ?? root.sunroof_open),
      trunkOpen:
        asBool(
          root.trunk_open,
          root.tailgate_open,
          root.tailgate,
          root.trunk,
        ) ?? false,
      engineOn: asBool(root.engine_on, root.engine, root.hv_on) ?? false,
      locked,
      climate: {
        on: climateOn,
        mode: normalizeClimateMode(
          climateRaw.mode ?? root.climate_mode,
          climateOn,
        ),
        targetTempC: climateTarget,
      },
      seatHeat: normalizeSeat(root.seat_heat ?? climateRaw.seat_heat),
      seatVent: normalizeSeat(root.seat_vent ?? climateRaw.seat_vent),
      steeringWheelHeat:
        asBool(
          root.steering_wheel_heat,
          root.wheel_heat,
          climateRaw.steering_wheel_heat,
        ) ?? false,
      defrostFront:
        asBool(
          root.defrost_front,
          root.front_defrost,
          climateRaw.defrost_front,
        ) ?? false,
      defrostRear:
        asBool(root.defrost_rear, root.rear_defrost, climateRaw.defrost_rear) ??
        false,
      airPurifier:
        asBool(root.air_purifier, root.air_purify, climateRaw.air_purifier) ??
        false,
      charging: {
        active: chargingActive,
        complete: asBool(chargingRaw.complete, root.charge_complete) ?? false,
        mode: chargeModeRaw.includes("dc")
          ? "dc"
          : chargeModeRaw.includes("ac")
            ? "ac"
            : chargingActive
              ? "ac"
              : "none",
        powerKw: asNumber(
          chargingRaw.power_kw,
          chargingRaw.power,
          chargingRaw.rate_kw,
        ),
        remainingMin: asNumber(
          chargingRaw.remaining_min,
          chargingRaw.remaining,
          chargingRaw.minutes,
        ),
        targetPercent: asNumber(
          chargingRaw.target_percent,
          chargingRaw.target_soc,
          root.charge_target,
        ),
      },
      tyres: normalizeTyres(root.tyres ?? root.tires ?? root.tpms),
      alerts: normalizeAlerts(root.alerts, now),
      location,
    };
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const base = this.baseUrl.replace(/\/+$/, "");
    if (!base) throw new GatewayError("尚未配置网关地址");

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
    try {
      const res = await fetch(`${base}${path}`, {
        ...init,
        signal: controller.signal,
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          ...(this.dashboardPassword
            ? { "X-Dashboard-Password": this.dashboardPassword }
            : {}),
          ...(init.headers ?? {}),
        },
      });
      if (res.status === 401) {
        throw new GatewayError("网关开启了访问密码，请填写面板密码", 401);
      }
      if (res.status === 403) {
        throw new GatewayError("网关拒绝了请求，请检查访问密码", 403);
      }
      if (res.status === 404) {
        throw new GatewayError(
          `网关不存在该接口：${path}（请确认地址是否指向 OpenLinko 服务）`,
          404,
        );
      }
      if (!res.ok) {
        throw new GatewayError(`网关返回异常状态：${res.status}`, res.status);
      }
      const text = await res.text();
      try {
        return JSON.parse(text) as T;
      } catch {
        throw new GatewayError("网关返回的不是 JSON 数据，请确认地址是否正确");
      }
    } catch (err: any) {
      if (err instanceof GatewayError) throw err;
      if (err?.name === "AbortError") {
        throw new GatewayError("请求网关超时，请检查手机与服务是否在同一网络");
      }
      throw new GatewayError(
        "无法连接网关：请确认地址正确、服务已启动；如为 http 地址，请允许明文网络访问",
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async login(creds: LoginCredentials): Promise<LoginResult> {
    const baseUrl = (creds.baseUrl ?? "").trim();
    if (!/^https?:\/\//i.test(baseUrl)) {
      return {
        ok: false,
        message: "请填写以 http:// 或 https:// 开头的网关地址",
      };
    }
    this.baseUrl = baseUrl;
    this.dashboardPassword = creds.dashboardPassword ?? "";

    try {
      await this.request("/api/summary");
      return { ok: true, message: "网关连接成功" };
    } catch (err: any) {
      if (
        err instanceof GatewayError &&
        err.status === 401 &&
        this.dashboardPassword
      ) {
        try {
          await this.request("/api/login", {
            method: "POST",
            body: JSON.stringify({ password: this.dashboardPassword }),
          });
          await this.request("/api/summary");
          return { ok: true, message: "网关连接成功" };
        } catch (loginErr: any) {
          return { ok: false, message: loginErr?.message ?? "网关登录失败" };
        }
      }
      return { ok: false, message: err?.message ?? "网关连接失败" };
    }
  }

  async logout(): Promise<void> {
    this.baseUrl = "";
    this.dashboardPassword = "";
  }

  async listVehicles(): Promise<VehicleInfo[]> {
    const data = await this.request<any>("/api/summary");
    const root = data?.summary ?? data?.data ?? data ?? {};
    const v = root.vehicle ?? {};
    const powertrainRaw = String(
      root.powertrain ?? v.powertrain ?? root.energy_type ?? "",
    ).toLowerCase();
    const powertrain: VehicleInfo["powertrain"] =
      powertrainRaw.includes("phev") || asNumber(root.fuel?.percent) !== null
        ? "PHEV"
        : powertrainRaw.includes("bev") || powertrainRaw.includes("ev")
          ? "BEV"
          : asBool(root.fuel?.supported) === false
            ? "BEV"
            : "PHEV";

    return [
      {
        id: String(root.vehicle_id ?? v.id ?? "openlinko-default"),
        vin: String(root.vin ?? v.vin ?? ""),
        name: String(root.name ?? v.name ?? v.model ?? "我的奇瑞"),
        brand: String(v.brand ?? "奇瑞"),
        model: String(root.model ?? v.model ?? ""),
        plate: String(root.plate ?? v.plate ?? ""),
        color: String(root.color ?? v.color ?? ""),
        powertrain,
        deviceSn: String(root.device_sn ?? v.device_sn ?? ""),
        year: asNumber(root.year, v.year) ?? undefined,
      },
    ];
  }

  async getCapabilities(vehicle: VehicleInfo): Promise<VehicleCapabilities> {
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

  async getStatus(vehicle: VehicleInfo): Promise<VehicleStatus> {
    const data = await this.request<any>("/api/summary");
    return this.normalizeSummary(data, vehicle);
  }

  async getLocation(vehicle: VehicleInfo): Promise<LocationInfo | null> {
    try {
      const data = await this.request<any>("/api/location");
      if (!data?.enabled || data.lat === null || data.lng === null) return null;
      const ts = asNumber(data.ts);
      return {
        lat: asNumber(data.lat)!,
        lng: asNumber(data.lng)!,
        updatedAt: ts ? (ts < 1e12 ? ts * 1000 : ts) : Date.now(),
        ageSec: asNumber(data.age_s) ?? undefined,
        moving: asBool(data.moving),
      };
    } catch {
      // 网关未开启定位功能时退回 summary 中的位置
      const status = await this.getStatus(vehicle);
      return status.location;
    }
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
            : "该指令暂不支持网关模式下发",
      };
    }
    try {
      const res = await this.request<any>("/api/control", {
        method: "POST",
        body: JSON.stringify({ data: opcode, timeOut: 20 }),
      });
      const resultByte =
        res?.result !== undefined ? String(res.result) : undefined;
      const ok = res?.ok === true;
      if (ok) {
        return {
          ok: true,
          code: resultByte ?? res?.code ?? "0000",
          message: res?.msg || "指令已执行",
          deviceAck: true,
        };
      }
      const reason =
        res?.reason ||
        res?.msg ||
        (resultByte ? explainAckByte(resultByte) : "") ||
        "车辆未执行该指令";
      return {
        ok: false,
        code: resultByte ?? res?.code,
        message: reason,
        deviceAck: false,
      };
    } catch (err: any) {
      return { ok: false, message: err?.message ?? "指令发送失败" };
    }
  }
}

export const openLinkoAdapter = new OpenLinkoAdapter();
