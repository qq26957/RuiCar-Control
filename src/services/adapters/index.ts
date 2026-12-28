import type { DataSourceType, VehicleAdapter } from "@/types/adapter";
import { mockAdapter } from "./mock-adapter";
import { cheryCnAdapter } from "./chery-cn-adapter";
import { openLinkoAdapter } from "./openlinko-adapter";
import { carLinkoAdapter } from "./carlinko-adapter";

export interface DataSourceMeta {
  type: DataSourceType;
  name: string;
  description: string;
  badge: string;
}

export const DATA_SOURCES: DataSourceMeta[] = [
  {
    type: "mock",
    name: "演示模式",
    description: "本地模拟车辆，无需账号，完整体验车控交互",
    badge: "开箱即用",
  },
  {
    type: "chery-cn",
    name: "奇瑞汽车直连（国内）",
    description:
      "手机号 + 账号密码登录国内「奇瑞汽车」App 云端，直连控车（内置 NTSP / DTSP 签名）",
    badge: "真车控制",
  },
  {
    type: "openlinko",
    name: "OpenLinko 网关",
    description: "连接自建 OpenLinko 服务，控制真实车辆（推荐）",
    badge: "真车控制",
  },
  {
    type: "carlinko",
    name: "CarLinko 直连",
    description: "输入 CarLinko 账号密码直连云端控车（内置逆向签名与指令加密）",
    badge: "真车控制",
  },
];

export function getAdapter(type: DataSourceType): VehicleAdapter {
  switch (type) {
    case "mock":
      return mockAdapter;
    case "chery-cn":
      return cheryCnAdapter;
    case "openlinko":
      return openLinkoAdapter;
    case "carlinko":
      return carLinkoAdapter;
    default:
      return mockAdapter;
  }
}

export function getSourceMeta(type: DataSourceType): DataSourceMeta {
  return DATA_SOURCES.find((s) => s.type === type) ?? DATA_SOURCES[0];
}

export { mockAdapter, cheryCnAdapter, openLinkoAdapter, carLinkoAdapter };
