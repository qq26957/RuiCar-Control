import { defineStore } from "pinia";
import {
  evaluateMaintenance,
  type MaintenanceEvaluation,
  type MaintenanceRecord,
  type MaintenanceSource,
} from "@/services/maintenance-policy";
import type { VehicleInfo } from "@/types/vehicle";
import { parseDateKey, toDateKey } from "@/utils/dates";
import { storage } from "@/utils/storage";

const STORAGE_KEY = "chery:maintenance-records:v1";
const LEGACY_PREFIX = "chery:maintenance:";
const MAX_RECORDS_PER_VEHICLE = 30;
/** 本次运行内已尝试迁移过旧版保养里程的车辆 key */
const legacyMigrated = new Set<string>();

export function vehicleMaintenanceKey(
  vehicle: VehicleInfo | null | undefined,
): string {
  if (!vehicle) return "";
  return vehicle.vin || vehicle.id || "";
}

function normalizeOdometer(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0 || n > 2000000) return null;
  return Math.round(n * 10) / 10;
}

function sortRecordsDesc(list: MaintenanceRecord[]): MaintenanceRecord[] {
  return [...list].sort((a, b) => {
    if (a.dateKey !== b.dateKey) return a.dateKey < b.dateKey ? 1 : -1;
    return b.createdAt - a.createdAt;
  });
}

function normalizeRecord(raw: unknown): MaintenanceRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Partial<MaintenanceRecord>;
  if (typeof item.dateKey !== "string" || !parseDateKey(item.dateKey))
    return null;
  const odometerKm = normalizeOdometer(item.odometerKm);
  if (odometerKm === null) return null;
  const source: MaintenanceSource =
    item.source === "cloud" || item.source === "legacy"
      ? item.source
      : "manual";
  const createdAt =
    typeof item.createdAt === "number" && Number.isFinite(item.createdAt)
      ? item.createdAt
      : Date.now();
  const id =
    typeof item.id === "string" && item.id
      ? item.id
      : `m-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return { id, dateKey: item.dateKey, odometerKm, source, createdAt };
}

function normalizeRecordMap(
  value: unknown,
): Record<string, MaintenanceRecord[]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: Record<string, MaintenanceRecord[]> = {};
  for (const [key, list] of Object.entries(value as Record<string, unknown>)) {
    if (!key || !Array.isArray(list)) continue;
    const records: MaintenanceRecord[] = [];
    for (const raw of list) {
      const record = normalizeRecord(raw);
      if (record) records.push(record);
    }
    if (records.length) {
      result[key] = sortRecordsDesc(records).slice(0, MAX_RECORDS_PER_VEHICLE);
    }
  }
  return result;
}

export interface AddMaintenanceResult {
  ok: boolean;
  added: boolean;
  message: string;
  record?: MaintenanceRecord;
}

export const useMaintenanceStore = defineStore("maintenance", {
  state: () => ({
    recordsByVehicle: {} as Record<string, MaintenanceRecord[]>,
    hydrated: false,
  }),
  actions: {
    async hydrate() {
      if (this.hydrated) return;
      const saved = await storage.get<unknown>(STORAGE_KEY, {});
      this.recordsByVehicle = normalizeRecordMap(saved);
      this.hydrated = true;
    },

    async persist() {
      await storage.set(STORAGE_KEY, this.recordsByVehicle);
    },

    /** 某车辆的保养记录（按保养日期倒序） */
    recordsFor(vehicle: VehicleInfo | null | undefined): MaintenanceRecord[] {
      const key = vehicleMaintenanceKey(vehicle);
      if (!key) return [];
      return this.recordsByVehicle[key] ?? [];
    },

    /** 按车型政策评估当前车辆的保养到期状态 */
    evaluate(
      vehicle: VehicleInfo | null | undefined,
      currentOdometerKm: number | null,
    ): MaintenanceEvaluation | null {
      if (!vehicle) return null;
      return evaluateMaintenance(
        vehicle,
        this.recordsFor(vehicle),
        currentOdometerKm,
      );
    },

    /** 新增保养记录（同日期同里程视为重复，不重复写入）；保存后自动顺延下次保养并取消提醒 */
    async addRecord(
      vehicle: VehicleInfo | null | undefined,
      input: {
        dateKey: string;
        odometerKm: number;
        source?: MaintenanceSource;
      },
    ): Promise<AddMaintenanceResult> {
      const key = vehicleMaintenanceKey(vehicle);
      if (!key) return { ok: false, added: false, message: "当前没有可用车辆" };
      if (!parseDateKey(input.dateKey)) {
        return { ok: false, added: false, message: "请选择有效的保养日期" };
      }
      const odometerKm = normalizeOdometer(input.odometerKm);
      if (odometerKm === null) {
        return {
          ok: false,
          added: false,
          message: "请输入有效的保养里程（km）",
        };
      }
      if (!this.hydrated) await this.hydrate();

      const list = this.recordsByVehicle[key] ?? [];
      const duplicate = list.find(
        (r) =>
          r.dateKey === input.dateKey &&
          Math.abs(r.odometerKm - odometerKm) < 0.1,
      );
      if (duplicate) {
        return {
          ok: true,
          added: false,
          message: "该保养记录已存在",
          record: duplicate,
        };
      }

      const record: MaintenanceRecord = {
        id: `m-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        dateKey: input.dateKey,
        odometerKm,
        source: input.source ?? "manual",
        createdAt: Date.now(),
      };
      const next = sortRecordsDesc([record, ...list]).slice(
        0,
        MAX_RECORDS_PER_VEHICLE,
      );
      this.recordsByVehicle = { ...this.recordsByVehicle, [key]: next };
      await this.persist();
      await this.syncLegacyKey(key, next);
      return { ok: true, added: true, message: "保养记录已保存", record };
    },

    async removeRecord(
      vehicle: VehicleInfo | null | undefined,
      id: string,
    ): Promise<boolean> {
      const key = vehicleMaintenanceKey(vehicle);
      if (!key || !id) return false;
      const list = this.recordsByVehicle[key] ?? [];
      const next = list.filter((r) => r.id !== id);
      if (next.length === list.length) return false;
      if (next.length) {
        this.recordsByVehicle = { ...this.recordsByVehicle, [key]: next };
      } else {
        const rest = { ...this.recordsByVehicle };
        delete rest[key];
        this.recordsByVehicle = rest;
      }
      await this.persist();
      await this.syncLegacyKey(key, next);
      return true;
    },

    /**
     * 导入云端查询到的保养记录（行驶统计接口返回的 maintenanceKm / maintenanceDate）。
     * 云端缺少保养日期时不自动导入，仅返回结果提示。
     */
    async importCloudRecord(
      vehicle: VehicleInfo | null | undefined,
      maintenanceKm: number | null,
      maintenanceDate: number | null,
    ): Promise<AddMaintenanceResult> {
      const odometerKm = normalizeOdometer(maintenanceKm);
      if (odometerKm === null) {
        return {
          ok: false,
          added: false,
          message: "云端暂未查询到保养里程记录",
        };
      }
      if (
        typeof maintenanceDate !== "number" ||
        !Number.isFinite(maintenanceDate) ||
        maintenanceDate <= 0
      ) {
        return {
          ok: false,
          added: false,
          message: `云端仅有保养里程 ${Math.round(odometerKm).toLocaleString("zh-CN")} km，请补充保养日期后手动保存`,
        };
      }
      return this.addRecord(vehicle, {
        dateKey: toDateKey(maintenanceDate),
        odometerKm,
        source: "cloud",
      });
    },

    /**
     * 兼容旧版行驶统计页的本地保养里程缓存：chery:maintenance:${vin || id} = { odometerKm, savedAt }。
     * 仅在该车辆尚无保养记录时迁移为一条历史记录。
     */
    async migrateLegacy(vehicle: VehicleInfo | null | undefined) {
      const key = vehicleMaintenanceKey(vehicle);
      if (!key) return;
      if (!this.hydrated) await this.hydrate();
      if (legacyMigrated.has(key)) return;
      legacyMigrated.add(key);
      if ((this.recordsByVehicle[key] ?? []).length) return;
      const legacy = await storage.get<{
        odometerKm?: unknown;
        savedAt?: unknown;
      } | null>(`${LEGACY_PREFIX}${key}`, null);
      if (!legacy) return;
      const odometerKm = normalizeOdometer(legacy.odometerKm);
      if (odometerKm === null) return;
      const savedAt =
        typeof legacy.savedAt === "number" && Number.isFinite(legacy.savedAt)
          ? legacy.savedAt
          : Date.now();
      const record: MaintenanceRecord = {
        id: `legacy-${key}`,
        dateKey: toDateKey(savedAt),
        odometerKm,
        source: "legacy",
        createdAt: savedAt,
      };
      this.recordsByVehicle = { ...this.recordsByVehicle, [key]: [record] };
      await this.persist();
    },

    /** 同步写到旧版 TripsView 使用的本地 key，保持两个页面的「上次保养里程」一致 */
    async syncLegacyKey(key: string, records: MaintenanceRecord[]) {
      const latest = sortRecordsDesc(records)[0];
      if (!latest) {
        await storage.remove(`${LEGACY_PREFIX}${key}`);
        return;
      }
      await storage.set(`${LEGACY_PREFIX}${key}`, {
        odometerKm: latest.odometerKm,
        savedAt: latest.createdAt,
      });
    },
  },
});
