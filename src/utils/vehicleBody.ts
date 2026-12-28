import type { VehicleInfo } from "@/types/vehicle";

/** 车身形态：SUV / 轿车 */
export type VehicleBodyType = "suv" | "sedan";

export const VEHICLE_BODY_LABELS: Record<VehicleBodyType, string> = {
  suv: "SUV",
  sedan: "轿车",
};

type VehicleLike = Pick<VehicleInfo, "name" | "model" | "brand"> | null | undefined;

/** 去空格、分隔符并转小写，便于中英文关键词匹配 */
function normalize(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[\s\-_·./\\()（）]+/g, "");
}

/** 明确的轿车关键词（优先判断，避免被「瑞虎 8」等数字误伤） */
const SEDAN_KEYWORDS = [
  "sedan",
  "saloon",
  "轿车",
  "三厢",
  "arrizo",
  "艾瑞泽",
  "风云a",
  "fulwina",
  "星纪元es",
  "sterraes",
  "智界s7",
  "luxeeds7",
  "omodas5",
  "欧萌达s5",
  "东方之子",
];

/** 明确的 SUV 关键词 */
const SUV_KEYWORDS = [
  "suv",
  "越野",
  "tiggo",
  "瑞虎",
  "icar",
  "jaecoo",
  "jetour",
  "捷途",
  "omoda",
  "欧萌达",
  "exeed",
  "星途",
  "星纪元et",
  "sterraet",
  "智界r7",
  "luxeedr7",
  "风云t",
  "fulwint",
  "旅行者",
  "山海",
  "纵横",
  "大圣",
  "瑶光",
  "揽月",
  "凌云",
  "追风",
  "txl",
  "方盒子",
];

/**
 * 根据车辆名称 / 型号 / 品牌推断车身形态。
 * 优先匹配轿车关键词，再匹配 SUV 关键词；无法识别时回退为轿车。
 */
export function inferVehicleBodyType(vehicle: VehicleLike): VehicleBodyType {
  if (!vehicle) return "sedan";
  const text = normalize([vehicle.brand, vehicle.name, vehicle.model].filter(Boolean).join(" "));
  if (!text) return "sedan";
  if (SEDAN_KEYWORDS.some((keyword) => text.includes(keyword))) return "sedan";
  if (SUV_KEYWORDS.some((keyword) => text.includes(keyword))) return "suv";
  return "sedan";
}
