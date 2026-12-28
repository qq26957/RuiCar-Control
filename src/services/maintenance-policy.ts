/**
 * 奇瑞官方保养规则（按车型 / 动力类型区分）与保养到期评估。
 *
 * 规则整理自奇瑞官网《新能源车售后服务承诺》、奇瑞风云官方保养宣传、
 * 各车型公开保养手册与 4S 店建议；不同年款 / 发动机配置可能略有差异，
 * 实际请以随车《用户保养手册》与授权服务店为准。
 */
import type { Powertrain, VehicleInfo } from "@/types/vehicle";
import { parseDateKey, toDateKey } from "@/utils/dates";

/** 时间先到：距下次保养 ≤ 10 天提醒 */
export const MAINTENANCE_TIME_THRESHOLD_DAYS = 10;
/** 里程先到：距下次保养 ≤ 100 km 提醒 */
export const MAINTENANCE_KM_THRESHOLD = 100;

export interface MaintenancePolicy {
  id: string;
  /** 适用车型说明 */
  label: string;
  /** 对应动力类型 */
  powertrain: Powertrain;
  /** 首保里程（km） */
  firstKm: number;
  /** 首保时间（月） */
  firstMonths: number;
  /** 常规保养间隔里程（km） */
  intervalKm: number;
  /** 常规保养间隔时间（月） */
  intervalMonths: number;
  /** 常规保养项目 */
  items: string[];
  /** 规则依据 */
  basis: string;
}

const BEV_POLICY: MaintenancePolicy = {
  id: "bev",
  label: "奇瑞纯电车型（QQ 冰淇淋 / 小蚂蚁 / 无界 Pro 等）",
  powertrain: "BEV",
  firstKm: 5000,
  firstMonths: 6,
  intervalKm: 10000,
  intervalMonths: 12,
  items: [
    "三电系统检查（动力电池 / 驱动电机 / 电控）",
    "底盘、制动系统与轮胎检查",
    "空调滤芯更换",
    "制动液、冷却液与 12V 蓄电池检查",
  ],
  basis:
    "奇瑞官网《新能源车售后服务承诺》：三电系统包修 8 年 / 16 万公里；纯电车型首保 5000 km 或 6 个月，此后每 10000 km 或 12 个月做一次三电与常规检查。",
};

const PHEV_POLICY: MaintenancePolicy = {
  id: "phev",
  label:
    "奇瑞插混 / 增程车型（风云 A8 / A9 / T9 / T10、瑞虎 8 PLUS 鲲鹏 e+ 等）",
  powertrain: "PHEV",
  firstKm: 5000,
  firstMonths: 6,
  intervalKm: 10000,
  intervalMonths: 12,
  items: [
    "更换机油、机油滤清器（发动机）",
    "三电系统检查（动力电池 / 电机 / 电控）",
    "空调滤芯更换",
    "制动系统与轮胎检查",
  ],
  basis:
    "奇瑞风云官方保养宣传：常规保养周期 10000 公里 / 一年一次，首保 5000 km 或 6 个月（免费）；插混三电系统包修 8 年 / 15 万公里（奇瑞官网《新能源车售后服务承诺》）。",
};

const TIGGO_ICE_POLICY: MaintenancePolicy = {
  id: "ice-tiggo",
  label: "瑞虎系列燃油车型（瑞虎 5x / 7 / 8 / 9、探索 06 等）",
  powertrain: "ICE",
  firstKm: 5000,
  firstMonths: 6,
  intervalKm: 5000,
  intervalMonths: 6,
  items: [
    "更换机油、机油滤清器",
    "检查空气滤芯与空调滤芯",
    "制动系统与轮胎换位",
    "灯光、底盘与全车油液检查",
  ],
  basis:
    "瑞虎 8 等瑞虎系列燃油车公开保养资料：首保 5000 km 或 6 个月（免费），常规保养 5000 km 或 6 个月；使用全合成机油可适当延长至 7500~10000 km，最长不超过 12 个月。",
};

const ARRIZO_ICE_POLICY: MaintenancePolicy = {
  id: "ice-arrizo",
  label: "艾瑞泽系列燃油车型（艾瑞泽 5 / 8、艾瑞泽 8 PRO 等）",
  powertrain: "ICE",
  firstKm: 5000,
  firstMonths: 6,
  intervalKm: 10000,
  intervalMonths: 12,
  items: [
    "更换全合成机油、机油滤清器",
    "检查空气滤芯与空调滤芯",
    "制动系统与轮胎换位",
    "灯光、底盘与全车油液检查",
  ],
  basis:
    "艾瑞泽 8 等艾瑞泽系列公开保养资料：首保 5000 km 或 6 个月（免费），首保后使用全合成机油可按 10000 km 或 12 个月保养。",
};

const ICE_DEFAULT_POLICY: MaintenancePolicy = {
  id: "ice-default",
  label: "其他奇瑞燃油车型",
  powertrain: "ICE",
  firstKm: 5000,
  firstMonths: 6,
  intervalKm: 5000,
  intervalMonths: 6,
  items: [
    "更换机油、机油滤清器",
    "检查空气滤芯与空调滤芯",
    "制动系统与轮胎检查",
    "灯光、底盘与全车油液检查",
  ],
  basis:
    "奇瑞燃油车型通用保养建议：首保 5000 km 或 6 个月（免费），常规保养 5000 km 或 6 个月。",
};

export const MAINTENANCE_POLICIES: ReadonlyArray<MaintenancePolicy> = [
  BEV_POLICY,
  PHEV_POLICY,
  TIGGO_ICE_POLICY,
  ARRIZO_ICE_POLICY,
  ICE_DEFAULT_POLICY,
];

/** 按车辆动力类型与车型名称匹配奇瑞保养政策 */
export function matchMaintenancePolicy(
  vehicle: VehicleInfo,
): MaintenancePolicy {
  const powertrain = vehicle.powertrain ?? "ICE";
  if (powertrain === "BEV") return BEV_POLICY;
  if (powertrain === "PHEV") return PHEV_POLICY;
  const text =
    `${vehicle.brand ?? ""} ${vehicle.name ?? ""} ${vehicle.model ?? ""}`.toUpperCase();
  if (/TIGGO|瑞虎|探索|欧萌达|OMODA|EXPLORER/.test(text))
    return TIGGO_ICE_POLICY;
  if (/ARRIZO|艾瑞泽/.test(text)) return ARRIZO_ICE_POLICY;
  return ICE_DEFAULT_POLICY;
}

export type MaintenanceSource = "manual" | "cloud" | "legacy";

export interface MaintenanceRecord {
  id: string;
  /** 保养日期（本地日期 YYYY-MM-DD） */
  dateKey: string;
  /** 保养时仪表里程（km） */
  odometerKm: number;
  /** 记录来源：手动录入 / 云端同步 / 历史本地记录迁移 */
  source: MaintenanceSource;
  createdAt: number;
}

export interface MaintenanceEvaluation {
  policy: MaintenancePolicy;
  hasRecord: boolean;
  lastRecord: MaintenanceRecord | null;
  /** 下次保养日期（YYYY-MM-DD） */
  nextDateKey: string | null;
  /** 下次保养里程（km） */
  nextOdometerKm: number | null;
  /** 距下次保养剩余天数（负数为已超期） */
  daysLeft: number | null;
  /** 距下次保养剩余里程（km，负数为已超出） */
  kmLeft: number | null;
  timeDue: boolean;
  kmDue: boolean;
  triggered: boolean;
  reason: "time" | "km" | "both" | null;
  overdue: boolean;
  /** 当前周期时间进度（0~100） */
  timeProgress: number | null;
  /** 当前周期里程进度（0~100） */
  kmProgress: number | null;
  currentOdometerKm: number | null;
}

/** 日期键加 N 个月（月末自动对齐到目标月最后一天） */
export function addMonthsToDateKey(key: string, months: number): string {
  const d = parseDateKey(key);
  if (!d) return key;
  const targetMonth = d.getMonth() + months;
  const lastDay = new Date(d.getFullYear(), targetMonth + 1, 0).getDate();
  return toDateKey(
    new Date(d.getFullYear(), targetMonth, Math.min(d.getDate(), lastDay)),
  );
}

function startOfDay(ts: number): number {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function clampProgress(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

/**
 * 评估当前车辆的保养到期状态：
 * - 以最近一次保养记录的日期 / 里程为起点，按车型政策推算下次保养；
 * - 时间剩余 ≤ 10 天或里程剩余 ≤ 100 km 即触发提醒；
 * - 新增保养记录后下次到期自动顺延，提醒随之取消。
 */
export function evaluateMaintenance(
  vehicle: VehicleInfo,
  records: MaintenanceRecord[],
  currentOdometerKm: number | null,
  now = Date.now(),
): MaintenanceEvaluation {
  const policy = matchMaintenancePolicy(vehicle);
  const currentOdo =
    typeof currentOdometerKm === "number" && Number.isFinite(currentOdometerKm)
      ? currentOdometerKm
      : null;
  const sorted = [...records].sort((a, b) => {
    if (a.dateKey !== b.dateKey) return a.dateKey < b.dateKey ? 1 : -1;
    return b.createdAt - a.createdAt;
  });
  const lastRecord = sorted[0] ?? null;
  if (!lastRecord) {
    return {
      policy,
      hasRecord: false,
      lastRecord: null,
      nextDateKey: null,
      nextOdometerKm: null,
      daysLeft: null,
      kmLeft: null,
      timeDue: false,
      kmDue: false,
      triggered: false,
      reason: null,
      overdue: false,
      timeProgress: null,
      kmProgress: null,
      currentOdometerKm: currentOdo,
    };
  }

  const nextDateKey = addMonthsToDateKey(
    lastRecord.dateKey,
    policy.intervalMonths,
  );
  const nextOdometerKm =
    Math.round((lastRecord.odometerKm + policy.intervalKm) * 10) / 10;
  const lastDate = parseDateKey(lastRecord.dateKey);
  const nextDate = parseDateKey(nextDateKey);
  const todayStart = startOfDay(now);
  const daysLeft = nextDate
    ? Math.round((nextDate.getTime() - todayStart) / 86400000)
    : null;
  const kmLeft =
    currentOdo !== null
      ? Math.round((nextOdometerKm - currentOdo) * 10) / 10
      : null;

  const timeDue =
    daysLeft !== null && daysLeft <= MAINTENANCE_TIME_THRESHOLD_DAYS;
  const kmDue = kmLeft !== null && kmLeft <= MAINTENANCE_KM_THRESHOLD;
  const triggered = timeDue || kmDue;
  const reason =
    timeDue && kmDue ? "both" : timeDue ? "time" : kmDue ? "km" : null;
  const overdue =
    (daysLeft !== null && daysLeft < 0) || (kmLeft !== null && kmLeft < 0);

  let timeProgress: number | null = null;
  if (lastDate && nextDate) {
    const total = nextDate.getTime() - lastDate.getTime();
    const elapsed = todayStart - lastDate.getTime();
    timeProgress = total > 0 ? clampProgress((elapsed / total) * 100) : 100;
  }
  let kmProgress: number | null = null;
  if (currentOdo !== null) {
    const elapsedKm = currentOdo - lastRecord.odometerKm;
    kmProgress = clampProgress((elapsedKm / policy.intervalKm) * 100);
  }

  return {
    policy,
    hasRecord: true,
    lastRecord,
    nextDateKey,
    nextOdometerKm,
    daysLeft,
    kmLeft,
    timeDue,
    kmDue,
    triggered,
    reason,
    overdue,
    timeProgress,
    kmProgress,
    currentOdometerKm: currentOdo,
  };
}

/** 剩余天数文案 */
export function maintenanceDaysText(daysLeft: number | null): string {
  if (daysLeft === null) return "时间未知";
  if (daysLeft < 0) return `已超期 ${Math.abs(daysLeft)} 天`;
  if (daysLeft === 0) return "今天到期";
  return `还剩 ${daysLeft} 天`;
}

/** 剩余里程文案 */
export function maintenanceKmText(kmLeft: number | null): string {
  if (kmLeft === null) return "里程未知";
  if (kmLeft < 0) return `已超出 ${Math.abs(Math.round(kmLeft))} km`;
  const rounded = Math.round(kmLeft);
  if (rounded === 0) return "里程已到";
  return `还剩 ${rounded} km`;
}

/** 提醒标题（用于消息中心 / 主动提示） */
export function maintenanceReminderTitle(ev: MaintenanceEvaluation): string {
  if (!ev.triggered) return "保养状态正常";
  if (ev.reason === "both") return "保养时间与里程均即将到期";
  if (ev.reason === "time") {
    if (ev.daysLeft !== null && ev.daysLeft < 0) return "保养时间已超期";
    if (ev.daysLeft === 0) return "今天需进行保养";
    return `距下次保养还有 ${ev.daysLeft} 天`;
  }
  if (ev.kmLeft !== null && ev.kmLeft < 0) return "保养里程已超期";
  const km = Math.max(0, Math.round(ev.kmLeft ?? 0));
  return km === 0 ? "保养里程已到" : `距下次保养还有 ${km} km`;
}

/** 提醒详情（时间 + 里程双维度说明） */
export function maintenanceReminderDetail(ev: MaintenanceEvaluation): string {
  if (!ev.hasRecord || !ev.lastRecord)
    return "尚未记录保养信息，请记录上次保养时间与里程";
  const timePart = `时间${maintenanceDaysText(ev.daysLeft)}`;
  const kmPart = `里程${maintenanceKmText(ev.kmLeft)}`;
  const nextParts: string[] = [];
  if (ev.nextDateKey) nextParts.push(ev.nextDateKey);
  if (ev.nextOdometerKm !== null) {
    nextParts.push(
      `${Math.round(ev.nextOdometerKm).toLocaleString("zh-CN")} km`,
    );
  }
  const nextText = nextParts.length
    ? `下次保养约 ${nextParts.join(" / ")}；`
    : "";
  return `${nextText}${timePart}，${kmPart}。`;
}
