/**
 * CarLinko 遥测 blob 解码器（奇瑞集团海外车联网云，含 Jaecoo / Omoda / Exeed / Chery）
 *
 * 字段偏移来自 GitHub 开源项目 GodrezJr2/openlinko 的 docs/api-map.md，
 * 由多名车主在不同车型上真车验证（Jaecoo J5 EV、Omoda E5、Tiggo 7/8 PHEV）。
 *
 * blob 为 73 ~ 79 字节的十六进制字符串，例如：
 *   77000000000200000000FF7F056800600000000372000101B80201003100F8B8...
 */
import type { WindowPos, SunroofPos, TyreStatus } from "@/types/vehicle";

export interface DecodedTelemetry {
  doors: { fl: boolean; fr: boolean; rl: boolean; rr: boolean };
  locked: boolean;
  trunkOpen: boolean;
  hvState: number;
  windows: { fl: WindowPos; fr: WindowPos; rl: WindowPos; rr: WindowPos };
  sunroof: SunroofPos;
  volt12: number | null;
  speedKmh: number | null;
  odometerKm: number | null;
  fuelPercent: number | null;
  acOn: boolean;
  acTempC: number | null;
  batteryPercent: number | null;
  evRangeKm: number | null;
  seatHeat: {
    driver: number;
    passenger: number;
    rearLeft: number;
    rearRight: number;
  };
  seatVent: {
    driver: number;
    passenger: number;
    rearLeft: number;
    rearRight: number;
  };
  defrostFront: boolean;
  tyres: {
    fl: {
      pressureKpa: number | null;
      tempC: number | null;
      status: TyreStatus;
    };
    fr: {
      pressureKpa: number | null;
      tempC: number | null;
      status: TyreStatus;
    };
    rl: {
      pressureKpa: number | null;
      tempC: number | null;
      status: TyreStatus;
    };
    rr: {
      pressureKpa: number | null;
      tempC: number | null;
      status: TyreStatus;
    };
  };
  tyreWarn: boolean;
  fuelConsumption: number | null;
  chargeMode: "none" | "ac" | "dc";
  chargeState: number;
  chargeRemainingMin: number | null;
  chargePowerKw: number | null;
  wltcRangeKm: number | null;
  headlineRangeKm: number | null;
  windshieldHeat: boolean;
  steeringWheelHeat: boolean;
  airPurifier: boolean;
  rawLength: number;
}

export interface DecodeOptions {
  /** 胎压原始字节 → kPa 的换算系数（由车型 vehicleControlConfig.appKpaFormula 提供） */
  tpmsScale?: number;
  /** A/C 设定温度是否为半度编码（部分车型 0x80 + 2×°C） */
  halfDegreeTemp?: boolean;
}

const INVALID_CHARGE_MIN = new Set([0x3fe, 0x3ff, 0x7fe, 0x7ff]);

const TYRE_STATE_MAP: Record<number, TyreStatus> = {
  0: "normal",
  3: "normal",
  5: "normal",
  6: "normal",
  7: "normal",
  1: "low",
  2: "incompatible",
  4: "low",
};

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/[^0-9a-fA-F]/g, "");
  const len = Math.floor(clean.length / 2);
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

const u16 = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];
const u24 = (b: Uint8Array, i: number) =>
  (b[i] << 16) | (b[i + 1] << 8) | b[i + 2];

/** 把 2 bit 编码转换为车窗位置：00 关 / 01 开 / 10 半开(通风) */
function decodeWindow(bits: number): WindowPos {
  if (bits === 0) return "closed";
  if (bits === 1) return "open";
  if (bits === 2) return "vent";
  return "closed";
}

/**
 * 解码 CarLinko 遥测 blob。
 * 注意：无效字段（车休眠时）按 null 返回，不臆造数值。
 */
export function decodeCarLinkoBlob(
  hex: string,
  opts: DecodeOptions = {},
): DecodedTelemetry {
  const b = hexToBytes(hex);
  const len = b.length;
  if (len < 60) {
    throw new Error(`遥测数据长度不足（${len} 字节），请确认数据来源`);
  }
  const tpmsScale = opts.tpmsScale ?? 1.373;

  // ---- 车门 / 锁 / 后备箱 ----
  const doorMask = b[2];
  const doors = {
    fl: (doorMask & 1) !== 0,
    fr: (doorMask & 2) !== 0,
    rl: (doorMask & 4) !== 0,
    rr: (doorMask & 8) !== 0,
  };
  const locked = b[3] === 0;
  const trunkOpen = b[4] !== 0;
  const hvState = b[5];

  // ---- 车窗：每窗 2 bit，MSB → LSB：主驾、副驾、左后、右后 ----
  const winByte = b[8];
  const windows = {
    fl: decodeWindow((winByte >> 6) & 0b11),
    fr: decodeWindow((winByte >> 4) & 0b11),
    rl: decodeWindow((winByte >> 2) & 0b11),
    rr: decodeWindow(winByte & 0b11),
  };

  // ---- 天窗：0x00 关 / 0x08 滑动开 / 0x0B 翘起 ----
  const sunroofRaw = b[9];
  const sunroof: SunroofPos =
    sunroofRaw === 0x08 ? "open" : sunroofRaw === 0x0b ? "tilt" : "closed";

  // ---- 12V 电压、车速、里程 ----
  const volt12 = u16(b, 12) > 0 ? u16(b, 12) * 0.01 : null;
  const speedRaw = u16(b, 14);
  const speedKmh = speedRaw > 0 ? speedRaw / 16 : 0;
  const odometerRaw = u24(b, 18);
  const odometerKm = odometerRaw >= 0 ? odometerRaw : null;

  // ---- 油量（PHEV）----
  const fuelPercent = b[21] <= 100 ? b[21] : null;

  // ---- 空调 ----
  const acOn = b[23] !== 0;
  const tempByte = b[24];
  let acTempC: number | null = null;
  if (opts.halfDegreeTemp !== false) {
    const half = (tempByte & 0x7f) / 2;
    acTempC =
      half >= 15 && half <= 32
        ? half
        : tempByte >= 15 && tempByte <= 32
          ? tempByte
          : null;
  } else {
    acTempC = tempByte >= 15 && tempByte <= 32 ? tempByte : null;
  }

  // ---- 电量 / 续航 ----
  const batteryPercent = b[28] <= 100 ? b[28] : null;
  const evRangeRaw = u16(b, 29);
  const evRangeKm = evRangeRaw > 0 ? evRangeRaw : null;

  // ---- 座椅加热 / 通风 ----
  const seatHeat = {
    driver: b[32],
    passenger: b[33],
    rearLeft: b[34],
    rearRight: b[36],
  };
  const seatVent = {
    driver: b[37],
    passenger: b[38],
    rearLeft: b[39],
    rearRight: b[41],
  };

  // ---- 除霜 / 加热 / 净化 ----
  const defrostFront = b[42] !== 0;
  const windshieldHeat = b[64] === 1;
  const steeringWheelHeat = b[65] === 1;
  const airPurifier = b[66] === 1;

  // ---- 胎压块：bytes 44-51（4 个胎压 + 4 个温度）----
  const tpmsStatus: TyreStatus[] = [
    len >= 79 ? (TYRE_STATE_MAP[b[75]] ?? "unknown") : "unknown",
    len >= 79 ? (TYRE_STATE_MAP[b[76]] ?? "unknown") : "unknown",
    len >= 79 ? (TYRE_STATE_MAP[b[77]] ?? "unknown") : "unknown",
    len >= 79 ? (TYRE_STATE_MAP[b[78]] ?? "unknown") : "unknown",
  ];
  const tyreAt = (idx: number) => {
    const pRaw = b[44 + idx];
    const tRaw = b[48 + idx];
    const valid = pRaw !== 0xff && pRaw !== 0;
    return {
      pressureKpa: valid ? Math.round(pRaw * tpmsScale * 10) / 10 : null,
      tempC: tRaw !== 0xff ? Math.round((tRaw * 0.65 - 40) * 10) / 10 : null,
      status:
        len >= 79
          ? tpmsStatus[idx]
          : valid
            ? ("normal" as const)
            : ("unknown" as const),
    };
  };
  const tyres = { fl: tyreAt(0), fr: tyreAt(1), rl: tyreAt(2), rr: tyreAt(3) };
  const tyreWarn = Object.values(tyres).some(
    (t) => t.status === "low" || t.status === "incompatible",
  );

  // ---- PHEV 油耗 / 综合能耗 ----
  const fuelL100 = b[53] > 0 ? Math.round(b[53] * 0.1 * 10) / 10 : null;
  const mode = b[54] >> 4;
  const mag = ((b[54] & 0x0f) << 8) | b[55];
  const consumption =
    Math.round((mag * 0.1 - (mode === 1 ? 100 : 0)) * 10) / 10;

  // ---- 充电块 ----
  const chargeModeRaw = b[56];
  const chargeMode: "none" | "ac" | "dc" =
    chargeModeRaw === 1 ? "ac" : chargeModeRaw === 16 ? "dc" : "none";
  const chargeState = b[57];
  const remainRaw = u16(b, 58);
  const chargeRemainingMin =
    chargeState === 1 && !INVALID_CHARGE_MIN.has(remainRaw) ? remainRaw : null;
  const powerRaw = u16(b, 62);
  const chargePowerKw =
    chargeState === 1 || chargeState === 2
      ? Math.round(powerRaw * 0.1 * 10) / 10
      : null;

  // ---- 续航 ----
  const wltcRangeKm = u16(b, 68) > 0 ? u16(b, 68) : null;
  const headlineRangeKm = u16(b, 70) > 0 ? u16(b, 70) : null;

  return {
    doors,
    locked,
    trunkOpen,
    hvState,
    windows,
    sunroof,
    volt12,
    speedKmh,
    odometerKm,
    fuelPercent,
    acOn,
    acTempC,
    batteryPercent,
    evRangeKm,
    seatHeat,
    seatVent,
    defrostFront,
    tyres,
    tyreWarn,
    fuelConsumption: consumption || null,
    chargeMode,
    chargeState,
    chargeRemainingMin,
    chargePowerKw,
    wltcRangeKm,
    headlineRangeKm,
    windshieldHeat,
    steeringWheelHeat,
    airPurifier,
    rawLength: len,
  };
}
