import type { TyreInfo, TyreSet } from "@/types/vehicle";

/** 胎压偏低异常阈值（kPa）：低于该值视为胎压异常 */
export const TYRE_LOW_KPA = 190;

export type TyreKey = "fl" | "fr" | "rl" | "rr";

export const TYRE_POSITIONS: ReadonlyArray<{ key: TyreKey; label: string }> = [
  { key: "fl", label: "左前" },
  { key: "fr", label: "右前" },
  { key: "rl", label: "左后" },
  { key: "rr", label: "右后" },
];

/** 胎压是否异常：云端标记偏低/不兼容，或数值低于安全阈值 */
export function isTyreAbnormal(info: TyreInfo | null | undefined): boolean {
  if (!info) return false;
  if (info.status === "low" || info.status === "incompatible") return true;
  return info.pressureKpa !== null && info.pressureKpa < TYRE_LOW_KPA;
}

export interface AbnormalTyre {
  key: TyreKey;
  label: string;
  info: TyreInfo;
}

export function getAbnormalTyres(
  tyres: TyreSet | null | undefined,
): AbnormalTyre[] {
  if (!tyres) return [];
  return TYRE_POSITIONS.filter(({ key }) => isTyreAbnormal(tyres[key])).map(
    ({ key, label }) => ({ key, label, info: tyres[key] }),
  );
}

/** 胎压异常位置与数值描述，例如「左前 1.82 bar，请检查胎压」 */
export function tyreAlertDetail(tyres: TyreSet | null | undefined): string {
  const abnormal = getAbnormalTyres(tyres);
  if (!abnormal.length) return "";
  const parts = abnormal.map(({ label, info }) => {
    if (info.pressureKpa !== null) {
      return `${label} ${(info.pressureKpa / 100).toFixed(2)} bar`;
    }
    return `${label}${info.status === "incompatible" ? "监测异常" : "胎压偏低"}`;
  });
  return `${parts.join("、")}，请检查胎压`;
}

/** 胎压异常状态签名：用于判断是否出现新的胎压异常，避免重复提醒 */
export function tyreAlertSignature(tyres: TyreSet | null | undefined): string {
  return getAbnormalTyres(tyres)
    .map(({ key, info }) => `${key}:${info.status}:${info.pressureKpa ?? ""}`)
    .join("|");
}
