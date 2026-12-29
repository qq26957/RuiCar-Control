/**
 * Capacitor 原生能力封装
 *
 * 通过 Capacitor 插件把 Vue 页面与 Android 原生能力连接起来：
 * - @capacitor/haptics      触觉反馈
 * - @capacitor/toast        原生 Toast
 * - @capacitor/geolocation  手机定位（仅在未授予精确位置权限 / 原生精确定位不可用时回退）
 * - @capacitor/status-bar   沉浸式状态栏
 * - @capacitor/network      网络状态监听
 * - @capacitor/app          Android 返回键
 * - 自定义插件 CheryNative  高精度手机定位（GNSS 优先）、调用系统/高德地图导航、读取设备信息、沉浸式设置
 *
 * Web 环境（npm run dev）下全部自动降级，不影响调试。
 */
import {
  Capacitor,
  registerPlugin,
  type PluginListenerHandle,
} from "@capacitor/core";
import { Haptics, ImpactStyle } from "@capacitor/haptics";
import { Toast } from "@capacitor/toast";
import { StatusBar, Style } from "@capacitor/status-bar";
import { Network } from "@capacitor/network";
import { App } from "@capacitor/app";
import { Geolocation } from "@capacitor/geolocation";

/* -------------------------- 自定义原生插件 CheryNative -------------------------- */

export interface CheryNativePlugin {
  /** 调起本地地图 App 导航到指定坐标 */
  openNavigation(options: {
    lat: number;
    lng: number;
    label?: string;
  }): Promise<{ opened: boolean; app?: string }>;
  /** 读取原生设备信息 */
  getDeviceInfo(): Promise<{
    platform: string;
    model: string;
    manufacturer: string;
    osVersion: string;
    appVersion: string;
  }>;
  /** 设置沉浸式全屏 */
  setImmersive(options: { enabled: boolean }): Promise<{ enabled: boolean }>;
  /** 逆地理编码：经纬度 → 中文地址（Android 系统 Geocoder） */
  reverseGeocode(options: {
    lat: number;
    lng: number;
  }): Promise<{ address: string }>;
  /** 跳转到高德地图 App 并搜索指定关键字 */
  openAmapSearch(options: {
    keyword: string;
    lat?: number;
    lng?: number;
  }): Promise<{ opened: boolean; app?: string }>;
  /** 高精度获取手机当前坐标（GNSS / 系统融合定位优先，返回含精度的结果） */
  getPreciseLocation(options?: {
    timeout?: number;
    maxAccuracy?: number;
  }): Promise<PreciseLocationResult>;
  /** 开启高精度定位持续监听（结果通过 preciseLocation 事件推送） */
  startPreciseLocationWatch(options?: {
    interval?: number;
  }): Promise<{ ok: boolean; reason?: string }>;
  /** 关闭高精度定位持续监听 */
  stopPreciseLocationWatch(): Promise<{ ok: boolean }>;
  /** 开启罗盘 / 陀螺仪朝向监听（结果通过 compassHeading 事件推送） */
  startCompassWatch(): Promise<{ ok: boolean; reason?: string }>;
  /** 关闭罗盘 / 陀螺仪朝向监听 */
  stopCompassWatch(): Promise<{ ok: boolean }>;
  /** 跳转到本应用的系统设置页（引导开启「精确位置」权限） */
  openAppSettings(): Promise<{ opened: boolean }>;
  /** 订阅高精度定位事件 */
  addListener(
    eventName: "preciseLocation",
    listenerFunc: (event: PreciseLocationEvent) => void,
  ): Promise<PluginListenerHandle>;
  /** 订阅手机朝向（正前方与正北夹角，顺时针 0~360）事件 */
  addListener(
    eventName: "compassHeading",
    listenerFunc: (event: CompassHeadingEvent) => void,
  ): Promise<PluginListenerHandle>;
  /** 调起系统生物识别（指纹 / 面容）验证 */
  authenticateBiometric(options: {
    title?: string;
    subtitle?: string;
    cancelText?: string;
  }): Promise<{ status: string; reason?: string }>;
  /** 保存车辆摘要并刷新桌面小组件 */
  updateWidget(options: { payload: string }): Promise<{ ok: boolean }>;
  /** 保存小组件自定义名称与模型图片（image 为空表示使用内置车型模型） */
  setWidgetConfig(options: {
    name: string;
    image: string;
  }): Promise<{ ok: boolean }>;
  /** 读取并消费一次小组件指纹验证后转发的动作 */
  getWidgetAction(): Promise<{ action: string }>;
  /** 请求把指定尺寸的桌面小组件添加到桌面（Android 8.0+） */
  pinWidget(options: { type: DesktopWidgetType }): Promise<PinWidgetResult>;
  /** 检查并按需申请系统通知权限（Android 13+ 运行时权限） */
  requestNotificationPermission(): Promise<{ granted: boolean }>;
  /** 推送远程控车系统通知（原生端复用同一条通知并合并多条操作） */
  pushControlNotification(options: {
    vehicleName: string;
    items: string;
  }): Promise<{ shown: boolean }>;
}

const CheryNative = registerPlugin<CheryNativePlugin>("CheryNative");

export function isNative(): boolean {
  return Capacitor.isNativePlatform();
}

/** 触觉反馈（轻触） */
export async function hapticTap(enabled = true): Promise<void> {
  if (!enabled) return;
  try {
    if (isNative()) {
      await Haptics.impact({ style: ImpactStyle.Light });
    } else if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      navigator.vibrate?.(10);
    }
  } catch {
    /* 忽略设备不支持 */
  }
}

/** 触觉反馈（成功 / 强反馈） */
export async function hapticSuccess(enabled = true): Promise<void> {
  if (!enabled) return;
  try {
    if (isNative()) {
      await Haptics.impact({ style: ImpactStyle.Medium });
    } else if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      navigator.vibrate?.([15, 40, 25]);
    }
  } catch {
    /* ignore */
  }
}

/** 原生 Toast（仅原生环境有效，Web 环境由页面层使用 Vant Toast） */
export async function nativeToast(
  text: string,
  duration: "short" | "long" = "short",
): Promise<void> {
  if (!isNative()) return;
  try {
    await Toast.show({ text, duration, position: "bottom" });
  } catch {
    /* ignore */
  }
}

/** 初始化原生界面：状态栏深色样式 */
export async function initNativeUi(): Promise<void> {
  if (!isNative()) return;
  try {
    await StatusBar.setStyle({ style: Style.Dark });
    if (Capacitor.getPlatform() === "android") {
      await StatusBar.setBackgroundColor({ color: "#0b1020" });
      await StatusBar.setOverlaysWebView({ overlay: false });
    }
  } catch {
    /* ignore */
  }
}

/** 随应用主题同步原生状态栏（浅色用深色文字、深色用浅色文字） */
export async function syncStatusBarTheme(
  theme: "dark" | "light",
): Promise<void> {
  if (!isNative()) return;
  try {
    await StatusBar.setStyle({
      style: theme === "light" ? Style.Light : Style.Dark,
    });
    if (Capacitor.getPlatform() === "android") {
      await StatusBar.setBackgroundColor({
        color: theme === "light" ? "#e8ecf3" : "#0b1020",
      });
    }
  } catch {
    /* ignore */
  }
}

/** 退出 App（仅 Android 原生环境有效） */
export async function exitApp(): Promise<void> {
  if (!isNative()) return;
  try {
    await App.exitApp();
  } catch {
    /* ignore */
  }
}

/** 监听 Android 硬件返回键，返回取消监听函数 */
export function onBackButton(handler: () => void): () => void {
  if (!isNative()) return () => undefined;
  const listener = App.addListener("backButton", () => handler());
  return () => {
    listener.then((l) => l.remove()).catch(() => undefined);
  };
}

/** 当前网络是否在线 */
export async function isOnline(): Promise<boolean> {
  try {
    const status = await Network.getStatus();
    return status.connected;
  } catch {
    return typeof navigator === "undefined" ? true : navigator.onLine;
  }
}

/** 监听取暖网络变化，返回取消监听函数 */
export function onNetworkChange(cb: (connected: boolean) => void): () => void {
  let remove: (() => void) | null = null;
  const handle = Network.addListener("networkStatusChange", (status) =>
    cb(status.connected),
  );
  handle.then((l) => (remove = () => l.remove())).catch(() => undefined);
  return () => remove?.();
}

export interface PhonePosition {
  lat: number;
  lng: number;
  /** 定位精度（米）：约 68% 置信半径，数值越小越精确；缺失表示来源未提供 */
  accuracy?: number;
}

/** 原生高精度定位单次结果 */
export interface PreciseLocationResult {
  ok: boolean;
  lat?: number;
  lng?: number;
  accuracy?: number;
  provider?: string;
  stale?: boolean;
  reason?: string;
}

/** 原生高精度定位持续监听事件 */
export interface PreciseLocationEvent {
  lat: number;
  lng: number;
  accuracy?: number;
  provider?: string;
  time?: number;
}

/** 手机朝向事件：heading 为手机正前方与正北的夹角（度，顺时针 0~360） */
export interface CompassHeadingEvent {
  heading: number;
  accuracy?: number;
}

/** 手机定位权限等级：fine = 精确位置，coarse = 仅大致位置，denied = 未授权 */
export type LocationPermissionLevel = "fine" | "coarse" | "denied";

function toPhonePosition(
  lat: unknown,
  lng: unknown,
  accuracy?: unknown,
): PhonePosition | null {
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const pos: PhonePosition = { lat, lng };
  if (
    typeof accuracy === "number" &&
    Number.isFinite(accuracy) &&
    accuracy > 0
  ) {
    pos.accuracy = Math.round(accuracy * 10) / 10;
  }
  return pos;
}

/**
 * 检查并按需申请手机定位权限，返回权限等级。
 * 仅在完全没有定位权限时弹出系统权限框（同时申请精确 + 大致位置）；
 * Android 12+ 用户若在弹窗中选择了「大致位置」，返回 coarse，由页面引导去设置开启「精确位置」。
 */
export async function ensureLocationPermission(): Promise<LocationPermissionLevel> {
  if (!isNative()) return "fine";
  try {
    let perm = await Geolocation.checkPermissions();
    if (perm.location !== "granted" && perm.coarseLocation !== "granted") {
      perm = await Geolocation.requestPermissions({
        permissions: ["location"],
      });
    }
    if (perm.location === "granted") return "fine";
    if (perm.coarseLocation === "granted") return "coarse";
  } catch {
    /* ignore */
  }
  return "denied";
}

/** 调用原生高精度定位（GNSS / 融合定位），失败或未授权时返回 null */
async function readPrecisePosition(
  timeoutMs = 12000,
): Promise<PhonePosition | null> {
  try {
    const res = await CheryNative.getPreciseLocation({
      timeout: timeoutMs,
      maxAccuracy: 80,
    });
    if (res?.ok) return toPhonePosition(res.lat, res.lng, res.accuracy);
  } catch {
    /* ignore */
  }
  return null;
}

/** 获取手机当前位置（用于计算与车辆的步行/驾车距离），优先精确 GPS 定位 */
export async function getPhonePosition(): Promise<PhonePosition | null> {
  try {
    if (isNative()) {
      const level = await ensureLocationPermission();
      if (level === "denied") return null;
      if (level === "fine") {
        const precise = await readPrecisePosition(12000);
        if (precise) return precise;
      }
      // 仅大致位置或原生精确定位失败时，回退到 Capacitor Geolocation
      const pos = await Geolocation.getCurrentPosition({
        enableHighAccuracy: level === "fine",
        timeout: 10000,
        maximumAge: 0,
      });
      return toPhonePosition(
        pos.coords.latitude,
        pos.coords.longitude,
        pos.coords.accuracy,
      );
    }
    if (typeof navigator !== "undefined" && navigator.geolocation) {
      return await new Promise((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) =>
            resolve(
              toPhonePosition(
                pos.coords.latitude,
                pos.coords.longitude,
                pos.coords.accuracy,
              ),
            ),
          () => resolve(null),
          { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
        );
      });
    }
  } catch {
    /* ignore */
  }
  return null;
}

// 原生高精度定位监听同一时间只保留一个：用代号防止旧监听的停止函数误停新监听
let nativeWatchGeneration = 0;

/**
 * 持续监听手机位置变化（定位页蓝点与距离实时刷新）。
 * 原生优先走 CheryNative 高精度监听（GNSS / 融合定位 + 精度值），
 * 仅大致位置或精确定位不可用时回退 Capacitor Geolocation；Web 走 navigator.geolocation.watchPosition。
 * 默认每 5 秒更新一次；权限未授予或环境不支持时返回空操作。
 * 调用方负责在离开页面时调用返回的停止函数。
 */
export async function watchPhonePosition(
  onUpdate: (pos: PhonePosition) => void,
  options: { intervalMs?: number } = {},
): Promise<() => void> {
  const intervalMs = options.intervalMs ?? 5000;
  // JS 侧统一节流：部分原生 / 系统定位回调会高于设定间隔，这里保证最多每 intervalMs 推送一次最新位置
  let stopped = false;
  let lastEmitAt = 0;
  let pending: PhonePosition | null = null;
  let timer: number | null = null;

  const clearThrottleTimer = () => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
  };

  const emitThrottled = (pos: PhonePosition) => {
    if (stopped) return;
    const now = Date.now();
    const wait = lastEmitAt ? intervalMs - (now - lastEmitAt) : 0;
    if (wait <= 0) {
      clearThrottleTimer();
      pending = null;
      lastEmitAt = now;
      onUpdate(pos);
      return;
    }
    pending = pos;
    if (timer === null) {
      timer = window.setTimeout(() => {
        timer = null;
        if (stopped || !pending) return;
        lastEmitAt = Date.now();
        const next = pending;
        pending = null;
        onUpdate(next);
      }, wait);
    }
  };

  const stopThrottle = () => {
    stopped = true;
    clearThrottleTimer();
    pending = null;
  };

  if (isNative()) {
    try {
      const level = await ensureLocationPermission();
      if (level === "denied") return () => undefined;
      if (level === "fine") {
        const generation = ++nativeWatchGeneration;
        const listener = await CheryNative.addListener(
          "preciseLocation",
          (event) => {
            const pos = toPhonePosition(
              event?.lat,
              event?.lng,
              event?.accuracy,
            );
            if (pos) emitThrottled(pos);
          },
        );
        const res = await CheryNative.startPreciseLocationWatch({
          interval: intervalMs,
        });
        if (res?.ok) {
          return () => {
            stopThrottle();
            listener.remove().catch(() => undefined);
            if (generation === nativeWatchGeneration) {
              nativeWatchGeneration++;
              CheryNative.stopPreciseLocationWatch().catch(() => undefined);
            }
          };
        }
        listener.remove().catch(() => undefined);
      }
      // 仅大致位置或原生监听启动失败：回退到 Capacitor Geolocation
      const id = await Geolocation.watchPosition(
        {
          enableHighAccuracy: level === "fine",
          timeout: 15000,
          maximumAge: 0,
          interval: intervalMs,
          minimumUpdateInterval: intervalMs,
        },
        (position, err) => {
          if (err || !position) return;
          const pos = toPhonePosition(
            position.coords.latitude,
            position.coords.longitude,
            position.coords.accuracy,
          );
          if (pos) emitThrottled(pos);
        },
      );
      return () => {
        stopThrottle();
        Geolocation.clearWatch({ id }).catch(() => undefined);
      };
    } catch {
      /* ignore */
    }
    return () => undefined;
  }
  if (typeof navigator !== "undefined" && navigator.geolocation) {
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const phone = toPhonePosition(
          pos.coords.latitude,
          pos.coords.longitude,
          pos.coords.accuracy,
        );
        if (phone) emitThrottled(phone);
      },
      () => undefined,
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
    );
    return () => {
      stopThrottle();
      navigator.geolocation.clearWatch(id);
    };
  }
  return () => undefined;
}

/**
 * 持续监听手机朝向（手机正前方与正北的夹角，顺时针 0~360）。
 * 原生端使用 CheryNative 罗盘传感器监听（旋转矢量 / 方向传感器）；
 * Web / WebView 回退到 deviceorientationabsolute / deviceorientation。
 * 返回停止函数，页面离开时调用。
 */
export async function watchPhoneHeading(
  onHeading: (heading: number) => void,
): Promise<() => void> {
  if (isNative()) {
    try {
      const listener = await CheryNative.addListener(
        "compassHeading",
        (event) => {
          const raw = Number(event?.heading);
          if (!Number.isFinite(raw)) return;
          onHeading(((raw % 360) + 360) % 360);
        },
      );
      const res = await CheryNative.startCompassWatch();
      if (res?.ok) {
        return () => {
          listener.remove().catch(() => undefined);
          CheryNative.stopCompassWatch().catch(() => undefined);
        };
      }
      listener.remove().catch(() => undefined);
    } catch {
      /* 回退到 Web 设备方向传感器 */
    }
  }
  if (typeof window === "undefined") return () => undefined;
  let stopped = false;
  let smoothed: number | null = null;
  const handle = (event: any) => {
    if (stopped || !event) return;
    let heading: number | null = null;
    if (
      typeof event.webkitCompassHeading === "number" &&
      Number.isFinite(event.webkitCompassHeading)
    ) {
      heading = event.webkitCompassHeading;
    } else if (
      typeof event.alpha === "number" &&
      Number.isFinite(event.alpha) &&
      (event.absolute || event.type === "deviceorientationabsolute")
    ) {
      heading = 360 - event.alpha;
    }
    if (heading === null) return;
    const norm = ((heading % 360) + 360) % 360;
    if (smoothed === null) {
      smoothed = norm;
    } else {
      let diff = norm - smoothed;
      if (diff > 180) diff -= 360;
      if (diff < -180) diff += 360;
      smoothed = (((smoothed + diff * 0.35) % 360) + 360) % 360;
    }
    onHeading(smoothed);
  };
  window.addEventListener(
    "deviceorientationabsolute",
    handle as EventListener,
    true,
  );
  window.addEventListener("deviceorientation", handle as EventListener, true);
  return () => {
    stopped = true;
    window.removeEventListener(
      "deviceorientationabsolute",
      handle as EventListener,
      true,
    );
    window.removeEventListener(
      "deviceorientation",
      handle as EventListener,
      true,
    );
  };
}

/** 跳转到系统「应用信息」设置页（用于引导用户开启精确位置权限） */
export async function openAppSettings(): Promise<boolean> {
  if (!isNative()) return false;
  try {
    const res = await CheryNative.openAppSettings();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

/**
 * 调起地图导航到车辆位置。
 * 原生端（Android）通过自定义插件 CheryNative.openNavigation 调起高德/百度/系统地图；
 * Web 端打开高德网页版。
 */
export async function openNavigation(
  lat: number,
  lng: number,
  label = "车辆位置",
): Promise<boolean> {
  if (isNative()) {
    try {
      const res = await CheryNative.openNavigation({ lat, lng, label });
      if (res.opened) return true;
    } catch {
      /* 回退到通用水印 */
    }
    // 回退：系统 geo: 协议
    window.open(
      `geo:${lat},${lng}?q=${lat},${lng}(${encodeURIComponent(label)})`,
      "_system",
    );
    return true;
  }
  const url = `https://uri.amap.com/marker?position=${lng},${lat}&name=${encodeURIComponent(label)}&src=chery-car-control&coordinate=gaode&callnative=1`;
  window.open(url, "_blank");
  return true;
}

/**
 * 跳转到高德地图 App 并按关键字搜索（搜索栏自动填入关键字）。
 * 原生端通过 CheryNative.openAmapSearch 依次尝试 androidamap://poi 与 uri.amap.com；
 * Web 端打开高德网页搜索。
 */
export async function openAmapSearch(
  keyword: string,
  lat?: number,
  lng?: number,
): Promise<boolean> {
  const kw = keyword.trim();
  if (!kw) return false;
  if (isNative()) {
    try {
      const res = await CheryNative.openAmapSearch({ keyword: kw, lat, lng });
      if (res.opened) return true;
    } catch {
      /* 回退到网页链接 */
    }
  }
  const hasCenter =
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng);
  const center = hasCenter ? `&center=${lng},${lat}` : "";
  const url = `https://uri.amap.com/search?keyword=${encodeURIComponent(kw)}${center}&callnative=1&src=chery-car-control`;
  window.open(url, "_blank");
  return true;
}

/** 读取设备信息（关于页展示） */
export async function getDeviceInfo(): Promise<{
  platform: string;
  model: string;
  manufacturer: string;
  osVersion: string;
  appVersion: string;
}> {
  if (isNative()) {
    try {
      return await CheryNative.getDeviceInfo();
    } catch {
      /* ignore */
    }
  }
  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
  const isAndroid = /Android/i.test(ua);
  const m = ua.match(/Android\s+([\d.]+)/);
  return {
    platform: isAndroid ? "android" : "web",
    model: /Chrome/.test(ua) ? "浏览器调试" : "Web",
    manufacturer: isAndroid ? "Android" : "Web",
    osVersion: m?.[1] ?? "--",
    appVersion: "1.0.0",
  };
}

/** 设置沉浸式全屏 */
export async function setImmersive(enabled: boolean): Promise<void> {
  if (!isNative()) return;
  try {
    await CheryNative.setImmersive({ enabled });
  } catch {
    /* ignore */
  }
}

/* -------------------------- 生物识别验证 -------------------------- */

export type BiometricStatus =
  | "ok"
  | "cancelled"
  | "not_enrolled"
  | "unavailable"
  | "error";

export interface BiometricResult {
  status: BiometricStatus;
  reason?: string;
}

/**
 * 调起系统生物识别（指纹 / 面容）验证。
 * - ok：验证通过，可继续执行敏感操作
 * - cancelled：用户取消
 * - not_enrolled：设备未录入指纹 / 生物识别
 * - unavailable：Web 调试或设备无生物识别硬件（由调用方降级处理）
 * - error：验证失败或异常
 */
export async function verifyBiometric(
  options: { title?: string; subtitle?: string; cancelText?: string } = {},
): Promise<BiometricResult> {
  if (!isNative()) return { status: "unavailable", reason: "web" };
  try {
    const res = await CheryNative.authenticateBiometric({
      title: options.title ?? "指纹验证",
      subtitle: options.subtitle ?? "请验证指纹以继续操作",
      cancelText: options.cancelText ?? "取消",
    });
    const status = res?.status;
    if (
      status === "ok" ||
      status === "cancelled" ||
      status === "not_enrolled" ||
      status === "unavailable" ||
      status === "error"
    ) {
      return {
        status,
        reason: typeof res.reason === "string" ? res.reason : undefined,
      };
    }
    return { status: "error", reason: "未知的验证结果" };
  } catch (err) {
    return {
      status: "error",
      reason: err instanceof Error ? err.message : "系统验证不可用",
    };
  }
}

/**
 * 逆地理编码：经纬度 → 中文地址。
 * 仅 Android 原生环境调用系统 Geocoder；Web 调试或解析失败时返回空串，由页面降级展示。
 */
export async function reverseGeocode(
  lat: number,
  lng: number,
): Promise<string> {
  if (!isNative()) return "";
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return "";
  try {
    const res = await CheryNative.reverseGeocode({ lat, lng });
    const address = typeof res?.address === "string" ? res.address.trim() : "";
    return address.slice(0, 80);
  } catch {
    return "";
  }
}

/* -------------------------- 桌面小组件 -------------------------- */

/** 桌面小组件按钮动作（与 Android 端 CarWidgetProvider / WidgetActionActivity 约定一致） */
export type DesktopWidgetAction = "lock" | "climate" | "windows" | "trunk";

/** 同步给桌面小组件的车辆摘要（字段与 CarWidgetProvider.WidgetData 对应） */
export interface WidgetPayload {
  hasData: boolean;
  name: string;
  bodyType: "suv" | "sedan";
  locked: boolean;
  trunkOpen: boolean;
  climateOn: boolean;
  windowsClosed: boolean;
  charging: boolean;
  chargingPowerKw: number | null;
  chargingRemainMin: number | null;
  showBattery: boolean;
  showFuel: boolean;
  batteryPercent: number | null;
  evRangeKm: number | null;
  fuelPercent: number | null;
  fuelRangeKm: number | null;
  updatedAt: number;
}

/** 把车辆摘要写入原生并刷新桌面小组件（Web 调试直接忽略） */
export async function updateDesktopWidget(data: WidgetPayload): Promise<void> {
  if (!isNative()) return;
  await CheryNative.updateWidget({ payload: JSON.stringify(data) });
}

/** 把小组件自定义名称与模型图片写入原生并刷新小组件（Web 调试直接忽略） */
export async function updateDesktopWidgetConfig(config: {
  name: string;
  image: string;
}): Promise<void> {
  if (!isNative()) return;
  await CheryNative.setWidgetConfig({
    name: config.name.trim().slice(0, 16),
    image: config.image,
  });
}

/** 读取并消费一次小组件指纹验证后转发的动作；无待执行动作时返回 null */
export async function readWidgetAction(): Promise<DesktopWidgetAction | null> {
  if (!isNative()) return null;
  try {
    const res = await CheryNative.getWidgetAction();
    const action = typeof res?.action === "string" ? res.action : "";
    if (
      action === "lock" ||
      action === "climate" ||
      action === "windows" ||
      action === "trunk"
    ) {
      return action;
    }
  } catch {
    /* ignore */
  }
  return null;
}

/** 桌面小组件尺寸（与 Android 三个 Provider 对应） */
export type DesktopWidgetType = "standard" | "compact" | "mini";

export type PinWidgetStatus = "dialog" | "added" | "ignored" | "unsupported";

export interface PinWidgetResult {
  /** 当前桌面是否支持一键添加（Android 8.0+ 的 requestPinAppWidget） */
  supported: boolean;
  /** 是否已发出添加请求 */
  requested: boolean;
  /** 实际结果：dialog=系统弹窗确认中，added=已直接添加，ignored=桌面未响应，unsupported=不支持 */
  status: PinWidgetStatus;
}

/** 请求把指定尺寸的桌面小组件添加到桌面（Web 调试返回不支持） */
export async function pinDesktopWidget(
  type: DesktopWidgetType,
): Promise<PinWidgetResult> {
  if (!isNative())
    return { supported: false, requested: false, status: "unsupported" };
  const res = await CheryNative.pinWidget({ type });
  const supported = Boolean(res?.supported);
  const requested = Boolean(res?.requested);
  const rawStatus = typeof res?.status === "string" ? res.status : "";
  const status: PinWidgetStatus =
    rawStatus === "dialog" ||
    rawStatus === "added" ||
    rawStatus === "ignored" ||
    rawStatus === "unsupported"
      ? rawStatus
      : !supported
        ? "unsupported"
        : requested
          ? "dialog"
          : "ignored";
  return { supported, requested, status };
}

/** 回到系统桌面（手动添加小组件引导用） */
export async function openHomeScreen(): Promise<boolean> {
  if (!isNative()) return false;
  try {
    await CheryNative.openHome();
    return true;
  } catch {
    return false;
  }
}

/* -------------------------- 控车系统通知 -------------------------- */

/**
 * 检查并按需申请系统通知权限。
 * Web 环境或异常时返回 false；Android 13+ 首次调用会弹出系统授权框。
 */
export async function requestNotificationPermission(): Promise<boolean> {
  if (!isNative()) return false;
  try {
    const res = await CheryNative.requestNotificationPermission();
    return Boolean(res?.granted);
  } catch {
    return false;
  }
}

/**
 * 推送远程控车系统通知。
 * items 为操作名称数组，原生端会序列化后合并进当前活动通知。
 * 返回是否成功发出（无通知权限或系统关闭通知时为 false）。
 */
export async function pushControlNotification(payload: {
  vehicleName: string;
  items: string[];
}): Promise<boolean> {
  if (!isNative() || payload.items.length === 0) return false;
  try {
    const res = await CheryNative.pushControlNotification({
      vehicleName: payload.vehicleName,
      items: JSON.stringify(payload.items),
    });
    return Boolean(res?.shown);
  } catch {
    return false;
  }
}

/** 监听 App 回到前台（从桌面小组件返回时触发），返回取消监听函数 */
export function onAppActive(handler: () => void): () => void {
  if (!isNative()) return () => undefined;
  const listener = App.addListener("appStateChange", ({ isActive }) => {
    if (isActive) handler();
  });
  return () => {
    listener.then((l) => l.remove()).catch(() => undefined);
  };
}

/** 监听 App 前后台切换（true = 回到前台，false = 进入后台），返回取消监听函数 */
export function onAppStateChange(
  handler: (isActive: boolean) => void,
): () => void {
  if (!isNative()) return () => undefined;
  const listener = App.addListener("appStateChange", ({ isActive }) =>
    handler(isActive),
  );
  return () => {
    listener.then((l) => l.remove()).catch(() => undefined);
  };
}
