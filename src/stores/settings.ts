import { defineStore } from "pinia";
import type { DataSourceType } from "@/types/adapter";
import { getSourceMeta } from "@/services/adapters";
import { normalizeThemeMode, type ThemeMode } from "@/services/theme";
import { storage } from "@/utils/storage";

const STORAGE_KEY = "chery:settings:v1";

/** 能源低量告警提醒方式：弹窗+闪烁+消息 / 仅消息 / 不提醒 */
export type EnergyAlertMode = "popup" | "message" | "none";

export const ENERGY_ALERT_OPTIONS: ReadonlyArray<{
  value: EnergyAlertMode;
  label: string;
  desc: string;
}> = [
  { value: "popup", label: "弹窗提醒", desc: "弹窗 + 闪烁 + 消息提醒" },
  { value: "message", label: "消息提醒", desc: "仅消息提醒" },
  { value: "none", label: "不提醒", desc: "关闭能源告警" },
];

export function normalizeEnergyAlertMode(value: unknown): EnergyAlertMode {
  return value === "message" || value === "none" || value === "popup"
    ? value
    : "popup";
}

export interface SettingsState {
  /** 数据源 */
  dataSource: DataSourceType;
  /** OpenLinko 网关地址 */
  baseUrl: string;
  /** OpenLinko 面板密码（可选） */
  dashboardPassword: string;
  /** CarLinko 区域 */
  region: string;
  /** CarLinko 账号（邮箱） */
  email: string;
  /** CarLinko 密码（仅保存在本机） */
  password: string;
  /** CarLinko token（登录后自动回写，或手动填写） */
  token: string;
  /** CarLinko 车辆 ID */
  vehicleId: string;
  /** CarLinko 设备序列号 */
  deviceSn: string;
  /** 国内「奇瑞汽车」App 绑定手机号 */
  phone: string;
  /** 国内「奇瑞汽车」App 账号登录密码（仅保存在本机，用于登录与自动续期） */
  cnPassword: string;
  /** 国内「奇瑞汽车」App 短信验证码（登录成功后清空，不长期保留） */
  smsCode: string;
  /** 演示模式昵称 */
  nickname: string;
  /** 远程控制 PIN（演示模式免验证；真车模式由网关校验） */
  vehiclePin: string;
  /** 每次操作是否要求输入 PIN */
  requirePin: boolean;
  /** 自动刷新间隔（秒，0 = 关闭） */
  autoRefreshSec: number;
  /** 触觉反馈 */
  hapticEnabled: boolean;
  /** 高德地图 Web 端（JS API）Key */
  amapKey: string;
  /** 高德地图 JS API 安全密钥（与 Key 配对） */
  amapSecurityCode: string;
  /** 外观主题：深色 / 浅色（苹果拟态）/ 跟随系统 */
  theme: ThemeMode;
  /** 能源低量告警提醒方式（首次打开 App 检测电量 < 10% 或油量 < 5%） */
  energyAlertMode: EnergyAlertMode;
  /** 是否开启汽车保养到期提醒（时间剩 10 天 / 里程剩 100 km 时提醒） */
  maintenanceReminderEnabled: boolean;
  /** 是否开启远程控车操作的系统通知推送 */
  controlNotificationEnabled: boolean;
  /** 各车辆自定义照片（车辆 ID → 压缩后的图片 DataURL） */
  carPhotos: Record<string, string>;
  /** 各车辆自定义显示名称（车辆 ID → 自定义名称，用于 App 首页与桌面小组件） */
  vehicleNames: Record<string, string>;
  /** 桌面小组件模型图片（车辆 ID → "@home" 跟随首页车辆照片，或图片 DataURL） */
  widgetImages: Record<string, string>;
  /** 是否已完成本地设置加载 */
  hydrated: boolean;
}

function defaults(): SettingsState {
  return {
    dataSource: "mock",
    baseUrl: "",
    dashboardPassword: "",
    region: "sea",
    email: "",
    password: "",
    token: "",
    vehicleId: "",
    deviceSn: "",
    phone: "",
    cnPassword: "",
    smsCode: "",
    nickname: "",
    vehiclePin: "",
    requirePin: false,
    autoRefreshSec: 30,
    hapticEnabled: true,
    amapKey: String(import.meta.env.VITE_AMAP_KEY ?? "").trim(),
    amapSecurityCode: String(
      import.meta.env.VITE_AMAP_SECURITY_CODE ?? "",
    ).trim(),
    theme: "system",
    energyAlertMode: "popup",
    maintenanceReminderEnabled: true,
    controlNotificationEnabled: true,
    carPhotos: {},
    vehicleNames: {},
    widgetImages: {},
    hydrated: false,
  };
}

function normalizeCarPhotos(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: Record<string, string> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (typeof val === "string" && val.startsWith("data:image/")) {
      result[key] = val;
    }
  }
  return result;
}

/** 自定义车辆名称：只保留非空字符串，最长 16 字 */
function normalizeVehicleNames(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: Record<string, string> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (typeof val === "string" && val.trim()) {
      result[key] = val.trim().slice(0, 16);
    }
  }
  return result;
}

/** 小组件模型图片："@home" 表示跟随首页照片，其余仅保留图片 DataURL */
function normalizeWidgetImages(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: Record<string, string> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (
      typeof val === "string" &&
      (val === "@home" || val.startsWith("data:image/"))
    ) {
      result[key] = val;
    }
  }
  return result;
}

export const useSettingsStore = defineStore("settings", {
  state: (): SettingsState => defaults(),
  getters: {
    sourceMeta: (state) => getSourceMeta(state.dataSource),
    autoRefreshEnabled: (state) => state.autoRefreshSec > 0,
    /** 是否已配置高德地图 Key */
    amapConfigured: (state) => Boolean(state.amapKey.trim()),
    /** 车辆显示名称：自定义名称优先，其次车辆原始名称，最后 fallback */
    vehicleDisplayName:
      (state) =>
      (
        vehicle: { id?: string; name?: string } | null | undefined,
        fallback = "我的座驾",
      ) => {
        const custom = vehicle?.id
          ? (state.vehicleNames[vehicle.id] ?? "").trim()
          : "";
        return custom || vehicle?.name || fallback;
      },
  },
  actions: {
    async hydrate() {
      if (this.hydrated) return;
      const saved = await storage.get<Partial<SettingsState>>(STORAGE_KEY, {});
      Object.assign(this, { ...defaults(), ...saved, hydrated: true });
      this.theme = normalizeThemeMode(this.theme);
      this.energyAlertMode = normalizeEnergyAlertMode(this.energyAlertMode);
      this.maintenanceReminderEnabled =
        this.maintenanceReminderEnabled !== false;
      this.controlNotificationEnabled =
        this.controlNotificationEnabled !== false;
      this.carPhotos = normalizeCarPhotos(this.carPhotos);
      this.vehicleNames = normalizeVehicleNames(this.vehicleNames);
      this.widgetImages = normalizeWidgetImages(this.widgetImages);
    },
    async persist() {
      // 短信验证码仅在本次登录会话内使用，不写入本地存储
      const { hydrated: _hydrated, smsCode: _smsCode, ...data } = this.$state;
      await storage.set(STORAGE_KEY, data);
    },
    async update(partial: Partial<SettingsState>) {
      Object.assign(this, partial);
      await this.persist();
    },
    async setCarPhoto(vehicleId: string, dataUrl: string) {
      if (!vehicleId) return;
      this.carPhotos = { ...this.carPhotos, [vehicleId]: dataUrl };
      await this.persist();
    },
    async clearCarPhoto(vehicleId: string) {
      if (!this.carPhotos[vehicleId]) return;
      const next = { ...this.carPhotos };
      delete next[vehicleId];
      this.carPhotos = next;
      await this.persist();
    },
    async setVehicleName(vehicleId: string, name: string) {
      if (!vehicleId) return;
      const trimmed = name.trim().slice(0, 16);
      const next = { ...this.vehicleNames };
      if (trimmed) next[vehicleId] = trimmed;
      else delete next[vehicleId];
      this.vehicleNames = next;
      await this.persist();
    },
    async setWidgetImage(vehicleId: string, value: string) {
      if (!vehicleId) return;
      const next = { ...this.widgetImages };
      if (value === "@home" || value.startsWith("data:image/"))
        next[vehicleId] = value;
      else delete next[vehicleId];
      this.widgetImages = next;
      await this.persist();
    },
    async reset() {
      Object.assign(this, { ...defaults(), hydrated: true });
      await storage.remove(STORAGE_KEY);
    },
  },
});
