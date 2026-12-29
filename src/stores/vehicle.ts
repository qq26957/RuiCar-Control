import { defineStore } from "pinia";
import type { CommandResult, ControlCommand } from "@/types/adapter";
import type {
  LocationInfo,
  VehicleCapabilities,
  VehicleStatus,
} from "@/types/vehicle";
import { notifyControlCommands } from "@/services/controlNotify";
import { hapticSuccess, hapticTap, nativeToast } from "@/services/native";
import { sleep } from "@/utils/format";
import { storage } from "@/utils/storage";
import { useSessionStore } from "./session";
import { useSettingsStore } from "./settings";

function defaultCapabilities(): VehicleCapabilities {
  return {
    sunroof: true,
    seatHeat: true,
    seatVent: true,
    steeringWheelHeat: true,
    airPurifier: true,
    quickClimate: true,
    engine: true,
    charging: true,
    fuel: true,
  };
}

export interface ActivityLog {
  id: string;
  text: string;
  ok: boolean;
  time: number;
}

/** 操作记录本地持久化（保留近 7 天） */
const ACTIVITY_STORAGE_KEY = "chery:activity:v1";
export const ACTIVITY_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const ACTIVITY_MAX = 200;

function pruneActivity(list: unknown, now = Date.now()): ActivityLog[] {
  if (!Array.isArray(list)) return [];
  const cutoff = now - ACTIVITY_RETENTION_MS;
  const result: ActivityLog[] = [];
  const seen = new Set<string>();
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Partial<ActivityLog>;
    if (typeof item.text !== "string" || !item.text) continue;
    if (typeof item.time !== "number" || !Number.isFinite(item.time)) continue;
    if (item.time < cutoff) continue;
    const id =
      typeof item.id === "string" && item.id
        ? item.id
        : `${item.time}-${Math.random().toString(36).slice(2, 6)}`;
    if (seen.has(id)) continue;
    seen.add(id);
    result.push({
      id,
      text: item.text,
      ok: Boolean(item.ok),
      time: item.time,
    });
  }
  return result.sort((a, b) => b.time - a.time).slice(0, ACTIVITY_MAX);
}

export const useVehicleStore = defineStore("vehicle", {
  state: () => ({
    status: null as VehicleStatus | null,
    /** 当前 status 属于哪辆车：切换车辆后若不匹配则丢弃旧车数据 */
    statusVehicleId: null as string | null,
    capabilities: defaultCapabilities(),
    loading: false,
    refreshing: false,
    refreshingLocation: false,
    error: "",
    /** 最近一次指令执行状态（用于页面 loading 态） */
    busyAction: null as string | null,
    /** 操作记录（本地保存近 7 天） */
    activity: [] as ActivityLog[],
    activityHydrated: false,
    /** 账户下全部车辆的最新状态（消息中心跨车辆汇总告警用） */
    allStatuses: {} as Record<string, VehicleStatus>,
    statusesLoading: false,
  }),
  getters: {
    hasStatus: (state) => state.status !== null,
    online: (state) => state.status?.online ?? false,
    accountLabel: (state) =>
      state.status?.charging.active
        ? "充电中"
        : state.status?.engineOn
          ? "运行中"
          : "已驻车",
  },
  actions: {
    reset() {
      this.status = null;
      this.statusVehicleId = null;
      this.capabilities = defaultCapabilities();
      this.loading = false;
      this.refreshing = false;
      this.error = "";
      this.busyAction = null;
      this.allStatuses = {};
      this.statusesLoading = false;
      // 操作记录按近 7 天本地保存，退出登录不清空
    },

    /** 读取本地保存的近 7 天操作记录 */
    async hydrateActivity() {
      if (this.activityHydrated) return;
      const saved = await storage.get<unknown>(ACTIVITY_STORAGE_KEY, []);
      // 与当前内存中尚未落盘的记录合并后按 7 天窗口裁剪
      const merged = pruneActivity([
        ...(Array.isArray(saved) ? saved : []),
        ...this.activity,
      ]);
      this.activity = merged;
      this.activityHydrated = true;
      if (merged.length) await storage.set(ACTIVITY_STORAGE_KEY, merged);
    },

    pushActivity(text: string, ok: boolean) {
      const now = Date.now();
      this.activity = pruneActivity(
        [
          {
            id: `${now}-${Math.random().toString(36).slice(2, 6)}`,
            text,
            ok,
            time: now,
          },
          ...this.activity,
        ],
        now,
      );
      void storage.set(ACTIVITY_STORAGE_KEY, this.activity);
    },

    /** 清空近 7 天操作记录（同时清除本地存储） */
    async clearActivity() {
      this.activity = [];
      this.activityHydrated = true;
      await storage.set(ACTIVITY_STORAGE_KEY, []);
    },

    async loadCurrent(silent = false) {
      const session = useSessionStore();
      const vehicle = session.currentVehicle;
      const adapter = session.adapter;
      if (!vehicle) return;
      const targetId = vehicle.id;
      // 已切换到其他车辆：先清空上一辆车的车况，避免旧车状态被当成新车展示/误操作
      if (this.statusVehicleId && this.statusVehicleId !== targetId) {
        this.status = null;
        this.capabilities = defaultCapabilities();
        this.busyAction = null;
      }
      if (!silent) this.loading = true;
      this.error = "";
      try {
        const [caps, status] = await Promise.all([
          adapter.getCapabilities(vehicle),
          adapter.getStatus(vehicle),
        ]);
        // 请求期间又切换了车辆：丢弃这次结果，防止旧车数据覆盖新车
        if (session.currentVehicle?.id !== targetId) return;
        this.capabilities = caps;
        this.status = status;
        this.statusVehicleId = targetId;
      } catch (err: any) {
        if (session.currentVehicle?.id !== targetId) return;
        this.error = err?.message ?? "车辆状态获取失败";
        if (!silent) throw err;
      } finally {
        this.loading = false;
      }
    },

    async refresh() {
      if (this.refreshing || this.loading) return;
      this.refreshing = true;
      try {
        await this.loadCurrent(true);
        // 刷新时同步拉取一次定位（网关模式会返回最新位置）
        if (this.status && !this.status.location) {
          try {
            const loc = await useSessionStore().adapter.getLocation(
              useSessionStore().currentVehicle!,
            );
            if (loc && this.status) this.status.location = loc;
          } catch {
            /* 定位失败不影响状态刷新 */
          }
        }
      } finally {
        this.refreshing = false;
      }
    },

    /** 拉取账户下全部车辆状态：消息中心汇总所有车辆的告警 */
    async loadAccountStatuses(): Promise<void> {
      const session = useSessionStore();
      const vehicles = session.vehicles;
      if (!vehicles.length || this.statusesLoading) return;
      this.statusesLoading = true;
      try {
        const results = await Promise.allSettled(
          vehicles.map(async (v) => {
            const status = await session.adapter.getStatus(v);
            return [v.id, status] as const;
          }),
        );
        const next = { ...this.allStatuses };
        for (const result of results) {
          if (result.status === "fulfilled") {
            const [id, status] = result.value;
            next[id] = status;
          }
        }
        this.allStatuses = next;
      } finally {
        this.statusesLoading = false;
      }
    },

    async refreshLocation(): Promise<LocationInfo | null> {
      const session = useSessionStore();
      const vehicle = session.currentVehicle;
      if (!vehicle) return null;
      this.refreshingLocation = true;
      try {
        const loc = await session.adapter.getLocation(vehicle);
        if (loc && this.status) this.status.location = loc;
        return loc;
      } catch {
        return null;
      } finally {
        this.refreshingLocation = false;
      }
    },

    /** 执行远程控制指令 */
    async execute(command: ControlCommand): Promise<CommandResult> {
      const session = useSessionStore();
      const settings = useSettingsStore();
      const vehicle = session.currentVehicle;
      if (!vehicle) return { ok: false, message: "当前没有可用车辆" };

      this.busyAction = command.action;
      try {
        const result = await session.adapter.sendCommand(vehicle, {
          ...command,
          pin: settings.vehiclePin || undefined,
        });

        if (result.ok) {
          await hapticSuccess(settings.hapticEnabled);
          await nativeToast(result.message);
          if (settings.controlNotificationEnabled) {
            void notifyControlCommands(settings.vehicleDisplayName(vehicle), [
              command,
            ]);
          }
          // 车控状态回执有延迟：稍等片刻再刷新车辆状态
          await sleep(result.deviceAck ? 200 : 1200);
          await this.loadCurrent(true);
          this.pushActivity(result.message, true);
        } else {
          await hapticTap(settings.hapticEnabled);
          await nativeToast(result.message);
          this.pushActivity(result.message, false);
        }
        return result;
      } catch (err: any) {
        const message = err?.message ?? "指令发送失败";
        this.pushActivity(message, false);
        return { ok: false, message };
      } finally {
        this.busyAction = null;
      }
    },

    /**
     * 依次执行多条远程指令（组合车控）：前一条成功后再发下一条，
     * 遇到云端“已有指令正在下发（A00082）”时自动等待重试，全部结束后刷新一次状态。
     */
    async executeSequence(
      commands: ControlCommand[],
      pin?: string,
    ): Promise<CommandResult[]> {
      const session = useSessionStore();
      const settings = useSettingsStore();
      const vehicle = session.currentVehicle;
      if (!vehicle) return [{ ok: false, message: "当前没有可用车辆" }];
      if (commands.length === 0) return [];

      const results: CommandResult[] = [];
      let lastOk: CommandResult | null = null;
      this.busyAction = commands[0].action;
      try {
        for (let i = 0; i < commands.length; i += 1) {
          const command = commands[i];
          this.busyAction = command.action;
          let result: CommandResult = { ok: false, message: "指令发送失败" };
          // 云端受理后车辆执行需 10~30 秒，期间会返回 A00082，重试等待覆盖最长时间
          for (let attempt = 0; attempt < 11; attempt += 1) {
            try {
              result = await session.adapter.sendCommand(vehicle, {
                ...command,
                pin: pin ?? (settings.vehiclePin || undefined),
              });
            } catch (err: any) {
              result = { ok: false, message: err?.message ?? "指令发送失败" };
            }
            if (result.ok) break;
            const busyReject =
              result.code === "A00082" ||
              result.message.includes("已有指令正在下发");
            if (!busyReject || attempt === 10) break;
            await sleep(3000);
          }

          results.push(result);
          if (result.ok) {
            lastOk = result;
            await hapticSuccess(settings.hapticEnabled);
            await nativeToast(result.message);
            this.pushActivity(result.message, true);
          } else {
            await hapticTap(settings.hapticEnabled);
            await nativeToast(result.message);
            this.pushActivity(result.message, false);
          }
          // 组合指令中单条失败不阻断后续指令（例如开窗失败仍继续打开空调）
          if (i < commands.length - 1)
            await sleep(result.deviceAck ? 600 : 1500);
        }
        if (settings.controlNotificationEnabled) {
          const okCommands = commands.filter((_, index) => results[index]?.ok);
          if (okCommands.length > 0) {
            void notifyControlCommands(
              settings.vehicleDisplayName(vehicle),
              okCommands,
            );
          }
        }
        if (lastOk) {
          await sleep(lastOk.deviceAck ? 200 : 1200);
          await this.loadCurrent(true);
          // 真实车辆执行有 10~30 秒延迟，稍后再静默刷新两次让界面跟上实际状态
          if (!lastOk.deviceAck) {
            window.setTimeout(() => void this.loadCurrent(true), 8000);
            window.setTimeout(() => void this.loadCurrent(true), 20000);
          }
        } else {
          await this.loadCurrent(true);
        }
        return results;
      } finally {
        this.busyAction = null;
      }
    },

    async sendCommandSilent(command: ControlCommand): Promise<CommandResult> {
      const session = useSessionStore();
      const settings = useSettingsStore();
      const vehicle = session.currentVehicle;
      if (!vehicle) return { ok: false, message: "当前没有可用车辆" };
      return session.adapter.sendCommand(vehicle, {
        ...command,
        pin: settings.vehiclePin || undefined,
      });
    },
  },
});
