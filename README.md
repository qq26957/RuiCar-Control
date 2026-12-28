# 奇瑞车控（Chery Car Control）

一个用 **Vue 3 + Vite + TypeScript + Vant** 编写界面、通过 **Capacitor** 内嵌进 Android WebView 的奇瑞汽车远程控制 App。它不写原生 UI，只用少量原生插件桥接触觉反馈、定位、地图导航等能力，同时支持在浏览器里直接开发调试。

> 本项目为个人学习与技术研究用途，**非奇瑞官方软件**。请仅用于控制本人车辆，遵守当地法律法规与车厂服务条款。

## 功能特性

- **远程车控**：上锁 / 解锁、后备箱开 / 关、寻车、车窗关闭 / 通风 / 打开、天窗关闭 / 翘起 / 打开、发动机启动 / 熄火、充电开始 / 停止
- **空调与舒适**：空调开关、15.5~30.5 ℃ 温度滑条与加减（防抖下发）、快速降温 / 升温、前 / 后挡除霜、空气净化、主副驾座椅加热 / 通风 0~3 档、方向盘加热
- **车辆状态**：电量、纯电续航、油量 / 燃油续航、总里程、车外温度、12V 电瓶、门锁 / 车门 / 车窗 / 天窗 / 后备箱 / 空调状态、四轮胎压与胎温、充电功率与剩余时间
- **车辆定位**：位置卡片、经纬度、地址、手机定位计算直线距离、一键调起高德 / 百度 / 系统地图导航、远程寻车
- **消息中心**：车辆告警（按严重程度排序）、本次会话操作记录、清空记录
- **安全与偏好**：4 位 PIN 码保护远程控制、自动刷新间隔、触觉反馈开关、数据源切换
- **Android 原生能力**：状态栏 / 沉浸式、原生 Toast、震动反馈、GPS 定位、网络监听、返回键处理（双击退出）、读取设备信息
- **PWA / Web 降级**：浏览器调试时所有原生能力自动回退

## 四种数据源

| 数据源                               | 说明                                                                                                                 | 适用场景                                                             |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| **演示模式**                         | 内置两辆模拟车（瑞虎 8 PLUS 鲲鹏 e+ PHEV、风云A9L PHEV），状态保存在 localStorage，所有指令本地模拟执行              | 开箱即用，体验完整交互                                               |
| **奇瑞汽车直连（国内）**（真车控制） | 手机号 + 登录密码（AES 加密传输）登录国内「奇瑞汽车」App 云端，内置 UAA 登录、refresh 续期与 NTSP / DTSP 签名        | 控制真实车辆（无需自建服务器，适用于绑定国内「奇瑞汽车」App 的车辆） |
| **OpenLinko 网关**                   | 连接自己部署的 [OpenLinko](https://github.com/GodrezJr2/openlinko) HTTP 网关，网关负责登录、签名、遥测解码与指令下发 | 控制真实车辆（需一台常开的网关设备）                                 |
| **CarLinko 直连**（真车控制）        | 输入 CarLinko 账号密码直连云端，内置逆向的登录签名、请求签名与 AES-128-ECB 控制帧加密，自动续期 token                | 控制真实车辆（无需自建服务器，适用于海外 CarLinko 账号）             |

协议与开源项目调研详见 [docs/GITHUB-RESEARCH.md](docs/GITHUB-RESEARCH.md)。

## 技术栈

- Vue 3.5 + TypeScript 5.9 + Vite 8
- Pinia 4（settings / session / vehicle 三个 store）
- Vue Router 5（`/login` + 5 个底部 Tab 页面）
- Vant 4（深色主题，CSS 变量覆盖）
- Capacitor 9（`@capacitor/core`、`android`、`app`、`geolocation`、`haptics`、`network`、`preferences`、`status-bar`、`toast`）
- 自定义原生插件 `CheryNative`（Java）：地图导航、设备信息、沉浸式

## 目录结构

```
├─ src/
│  ├─ types/               # 车辆状态模型、适配器接口
│  ├─ services/
│  │  ├─ adapters/         # mock / chery-cn / openlinko / carlinko 四种适配器
│  │  ├─ chery-cn-crypto.ts # 奇瑞国内直连：NTSP HMAC-SHA256 / DTSP SHA-256 信封签名
│  │  ├─ carlinko-crypto.ts # CarLinko 直连：签名、AES-128-ECB 控制帧、设备画像
│  │  ├─ control-codes.ts  # 奇瑞控制 opcode 表与回执码
│  │  ├─ telemetry-decoder.ts # 遥测 hex blob 解码
│  │  └─ native.ts         # Capacitor 原生能力封装（Web 自动降级）
│  ├─ stores/              # Pinia：settings / session / vehicle
│  ├─ composables/         # useControl：PIN 校验 + 指令分发
│  ├─ components/          # AppIcon / CarIllustration / ControlTile / SectionCard / PinDialog
│  ├─ layouts/MainLayout.vue # Tabbar、自动刷新、网络监听、返回键
│  └─ views/               # Login / Home / Control / Location / Messages / Settings
├─ android/                # Capacitor 生成的 Android 工程 + CheryNativePlugin.java
├─ docs/GITHUB-RESEARCH.md # GitHub 调研与协议速查
└─ capacitor.config.ts
```

## 快速开始（Web 调试）

环境要求：Node.js ≥ 22.18（推荐 24+）、npm。

```bash
npm install
npm run dev          # 打开终端提示的地址，默认演示模式即可完整体验
npm run type-check   # vue-tsc 类型检查
npm run build        # 产物输出到 dist/
```

## 部署 OpenLinko 网关（真车模式）

1. 按 [openlinko](https://github.com/GodrezJr2/openlinko) 的 README 在电脑 / 服务器 / NAS / 树莓派上部署服务并完成 CarLinko 账号登录。
2. 确认网关地址可被手机访问，例如 `http://192.168.1.10:8088`（同局域网）或通过 Tailscale 等组网访问。
3. 在 App 登录页选择「OpenLinko 网关」，填入网关地址；若网关开启了面板访问密码，同时填写密码。
4. 点击「连接 OpenLinko 网关」即可查看车况并远程控制。

> 应用已开启 `allowMixedContent` 与 `usesCleartextTraffic`，Android WebView 可以直接访问局域网 `http://` 网关。

## 使用奇瑞汽车直连（国内，真车模式，无需服务器）

适用于车辆绑定在国内「奇瑞汽车」App 的用户。直连协议来自公开逆向项目（[chery-cloud-sdk](https://github.com/q10283245/chery-cloud-sdk)、[chery-linker](https://github.com/zyl2135938034-ops/chery-linker)、[chery-arrizo8-ha](https://github.com/cumtwjq/chery-arrizo8-ha)），实现在 `src/services/adapters/chery-cn-adapter.ts` 与 `src/services/chery-cn-crypto.ts`：

- **登录（推荐账号密码）**：先 `POST https://uaa2c.chery.cn/api/v1/common/secret`（body `{ algorithm: "aes", username }`）取得 `random` / `iv`，将 `密码|random` 做 AES-CBC（PKCS#7）加密后 `POST /api/v1/uaa/mobile/token/secret/app` 登录，得到 `accessToken` / `refreshToken`。短信登录仍保留在「改用短信验证码登录」中：`POST /api/v1/common/mobile/sms` + `POST /api/v1/uaa/mobile/mobile-code-login`，但该接口近期要求滑块人机校验（`slide.verify.failed`），纯协议发送大概率失败。
- **续期**：`POST /api/v1/uaa/oauth/refresh-token`（`client_id=bigapp`）自动续期并轮换 refresh token；登录凭证与 TSP 凭证仅保存在本机，冷启动免登录，refresh 失效时自动用保存的账号密码重新登录。
- **车辆列表**：BFF `GET https://mobile-consumer-sapp.chery.cn/web/chery/car-service/v2/car-manage/list`，再由 `getTspSdkToken` 换取 `sdk_token`、`userId`、`dtspUserId`。
- **车况 / 控车**按车辆 `platform` 分流：
  - `platform = 0`（NTSP / LionCloud，`https://app-lioncloud.mychery.com`）：请求头 HMAC-SHA256 签名（`secretKey/nonce/timestamp/x-App-Id=chery`，结果大写 Base64），车况 `POST /asd/v1/rt/data`，控车 `POST /asc/v1/vc/<feature>`，成功码 `A00079`（已受理）。
  - `platform = 1`（DTSP，`https://cloudrivechery.mychery.com:443`）：`appId/data/requestId/version/secretKey` 串做 SHA-256 后大写 Base64 作为信封签名，车况 `getVehicleConditionData`，控车 `/cheryAppControl/vehicleRemoteControl/vehicleCommand/<action>`，受理后返回 `seq`。
  - `platform = 2`（STSP，需要 RSA/AES 鉴权）：暂不支持，会提示明确错误。
- **定位**：NTSP 优先 `POST /asd/v1/vehicle/location`，失败时回退到车况中的经纬度缓存。
- **指令语义**：云端受理即视为已下发（车辆实际执行约 10~30 秒，下发后 App 会自动延迟刷新车况确认）；车控请求从不自动重发，避免重复执行物理动作。

使用方法：

1. 登录页数据源选择「奇瑞汽车直连（国内）」。
2. 填写国内「奇瑞汽车」App 绑定的 11 位手机号与账号登录密码（忘记密码可在官方 App 内找回或设置），点击「连接奇瑞汽车（国内）」。
3. 首次登录后本机会保存会话与账号密码，下次冷启动无需重新登录（refresh token 失效时自动用密码重新登录）。

注意事项：

- 短信验证码接口当前触发滑块人机校验（`slide.verify.failed`），App 内无法完成滑块，请使用账号密码登录。
- 登录可能与官方 App 互挤登录态；账号密码仅保存在本机，用于自动续期与重新登录。若本机会话被云端回收或过期（刷新令牌失效，返回 `uaa.oauthAccessToken.find.fail`），App 会自动清理旧会话并回退到账号密码重新登录。
- 仅支持本人账号下已绑定车辆；`STSP` 平台暂不支持。
- 部分指令（如方向盘加热、一键冷/暖、充电启停等）仅按公开协议资料实现，未在所有车型实车验证；DTSP 平台暂不支持方向盘加热、一键冷/暖与充电启停，控制页会按车辆能力自动隐藏。
- 车辆深度休眠或离线时，车况可能是最后一次缓存值，唤醒车辆后再下发指令成功率更高。

## 使用 CarLinko 直连（真车模式，无需服务器）

直连模式把 GitHub 开源项目 [openlinko](https://github.com/GodrezJr2/openlinko) 逆向出的云端协议直接内置进 App：

- **登录**：`POST /user/login`，账号密码 + HMAC-SHA256 签名，返回 `token`；签名密钥为 App 内置常量（见 `src/services/carlinko-crypto.ts`）。
- **车况**：`GET /user/vehicle/state/{vehicleId}` 直接读取 hex 遥测 blob，`GET /user/vehicle/isOnline/{vehicleId}` 获取在线状态。
- **定位**：`POST /maps/deviceLocate`，返回云端缓存的最后位置与地址。
- **控车**：`POST /user/vehicle/remoteControl`。`74xxxx` 执行类指令自动用 VIN + userId 构造帧并做 AES-128-ECB 加密（`66 + randHex + 密文`），回执 `RESULT=00` 即车辆已执行；若账号未被 T-Box 授权会提示 `0x44`，旧固件拒绝加密帧时自动回退明文重试一次。
- **续期**：遇到 `9997` 等登录失效码时用保存的账号密码自动重新登录（带失败退避）；登录成功时会把 `token / vehicleId / deviceSn` 回写本地设置。
- **绕过 CORS**：`capacitor.config.ts` 已开启 `CapacitorHttp`，Android 端走原生 HTTP 直连 `https://cqr-api-{region}.hzhjcl.com`。

使用方法：

1. 登录页数据源选择「CarLinko 直连」。
2. 选择账号所在区域（`sea` / `emea` / `me` / `saf` / `vn`），填写 CarLinko 账号与密码，点击登录。
3. 登录后即可在首页查看车况、在控制页下发指令（受 PIN 码保护）。

注意事项：

- 该云端为奇瑞集团**海外 CarLinko 体系**（Jaecoo / Omoda / Exeed / Chery 海外账号）。国内「奇瑞汽车」App 绑定的账号接口不同，请改选「奇瑞汽车直连（国内）」。
- 车辆深度休眠时下发指令可能返回「车辆网络不佳或处于深度休眠 / 车辆不在线」，稍后重试即可。
- 「开始充电」指令码在公开逆向文档中尚未确认，暂不支持；「停止充电」可用。
- 若官方 App 大版本升级导致协议常量变化，直连可能失效，可退回 OpenLinko 网关模式。
- 高级选项仍支持手动填写 token / vehicleId / deviceSn（例如从 openlinko 网关获取的 token）。

## 构建 Android APK

### 方式一：命令行

```powershell
# 1. 先构建 Web 产物并同步进 android 工程
npm run build
npx cap sync android

# 2. 需要 JDK 21 与 Android SDK（platform 37 / build-tools 36）
$env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-21.0.13.10002-hotspot"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
cd android
.\gradlew.bat assembleDebug
```

Gradle 默认产物位于 `android/app/build/outputs/apk/debug/app-debug.apk`，使用 `npm run cap:apk` 时会在项目根目录生成按项目名命名的 `RuiCar-Control-debug.apk`。

也可以使用封装脚本（需提前配置好 `JAVA_HOME`、`ANDROID_HOME`）：

```bash
npm run cap:apk      # vite build && cap sync android && gradlew assembleDebug，并复制到根目录 RuiCar-Control-debug.apk
npm run cap:open     # 用 Android Studio 打开 android 工程
npm run cap:run      # 直接安装到已连接的设备
```

### 方式二：Android Studio

1. `npm run build && npx cap sync android`
2. Android Studio 打开 `android/` 目录，等待 Gradle 同步完成后运行或打包。

### 注意事项

- 本工程位于含中文的路径（`E:\奇瑞`），`android/gradle.properties` 已加入 `android.overridePathCheck=true`；若仍遇到路径问题，建议把工程放到纯英文路径。
- Capacitor 9 要求 JDK 17+（本工程使用 AGP 9.4.1 + Gradle 9.8.2，推荐 JDK 21）与 `compileSdk 37`。
- `android/` 已配置：网络权限、定位权限、震动权限、明文流量、Android 11+ 地图 App 包可见性（`<queries>`）。
- 修改 `capacitor.config.ts` 或 Web 代码后，记得重新执行 `npm run build && npx cap sync android`。

## 自定义原生插件 CheryNative

位置：`android/app/src/main/java/com/chery/carcontrol/CheryNativePlugin.java`，在 `MainActivity.onCreate` 中通过 `registerPlugin(CheryNativePlugin.class)` 注册；TS 侧定义见 `src/services/native.ts`。

| 方法             | 入参                  | 返回                                                       | 说明                                                                |
| ---------------- | --------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------- |
| `openNavigation` | `{ lat, lng, label }` | `{ opened, app? }`                                         | 依次尝试高德 `androidamap://`、百度 `baidumap://`、系统 `geo:` 协议 |
| `getDeviceInfo`  | —                     | `{ platform, model, manufacturer, osVersion, appVersion }` | 读取设备型号、系统版本、应用版本                                    |
| `setImmersive`   | `{ enabled }`         | `{ enabled }`                                              | 隐藏 / 显示系统栏（沉浸式全屏）                                     |

## 安全说明

- PIN 码仅用于 App 本地操作前验证（存储在本地设置中）；OpenLinko 网关模式下云端鉴权由网关负责，CarLinko 直连模式下由云端 token 与协议签名负责。
- 账号密码、token、车辆信息等敏感数据只保存在设备本地（`@capacitor/preferences` / localStorage），不会上传到任何第三方；国内直连请求只发往 `uaa2c.chery.cn`、`mobile-consumer-sapp.chery.cn`、`app-lioncloud.mychery.com`、`cloudrivechery.mychery.com`，CarLinko 直连请求只发往 `cqr-api-{region}.hzhjcl.com`。
- 短信验证码只用于当次登录，不会写入本地存储；登录成功后即从内存与设置中清空。
- 请勿将抓包得到的 token / 密钥提交到 Git 仓库或分享给他人。

## 鸣谢

- [q10283245/chery-cloud-sdk](https://github.com/q10283245/chery-cloud-sdk)：国内「奇瑞汽车」App 云端协议与 NTSP / DTSP 签名（MIT）
- [zyl2135938034-ops/chery-linker](https://github.com/zyl2135938034-ops/chery-linker)：国内奇瑞短信登录、车况、车控真车验证
- [cumtwjq/chery-arrizo8-ha](https://github.com/cumtwjq/chery-arrizo8-ha)：DTSP 平台车况 / 控制字段语义（Home Assistant）
- [GodrezJr2/openlinko](https://github.com/GodrezJr2/openlinko)：奇瑞 CarLinko 逆向协议、遥测字段表与控制指令码表
- [Przemko92/chery-ha-integration](https://github.com/Przemko92/chery-ha-integration)
- [thititongumpun/ha-carlinko](https://github.com/thititongumpun/ha-carlinko)
- [GodrezJr2/j5-ev-dashboard](https://github.com/GodrezJr2/j5-ev-dashboard)
