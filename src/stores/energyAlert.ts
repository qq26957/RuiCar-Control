import { defineStore } from "pinia";
import type { EnergyNotice, EnergyNoticeInput } from "./notices";
import { useNoticesStore } from "./notices";
import { useSessionStore } from "./session";
import { useSettingsStore } from "./settings";
import { useVehicleStore } from "./vehicle";
import type { VehicleInfo, VehicleStatus } from "@/types/vehicle";
import {
  getAbnormalTyres,
  tyreAlertDetail,
  tyreAlertSignature,
} from "@/utils/tyre";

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

/** 每辆车最近一次已生成消息的胎压异常签名（含轮胎位置与压力，状态变化时重新提醒） */
const tyreAlertSignatures = new Map<string, string>();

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
    /** 汇总单辆车的胎压 / 能源告警并写入消息中心，返回本次新增消息 */
    async collectVehicleNotices(
      current: VehicleInfo,
      status: VehicleStatus,
    ): Promise<EnergyNotice[]> {
      const settings = useSettingsStore();
      if (!settings.hydrated) return [];

      const notices = useNoticesStore();
      const freshNotices: EnergyNotice[] = [];

      // 胎压异常属于严重告警：不受「能源低量告警」设置限制，状态变化时生成对应消息
      const tyreSignature = tyreAlertSignature(status.tyres);
      const lastTyreSignature = tyreAlertSignatures.get(current.id) ?? "";
      if (tyreSignature && tyreSignature !== lastTyreSignature) {
        tyreAlertSignatures.set(current.id, tyreSignature);
        const created = await notices.upsert(current, [
          {
            kind: "tyre",
            detail: tyreAlertDetail(status.tyres),
            // 保存具体轮位与气压，供告警消息列表 / 弹窗突出展示
            tyres: getAbnormalTyres(status.tyres).map(({ label, info }) => ({
              label,
              pressureKpa: info.pressureKpa,
              status: info.status,
            })),
          },
        ]);
        freshNotices.push(...created);
      } else if (!tyreSignature && lastTyreSignature) {
        tyreAlertSignatures.delete(current.id);
      }

      // 能源低量告警：仅在首次拿到能源数据时按设置评估一次，后续自动刷新不重复弹窗
      if (!evaluatedVehicleIds.has(current.id)) {
        const isIce = (current.powertrain ?? "PHEV") === "ICE";
        const hasBatteryData = !isIce && status.batteryPercent !== null;
        const hasFuelData =
          (current.powertrain ?? "PHEV") !== "BEV" &&
          status.fuelPercent !== null;
        // 尚未拿到能源数据时等待下一次状态更新，避免误判为“已检查”
        if (hasBatteryData || hasFuelData) {
          evaluatedVehicleIds.add(current.id);
          if (settings.energyAlertMode !== "none") {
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
            if (inputs.length) {
              const created = await notices.upsert(current, inputs);
              freshNotices.push(...created);
            }
          }
        }
      }

      return freshNotices;
    },

    /** 车辆状态就绪后调用：生成告警消息，并按设置决定是否弹窗 */
    async evaluate() {
      const settings = useSettingsStore();
      const session = useSessionStore();
      const vehicleStore = useVehicleStore();
      const current = session.currentVehicle;
      const status = vehicleStore.status;
      if (!current || !status) return;

      const freshNotices = await this.collectVehicleNotices(current, status);
      if (settings.energyAlertMode !== "popup" || !freshNotices.length) return;

      this.popupNotices = freshNotices;
      this.popupVisible = true;
      this.triggerFlash();
    },

    /** 为其他车辆补生成告警消息（消息中心聚合多车时使用，不弹窗） */
    async syncVehicleNotices(vehicleInfo: VehicleInfo, status: VehicleStatus) {
      return this.collectVehicleNotices(vehicleInfo, status);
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
    /** 退出登录 / 切换数据源：清空弹窗状态与本次运行的评估缓存 */
    reset() {
      if (flashTimer !== null) {
        window.clearTimeout(flashTimer);
        flashTimer = null;
      }
      this.popupVisible = false;
      this.popupNotices = [];
      this.flashing = false;
      evaluatedVehicleIds.clear();
      tyreAlertSignatures.clear();
    },
  },
});
