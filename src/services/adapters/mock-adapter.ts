/**
 * 本地演示适配器（Mock）
 *
 * 无需账号、无需网络即可完整体验车控交互：
 * - 状态持久化在本地存储
 * - 指令有模拟网络延迟，成功后更新车辆状态
 * - 充电过程中电量随时间缓慢变化
 * - 根据状态自动生成告警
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
  TripRecord,
  TripStats,
  VehicleAlert,
  VehicleCapabilities,
  VehicleInfo,
  VehicleStatus,
} from "@/types/vehicle";
import { sleep, uid } from "@/utils/format";
import { listDateKeys, parseDateKey } from "@/utils/dates";
import { getAbnormalTyres, tyreAlertDetail } from "@/utils/tyre";
import { isVolt12Abnormal, volt12AlertDetail } from "@/utils/volt12";

const STORAGE_KEY = "chery_mock_state_v5";

/** 演示数据版本：升级后对已持久化的车态做一次性补充 */
const STORE_VERSION = 4;

interface MockLog {
  id: string;
  vehicleId: string;
  text: string;
  ok: boolean;
  time: number;
}

interface MockStore {
  version?: number;
  vehicles: VehicleInfo[];
  statuses: Record<string, VehicleStatus>;
  logs: MockLog[];
}

function makePhev(): { vehicle: VehicleInfo; status: VehicleStatus } {
  const now = Date.now();
  return {
    vehicle: {
      id: "mock-tiggo8",
      vin: "LVVDB21B0RD123456",
      name: "瑞虎 8 PLUS 鲲鹏 e+",
      brand: "奇瑞",
      model: "TIGGO 8 PLUS PHEV",
      plate: "沪A·8E520",
      color: "珍珠白",
      powertrain: "PHEV",
      deviceSn: "TBOX-DEMO-0001",
      year: 2025,
    },
    status: {
      online: true,
      updatedAt: now - 3 * 60 * 1000,
      batteryPercent: 68,
      evRangeKm: 90,
      fuelPercent: 62,
      fuelRangeKm: 512,
      odometerKm: 12846,
      outsideTempC: 26,
      cabinTempC: 28.5,
      volt12: 12.6,
      speedKmh: 0,
      doors: { fl: false, fr: false, rl: false, rr: false },
      windows: { fl: "closed", fr: "closed", rl: "closed", rr: "closed" },
      sunroof: "closed",
      trunkOpen: false,
      engineOn: false,
      locked: true,
      climate: { on: false, mode: "off", targetTempC: 24 },
      seatHeat: { driver: 0, passenger: 0 },
      seatVent: { driver: 0, passenger: 0 },
      steeringWheelHeat: false,
      defrostFront: false,
      defrostRear: false,
      airPurifier: false,
      charging: {
        active: false,
        complete: false,
        mode: "none",
        powerKw: null,
        remainingMin: null,
        targetPercent: 90,
      },
      tyres: {
        fl: { pressureKpa: 240, status: "normal" },
        fr: { pressureKpa: 242, status: "normal" },
        rl: { pressureKpa: 238, status: "normal" },
        rr: { pressureKpa: 236, status: "normal" },
      },
      alerts: [],
      location: {
        lat: 30.5728,
        lng: 104.066,
        address: "四川省成都市武侯区天府大道北段1700号 · 成都环球中心",
        updatedAt: now - 5 * 60 * 1000,
        moving: false,
      },
      sentinelOn: false,
    },
  };
}

function makeFulwinA9(): { vehicle: VehicleInfo; status: VehicleStatus } {
  const now = Date.now();
  return {
    vehicle: {
      id: "mock-fulwina9",
      vin: "LVVDB21B0SD654322",
      name: "风云A9",
      brand: "奇瑞",
      model: "风云A9 纯电版",
      plate: "沪A·D26091",
      color: "云海白",
      powertrain: "BEV",
      deviceSn: "TBOX-DEMO-0002",
      year: 2025,
    },
    status: {
      online: true,
      updatedAt: now - 60 * 1000,
      // 演示异常（纯电车型）：动力电池电量低于 10% 安全阈值（触发低能源告警）
      batteryPercent: 8,
      evRangeKm: 10,
      fuelPercent: null,
      fuelRangeKm: null,
      odometerKm: 3560,
      outsideTempC: 26,
      cabinTempC: 27.2,
      // 演示异常：12V 电瓶电压偏低（低于 11.8V 阈值）
      volt12: 11.2,
      speedKmh: 0,
      doors: { fl: false, fr: false, rl: false, rr: false },
      windows: { fl: "closed", fr: "closed", rl: "closed", rr: "closed" },
      sunroof: "closed",
      trunkOpen: false,
      engineOn: false,
      // 演示异常：未上锁（用于验证跨车辆告警与切换确认）
      locked: false,
      climate: { on: false, mode: "off", targetTempC: 23 },
      seatHeat: { driver: 0, passenger: 0 },
      seatVent: { driver: 0, passenger: 0 },
      steeringWheelHeat: false,
      defrostFront: false,
      defrostRear: false,
      airPurifier: false,
      charging: {
        active: true,
        complete: false,
        mode: "ac",
        powerKw: 6.8,
        remainingMin: 480,
        targetPercent: 90,
      },
      tyres: {
        // 演示异常：左前胎压偏低（低于 190 kPa 阈值）
        fl: { pressureKpa: 172, status: "low" },
        fr: { pressureKpa: 245, status: "normal" },
        rl: { pressureKpa: 247, status: "normal" },
        rr: { pressureKpa: 246, status: "normal" },
      },
      alerts: [],
      location: {
        lat: 30.5728,
        lng: 104.066,
        address: "四川省成都市武侯区天府大道北段1700号 · 成都环球中心",
        updatedAt: now - 2 * 60 * 1000,
        moving: false,
      },
      sentinelOn: false,
    },
  };
}

function makeArrizo8(): { vehicle: VehicleInfo; status: VehicleStatus } {
  const now = Date.now();
  return {
    vehicle: {
      id: "mock-arrizo8",
      vin: "LVVDB21B0RD234567",
      name: "艾瑞泽 8",
      brand: "奇瑞",
      model: "ARRIZO 8 1.6T 臻享版",
      plate: "沪A·7K832",
      color: "星际灰",
      powertrain: "ICE",
      deviceSn: "TBOX-DEMO-0003",
      year: 2024,
    },
    status: {
      online: true,
      updatedAt: now - 5 * 60 * 1000,
      batteryPercent: null,
      evRangeKm: null,
      fuelPercent: 68,
      fuelRangeKm: 590,
      odometerKm: 28540,
      outsideTempC: 26,
      cabinTempC: 29,
      volt12: 12.4,
      speedKmh: 0,
      doors: { fl: false, fr: false, rl: false, rr: false },
      windows: { fl: "closed", fr: "closed", rl: "closed", rr: "closed" },
      sunroof: "closed",
      trunkOpen: false,
      engineOn: false,
      locked: true,
      climate: { on: false, mode: "off", targetTempC: 24 },
      seatHeat: { driver: 0, passenger: 0 },
      seatVent: { driver: 0, passenger: 0 },
      steeringWheelHeat: false,
      defrostFront: false,
      defrostRear: false,
      airPurifier: false,
      charging: {
        active: false,
        complete: false,
        mode: "none",
        powerKw: null,
        remainingMin: null,
        targetPercent: null,
      },
      tyres: {
        fl: { pressureKpa: 242, status: "normal" },
        fr: { pressureKpa: 244, status: "normal" },
        rl: { pressureKpa: 241, status: "normal" },
        rr: { pressureKpa: 243, status: "normal" },
      },
      alerts: [],
      location: {
        lat: 30.5728,
        lng: 104.066,
        address: "四川省成都市武侯区天府大道北段1700号 · 成都环球中心",
        updatedAt: now - 8 * 60 * 1000,
        moving: false,
      },
      sentinelOn: false,
    },
  };
}

function createDefaultStore(): MockStore {
  const suv = makePhev();
  const sedan = makeFulwinA9();
  const ice = makeArrizo8();
  return {
    version: STORE_VERSION,
    vehicles: [suv.vehicle, sedan.vehicle, ice.vehicle],
    statuses: {
      [suv.vehicle.id]: suv.status,
      [sedan.vehicle.id]: sedan.status,
      [ice.vehicle.id]: ice.status,
    },
    logs: [],
  };
}

/** 已被替换的旧版演示车 ID */
const LEGACY_SEDAN_ID = "mock-icar03";
const LEGACY_A9L_ID = "mock-fulwina9l";

/** 将旧版演示车替换为指定新车（保留其余车辆） */
function replaceVehicle(
  store: MockStore,
  index: number,
  fresh: { vehicle: VehicleInfo; status: VehicleStatus },
) {
  const legacyId = store.vehicles[index].id;
  // 若目标车辆已存在（异常脏数据），仅移除旧车避免重复
  if (store.vehicles.some((v) => v.id === fresh.vehicle.id)) {
    store.vehicles.splice(index, 1);
  } else {
    store.vehicles[index] = fresh.vehicle;
    store.statuses[fresh.vehicle.id] = fresh.status;
  }
  delete store.statuses[legacyId];
  store.logs = store.logs.map((l) =>
    l.vehicleId === legacyId ? { ...l, vehicleId: fresh.vehicle.id } : l,
  );
}

/**
 * 旧版本地存储迁移：
 * - iCAR 03 → 风云A9（纯电）
 * - 风云A9L（插混）→ 风云A9（纯电）
 * - 补充纯油演示车 艾瑞泽 8
 */
function migrateLegacyStore(store: MockStore): boolean {
  let changed = false;
  const freshA9 = makeFulwinA9();
  // 先处理 iCAR 03
  const icarIdx = store.vehicles.findIndex(
    (v) => v.id === LEGACY_SEDAN_ID || v.name === "iCAR 03",
  );
  if (icarIdx >= 0) {
    replaceVehicle(store, icarIdx, freshA9);
    changed = true;
  }
  // 再将风云A9L（插混）改为风云A9（纯电）
  const a9lIdx = store.vehicles.findIndex(
    (v) => v.id === LEGACY_A9L_ID || v.name === "风云A9L",
  );
  if (a9lIdx >= 0) {
    replaceVehicle(store, a9lIdx, makeFulwinA9());
    changed = true;
  }
  // 补充纯油演示车
  const ice = makeArrizo8();
  if (!store.vehicles.some((v) => v.id === ice.vehicle.id)) {
    store.vehicles.push(ice.vehicle);
    store.statuses[ice.vehicle.id] = ice.status;
    changed = true;
  }
  return changed;
}

/** 演示数据迁移：补充低能源告警与其他车辆的可操作告警（仅对旧缓存执行一次） */
function migrateDemoData(store: MockStore): boolean {
  const version = store.version ?? 1;
  let changed = false;

  if (version < 2) {
    const phev = store.vehicles.find((v) => v.id === "mock-tiggo8");
    const status = phev ? store.statuses[phev.id] : undefined;
    if (phev && status) {
      status.batteryPercent = 8;
      status.evRangeKm = 10;
      status.updatedAt = Date.now();
      status.alerts = buildAlerts(status, phev);
      changed = true;
    }
  }

  if (version < 3) {
    const a9 = store.vehicles.find((v) => v.id === "mock-fulwina9");
    const status = a9 ? store.statuses[a9.id] : undefined;
    if (a9 && status) {
      // 风云 A9 未上锁：消息中心会出现其他车辆的可操作告警，便于验证切换确认流程
      status.locked = false;
      status.updatedAt = Date.now();
      status.alerts = buildAlerts(status, a9);
      changed = true;
    }
  }

  if (version < 4) {
    // 演示异常数据迁到纯电车型（风云 A9），默认进入的瑞虎 8 保持正常状态，避免一进模拟就弹告警
    const phev = store.vehicles.find((v) => v.id === "mock-tiggo8");
    if (phev) {
      store.statuses[phev.id] = makePhev().status;
      changed = true;
    }
    const a9 = store.vehicles.find((v) => v.id === "mock-fulwina9");
    if (a9) {
      store.statuses[a9.id] = makeFulwinA9().status;
      changed = true;
    }
  }

  if (changed) store.version = STORE_VERSION;
  return changed;
}

function loadStore(): MockStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as MockStore;
      if (parsed?.vehicles?.length) {
        const migrated = migrateLegacyStore(parsed);
        const demoData = migrateDemoData(parsed);
        if (migrated || demoData) saveStore(parsed);
        return parsed;
      }
    }
  } catch {
    /* 忽略损坏数据，使用默认 */
  }
  return createDefaultStore();
}

function saveStore(store: MockStore) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    /* 存储满时忽略 */
  }
}

/** 根据当前状态生成告警列表 */
function buildAlerts(
  status: VehicleStatus,
  vehicle: VehicleInfo,
): VehicleAlert[] {
  const now = status.updatedAt;
  const alerts: VehicleAlert[] = [];
  const winOpen = Object.values(status.windows).some((p) => p !== "closed");

  if (status.batteryPercent !== null && status.batteryPercent < 20) {
    alerts.push({
      id: "low-battery",
      level: "danger",
      title: "动力电池电量低",
      detail: `当前电量 ${status.batteryPercent}%，建议尽快充电`,
      time: now,
    });
  }
  if (
    vehicle.powertrain !== "BEV" &&
    status.fuelPercent !== null &&
    status.fuelPercent < 15
  ) {
    alerts.push({
      id: "low-fuel",
      level: "warn",
      title: "燃油不足",
      detail: `剩余油量 ${status.fuelPercent}%，请及时加油`,
      time: now,
    });
  }
  if (!status.locked && !status.engineOn) {
    alerts.push({
      id: "unlocked",
      level: "warn",
      title: "车辆未上锁",
      detail: "远程确认车辆安全或点击上锁",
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
  if (winOpen) {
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
  if (isVolt12Abnormal(status.volt12)) {
    alerts.push({
      id: "low-volt12",
      level: "warn",
      title: "12V 蓄电池电压偏低",
      detail: volt12AlertDetail(status.volt12),
      time: now,
    });
  }
  return alerts;
}

/** 模拟充电推进：每 10 分钟真实时间 +1% 电量 */
function evolveCharging(status: VehicleStatus) {
  if (!status.charging.active || status.batteryPercent === null) return;
  const now = Date.now();
  const elapsed = now - status.updatedAt;
  const stepMs = 10 * 60 * 1000;
  if (elapsed < stepMs) return;

  const steps = Math.floor(elapsed / stepMs);
  const target = status.charging.targetPercent ?? 100;
  const oldPercent = status.batteryPercent;
  // 按当前电量与续航的比例推算满电续航，兼容插混与纯电不同电池容量
  const kmPerPercent =
    status.evRangeKm !== null && oldPercent > 0
      ? status.evRangeKm / oldPercent
      : 1.23;
  let percent = oldPercent + steps;
  let remain = status.charging.remainingMin;
  if (remain !== null) remain = Math.max(0, remain - steps * 2);

  if (percent >= target) {
    percent = target;
    status.charging.active = false;
    status.charging.complete = true;
    status.charging.powerKw = null;
    status.charging.remainingMin = null;
  } else {
    status.charging.remainingMin = remain;
    status.charging.powerKw = Math.round((6.2 + Math.random() * 1.2) * 10) / 10;
  }
  status.batteryPercent = percent;
  status.evRangeKm = Math.round(percent * kmPerPercent * 10) / 10;
}

/** 演示行程地点（插混车） */
const PHEV_PLACES = [
  "上海市嘉定区安亭镇墨玉南路",
  "上海市嘉定区曹安公路",
  "上海虹桥火车站 P5 停车场",
  "上海市闵行区虹桥天地",
  "上海市徐汇区徐家汇中心",
  "上海市浦东新区张江高科",
  "昆山市花桥镇绿地大道",
  "苏州市工业园区星湖街",
];

/** 演示行程地点（纯电车） */
const BEV_PLACES = [
  "上海市黄浦区人民大道",
  "上海市浦东新区陆家嘴环路",
  "上海市浦东新区世纪公园",
  "上海市浦东新区张江路",
  "上海虹桥国际机场 T2",
  "上海迪士尼度假区",
  "上海市徐汇区漕河泾开发区",
];

function hashText(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 根据日期确定性生成演示行程（同一天多次打开结果一致） */
function buildMockTrips(
  vehicle: VehicleInfo,
  startDate: string,
  endDate: string,
): TripRecord[] {
  const places = vehicle.powertrain === "BEV" ? BEV_PLACES : PHEV_PLACES;
  const out: TripRecord[] = [];
  for (const date of listDateKeys(startDate, endDate)) {
    const d = parseDateKey(date);
    if (!d) continue;
    // 演示：每 5 天安排一天无行驶记录，用于展示日历圆点差异
    if (d.getDate() % 5 === 0) continue;
    const h = hashText(`${vehicle.id}|${date}`);
    const tripCount = 1 + (h % 3);
    let cursorMin = 7 * 60 + 20 + (h % 110);
    let placeIdx = h % places.length;
    for (let i = 0; i < tripCount; i++) {
      const s = hashText(`${vehicle.id}|${date}|${i}`);
      const startMin = cursorMin;
      const durationMin = 14 + (s % 36);
      const endMin = startMin + durationMin;
      cursorMin = endMin + 35 + (s % 90);
      const startAddr = places[placeIdx % places.length];
      placeIdx = (placeIdx + 1 + (s % 3)) % places.length;
      if (places[placeIdx % places.length] === startAddr) {
        placeIdx = (placeIdx + 1) % places.length;
      }
      const endAddr = places[placeIdx % places.length];
      const dist = Math.round((3.8 + (s % 280) / 10) * 10) / 10;
      const startTime = new Date(
        d.getFullYear(),
        d.getMonth(),
        d.getDate(),
        Math.floor(startMin / 60),
        startMin % 60,
      ).getTime();
      const endTime = new Date(
        d.getFullYear(),
        d.getMonth(),
        d.getDate(),
        Math.floor(endMin / 60),
        endMin % 60,
      ).getTime();
      let ev: number | null = dist;
      let fuel: number | null = 0;
      if (vehicle.powertrain === "PHEV") {
        const evShare = (s % 5) / 4;
        ev = Math.round(dist * evShare * 10) / 10;
        fuel = Math.round((dist - ev) * 10) / 10;
      } else if (vehicle.powertrain === "ICE") {
        ev = 0;
        fuel = dist;
      }
      out.push({
        id: `mock-${vehicle.id}-${date}-${i}`,
        date,
        startTime,
        endTime,
        distanceKm: dist,
        startAddress: startAddr,
        endAddress: endAddr,
        startLat: null,
        startLng: null,
        endLat: null,
        endLng: null,
        evDistanceKm: ev,
        fuelDistanceKm: fuel,
      });
    }
  }
  return out;
}

/** 将一条控制指令作用到状态上（返回是否识别） */
function applyCommand(status: VehicleStatus, cmd: ControlCommand): boolean {
  const setWindows = (pos: "closed" | "vent" | "open") => {
    status.windows = { fl: pos, fr: pos, rl: pos, rr: pos };
  };
  switch (cmd.action) {
    case "lock":
      status.locked = true;
      break;
    case "unlock":
      status.locked = false;
      break;
    case "trunkOpen":
      status.trunkOpen = true;
      break;
    case "trunkClose":
      status.trunkOpen = false;
      break;
    case "findCar":
      break;
    case "windowsClose":
      setWindows("closed");
      break;
    case "windowsVent":
      setWindows("vent");
      break;
    case "windowsOpen":
      setWindows("open");
      break;
    case "sunroofClose":
      status.sunroof = "closed";
      break;
    case "sunroofOpen":
      status.sunroof = "open";
      break;
    case "sunroofTilt":
      status.sunroof = "tilt";
      break;
    case "engineOn":
      status.engineOn = true;
      break;
    case "engineOff":
      status.engineOn = false;
      break;
    case "climateOn":
      status.climate.on = true;
      status.climate.mode = "cool";
      break;
    case "climateOff":
      status.climate.on = false;
      status.climate.mode = "off";
      break;
    case "setClimateTemp":
      if (cmd.temperature !== undefined) {
        status.climate.targetTempC = Math.round(cmd.temperature * 2) / 2;
        // 与云端 airControlType=1 保持一致：关机状态下设定温度会同时开启空调
        if (!status.climate.on) {
          status.climate.on = true;
          status.climate.mode = "cool";
        } else if (cmd.temperature <= 21) {
          status.climate.mode = "cool";
        }
      }
      break;
    case "defrostFrontOn":
      status.defrostFront = true;
      break;
    case "defrostFrontOff":
      status.defrostFront = false;
      break;
    case "defrostRearOn":
      status.defrostRear = true;
      break;
    case "defrostRearOff":
      status.defrostRear = false;
      break;
    case "seatHeat":
      status.seatHeat[cmd.seat ?? "driver"] = cmd.level ?? 0;
      // 座椅加热与通风互斥
      if ((cmd.level ?? 0) > 0) status.seatVent[cmd.seat ?? "driver"] = 0;
      break;
    case "seatVent":
      status.seatVent[cmd.seat ?? "driver"] = cmd.level ?? 0;
      if ((cmd.level ?? 0) > 0) status.seatHeat[cmd.seat ?? "driver"] = 0;
      break;
    case "steeringHeatOn":
      status.steeringWheelHeat = true;
      break;
    case "steeringHeatOff":
      status.steeringWheelHeat = false;
      break;
    case "airPurifyOn":
      status.airPurifier = true;
      break;
    case "airPurifyOff":
      status.airPurifier = false;
      break;
    case "quickHeatOn":
      status.climate.on = true;
      status.climate.mode = "heat";
      status.climate.targetTempC = 30;
      break;
    case "quickHeatOff":
      status.climate.on = false;
      status.climate.mode = "off";
      break;
    case "quickCoolOn":
      status.climate.on = true;
      status.climate.mode = "cool";
      status.climate.targetTempC = 18;
      break;
    case "quickCoolOff":
      status.climate.on = false;
      status.climate.mode = "off";
      break;
    case "chargeStart":
      status.charging.active = true;
      status.charging.complete = false;
      status.charging.mode = "ac";
      status.charging.powerKw = 6.5;
      status.charging.remainingMin = 120;
      break;
    case "chargeStop":
      status.charging.active = false;
      status.charging.powerKw = null;
      status.charging.remainingMin = null;
      break;
    case "sentinelOn":
      status.sentinelOn = true;
      break;
    case "sentinelOff":
      status.sentinelOn = false;
      break;
    case "chargeScheduleOn":
    case "chargeScheduleOff":
      // 演示模式不模拟定时任务，仅记录指令
      break;
    default:
      return false;
  }
  return true;
}

const COMMAND_LABELS: Record<string, string> = {
  lock: "上锁",
  unlock: "解锁",
  trunkOpen: "打开后备箱",
  trunkClose: "关闭后备箱",
  findCar: "寻车",
  windowsClose: "关闭车窗",
  windowsVent: "车窗通风",
  windowsOpen: "打开车窗",
  sunroofClose: "关闭天窗",
  sunroofOpen: "打开天窗",
  sunroofTilt: "天窗翘起",
  engineOn: "启动发动机",
  engineOff: "熄火",
  climateOn: "开启空调",
  climateOff: "关闭空调",
  setClimateTemp: "设置空调温度",
  defrostFrontOn: "开启前除霜",
  defrostFrontOff: "关闭前除霜",
  defrostRearOn: "开启后除霜",
  defrostRearOff: "关闭后除霜",
  seatHeat: "座椅加热",
  seatVent: "座椅通风",
  steeringHeatOn: "方向盘加热开",
  steeringHeatOff: "方向盘加热关",
  airPurifyOn: "空气净化开",
  airPurifyOff: "空气净化关",
  quickHeatOn: "快速升温",
  quickHeatOff: "关闭快速升温",
  quickCoolOn: "快速降温",
  quickCoolOff: "关闭快速降温",
  chargeStart: "开始充电",
  chargeStop: "停止充电",
  sentinelOn: "开启哨兵模式",
  sentinelOff: "关闭哨兵模式",
  chargeScheduleOn: "设置预约充电",
  chargeScheduleOff: "关闭预约充电",
};

export class MockAdapter implements VehicleAdapter {
  readonly type = "mock" as const;
  readonly name = "演示模式";
  readonly description = "本地模拟车辆，无需账号即可体验全部车控功能";
  readonly requiresAuth = false;
  private store: MockStore = loadStore();

  private persist() {
    saveStore(this.store);
  }

  async login(creds: LoginCredentials): Promise<LoginResult> {
    await sleep(200);
    return {
      ok: true,
      message: creds.nickname ? `欢迎，${creds.nickname}` : "已进入演示模式",
    };
  }

  async logout(): Promise<void> {
    /* 演示模式保留本地数据 */
  }

  async listVehicles(): Promise<VehicleInfo[]> {
    await sleep(120);
    return this.store.vehicles.map((v) => ({ ...v }));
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
      charging: vehicle.powertrain === "BEV" || vehicle.powertrain === "PHEV",
      fuel: vehicle.powertrain !== "BEV",
      sentinel: true,
      chargeSchedule: vehicle.powertrain !== "ICE",
    };
  }

  async getStatus(vehicle: VehicleInfo): Promise<VehicleStatus> {
    await sleep(260);
    const status = this.store.statuses[vehicle.id];
    if (!status) throw new Error("演示车辆不存在");
    // 兼容旧版本本地存储：补齐新增的开关状态
    status.sentinelOn = status.sentinelOn ?? false;
    evolveCharging(status);
    status.alerts = buildAlerts(status, vehicle);
    return JSON.parse(JSON.stringify(status)) as VehicleStatus;
  }

  async getLocation(vehicle: VehicleInfo): Promise<LocationInfo | null> {
    await sleep(200);
    const loc = this.store.statuses[vehicle.id]?.location;
    if (!loc) return null;
    return { ...loc, updatedAt: Date.now(), ageSec: 0 };
  }

  async getTrips(
    vehicle: VehicleInfo,
    startDate: string,
    endDate: string,
  ): Promise<TripRecord[]> {
    await sleep(320);
    return buildMockTrips(vehicle, startDate, endDate);
  }

  async getTripStats(vehicle: VehicleInfo): Promise<TripStats> {
    await sleep(280);
    const status = this.store.statuses[vehicle.id];
    if (!status) throw new Error("演示车辆不存在");
    const totalKm = status.odometerKm;
    const updatedAt = Date.now();
    if (vehicle.powertrain === "BEV") {
      // 纯电车：保养里程模拟「云端查询不到」，用于体验手动录入
      return {
        totalKm,
        evKm: totalKm,
        hybridKm: 0,
        maintenanceKm: null,
        maintenanceDate: null,
        updatedAt,
      };
    }
    if (vehicle.powertrain === "ICE") {
      return {
        totalKm,
        evKm: 0,
        hybridKm: totalKm,
        maintenanceKm: null,
        maintenanceDate: null,
        updatedAt,
      };
    }
    // 插混车：演示云端可查到上次保养里程（10000 km）
    const evKm = totalKm !== null ? Math.round(totalKm * 0.42 * 10) / 10 : null;
    const hybridKm =
      totalKm !== null && evKm !== null
        ? Math.round((totalKm - evKm) * 10) / 10
        : null;
    return {
      totalKm,
      evKm,
      hybridKm,
      maintenanceKm: 10000,
      maintenanceDate: updatedAt - 96 * 86400000,
      updatedAt,
    };
  }

  async sendCommand(
    vehicle: VehicleInfo,
    command: ControlCommand,
  ): Promise<CommandResult> {
    // 模拟车辆网络延迟
    await sleep(500 + Math.random() * 500);
    const status = this.store.statuses[vehicle.id];
    if (!status) {
      return { ok: false, message: "演示车辆不存在" };
    }
    const recognized = applyCommand(status, command);
    if (!recognized) {
      return { ok: false, message: "演示模式暂不支持该指令" };
    }
    status.updatedAt = Date.now();
    status.alerts = buildAlerts(status, vehicle);
    this.persist();

    const label = COMMAND_LABELS[command.action] ?? command.action;
    const extra =
      command.action === "setClimateTemp" ? ` ${command.temperature}°C` : "";
    const text = `${label}${extra}`;
    this.store.logs.unshift({
      id: uid("log-"),
      vehicleId: vehicle.id,
      text,
      ok: true,
      time: status.updatedAt,
    });
    this.store.logs = this.store.logs.slice(0, 50);
    this.persist();
    return {
      ok: true,
      code: "0000",
      message: `${text} 指令已发送`,
      deviceAck: true,
    };
  }

  /** 获取演示模式下的指令记录 */
  getLogs(vehicleId: string): MockLog[] {
    return this.store.logs.filter((l) => l.vehicleId === vehicleId);
  }

  /** 重置演示数据 */
  async reset(): Promise<void> {
    this.store = createDefaultStore();
    this.persist();
  }
}

export const mockAdapter = new MockAdapter();
