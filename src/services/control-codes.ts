/**
 * 奇瑞 / CarLinko 车控指令码表
 *
 * 来源：GitHub 开源项目 GodrezJr2/openlinko 的 docs/control-opcodes.md
 * （由官方 App libapp.so 逆向 + 真车验证得到）。
 *
 * 格式：74 <CMD(2 hex)> <STATE(2 hex)>，共 6 个 hex 字符。
 * 状态位：00 关/锁，01 开/解锁，02/03 档位或位置。
 * 发送前官方 App 会先发初始化帧 2301 / 24 / 77（非 74 前缀）。
 */
import type { ControlAction, ControlCommand } from "@/types/adapter";

/** 启动车辆远程控制前的初始化帧 */
export const INIT_FRAMES = ["2301", "24", "77"] as const;

/** 不需要车辆执行、直接映射为固定 opcode 的指令 */
const FIXED_OPCODES: Partial<Record<ControlAction, string>> = {
  lock: "740100",
  unlock: "740200",
  trunkOpen: "740300",
  findCar: "740400",
  windowsClose: "740500",
  windowsOpen: "740600",
  engineOn: "740700",
  engineOff: "740800",
  trunkClose: "740A00",
  windowsVent: "740E00",
  sunroofClose: "740F00",
  sunroofOpen: "740F01",
  sunroofTilt: "740F02",
  climateOff: "741000",
  climateOn: "741001",
  defrostFrontOff: "741200",
  defrostFrontOn: "741201",
  defrostRearOff: "741200",
  defrostRearOn: "741201",
  quickHeatOff: "741F00",
  quickHeatOn: "741F01",
  quickCoolOff: "742000",
  quickCoolOn: "742001",
  steeringHeatOff: "742400",
  steeringHeatOn: "742401",
  airPurifyOff: "742500",
  airPurifyOn: "742501",
  chargeStop: "742701",
};

/**
 * 指令码解析为 CarLinko 6 位 hex 控制帧。
 * 无法在公开逆向文档中确认的指令返回 null。
 */
export function resolveOpcode(cmd: ControlCommand): string | null {
  const { action } = cmd;

  const fixed = FIXED_OPCODES[action];
  if (fixed) return fixed;

  if (action === "setClimateTemp") {
    const temp = cmd.temperature;
    if (temp === undefined || Number.isNaN(temp)) return null;
    // 官方编码：0x80 + 2 × °C，例如 22°C -> 0x80+44 = 0xAC -> 7411AC
    const raw = 0x80 + Math.round(temp * 2);
    if (raw < 0 || raw > 0xff) return null;
    return `7411${raw.toString(16).toUpperCase().padStart(2, "0")}`;
  }

  if (action === "seatHeat" || action === "seatVent") {
    const level = cmd.level ?? 0;
    if (level < 0 || level > 3) return null;
    const base =
      action === "seatHeat"
        ? cmd.seat === "passenger"
          ? "7416"
          : "7415"
        : cmd.seat === "passenger"
          ? "741B"
          : "741A";
    return `${base}0${level}`;
  }

  // chargeStart 等未确认指令
  return null;
}

/** 车辆回执结果码（<deviceSn>__74<CMD><STATE><RESULT> 的 RESULT 字节） */
export const CARLINKO_ACK_CODES: Record<string, string> = {
  "00": "执行成功",
  "2A": "车辆行驶中，无法执行",
  "96": "车内检测到钥匙，已拒绝",
  "93": "车辆不在远程控制模式",
  "22": "有车门未锁，已拒绝",
  "23": "车辆已启动",
  "94": "高压系统故障",
  "95": "动力电池电量过低",
  "9A": "车辆未处于 P 挡",
  "9B": "双闪灯开启中",
  "99": "T-Box 鉴权失败",
  "44": "无操作权限：账号未获车辆 T-Box 授权",
  "04": "车控系统拒绝了指令帧",
};

export function explainAckByte(code: string | undefined): string {
  if (!code) return "未知结果";
  return (
    CARLINKO_ACK_CODES[code.toUpperCase()] ?? `车辆返回 0x${code.toUpperCase()}`
  );
}
