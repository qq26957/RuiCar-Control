# GitHub 相关开源项目调研

在动手前，先检索了 GitHub 上围绕「奇瑞 / CarLinko / 车联网控制」的公开项目，确认了协议细节与可复用的实现思路。以下是调研结论（检索于 2026 年 12 月）。

## 一、找到的相关项目

| 项目                                                                                | 语言   | 说明                                                                                                                                                                                                      | 与本项目的关系                                                                                                                                                                                                                                |
| ----------------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [GodrezJr2/openlinko](https://github.com/GodrezJr2/openlinko)                       | Python | 自托管的 CarLinko 仪表盘 / 网关。包含登录抓 token、请求签名、WebSocket 遥测接收与二进制解码、远程控制 opcode 下发、位置查询等完整实现，并附带 `docs/api-map.md` 与 `docs/control-opcodes.md` 两份逆向文档 | **核心参考**。本项目「OpenLinko 网关」数据源直接复用它的 REST 契约；「CarLinko 直连」数据源按其 `tools/auth.py` 与 `tools/carlinko_crypto.py` 的逆向成果内置了登录签名、请求签名与控制帧 AES-128-ECB 加密；遥测解码与指令码表均依据其文档实现 |
| [Przemko92/chery-ha-integration](https://github.com/Przemko92/chery-ha-integration) | Python | Home Assistant 的奇瑞欧洲版（Chery Europe）车辆集成，封装了车主账号登录、车辆列表、状态轮询与部分远程控制                                                                                                 | 验证了账号体系、车辆信息字段与状态模型的通用性                                                                                                                                                                                                |
| [thititongumpun/ha-carlinko](https://github.com/thititongumpun/ha-carlinko)         | Python | 另一份 Home Assistant CarLinko 集成，聚焦 CarLinko 云端接口                                                                                                                                               | 佐证 CarLinko 接口在不同地区（sea / emea / me / saf / vn）的域名与路径规律                                                                                                                                                                    |
| [GodrezJr2/j5-ev-dashboard](https://github.com/GodrezJr2/j5-ev-dashboard)           | JS/TS  | 基于 CarLinko 数据的电动车仪表盘，展示电量、续航、充电等状态                                                                                                                                              | 参考了车况可视化与「充电中 / 已完成」等状态表达                                                                                                                                                                                               |
| [q10283245/chery-cloud-sdk](https://github.com/q10283245/chery-cloud-sdk)           | Python | 国内「奇瑞汽车」App 云端协议 SDK（MIT）：UAA 账号密码 / 短信登录、BFF 车辆列表 / TSP 凭证、NTSP HMAC 签名与 DTSP SHA-256 信封签名、控制指令目录                                                           | **国内直连核心参考**。`src/services/chery-cn-crypto.ts` 与 `chery-cn-adapter.ts` 的签名、端点与指令映射均来自它的 `protocol/`                                                                                                                 |
| [zyl2135938034-ops/chery-linker](https://github.com/zyl2135938034-ops/chery-linker) | Kotlin | 国内奇瑞远端控车实测项目（短信登录、车辆数据、车控、UAA / TSP 接口）                                                                                                                                      | 验证了国内登录链路、车辆列表字段、车况解析与车控请求格式                                                                                                                                                                                      |
| [cumtwjq/chery-arrizo8-ha](https://github.com/cumtwjq/chery-arrizo8-ha)             | Python | Home Assistant 国内奇瑞（艾瑞泽 8）集成，实测 DTSP 平台车况与控制、手机号 + 密码登录（AES-CBC 挑战加密）                                                                                                  | 验证了账号密码登录加密流程（`secret` → `token/secret/app`）、DTSP 信封签名、状态字段语义（车窗 1/2/3、门锁 0/1、天窗 1/2/9/12 等）与控制指令                                                                                                  |

> 说明：GitHub 上**没有**现成的、以 Vue3 内嵌 WebView（Capacitor / Cordova）方式实现奇瑞车控的安卓 App。因此本项目的定位是：**把开源社区已逆向出的协议能力，做成一个体验完整的移动端 App**。

## 二、关键协议资料（来自 openlinko 文档）

### 1. 云端接口（CarLinko）

- REST 域名：`https://cqr-api-{region}.hzhjcl.com`，`region` 可选 `sea` / `emea` / `me` / `saf` / `vn`
- WebSocket：`ws://wss-cqr-{region}.hzhjcl.com:4002`
- 请求头：`token`、`timestamp`、`signature`（HMAC-SHA256 → Base64）、`language: en`、`user-agent: Dart/3.10 (dart:io)`、POST 时 `content-type: application/json`；`v-data` 不做校验可省略
- 响应信封：`{ data, code: "0000", msg }`

主要端点：

| 方法 | 路径                                 | 用途                                                                               |
| ---- | ------------------------------------ | ---------------------------------------------------------------------------------- |
| POST | `/user/login`                        | 账号密码登录，返回 `data.token`（直连模式使用）                                    |
| GET  | `/pub/timestamp`                     | 获取服务器时间戳（用于签名）                                                       |
| GET  | `/user/info`                         | 用户信息，`data.id` 即加密控制帧所需的 userId                                      |
| GET  | `/user/vehicle`                      | 车辆列表（含 `vehicleId` / `deviceId`(deviceSn) / `vin` / `vehicleControlConfig`） |
| GET  | `/user/vehicle/state/{vehicleId}`    | 车辆状态 hex blob（与 WS action:6 相同，直连模式直接 REST 读取）                   |
| GET  | `/user/vehicle/isOnline/{vehicleId}` | 车辆是否在线                                                                       |
| POST | `/user/vehicle/remoteControl`        | 远程控制，body `{ vehicleId, deviceSn, data: "<hex>", timeOut: 20 }`               |
| POST | `/maps/deviceLocate`                 | 车辆定位，body `{ sn, showAddress: 0 }`（标志反转：0 返回地址，1 只返回坐标）      |
| GET  | `/netty/getConnect/2/{deviceSn}`     | 查询 T-Box 长连接                                                                  |

WebSocket 遥测握手：

```
>> {"action":1,"data":{"token":"...","vehicleId":"..."}}   // 鉴权
<< {"action":1,"code":"0000"}
>> {"action":6}                                             // 订阅遥测
<< {"action":6,"code":"0000","data":"<hex 遥测 blob>"}
```

### 2. 远程控制指令

指令为 6 位十六进制：`74 <CMD> <STATE>`。发送前通常需要先发初始化帧 `2301` / `24` / `77`。

| 功能                     | 指令                         | 功能                     | 指令                         |
| ------------------------ | ---------------------------- | ------------------------ | ---------------------------- |
| 上锁                     | `740100`                     | 解锁                     | `740200`                     |
| 打开后备箱               | `740300`                     | 关闭后备箱               | `740A00`                     |
| 寻车（闪灯鸣笛）         | `740400`                     | 关闭全部车窗             | `740500`                     |
| 打开全部车窗             | `740600`                     | 车窗通风（半开）         | `740E00`                     |
| 启动发动机               | `740700`                     | 远程熄火                 | `740800`                     |
| 关闭天窗                 | `740F00`                     | 打开天窗                 | `740F01`                     |
| 天窗翘起通风             | `740F02`                     | 关闭空调                 | `741000`                     |
| 开启空调                 | `741001`                     | 设置温度                 | `7411` + (0x80 + 2×℃)        |
| 前挡除霜 开/关           | `741201` / `741200`          | 主驾座椅加热 1~3 档 / 关 | `741501`~`741503` / `741500` |
| 副驾座椅加热 1~3 档 / 关 | `741601`~`741603` / `741600` | 主驾座椅通风 1~3 档 / 关 | `741A01`~`741A03` / `741A00` |
| 副驾座椅通风 1~3 档 / 关 | `741B01`~`741B03` / `741B00` | 快速升温 开/关           | `741F01` / `741F00`          |
| 快速降温 开/关           | `742001` / `742000`          | 方向盘加热 开/关         | `742401` / `742400`          |
| 空气净化 开/关           | `742501` / `742500`          | 停止充电                 | `742701`                     |

回执格式：`<deviceSn>__74<CMD><STATE><RESULT>`，`RESULT = 00` 表示成功。常见错误码：

| 错误码 | 含义       | 错误码 | 含义           |
| ------ | ---------- | ------ | -------------- |
| `2A`   | 车辆行驶中 | `96`   | 车内有钥匙     |
| `93`   | 非远程模式 | `22`   | 车门未锁       |
| `23`   | 已启动     | `94`   | 高压故障       |
| `95`   | 电量过低   | `9A`   | 非 P 挡        |
| `9B`   | 双闪开启   | `99`   | T-Box 鉴权失败 |

### 3. 遥测 blob（约 73~79 字节）

| 偏移               | 含义                        | 备注                                                                                   |
| ------------------ | --------------------------- | -------------------------------------------------------------------------------------- |
| byte 2             | 车门                        | bit1 主驾 / bit2 副驾 / bit3 左后 / bit4 右后（1 = 未关）                              |
| byte 3             | 门锁                        | 0 = 已上锁                                                                             |
| byte 4             | 后备箱                      | 1 = 打开                                                                               |
| byte 8             | 车窗                        | 每窗 2 bit（MSB→LSB：左前/右前/左后/右后），`00` 关 / `01` 开 / `10` 半开              |
| byte 9             | 天窗                        | `0x08` 打开 / `0x0B` 翘起                                                              |
| byte 12~13         | 12V 电压                    | ×0.01 V                                                                                |
| byte 14~15         | 车速                        | ÷16 km/h                                                                               |
| byte 18~20         | 总里程                      | 无符号 24 位                                                                           |
| byte 21            | 油量                        | %                                                                                      |
| byte 23            | 空调开关                    |                                                                                        |
| byte 24            | 空调温度                    | `(b & 0x7F) / 2` ℃                                                                     |
| byte 28            | 电量                        | %                                                                                      |
| byte 29~30         | EV 续航                     | 无符号 16 位                                                                           |
| byte 32~33 / 37~38 | 主/副驾座椅加热 / 座椅通风  |                                                                                        |
| byte 42            | 前挡除霜                    |                                                                                        |
| byte 44~51         | 胎压 / 胎温                 | 4 轮各 2 字节；`0xFF` 无效；kpa = raw × 1.373，temp = raw × 0.65 − 40                  |
| byte 56 / 57       | 充电口类型 / 充电状态       | 类型 0 无 / 1 交流 / 16 直流；状态 0 空闲 / 1 充电 / 2 完成 / 3 取消 / 4 过热 / 5 停止 |
| byte 58~59         | 剩余充电分钟                | `3FE` / `3FF` / `7FE` / `7FF` 视为无效                                                 |
| byte 62~63         | 充电功率                    | ×0.1 kW                                                                                |
| byte 68~69 / 70~71 | WLTC 续航 / 表显续航        |                                                                                        |
| byte 75~78         | 间接式胎压状态（79 字节帧） | 0/3/5/6/7 正常，1 不足，2 不兼容，4 偏低                                               |

解码逻辑实现见 [`src/services/telemetry-decoder.ts`](../src/services/telemetry-decoder.ts)，指令映射见 [`src/services/control-codes.ts`](../src/services/control-codes.ts)。

### 4. 直连协议还原细节（实现于 `src/services/carlinko-crypto.ts` 与 `carlinko-adapter.ts`）

**请求签名**

```
signature = Base64( HMAC-SHA256( "mYj3fzMpn77bir66", 紧凑 JSON(按键名升序排序的 {参数..., timestamp}) ) )
```

- `timestamp` 为毫秒时间戳字符串；JSON 无空格、不转义非 ASCII（与 Dart `jsonEncode` 一致）。
- 登录接口与普通请求签名时**所有参数值转字符串**；`remoteControl` 的 `timeOut` 必须保持**数字**参与签名，否则服务端验签失败。
- `deviceLocate` 的签名只包含 `timestamp`。
- 登录 body：`account / password / method=PASSWORD / appType=APP / osType=ANDROID / appName=CarLinko / appVersion=1.12.0 / osVersion / language=en / timeZone / phoneBrand / phoneModel / md5="" / verifyCode="" / dateTime(毫秒字符串)`，返回 `data.token`；`10012` = 账号不存在。

**控制帧加密（74xxxx 执行类指令必须加密）**

```
frame     = hex(opcode) + VIN(ascii) + userId(ascii)，补 \x00 到 16 字节整数倍
randomHex = 8 字节随机数的 16 位小写 hex（每条指令重新生成）
key       = hex("A0F47CB6677BE6A3" + randomHex)        // 16 字节
data      = "66" + randomHex + hex( AES-128-ECB-Encrypt(key, frame) )
```

- 初始化帧 `2301` / `24` / `77` 保持明文。
- WebCrypto 不提供 ECB：实现对每个 16 字节分组单独使用 AES-CBC + 全零 IV，截掉自动补的 PKCS#7 填充块，数学上等价于 ECB。
- 已使用 openlinko 真车抓包向量（`741001` + VIN `MF7HD27B8TJ014064` + uid `88504`）校验加密结果逐字节一致。
- 若 T-Box（旧固件）拒绝加密帧，回执为裸 `74RR`（如 `7404`），此时自动回退明文重试一次（帧未被理解，不会重复执行）。
- 回执 `44`（`sub_permission_error`）= 该 CarLinko 账号未被车辆 T-Box allow-list 授权；token 较旧（>1 小时）时自动重登重发一次。
- 登录失效码：`9997` / `40001` / `40003` / `401` / `1001` / `1002`；`50043` = 车辆网络不佳或休眠，`50008` = 车辆不在线，`50052` = 暂无定位。
- 自动重新登录带退避（60s × 2^(n-1)，上限 30 分钟），避免高频登录触发风控。
- Android 端通过 `capacitor.config.ts` 开启 `CapacitorHttp`，用原生 HTTP 绕过 WebView CORS。

### 5. OpenLinko 网关 REST 契约（本项目网关模式使用）

| 方法 | 路径            | 说明                                                                                   |
| ---- | --------------- | -------------------------------------------------------------------------------------- |
| GET  | `/api/summary`  | 车辆状态汇总（含 `api_version` 等字段），同时承担登录态探测                            |
| POST | `/api/control`  | body `{ data: "<hex opcode>", timeOut: 20 }`，返回 `{ ok, code, msg, result, reason }` |
| GET  | `/api/location` | 返回 `{ enabled, lat, lng, ts, age_s, moving, since }`                                 |
| POST | `/api/login`    | body `{ password }`，面板开启访问密码时使用；未授权时返回 401                          |

## 三、真车接入方式：奇瑞国内直连、OpenLinko 网关与 CarLinko 直连

1. **奇瑞汽车直连（国内）**：面向绑定国内「奇瑞汽车」App 的车辆。App 内直接实现 UAA 账号密码登录（AES 加密挑战）、refresh token 续期、BFF 车辆列表 / TSP 凭证、NTSP（platform=0）HMAC-SHA256 签名与 DTSP（platform=1）SHA-256 信封签名，无需自建服务器。
2. **OpenLinko 网关**：协议细节留在网关上，App 只对接简单的本地 HTTP API。网关负责登录、签名、遥测与指令下发，适合长期稳定使用（尤其 Apple/网页端或需要远程访问时）。
3. **CarLinko 直连**：把从 openlinko 逆向出的登录签名、请求签名、AES-128-ECB 控制帧加密直接内置进 App，输入 CarLinko 账号密码即可直连云端读写车况与控车，无需自建服务器或手动填 token。其协议常量来自 App 安装包反汇编，若官方 App 升级导致协议变化，需要同步更新逆向参数；此时可退回网关模式。
4. 因此 App 端设计了四种数据源，把「协议细节」与「界面体验」解耦：

```mermaid
flowchart LR
  A[Vue3 + Vant 页面] --> B[Pinia Stores]
  B --> C{VehicleAdapter}
  C --> D[MockAdapter<br/>本地演示]
  C --> G[CheryCnAdapter<br/>国内直连 · UAA + NTSP/DTSP]
  C --> E[OpenLinkoAdapter<br/>HTTP 网关 · 推荐真车]
  C --> F[CarLinkoAdapter<br/>海外账号直连 · 内置签名/AES]
  G -. 原生 HTTP / HTTPS .-> H[奇瑞国内云端 / T-Box]
  E --> I[自建 OpenLinko 网关] --> J[奇瑞海外云端 / T-Box]
  F -. 原生 HTTP / HTTPS .-> J
```

## 四、国内「奇瑞汽车」App 云端协议速查（实现于 `chery-cn-adapter.ts` / `chery-cn-crypto.ts`）

| 环节             | 接口                                                                                                   | 说明                                                                                                                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 登录挑战         | `POST https://uaa2c.chery.cn/api/v1/common/secret`                                                     | body `{ algorithm: "aes", username: 手机号 }`，返回 `random`（key）与 `iv`（可能嵌套在 `data.data` 的 JSON 字符串中）                                                                           |
| 密码登录（推荐） | `POST /api/v1/uaa/mobile/token/secret/app`                                                             | body `{ username, password, client_id: "bigapp", source: 20, deviceCode: "Google", deviceType: "android", deviceId }`；`password = Base64(AES-CBC(PKCS7("密码                                   | random"), key=random, iv=iv))`，返回 `accessToken`/`refreshToken`/`expireAt` |
| 短信验证码       | `POST https://uaa2c.chery.cn/api/v1/common/mobile/sms`                                                 | body `{ mobile, template: "login" }`（SDK 新版为 `template: "register_verification_code"` + `slideVerifyParam`）；1 小时限 3 条；近期需滑块人机校验，未带合法滑块结果会报 `slide.verify.failed` |
| 验证码登录       | `POST /api/v1/uaa/mobile/mobile-code-login`                                                            | body `{ mobile, verificationCode, source: 20, deviceModel, deviceType: "android", deviceId }`，返回 `accessToken` / `refreshToken` / `expireAt`                                                 |
| 刷新登录态       | `POST /api/v1/uaa/oauth/refresh-token`                                                                 | body `{ client_id: "bigapp", grant_type: "refresh_token", refresh_token }`，成功轮换 access / refresh；401/403 表示失效                                                                         |
| 车辆列表         | `GET https://mobile-consumer-sapp.chery.cn/web/chery/car-service/v2/car-manage/list`                   | query `access_token / terminal=3 / mergeAuthFlag=1 / ntspUrlFlag=1` + `Authorization: Bearer`；`platform` 0=NTSP、1=DTSP、2=STSP；`powerType` 1=BEV、2=PHEV、3=ICE                              |
| TSP 凭证         | `POST /web/chery/car-service/v2/car-appsdk/getTspSdkToken`                                             | 返回 `sdk_token`（JWT）、`userId`、`dtspUserId`、`sdk_token_expire`                                                                                                                             |
| NTSP 车况        | `POST https://app-lioncloud.mychery.com/asd/v1/rt/data`                                                | body `{ vin }`，成功码 `000000`                                                                                                                                                                 |
| NTSP 控车        | `POST /asc/v1/vc/<feature>`                                                                            | body `{ clientType: 1, seq: "<vin>-<ms>", vin, ...参数 }`，受理码 `A00079`；`A00082` 指令下发中；`A00877` 验签失败                                                                              |
| NTSP 定位        | `POST /asd/v1/vehicle/location`                                                                        | body `{ vin }`，失败时回退车况经纬度                                                                                                                                                            |
| DTSP 车况        | `POST https://cloudrivechery.mychery.com:443/cheryAppData/vehicleRealtimeData/getVehicleConditionData` | 信封内层 `{ vin }`，`resultCode` 200/0 成功                                                                                                                                                     |
| DTSP 控车        | `POST /cheryAppControl/vehicleRemoteControl/vehicleCommand/<action>`                                   | 信封内层 `{ userId, vin, ...参数 }`，返回 `data.seq` 即已受理；`999` 凭证失效、`616` 唤醒失败、业务 `401` 参数/车型不支持                                                                       |

**签名算法**

```
// NTSP：请求头 HMAC-SHA256（结果大写 Base64）
payload = canonicalBody(body)
        + "secretKey=de07173a4e4b35c3067fb5333e48e300&nonce=<32位>&timestamp=<ms>&x-App-Id=chery"
sign    = UPPER(Base64(HMAC-SHA256(secretKey, payload)))
// canonicalBody：key 升序；标量 "k=v&"；对象 "k=<递归>&"；数组 "k=" 逐项拼接后 "&"
// 请求头：Authorization: <sdk_token>（无 Bearer）、timestamp、nonce、x-App-Id、x-App-Sys: Android、
//        x-App-Sys-Version: 33、x-Mobile-Model、sign、userId（可选）

// DTSP：服务端信封 SHA-256（不是 HMAC）
canonical = "appId=356309228802482809&data=<紧凑JSON>&requestId=<32位>&version=0100&secretKey=Zm4LAg..."
sign      = UPPER(Base64(SHA-256(canonical)))
envelope  = { appId, data, requestId, version: "0100", sign }
// 请求头：userId: <dtspUserId>、access_token: <sdk_token>、timestamp、nonce
```

**常用指令映射（左侧为 App 内部动作）**

| 动作                   | NTSP 路径与参数                                                                                               | DTSP 路径后缀与参数                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| 上锁 / 解锁            | `lockControl` `{ lockType: "0" / "1" }`                                                                       | `doorState` `{ doorState: "0" / "1" }`                                                                                  |
| 开 / 关后备箱          | `tailgateControl` `{ controlType: "1" / "0" }`                                                                | `liftgateOperateState` `{ liftgateOperateState: "1" / "0" }`                                                            |
| 寻车                   | `findCar` `{ controlType: 3 }`                                                                                | `findCar` `{}`                                                                                                          |
| 车窗 关 / 通风 / 开    | `windowControl` `{ controlType: "0" / "2" / "1" }`                                                            | `windowState` `{ windowState: "0" / "1" / "3" }`                                                                        |
| 天窗 关 / 开 / 翘起    | `skylightControl` `{ skylightType, controlType: "0" / "1" / "2" }`                                            | `sunroofOperateState` `{ sunroofType, sunroofOperateState: "0" / "1" / "2", sunroofState: "11" }`（未配置天窗则无能力） |
| 启动 / 熄火            | `engineControl` `{ controlType: "1" / "0", times: 15 }`                                                       | `engineState` `{ engineState: "1" / "0", engineTime: 15 }`                                                              |
| 空调开 / 关 / 调温     | `airControl` `{ airType, airControlType: "1"/"0", temperature, times: "15" }`                                 | `airState` `{ airType, airState: 1/0, airTemperature, airTime: "15"/"10" }`（关闭时补 24 / 10）                         |
| 前 / 后挡除霜          | `frontWindshieldControl` `{ frontWindshieldHeat: "1"/"0" }` / `rear/window/defrosting` `{ controlType: 1/0 }` | `airState` `{ fWinHeatingState: "1"/"0" }` / `{ rWinHeatingState }`                                                     |
| 座椅加热 / 通风（0~3） | `seatControl` `{ mSeatHeating / pSeatHeating / mSeatAiry / pSeatAiry }`                                       | `airState` `{ dSeatHeatingState / pSeatHeatingState / dSeatVentilateState / pSeatVentilateState }`                      |
| 方向盘加热             | `steeringWheelControl` `{ controlType: "1"/"0" }`                                                             | 不支持                                                                                                                  |
| 空气净化               | `airControl` `{ airType, airPurControlType: "1"/"0" }`                                                        | `airState` `{ airPurification: "1"/"0" }`                                                                               |
| 一键暖 / 冷            | `heatingControl` / `coolingControl` `{ mainSwitch: 1/0, duration: 15 }`                                       | 不支持                                                                                                                  |
| 充电启 / 停            | `chargeStartStopControl` `{ controlType: "1"/"0" }`                                                           | 不支持                                                                                                                  |

**车况字段语义（从返回 JSON 扁平化后按别名容错查找）**

- 门锁 `doorLock`：0 = 已锁 / 1 = 未锁；车门 `frontLeftDoor` 等：0 = 关闭。
- 车窗 `frontLeftWindowState` 等：1 = 通风 / 2 = 关闭 / 3 = 完全开启；天窗 `sunroofState`：1 = 关闭 / 2 = 开启 / 9、12 = 翘起。
- 发动机 `engineState`：0 = 熄火 / 1 = 运行；空调 `airState`：0 = 开启 / 1 = 关闭。
- 充电 `chargingGun`：1 = 充电中 / 0 = 停止；电量 `electricitySurplus | soc`（65535 忽略）；油量 `oilSurplus`。
- 胎压 `leftFrontTyrekPa` 等（旧字段 `lFrontTyre` 按 `tyreUnit` 换算 kPa）。
- `STSP`（platform=2）需要 RSA / AES 鉴权，当前版本不支持并给出明确提示。

## 五、调研结论

- Vue3 内嵌 WebView + Capacitor 桥接原生能力的方案完全可行：UI 迭代快、跨平台、可直接在浏览器里调试；原生只保留少量必要能力（触觉反馈、Toast、定位、状态栏、地图导航、设备信息）。
- 真车接入有三条路：绑定国内「奇瑞汽车」App 的车辆直接用 App 内的「奇瑞汽车直连（国内）」；追求稳定可选自建 OpenLinko 网关；海外 CarLinko 账号可用「CarLinko 直连」。
- 国内直连已实现完整链路：账号密码登录（AES 挑战加密）→ refresh 续期 → 车辆列表 → TSP 凭证 → 车况读取（NTSP / DTSP）→ 定位 → 车控下发（NTSP A00079 / DTSP seq）→ 本地会话恢复与统一字段解析；短信登录因滑块校验（`slide.verify.failed`）保留为备选；STSP 平台明确提示暂不支持。
- CarLinko 直连已实现完整链路：登录 → 车辆列表 → REST 遥测 → 在线状态 → 云端定位 → 加密控制帧下发 → 回执解析（含 0x44 / 裸 74RR 处理）。
- **适用范围**：CarLinko 直连面向奇瑞集团海外 CarLinko 体系（Jaecoo / Omoda / Exeed / Chery 海外账号，region 为 sea / emea / me / saf / vn）；国内「奇瑞汽车」App 绑定的账号必须使用「奇瑞汽车直连（国内）」（UAA / BFF / LionCloud / DTSP 体系）。
