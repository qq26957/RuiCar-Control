import { defineStore } from "pinia";
import type { AlertLevel, VehicleInfo } from "@/types/vehicle";
import { storage } from "@/utils/storage";
import { TYRE_LOW_KPA } from "@/utils/tyre";

const STORAGE_KEY = "chery:energy-notices:v1";
const MAX_NOTICES = 30;

export type EnergyNoticeKind = "battery" | "fuel" | "tyre";

export interface EnergyNotice {
  id: string;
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
  time: number;
  read: boolean;
}

export interface EnergyNoticeInput {
  kind: EnergyNoticeKind;
  percent?: number;
  /** 胎压异常等非百分比告警的补充描述 */
  detail?: string;
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value * 10) / 10));
}

function buildNotice(
  vehicle: VehicleInfo,
  input: EnergyNoticeInput,
  time: number,
): EnergyNotice {
  if (input.kind === "tyre") {
    return {
      id: `energy-${vehicle.id}-tyre`,
      vehicleId: vehicle.id,
      vehicleName: vehicle.name || "我的座驾",
      vehiclePlate: vehicle.plate || "",
      kind: "tyre",
      level: "danger",
      title: "轮胎气压异常",
      detail: input.detail || "检测到轮胎气压异常，请尽快检查胎压",
      percent: 0,
      threshold: TYRE_LOW_KPA,
      time,
      read: false,
    };
  }
  const percent = clampPercent(input.percent ?? 0);
  const isBattery = input.kind === "battery";
  return {
    id: `energy-${vehicle.id}-${input.kind}`,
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
    time,
    read: false,
  };
}

function normalizeNotices(value: unknown): EnergyNotice[] {
  if (!Array.isArray(value)) return [];
  const result: EnergyNotice[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Partial<EnergyNotice>;
    if (typeof item.id !== "string" || !item.id) continue;
    if (item.kind !== "battery" && item.kind !== "fuel" && item.kind !== "tyre")
      continue;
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
    result.push({
      id: item.id,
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
      const saved = await storage.get<unknown>(STORAGE_KEY, []);
      this.notices = normalizeNotices(saved);
      this.hydrated = true;
    },
    async persist() {
      await storage.set(STORAGE_KEY, this.notices);
    },
    /** 写入能源告警消息：同一车辆同一类型只保留一条，新触发时置顶并标为未读 */
    async upsert(vehicle: VehicleInfo, inputs: EnergyNoticeInput[]) {
      if (!inputs.length) return [] as EnergyNotice[];
      if (!this.hydrated) await this.hydrate();
      const now = Date.now();
      const updated: EnergyNotice[] = [];
      let next = [...this.notices];
      for (const input of inputs) {
        const notice = buildNotice(vehicle, input, now);
        next = next.filter((n) => n.id !== notice.id);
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
  },
});
