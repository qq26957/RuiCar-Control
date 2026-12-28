/**
 * 远程控车系统通知。
 *
 * 仅对安全相关的高级别控车行为（解锁/上锁、车窗、天窗、后备箱、远程启动、充电、哨兵模式）
 * 在指令成功后推送 Android 系统通知；多条操作由原生端复用同一条通知并聚合为一条多操作消息。
 */
import type { ControlAction, ControlCommand } from "@/types/adapter";
import {
  pushControlNotification,
  requestNotificationPermission,
} from "@/services/native";

/** 需要推送系统通知的高级别控车行为 → 通知中的操作名称 */
const CONTROL_NOTIFY_LABELS: Partial<Record<ControlAction, string>> = {
  unlock: "解锁车辆",
  lock: "上锁车辆",
  windowsOpen: "打开全部车窗",
  windowsVent: "车窗通风",
  windowsClose: "关闭全部车窗",
  sunroofOpen: "打开天窗",
  sunroofClose: "关闭天窗",
  sunroofTilt: "天窗翘起通风",
  trunkOpen: "打开后备箱",
  trunkClose: "关闭后备箱",
  engineOn: "远程启动发动机",
  engineOff: "远程熄火",
  chargeStart: "开始充电",
  chargeStop: "停止充电",
  sentinelOn: "开启哨兵模式",
  sentinelOff: "关闭哨兵模式",
};

/** 获取指令对应的通知操作名称；非高级别控车行为返回 null */
export function controlNotifyLabel(action: ControlAction): string | null {
  return CONTROL_NOTIFY_LABELS[action] ?? null;
}

/** 本次运行是否已请求过通知权限（避免每次操作都打扰用户） */
let permissionRequested = false;

/**
 * 指令执行成功后推送系统通知。
 * 同一批指令只发一次原生调用，原生侧再与合并窗口内的上一条通知融合。
 */
export async function notifyControlCommands(
  vehicleName: string,
  commands: ControlCommand[],
): Promise<void> {
  const labels: string[] = [];
  for (const command of commands) {
    const label = controlNotifyLabel(command.action);
    if (label && !labels.includes(label)) labels.push(label);
  }
  if (labels.length === 0) return;
  try {
    if (!permissionRequested) {
      permissionRequested = true;
      await requestNotificationPermission();
    }
    await pushControlNotification({
      vehicleName: vehicleName || "我的座驾",
      items: labels,
    });
  } catch {
    /* 通知失败不影响车控主流程 */
  }
}

/** 设置页开启开关时主动申请系统通知权限，返回当前是否已获得通知权限 */
export async function ensureControlNotificationPermission(): Promise<boolean> {
  permissionRequested = true;
  return requestNotificationPermission();
}
