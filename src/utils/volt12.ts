/** 12V 蓄电池电压偏低阈值（V）：低于该值视为电瓶异常 */
export const VOLT12_LOW_V = 11.8;

/** 规范化 12V 电压：无效或明显超范围的读数按未上报处理 */
export function normalizeVolt12(
  value: number | null | undefined,
): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value <= 0 || value > 30) return null;
  return value;
}

/** 12V 电瓶是否异常（仅在有有效电压数据时判断） */
export function isVolt12Abnormal(value: number | null | undefined): boolean {
  const v = normalizeVolt12(value);
  return v !== null && v < VOLT12_LOW_V;
}

/** 12V 电瓶异常描述，例如「当前 11.20 V，低于 11.8 V」 */
export function volt12AlertDetail(value: number | null | undefined): string {
  const v = normalizeVolt12(value);
  if (v === null || !isVolt12Abnormal(v)) return "";
  return `当前 ${v.toFixed(2)} V，低于 ${VOLT12_LOW_V} V，请检查蓄电池`;
}
