import type {
  LocationInfo,
  TripRecord,
  TripStats,
  VehicleCapabilities,
  VehicleInfo,
  VehicleStatus,
} from "./vehicle";

/** 数据源类型：本地演示 / 奇瑞汽车直连（国内） / OpenLinko 自建网关 / CarLinko 直连（海外） */
export type DataSourceType = "mock" | "chery-cn" | "openlinko" | "carlinko";

export type ControlAction =
  | "lock"
  | "unlock"
  | "trunkOpen"
  | "trunkClose"
  | "findCar"
  | "windowsClose"
  | "windowsVent"
  | "windowsOpen"
  | "sunroofClose"
  | "sunroofOpen"
  | "sunroofTilt"
  | "engineOn"
  | "engineOff"
  | "climateOn"
  | "climateOff"
  | "setClimateTemp"
  | "defrostFrontOn"
  | "defrostFrontOff"
  | "defrostRearOn"
  | "defrostRearOff"
  | "seatHeat"
  | "seatVent"
  | "steeringHeatOn"
  | "steeringHeatOff"
  | "airPurifyOn"
  | "airPurifyOff"
  | "quickHeatOn"
  | "quickHeatOff"
  | "quickCoolOn"
  | "quickCoolOff"
  | "chargeStart"
  | "chargeStop"
  | "sentinelOn"
  | "sentinelOff"
  | "chargeScheduleOn"
  | "chargeScheduleOff";

/** 预约充电计划（开始时间与星期均按本地时间） */
export interface ChargeScheduleInput {
  /** 开始充电时间，HH:mm */
  startTime: string;
  /** 充电时长（分钟） */
  durationMin: number;
  /** 重复星期：1=周一 ... 7=周日 */
  weekdays: number[];
  /** 目标电量百分比（50~100） */
  targetSoc: number;
}

export interface ControlCommand {
  action: ControlAction;
  /** setClimateTemp 使用：目标温度 15.5 ~ 30.5 */
  temperature?: number;
  /** seatHeat / seatVent 使用：座位 */
  seat?: "driver" | "passenger";
  /** seatHeat / seatVent 使用：档位 0~3 */
  level?: number;
  /** chargeScheduleOn 使用：预约充电计划；chargeScheduleOff 可选携带上次计划 */
  chargeSchedule?: ChargeScheduleInput;
  /** 远程控制 PIN（部分适配器需要） */
  pin?: string;
}

export interface CommandResult {
  ok: boolean;
  /** 云端 / 车辆返回码 */
  code?: string;
  message: string;
  /** 车辆本身是否已回执成功 */
  deviceAck?: boolean;
}

export interface LoginCredentials {
  /** OpenLinko 网关地址，如 http://192.168.1.10:8088 */
  baseUrl?: string;
  /** OpenLinko 面板密码（可选） */
  dashboardPassword?: string;
  /** CarLinko 区域：sea | emea | me | saf | vn */
  region?: string;
  /** CarLinko 账号（邮箱 / 手机号，官方 CarLinko App 登录账号） */
  email?: string;
  /** CarLinko 账号密码（仅保存在本机，用于登录与 token 续期） */
  password?: string;
  /** CarLinko 手动 Token（高级选项，Token 过期后需重新填写） */
  token?: string;
  /** CarLinko 车辆 ID */
  vehicleId?: string;
  /** CarLinko T-Box 设备序列号 */
  deviceSn?: string;
  /** 国内「奇瑞汽车」App 绑定手机号 */
  phone?: string;
  /** 国内「奇瑞汽车」App 短信验证码（为空时尝试用本机已保存会话恢复） */
  smsCode?: string;
  /** 远程控制 PIN */
  pin?: string;
  /** 用于演示模式的昵称 */
  nickname?: string;
}

export interface LoginResult {
  ok: boolean;
  message: string;
  token?: string;
}

export interface VehicleAdapter {
  readonly type: DataSourceType;
  readonly name: string;
  readonly description: string;
  /** 是否需要配置登录信息 */
  readonly requiresAuth: boolean;
  login(credentials: LoginCredentials): Promise<LoginResult>;
  logout(): Promise<void>;
  listVehicles(): Promise<VehicleInfo[]>;
  getCapabilities(vehicle: VehicleInfo): Promise<VehicleCapabilities>;
  getStatus(vehicle: VehicleInfo): Promise<VehicleStatus>;
  getLocation(vehicle: VehicleInfo): Promise<LocationInfo | null>;
  /**
   * 查询 [startDate, endDate]（本地日期 YYYY-MM-DD，含两端）的行程记录。
   * 数据源不支持行程查询时不实现该方法。
   */
  getTrips?(
    vehicle: VehicleInfo,
    startDate: string,
    endDate: string,
  ): Promise<TripRecord[]>;
  /**
   * 查询历史行驶统计（总里程 / 纯电 / 混动 / 上次保养里程）。
   * 数据源不支持时不实现该方法。
   */
  getTripStats?(vehicle: VehicleInfo): Promise<TripStats>;
  sendCommand(
    vehicle: VehicleInfo,
    command: ControlCommand,
  ): Promise<CommandResult>;
}
