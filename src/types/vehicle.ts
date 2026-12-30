/** 动力类型：纯电 / 插混 / 燃油 */
export type Powertrain = "BEV" | "PHEV" | "ICE";

/** 车窗位置 */
export type WindowPos = "closed" | "vent" | "open";
/** 天窗位置 */
export type SunroofPos = "closed" | "tilt" | "open";
/** 空调模式 */
export type ClimateMode = "off" | "cool" | "heat" | "auto";
/** 充电接口类型 */
export type ChargeMode = "none" | "ac" | "dc";
/** 胎压状态（间接式 TPMS 只有状态没有数值） */
export type TyreStatus = "normal" | "low" | "incompatible" | "unknown";
export type AlertLevel = "info" | "warn" | "danger";

export interface VehicleInfo {
  id: string;
  vin: string;
  name: string;
  brand: string;
  model: string;
  plate: string;
  color: string;
  image?: string;
  powertrain: Powertrain;
  deviceSn: string;
  year?: number;
}

export interface DoorState {
  fl: boolean;
  fr: boolean;
  rl: boolean;
  rr: boolean;
}

export interface WindowState {
  fl: WindowPos;
  fr: WindowPos;
  rl: WindowPos;
  rr: WindowPos;
}

/** 座椅档位：0 关闭，1 低，2 中，3 高 */
export interface SeatState {
  driver: number;
  passenger: number;
}

export interface TyreInfo {
  pressureKpa: number | null;
  status: TyreStatus;
}

export interface TyreSet {
  fl: TyreInfo;
  fr: TyreInfo;
  rl: TyreInfo;
  rr: TyreInfo;
}

export interface ClimateState {
  on: boolean;
  mode: ClimateMode;
  targetTempC: number;
}

export interface ChargingState {
  active: boolean;
  complete: boolean;
  mode: ChargeMode;
  powerKw: number | null;
  remainingMin: number | null;
  targetPercent: number | null;
}

export interface LocationInfo {
  lat: number;
  lng: number;
  address?: string;
  updatedAt: number;
  ageSec?: number;
  moving?: boolean;
}

export interface VehicleAlert {
  id: string;
  level: AlertLevel;
  title: string;
  detail?: string;
  time: number;
}

export interface VehicleStatus {
  online: boolean;
  updatedAt: number;
  batteryPercent: number | null;
  evRangeKm: number | null;
  fuelPercent: number | null;
  fuelRangeKm: number | null;
  odometerKm: number | null;
  outsideTempC: number | null;
  cabinTempC: number | null;
  volt12: number | null;
  speedKmh: number | null;
  doors: DoorState;
  windows: WindowState;
  sunroof: SunroofPos;
  trunkOpen: boolean;
  engineOn: boolean;
  locked: boolean;
  climate: ClimateState;
  seatHeat: SeatState;
  seatVent: SeatState;
  steeringWheelHeat: boolean;
  defrostFront: boolean;
  defrostRear: boolean;
  airPurifier: boolean;
  charging: ChargingState;
  tyres: TyreSet;
  alerts: VehicleAlert[];
  location: LocationInfo | null;
  /** 哨兵模式：null / undefined 表示云端未返回（状态待确认） */
  sentinelOn?: boolean | null;
}

export interface VehicleCapabilities {
  sunroof: boolean;
  seatHeat: boolean;
  seatVent: boolean;
  steeringWheelHeat: boolean;
  airPurifier: boolean;
  quickClimate: boolean;
  engine: boolean;
  charging: boolean;
  fuel: boolean;
  /** 哨兵模式（NTSP 协议 / DTSP 验证阶段） */
  sentinel?: boolean;
  /** 预约充电（NTSP 协议，实验性） */
  chargeSchedule?: boolean;
}

/** 单段行程记录（起点 → 终点） */
export interface TripRecord {
  id: string;
  /** 所属日期（本地时区 YYYY-MM-DD） */
  date: string;
  /** 出发时间（ms）；仅日汇总记录时为 null */
  startTime: number | null;
  /** 到达时间（ms）；仅日汇总记录时为 null */
  endTime: number | null;
  /** 行程里程（km） */
  distanceKm: number;
  /** 出发地地址（云端上报，或原生逆地理解析结果） */
  startAddress?: string;
  /** 目的地地址 */
  endAddress?: string;
  startLat?: number | null;
  startLng?: number | null;
  endLat?: number | null;
  endLng?: number | null;
  /** 纯电里程（km，若行程接口上报） */
  evDistanceKm?: number | null;
  /** 混动里程（km，若行程接口上报） */
  fuelDistanceKm?: number | null;
  /** 仅当日汇总、无起止明细时标记 */
  summaryOnly?: boolean;
}

/** 历史行驶统计 */
export interface TripStats {
  /** 历史总行驶里程（km） */
  totalKm: number | null;
  /** 纯电行驶里程（km） */
  evKm: number | null;
  /** 混动 / 燃油行驶里程（km） */
  hybridKm: number | null;
  /** 上次保养时的累计里程（km，云端查询结果） */
  maintenanceKm: number | null;
  /** 上次保养日期（ms） */
  maintenanceDate: number | null;
  /** 统计查询时间（ms） */
  updatedAt: number;
}
