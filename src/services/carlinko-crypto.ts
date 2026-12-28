/**
 * CarLinko 云端协议加解密工具（奇瑞集团海外车联网：Jaecoo / Omoda / Exeed / Chery）
 *
 * 全部算法与常量来自 GitHub 开源项目 GodrezJr2/openlinko 的逆向成果：
 *   - tools/auth.py              请求签名：HMAC-SHA256 密钥为 App 全局常量
 *   - research/decompiled/       Flutter libapp.so 反汇编（SecureSignUtils / SecureRequestUtils）
 *   - tools/carlinko_crypto.py   控制帧 AES-128-ECB 加密（从 App 1.14.10 还原）
 *
 * 1) 请求签名
 *    signature = Base64( HMAC-SHA256( SIGN_KEY, JSON(按键名升序排列的 {参数..., timestamp}) ) )
 *    JSON 为紧凑格式（无空格），timestamp 为毫秒时间戳字符串。
 *    注意：登录接口签名时所有值按字符串处理；remoteControl 接口的 timeOut 必须保持数字。
 *
 * 2) 控制帧加密（仅 74xxxx 执行类指令）
 *    frame     = hex(opcode) + VIN(ascii) + userId(ascii)，补 \0 到 16 字节整数倍
 *    randomHex = 8 字节随机数的 16 位十六进制（每条指令重新生成）
 *    key       = hex("A0F47CB6677BE6A3" + randomHex)   （16 字节）
 *    data 字段 = "66" + randomHex + hex( AES-128-ECB-Encrypt(key, frame) )
 *    初始化帧 2301 / 24 / 77 仍然明文发送。
 */
import { storage } from "@/utils/storage";

/** App 内置全局签名密钥（所有 CarLinko 安装包一致，逆向自 libapp.so） */
export const CARLINKO_SIGN_KEY = "mYj3fzMpn77bir66";

/** 控制帧 AES 密钥前缀（8 字节），后半段由每条指令的随机数拼接 */
const CONTROL_AES_KEY_PREFIX_HEX = "A0F47CB6677BE6A3";

const encoder = new TextEncoder();

export function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/[^0-9a-fA-F]/g, "");
  if (clean.length % 2 !== 0) throw new Error("非法十六进制字符串");
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function asciiBytes(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    out[i] = code <= 0x7f ? code : 0x3f;
  }
  return out;
}

function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

async function hmacSha256Base64(
  secret: string,
  message: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  const bytes = new Uint8Array(sig);
  let binary = "";
  for (let i = 0; i < bytes.length; i++)
    binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

/** 按键名升序排序并序列化为紧凑 JSON（模拟 Dart jsonEncode） */
function sortedCompactJson(params: Record<string, unknown>): string {
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(params).sort()) {
    sorted[key] = params[key];
  }
  return JSON.stringify(sorted);
}

/**
 * 生成请求签名。
 * @param params 参与签名的参数（通常为请求体 + timestamp）
 * @param stringifyValues 是否把所有值转成字符串；登录/普通请求为 true，
 *                        remoteControl / deviceLocate 等需要保留数字类型的接口为 false
 */
export async function signCarLinko(
  params: Record<string, unknown>,
  stringifyValues = true,
): Promise<string> {
  const normalized: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params)) {
    normalized[k] = stringifyValues
      ? v === null || v === undefined
        ? ""
        : String(v)
      : v;
  }
  const message = sortedCompactJson(normalized);
  return hmacSha256Base64(CARLINKO_SIGN_KEY, message);
}

/**
 * AES-128-ECB 加密（WebCrypto 不提供 ECB 模式，这里对每个 16 字节分组单独做
 * AES-CBC + 全零 IV，数学上等价于 ECB）。
 */
async function aesEcbEncrypt(
  key: Uint8Array,
  data: Uint8Array,
): Promise<Uint8Array> {
  if (data.length % 16 !== 0 || data.length === 0) {
    throw new Error("AES-ECB 输入长度必须为 16 的整数倍");
  }
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    key as unknown as BufferSource,
    { name: "AES-CBC" },
    false,
    ["encrypt"],
  );
  const zeroIv = new Uint8Array(16);
  const out = new Uint8Array(data.length);
  for (let offset = 0; offset < data.length; offset += 16) {
    const block = data.subarray(offset, offset + 16) as unknown as BufferSource;
    // AES-CBC 会自动补一个 PKCS#7 填充块，前 16 字节即该分组的密文
    const encrypted = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: "AES-CBC", iv: zeroIv as unknown as BufferSource },
        cryptoKey,
        block,
      ),
    );
    out.set(encrypted.subarray(0, 16), offset);
  }
  return out;
}

/**
 * 构造 74xxxx 远程控制指令的加密 data 字段。
 * @param opcode 6 位指令码，例如 740100
 * @param vin 车辆 VIN
 * @param userId CarLinko 账号数字 ID（/user/info 返回的 data.id）
 * @param randHex 可选：固定随机数（仅测试用）
 */
export async function buildControlPayload(
  opcode: string,
  vin: string,
  userId: string,
  randHex?: string,
): Promise<string> {
  const opHex = opcode.trim().toUpperCase();
  if (!/^[0-9A-F]+$/.test(opHex) || opHex.length % 2 !== 0) {
    throw new Error("指令码格式非法");
  }
  if (!vin) throw new Error("缺少 VIN，无法加密控制帧");
  if (!userId) throw new Error("缺少账号 userId，无法加密控制帧");

  const rh = randHex ?? randomHex(8);
  if (!/^[0-9a-fA-F]{16}$/.test(rh))
    throw new Error("随机数必须为 16 位十六进制");

  const parts = [hexToBytes(opHex), asciiBytes(vin), asciiBytes(userId)];
  const total = parts.reduce((n, p) => n + p.length, 0);
  const paddedLength = Math.ceil(total / 16) * 16;
  const plain = new Uint8Array(paddedLength);
  let cursor = 0;
  for (const part of parts) {
    plain.set(part, cursor);
    cursor += part.length;
  }

  const key = hexToBytes(CONTROL_AES_KEY_PREFIX_HEX + rh);
  const cipher = await aesEcbEncrypt(key, plain);
  return "66" + rh.toLowerCase() + bytesToHex(cipher);
}

/* ------------------------- 设备画像与本机缓存 ------------------------- */

export interface CarLinkoDeviceProfile {
  phoneBrand: string;
  phoneModel: string;
  osVersion: string;
}

const DEVICE_PROFILE_KEY = "chery:carlinko:device:v1";

const DEVICE_PROFILES: CarLinkoDeviceProfile[] = [
  { phoneBrand: "samsung", phoneModel: "SM-S918B", osVersion: "14" },
  { phoneBrand: "samsung", phoneModel: "SM-S911B", osVersion: "14" },
  { phoneBrand: "Xiaomi", phoneModel: "23078PND5G", osVersion: "14" },
  { phoneBrand: "Redmi", phoneModel: "23090RA98G", osVersion: "14" },
  { phoneBrand: "OPPO", phoneModel: "CPH2581", osVersion: "14" },
  { phoneBrand: "vivo", phoneModel: "V2250", osVersion: "14" },
  { phoneBrand: "Google", phoneModel: "Pixel 8", osVersion: "14" },
  { phoneBrand: "OnePlus", phoneModel: "CPH2449", osVersion: "14" },
];

/**
 * 每个安装固定一个真实的安卓设备画像（持久化），避免所有客户端都伪装成同一台手机。
 */
export async function getDeviceProfile(): Promise<CarLinkoDeviceProfile> {
  const saved = await storage.get<CarLinkoDeviceProfile | null>(
    DEVICE_PROFILE_KEY,
    null,
  );
  if (saved?.phoneModel && saved.phoneBrand && saved.osVersion) return saved;
  const pick =
    DEVICE_PROFILES[Math.floor(Math.random() * DEVICE_PROFILES.length)];
  await storage.set(DEVICE_PROFILE_KEY, pick);
  return pick;
}
