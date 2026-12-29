/**
 * 车控指令组合式函数：统一处理解锁指纹验证、PIN 校验与结果提示。
 */
import { ref, watch } from "vue";
import { showToast } from "vant";
import type { CommandResult, ControlCommand } from "@/types/adapter";
import { hapticTap, verifyBiometric } from "@/services/native";
import { useSettingsStore } from "@/stores/settings";
import { useSessionStore } from "@/stores/session";
import { useVehicleStore } from "@/stores/vehicle";

export function useControl() {
  const settings = useSettingsStore();
  const session = useSessionStore();
  const vehicle = useVehicleStore();

  const pinDialogVisible = ref(false);
  const pendingCommand = ref<ControlCommand | null>(null);
  const pendingSequence = ref<ControlCommand[] | null>(null);
  /** 发起这次操作时选中的车辆，执行前会比对，防止切车后串车下发 */
  const pendingVehicleId = ref<string | null>(null);
  const pendingTitle = ref("验证操作");
  const pendingOnSuccess = ref<((result: CommandResult) => void) | null>(null);
  /** 等待 PIN 确认的组合指令结果回调，用于让 runSequence 的 Promise 在确认/取消后结束 */
  let pendingSequenceResolve:
    | ((results: CommandResult[] | null) => void)
    | null = null;
  /** 解锁指纹验证进行中（供按钮展示 loading） */
  const unlockVerifying = ref(false);

  // 弹窗被意外关闭（返回键等）时清理挂起状态，避免组合指令一直处于处理中
  watch(pinDialogVisible, (visible) => {
    if (visible) return;
    if (pendingSequence.value) {
      settlePendingSequence(null);
    } else {
      pendingCommand.value = null;
      pendingOnSuccess.value = null;
      pendingVehicleId.value = null;
    }
  });

  /** 是否已切换到其他车辆（避免把上一辆车的操作发到新车） */
  function vehicleChanged(targetId: string | null): boolean {
    if (!targetId) return false;
    return session.currentVehicle?.id !== targetId;
  }

  function abortBecauseSwitched() {
    showToast({ message: "车辆已切换，操作已取消", icon: "warning" });
  }

  /** 清空挂起状态并结束等待中的组合指令（results 为 null 表示未执行/已取消） */
  function settlePendingSequence(results: CommandResult[] | null) {
    const resolve = pendingSequenceResolve;
    pendingSequenceResolve = null;
    pendingSequence.value = null;
    pendingCommand.value = null;
    pendingOnSuccess.value = null;
    pendingVehicleId.value = null;
    resolve?.(results);
  }

  function toastResult(result: CommandResult) {
    if (result.ok) {
      showToast(result.message);
    } else {
      showToast({ message: result.message, icon: "warning" });
    }
  }

  /**
   * 解锁前必须通过系统指纹验证（防误触）：
   * 验证通过或无生物识别硬件时继续原有流程；取消 / 未录入 / 失败则中止。
   */
  async function verifyUnlock(): Promise<boolean> {
    unlockVerifying.value = true;
    try {
      const bio = await verifyBiometric({
        title: "解锁车辆",
        subtitle: "请验证指纹后解锁车辆",
        cancelText: "取消",
      });
      if (bio.status === "ok" || bio.status === "unavailable") return true;
      if (bio.status === "cancelled") {
        showToast("已取消解锁");
      } else if (bio.status === "not_enrolled") {
        showToast({
          message: "未录入指纹，请先在系统设置中录入指纹后重试",
          icon: "warning",
        });
      } else {
        showToast({
          message: `指纹验证失败${bio.reason ? `：${bio.reason}` : "，请重试"}`,
          icon: "warning",
        });
      }
      return false;
    } finally {
      unlockVerifying.value = false;
    }
  }

  /**
   * 执行指令：解锁前先指纹验证；若开启了 PIN 保护且已设置 PIN，则再弹出 PIN 输入框。
   * 返回值：未确认 PIN / 指纹未通过时为 null。成功后会调用 onSuccess（包括 PIN 确认后的执行）。
   */
  async function runCommand(
    command: ControlCommand,
    options: {
      title?: string;
      onSuccess?: (result: CommandResult) => void;
    } = {},
  ): Promise<CommandResult | null> {
    const targetId = session.currentVehicle?.id ?? null;
    await hapticTap(settings.hapticEnabled);
    if (command.action === "unlock") {
      if (unlockVerifying.value) return null;
      const passed = await verifyUnlock();
      if (!passed) return null;
    }
    if (settings.requirePin && settings.vehiclePin) {
      // 若上一个组合指令仍在校验 PIN，先按取消处理
      settlePendingSequence(null);
      pendingCommand.value = command;
      pendingTitle.value = options.title ?? "验证操作";
      pendingOnSuccess.value = options.onSuccess ?? null;
      pendingVehicleId.value = targetId;
      pinDialogVisible.value = true;
      return null;
    }
    if (vehicleChanged(targetId)) {
      abortBecauseSwitched();
      return null;
    }
    const result = await vehicle.execute(command);
    toastResult(result);
    if (result.ok) options.onSuccess?.(result);
    return result;
  }

  /**
   * 依次执行多条指令（组合车控，如开窗 + 开启空调制冷）：
   * 指纹 / PIN 只验证一次，指令间自动等待并重试云端“已有指令正在下发”。
   */
  async function runSequence(
    commands: ControlCommand[],
    options: {
      title?: string;
    } = {},
  ): Promise<CommandResult[] | null> {
    const targetId = session.currentVehicle?.id ?? null;
    await hapticTap(settings.hapticEnabled);
    if (commands.some((c) => c.action === "unlock")) {
      if (unlockVerifying.value) return null;
      const passed = await verifyUnlock();
      if (!passed) return null;
    }
    if (settings.requirePin && settings.vehiclePin) {
      // 若已有等待中的指令/序列，先结束旧等待，避免按钮状态悬挂
      settlePendingSequence(null);
      pendingCommand.value = null;
      pendingOnSuccess.value = null;
      pendingSequence.value = commands;
      pendingTitle.value = options.title ?? "验证操作";
      pendingVehicleId.value = targetId;
      pinDialogVisible.value = true;
      return new Promise<CommandResult[] | null>((resolve) => {
        pendingSequenceResolve = resolve;
      });
    }
    if (vehicleChanged(targetId)) {
      abortBecauseSwitched();
      return null;
    }
    const results = await vehicle.executeSequence(commands);
    results.forEach((r) => toastResult(r));
    return results;
  }

  /** 取消 PIN 验证弹窗 */
  function onPinCancel() {
    if (pendingSequence.value) {
      settlePendingSequence(null);
    } else {
      pendingCommand.value = null;
      pendingOnSuccess.value = null;
      pendingVehicleId.value = null;
    }
  }

  async function onPinConfirm(pin: string) {
    if (pin !== settings.vehiclePin) {
      await hapticTap(settings.hapticEnabled);
      showToast({ message: "PIN 码错误", icon: "warning" });
      // PIN 弹窗确认后会关闭，结束当前的等待避免按钮一直处于处理中
      if (pendingSequence.value) {
        settlePendingSequence(null);
      } else {
        pendingCommand.value = null;
        pendingOnSuccess.value = null;
        pendingVehicleId.value = null;
      }
      return;
    }
    const command = pendingCommand.value;
    const onSuccess = pendingOnSuccess.value;
    const sequence = pendingSequence.value;
    const sequenceResolve = pendingSequenceResolve;
    const targetId = pendingVehicleId.value;
    pendingCommand.value = null;
    pendingOnSuccess.value = null;
    pendingSequence.value = null;
    pendingSequenceResolve = null;
    pendingVehicleId.value = null;
    // PIN 输入期间切换了车辆：不再下发，避免把上一辆车的操作发到新车
    if (vehicleChanged(targetId)) {
      abortBecauseSwitched();
      sequenceResolve?.(null);
      return;
    }
    if (sequence && sequence.length > 0) {
      try {
        const results = await vehicle.executeSequence(sequence, pin);
        results.forEach((r) => toastResult(r));
        sequenceResolve?.(results);
      } catch {
        sequenceResolve?.(null);
      }
      return;
    }
    if (!command) {
      sequenceResolve?.(null);
      return;
    }
    const result = await vehicle.execute({ ...command, pin });
    toastResult(result);
    if (result.ok) onSuccess?.(result);
    sequenceResolve?.(null);
  }

  return {
    pinDialogVisible,
    pendingTitle,
    runCommand,
    runSequence,
    onPinConfirm,
    onPinCancel,
    toastResult,
    unlockVerifying,
  };
}
