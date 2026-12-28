import { defineStore } from "pinia";
import type { EnergyNotice, EnergyNoticeInput } from "./notices";
import { useNoticesStore } from "./notices";
import { useSessionStore } from "./session";
import { useSettingsStore } from "./settings";
import { useVehicleStore } from "./vehicle";

/** 电量 / 油量告警阈值（低于该值触发） */
export const ENERGY_BATTERY_THRESHOLD = 10;
export const ENERGY_FUEL_THRESHOLD = 5;

/** 信息框闪烁 3 次的持续时间（CSS 动画 0.72s × 3） */
const FLASH_DURATION_MS = 2600;

/**
 * 本次 App 启动（页面加载）内已检查过的车辆 ID。
 * 仅在首次查询到车辆状态时评估一次能源告警，后续自动刷新 / 手动刷新不再重复弹窗。
 */
const evaluatedVehicleIds = new Set<string>();

let flashTimer: number | null = null;

export const useEnergyAlertStore = defineStore("energyAlert", {
  state: () => ({
    /** 首页能源告警弹窗是否显示 */
    popupVisible: false,
    /** 首页信息框是否正在闪烁告警 */
    flashing: false,
    /** 本次弹窗展示的告警消息 */
    popupNotices: [] as EnergyNotice[],
  }),
  actions: {
    /** 车辆状态首次就绪后调用：按当前提醒设置评估并触发能源告警 */
    async evaluate() {
      const settings = useSettingsStore();
      if (!settings.hydrated) return;
      const session = useSessionStore();
      const vehicle = useVehicleStore();
      const current = session.currentVehicle;
      const status = vehicle.status;
      if (!current || !status) return;
      if (evaluatedVehicleIds.has(current.id)) return;

      const isIce = (current.powertrain ?? "PHEV") === "ICE";
      const hasBatteryData = !isIce && status.batteryPercent !== null;
      const hasFuelData =
        (current.powertrain ?? "PHEV") !== "BEV" && status.fuelPercent !== null;
      // 尚未拿到能源数据时等待下一次状态更新，避免误判为“已检查”
      if (!hasBatteryData && !hasFuelData) return;
      evaluatedVehicleIds.add(current.id);

      if (settings.energyAlertMode === "none") return;

      const inputs: EnergyNoticeInput[] = [];
      if (
        hasBatteryData &&
        status.batteryPercent !== null &&
        status.batteryPercent < ENERGY_BATTERY_THRESHOLD
      ) {
        inputs.push({ kind: "battery", percent: status.batteryPercent });
      }
      if (
        hasFuelData &&
        status.fuelPercent !== null &&
        status.fuelPercent < ENERGY_FUEL_THRESHOLD
      ) {
        inputs.push({ kind: "fuel", percent: status.fuelPercent });
      }
      if (!inputs.length) return;

      const notices = useNoticesStore();
      const created = await notices.upsert(current, inputs);
      if (settings.energyAlertMode !== "popup") return;

      this.popupNotices = created;
      this.popupVisible = true;
      this.triggerFlash();
    },

    triggerFlash() {
      if (flashTimer !== null) {
        window.clearTimeout(flashTimer);
        flashTimer = null;
      }
      this.flashing = false;
      // 下一拍再置为 true，确保连续触发时 CSS 动画能够重新播放
      window.setTimeout(() => {
        this.flashing = true;
        flashTimer = window.setTimeout(() => {
          this.flashing = false;
          flashTimer = null;
        }, FLASH_DURATION_MS);
      }, 30);
    },

    dismissPopup() {
      this.popupVisible = false;
    },
  },
});
