import { defineStore } from "pinia";
import type { DataSourceType } from "@/types/adapter";
import type { AlertLevel, TyreStatus, VehicleInfo } from "@/types/vehicle";
import { storage } from "@/utils/storage";
import { TYRE_LOW_KPA } from "@/utils/tyre";
import { useSettingsStore } from "./settings";

const STORAGE_KEY = "chery:energy-notices:v1";
const MAX_NOTICES = 30;

export type EnergyNoticeKind = "battery" | "fuel" | "tyre";

/** 胎压异常明细（轮位 + 当前气压），用于在告警消息中突出展示 */
export interface TyreAlertInfo {
  label: string;
  pressureKpa: number | null;
  status: TyreStatus;
}

export interface EnergyNotice {
  id: string;
  /** 生成该消息时的数据源：切换数据源后旧数据源的消息不再保留 */
  source: DataSourceType;
  vehicleId: string;
  vehicleName: string;
  vehiclePlate: string;
  kind: EnergyNoticeKind;
  level: AlertLevel;
  title: string;
  detail: string;
  percent: number;
  /** 告警阈值（电量 10% / 油量 5% / 胎压 190 kPa） */
  threshold: number;
  /** 胎压异常明细：具体轮位与当前气压（仅胎压消息使用） */
  tyres: TyreAlertInfo[];
  time: number;
  read: boolean;
}

export interface EnergyNoticeInput {
  kind: EnergyNoticeKind;
  percent?: number;
  /** 胎压异常等非百分比告警的补充描述 */
  detail?: string;
  /** 胎压异常明细：具体轮位与当前气压 */
  tyres?: TyreAlertInfo[];
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value * 10) / 10));
}

function buildNotice(
  vehicle: VehicleInfo,
  input: EnergyNoticeInput,
  time: number,
  source: DataSourceType,
): EnergyNotice {
  if (input.kind === "tyre") {
    return {
      id: `energy-${vehicle.id}-tyre`,
      source,
      vehicleId: vehicle.id,
      vehicleName: vehicle.name || "我的座驾",
      vehiclePlate: vehicle.plate || "",
      kind: "tyre",
      level: "danger",
      title: "轮胎气压异常",
      detail: input.detail || "检测到轮胎气压异常，请尽快检查胎压",
      percent: 0,
      threshold: TYRE_LOW_KPA,
      tyres: input.tyres ?? [],
      time,
      read: false,
    };
  }
  const percent = clampPercent(input.percent ?? 0);
  const isBattery = input.kind === "battery";
  return {
    id: `energy-${vehicle.id}-${input.kind}`,
    source,
    vehicleId: vehicle.id,
    vehicleName: vehicle.name || "我的座驾",
    vehiclePlate: vehicle.plate || "",
    kind: input.kind,
    level: isBattery ? "danger" : "warn",
    title: isBattery ? "动力电池电量过低" : "燃油油量过低",
    detail: isBattery
      ? `当前电量 ${percent}%，已低于 10% 安全阈值，建议尽快充电`
      : `当前油量 ${percent}%，已低于 5% 安全阈值，建议尽快加油`,
    percent,
    threshold: isBattery ? 10 : 5,
    tyres: [],
    time,
    read: false,
  };
}

function normalizeTyreAlerts(value: unknown): TyreAlertInfo[] {
  if (!Array.isArray(value)) return [];
  const result: TyreAlertInfo[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Partial<TyreAlertInfo>;
    if (typeof item.label !== "string" || !item.label) continue;
    const status: TyreStatus =
      item.status === "low" ||
      item.status === "incompatible" ||
      item.status === "normal" ||
      item.status === "unknown"
        ? item.status
        : "low";
    result.push({
      label: item.label,
      pressureKpa:
        typeof item.pressureKpa === "number" &&
        Number.isFinite(item.pressureKpa)
          ? item.pressureKpa
          : null,
      status,
    });
  }
  return result;
}

/** 兼容旧版本已持久化的胎压消息：从描述文字中还原轮位与气压 */
function parseTyreAlertsFromDetail(detail: string): TyreAlertInfo[] {
  if (!detail) return [];
  const result: TyreAlertInfo[] = [];
  const text = detail.replace(/，?请检查胎压.*$/, "");
  for (const raw of text.split("、")) {
    const part = raw.trim();
    const valueMatch = part.match(/^(左前|右前|左后|右后)\s+([\d.]+)\s*bar$/);
    if (valueMatch) {
      result.push({
        label: valueMatch[1],
        pressureKpa: Math.round(Number(valueMatch[2]) * 100),
        status: "low",
      });
      continue;
    }
    const stateMatch = part.match(/^(左前|右前|左后|右后)(监测异常|胎压偏低)/);
    if (stateMatch) {
      result.push({
        label: stateMatch[1],
        pressureKpa: null,
        status: stateMatch[2] === "监测异常" ? "incompatible" : "low",
      });
    }
  }
  return result;
}

function normalizeNotices(
  value: unknown,
  source: DataSourceType,
): EnergyNotice[] {
  if (!Array.isArray(value)) return [];
  const result: EnergyNotice[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Partial<EnergyNotice>;
    if (typeof item.id !== "string" || !item.id) continue;
    if (item.kind !== "battery" && item.kind !== "fuel" && item.kind !== "tyre")
      continue;
    // 仅保留当前数据源产生的消息；旧版本没有 source 字段的记录无法归属，直接丢弃
    if (item.source !== source) continue;
    const isTyre = item.kind === "tyre";
    if (
      !isTyre &&
      (typeof item.percent !== "number" || !Number.isFinite(item.percent))
    )
      continue;
    const isBattery = item.kind === "battery";
    const defaultLevel: AlertLevel = isTyre || isBattery ? "danger" : "warn";
    const level: AlertLevel =
      item.level === "danger" || item.level === "warn" || item.level === "info"
        ? item.level
        : defaultLevel;
    const defaultTitle = isTyre
      ? "轮胎气压异常"
      : isBattery
        ? "动力电池电量过低"
        : "燃油油量过低";
    const defaultThreshold = isTyre ? TYRE_LOW_KPA : isBattery ? 10 : 5;
    const detail = typeof item.detail === "string" ? item.detail : "";
    const tyreAlerts = isTyre ? normalizeTyreAlerts(item.tyres) : [];
    result.push({
      id: item.id,
      source: item.source,
      vehicleId: typeof item.vehicleId === "string" ? item.vehicleId : "",
      vehicleName:
        typeof item.vehicleName === "string" && item.vehicleName
          ? item.vehicleName
          : "我的座驾",
      vehiclePlate:
        typeof item.vehiclePlate === "string" ? item.vehiclePlate : "",
      kind: item.kind,
      level,
      title:
        typeof item.title === "string" && item.title
          ? item.title
          : defaultTitle,
      detail: typeof item.detail === "string" ? item.detail : "",
      percent: isTyre ? 0 : clampPercent(item.percent ?? 0),
      threshold:
        typeof item.threshold === "number" && Number.isFinite(item.threshold)
          ? item.threshold
          : defaultThreshold,
      tyres: isTyre
        ? tyreAlerts.length
          ? tyreAlerts
          : parseTyreAlertsFromDetail(detail)
        : [],
      time:
        typeof item.time === "number" && Number.isFinite(item.time)
          ? item.time
          : Date.now(),
      read: Boolean(item.read),
    });
  }
  return result.slice(0, MAX_NOTICES);
}

export const useNoticesStore = defineStore("notices", {
  state: () => ({
    notices: [] as EnergyNotice[],
    hydrated: false,
  }),
  getters: {
    unreadCount: (state) => state.notices.filter((n) => !n.read).length,
  },
  actions: {
    async hydrate() {
      if (this.hydrated) return;
      const settings = useSettingsStore();
      if (!settings.hydrated) await settings.hydrate();
      const saved = await storage.get<unknown>(STORAGE_KEY, []);
      const savedCount = Array.isArray(saved) ? saved.length : 0;
      // 只保留当前数据源的消息：切换数据源后旧数据源的告警不再展示
      this.notices = normalizeNotices(saved, settings.dataSource);
      this.hydrated = true;
      if (this.notices.length !== savedCount) await this.persist();
    },
    async persist() {
      await storage.set(STORAGE_KEY, this.notices);
    },
    /** 写入能源告警消息：同一车辆同一类型只保留一条，新触发时置顶并标为未读 */
    async upsert(vehicle: VehicleInfo, inputs: EnergyNoticeInput[]) {
      if (!inputs.length) return [] as EnergyNotice[];
      if (!this.hydrated) await this.hydrate();
      const settings = useSettingsStore();
      if (!settings.hydrated) await settings.hydrate();
      const source = settings.dataSource;
      const now = Date.now();
      const updated: EnergyNotice[] = [];
      let next = [...this.notices];
      for (const input of inputs) {
        const notice = buildNotice(vehicle, input, now, source);
        next = next.filter((n) => n.id !== notice.id && n.source === source);
        next.unshift(notice);
        updated.push(notice);
      }
      this.notices = next.slice(0, MAX_NOTICES);
      await this.persist();
      return updated;
    },
    async markRead(id: string) {
      const target = this.notices.find((n) => n.id === id);
      if (!target || target.read) return;
      target.read = true;
      await this.persist();
    },
    async clear() {
      if (!this.notices.length) return;
      this.notices = [];
      await this.persist();
    },
    /** 清空全部告警消息并删除本地存储（退出登录 / 切换数据源时调用） */
    async reset() {
      this.notices = [];
      this.hydrated = true;
      await storage.remove(STORAGE_KEY);
    },
  },
});
