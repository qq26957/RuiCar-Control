/**
 * 桌面小组件同步与车控动作执行。
 *
 * - 车辆状态变化时，把摘要（车名、车模、能源、锁 / 空调 / 车窗 / 后备箱状态）防抖同步给原生小组件；
 * - 用户在桌面小组件点击车控按钮后，原生端先做指纹验证，验证通过才把动作
 *   （lock / climate / windows / trunk）转发给 MainActivity；
 * - App 回到前台或冷启动时读取并消费该动作，按最新车辆状态执行，然后立即刷新小组件。
 */
import { onMounted, onUnmounted, watch } from "vue";
import router from "@/router";
import {
  nativeToast,
  onAppActive,
  readWidgetAction,
  updateDesktopWidget,
  updateDesktopWidgetConfig,
  type DesktopWidgetAction,
  type WidgetPayload,
} from "@/services/native";
import { useSessionStore } from "@/stores/session";
import { useSettingsStore } from "@/stores/settings";
import { useVehicleStore } from "@/stores/vehicle";
import type { ControlCommand } from "@/types/adapter";
import type { VehicleStatus } from "@/types/vehicle";
import { sleep } from "@/utils/format";
import { inferVehicleBodyType } from "@/utils/vehicleBody";

const SYNC_DEBOUNCE_MS = 300;
const ROUTER_READY_TIMEOUT_MS = 15000;

export function useDesktopWidget() {
  const session = useSessionStore();
  const settings = useSettingsStore();
  const vehicle = useVehicleStore();

  // ── 小组件数据同步 ──
  let syncTimer: ReturnType<typeof setTimeout> | null = null;
  // 上次成功同步的数据签名：剔除 updatedAt 后内容未变时跳过原生刷新，
  // 避免每次 30 秒轮询都触发图片解码 / IPC / 桌面重绘导致的耗电
  let lastSyncedSignature = "";

  function buildWidgetSignature(payload: WidgetPayload): string {
    const rest: Record<string, unknown> = { ...payload };
    delete rest.updatedAt;
    return JSON.stringify(rest);
  }

  function buildWidgetPayload(): WidgetPayload {
    const current = session.currentVehicle;
    const status = vehicle.status;
    const hasData = Boolean(session.loggedIn && current && status);

    if (!hasData || !current || !status) {
      return {
        hasData: false,
        name: current
          ? settings.vehicleDisplayName(current, current.model ?? "")
          : "",
        bodyType: inferVehicleBodyType(current),
        locked: true,
        trunkOpen: false,
        climateOn: false,
        windowsClosed: true,
        charging: false,
        chargingPowerKw: null,
        chargingRemainMin: null,
        showBattery: true,
        showFuel: true,
        batteryPercent: null,
        evRangeKm: null,
        fuelPercent: null,
        fuelRangeKm: null,
        updatedAt: 0,
      };
    }

    const powertrain = current.powertrain ?? "PHEV";
    // 纯油车不展示电量 / 纯电续航，纯电车不展示油量 / 燃油续航
    const showBattery = powertrain !== "ICE";
    const showFuel = powertrain !== "BEV" && vehicle.capabilities.fuel;
    const charging = powertrain !== "ICE" && status.charging.active;

    return {
      hasData: true,
      name: settings.vehicleDisplayName(current, current.model || "奇瑞车辆"),
      bodyType: inferVehicleBodyType(current),
      locked: status.locked,
      trunkOpen: status.trunkOpen,
      climateOn: status.climate.on,
      windowsClosed: Object.values(status.windows).every(
        (pos) => pos === "closed",
      ),
      charging,
      chargingPowerKw:
        charging &&
        status.charging.powerKw !== null &&
        status.charging.powerKw >= 0
          ? status.charging.powerKw
          : null,
      chargingRemainMin:
        charging && status.charging.remainingMin !== null
          ? Math.max(0, Math.round(status.charging.remainingMin))
          : null,
      showBattery,
      showFuel,
      batteryPercent: showBattery ? status.batteryPercent : null,
      evRangeKm: showBattery ? status.evRangeKm : null,
      fuelPercent: showFuel ? status.fuelPercent : null,
      fuelRangeKm: showFuel ? status.fuelRangeKm : null,
      updatedAt: status.updatedAt || Date.now(),
    };
  }

  async function syncWidget(force = false): Promise<void> {
    if (syncTimer) {
      clearTimeout(syncTimer);
      syncTimer = null;
    }
    const payload = buildWidgetPayload();
    const signature = buildWidgetSignature(payload);
    if (!force && signature === lastSyncedSignature) return;
    try {
      await updateDesktopWidget(payload);
      lastSyncedSignature = signature;
    } catch {
      /* 同步失败不影响前台功能 */
    }
  }

  function scheduleSync(): void {
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      syncTimer = null;
      void syncWidget();
    }, SYNC_DEBOUNCE_MS);
  }

  watch(
    () => [
      session.loggedIn,
      session.currentVehicle?.id,
      session.currentVehicle?.name,
      session.currentVehicle?.model,
      vehicle.capabilities.fuel,
      vehicle.capabilities.charging,
      vehicle.status,
    ],
    () => scheduleSync(),
    { deep: true },
  );

  // ── 小组件外观配置同步（自定义车辆名称 / 模型图片，与 App 首页共用同一份配置） ──
  let configTimer: ReturnType<typeof setTimeout> | null = null;

  function buildWidgetConfig(): { name: string; image: string } {
    const current = session.currentVehicle;
    if (!current) return { name: "", image: "" };
    const id = current.id;
    const name = (settings.vehicleNames[id] ?? "").trim();
    const image = settings.carPhotos[id] ?? "";
    return { name, image };
  }

  async function syncWidgetConfig(): Promise<void> {
    if (!session.loggedIn || !session.currentVehicle) return;
    try {
      await updateDesktopWidgetConfig(buildWidgetConfig());
    } catch {
      /* 同步失败不影响前台功能 */
    }
  }

  function scheduleConfigSync(): void {
    if (configTimer) clearTimeout(configTimer);
    configTimer = setTimeout(() => {
      configTimer = null;
      void syncWidgetConfig();
    }, SYNC_DEBOUNCE_MS);
  }

  watch(
    () => {
      const id = session.currentVehicle?.id ?? "";
      return [
        session.loggedIn,
        id,
        id ? (settings.vehicleNames[id] ?? "") : "",
        id ? (settings.carPhotos[id] ?? "") : "",
      ];
    },
    () => scheduleConfigSync(),
  );

  // ── 小组件指纹验证通过后的动作执行 ──
  let executing = false;

  function buildCommand(
    action: DesktopWidgetAction,
    status: VehicleStatus,
  ): ControlCommand {
    if (action === "lock") {
      return { action: status.locked ? "unlock" : "lock" };
    }
    if (action === "climate") {
      return { action: status.climate.on ? "climateOff" : "climateOn" };
    }
    if (action === "windows") {
      const allClosed = Object.values(status.windows).every(
        (pos) => pos === "closed",
      );
      return { action: allClosed ? "windowsVent" : "windowsClose" };
    }
    return { action: status.trunkOpen ? "trunkClose" : "trunkOpen" };
  }

  /** 等首屏路由就绪（内部包含冷启动时的会话恢复与自动登录） */
  async function waitRouterReady(): Promise<boolean> {
    return Promise.race([
      router.isReady().then(() => true),
      sleep(ROUTER_READY_TIMEOUT_MS).then(() => false),
    ]);
  }

  /**
   * 读取并消费小组件转发的动作（指纹已由原生端验证通过）：
   * 等会话恢复 → 拉取最新车辆状态 → 生成指令执行 → 刷新小组件。
   */
  async function handleWidgetAction(): Promise<void> {
    if (executing) return;
    executing = true;
    try {
      const action = await readWidgetAction();
      if (!action) return;

      const ready = await waitRouterReady();
      if (!ready) {
        await nativeToast("登录状态恢复超时，操作已取消");
        return;
      }
      if (!session.loggedIn || !session.currentVehicle) {
        await nativeToast("请先登录小瑞车控 App 再使用桌面小组件");
        return;
      }

      // 以最新车辆状态决定开 / 关方向，避免基于过期状态反向操作
      await vehicle.loadCurrent(true);
      const status = vehicle.status;
      if (!status) {
        await nativeToast("车辆状态获取失败，请稍后重试");
        return;
      }

      const result = await vehicle.execute(buildCommand(action, status));
      if (!result.ok) return;
      // 车控动作执行后强制刷新一次小组件，确保按钮状态与最新车辆状态一致
      await syncWidget(true);
    } finally {
      executing = false;
    }
  }

  // ── 生命周期 ──
  let stopAppActive: (() => void) | null = null;

  onMounted(() => {
    // 冷启动时会话尚未恢复，先不写空数据覆盖已有小组件（恢复完成后的状态变化由 watch 触发同步）
    if (session.restored) {
      void syncWidget();
      void syncWidgetConfig();
    }
    void handleWidgetAction();
    stopAppActive = onAppActive(() => {
      void handleWidgetAction();
    });
  });

  onUnmounted(() => {
    stopAppActive?.();
    stopAppActive = null;
    if (syncTimer) {
      clearTimeout(syncTimer);
      syncTimer = null;
    }
    if (configTimer) {
      clearTimeout(configTimer);
      configTimer = null;
    }
  });
}
