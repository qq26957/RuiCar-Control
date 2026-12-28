/**
 * 国内「奇瑞汽车」App 云端协议签名工具
 *
 * 协议来源（均为公开逆向资料）：
 *   - q10283245/chery-cloud-sdk（MIT）：protocol/crypto.py、protocol/dtsp.py
 *   - zyl2135938034-ops/chery-linker：真车实测的 NTSP 签名与登录链路
 *   - cumtwjq/chery-arrizo8-ha：真车实测的 DTSP 签名与车况/控制
 *
 * 1) NTSP / LionCloud（platform=0，https://app-lioncloud.mychery.com）
 *    payload = canonicalBody(body)
 *            + "secretKey=<全局密钥>&nonce=<nonce>&timestamp=<ts>&x-App-Id=chery"
 *    sign    = UPPER(Base64(HMAC-SHA256(全局密钥, payload)))
 *    canonicalBody 按键名升序递归拼接：标量 "k=v&"；对象 "k=<递归>&"；数组 "k=" 逐项拼接后 "&"。
 *
 * 2) DTSP（platform=1，https://cloudrivechery.mychery.com:443）
 *    canonical = "appId=...&data=<紧凑 JSON>&requestId=<32 位>&version=0100&secretKey=<密钥>"
 *    sign      = UPPER(Base64(SHA-256(canonical)))   （注意：不是 HMAC）
 */
const encoder = new TextEncoder();

/** 奇瑞 App 请求体 / 查询参数 AES 加密密钥（Base64，逆向自官方 Android 3.7.4） */
const CHERY_CN_APP_BODY_KEY_B64 =
  "vVfnp9ozfDQyonMKuqgZUWjtdV+7PtBqtMCwJqz2HKQ=";

/**
 * 奇瑞 App 接口请求加密（encryptFlag / encryptParam，对齐 chery-cloud-sdk app_encrypt）：
 *   返回 Base64(iv[16] + AES-CBC-PKCS7(text, key, iv))，并把 "+" 替换为 "-"。
 */
export async function encryptCheryAppText(text: string): Promise<string> {
  const rawKey = atob(CHERY_CN_APP_BODY_KEY_B64);
  const keyBytes = new Uint8Array(rawKey.length);
  for (let i = 0; i < rawKey.length; i++) keyBytes[i] = rawKey.charCodeAt(i);
  const iv = new Uint8Array(16);
  crypto.getRandomValues(iv);
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "AES-CBC" },
    false,
    ["encrypt"],
  );
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-CBC", iv },
      key,
      encoder.encode(text),
    ),
  );
  const combined = new Uint8Array(iv.length + cipher.length);
  combined.set(iv, 0);
  combined.set(cipher, iv.length);
  return bytesToBase64(combined).replace(/\+/g, "-");
}

/** NTSP 全局签名密钥（所有国内账号通用，逆向自官方 App） */
export const CHERY_CN_NTSP_APP_SECRET = "de07173a4e4b35c3067fb5333e48e300";
/** NTSP 固定 x-App-Id */
export const CHERY_CN_NTSP_BRAND = "chery";
/** DTSP 固定 appId / 密钥（逆向自官方 App） */
export const CHERY_CN_DTSP_APP_ID = "356309228802482809";
export const CHERY_CN_DTSP_APP_SECRET =
  "Zm4LAgCQ1ArUG0lJD1RGxDSj1Q4x3ZiRYUaxgCypOCtt4dV48ruIgXJfZQSi3AKk";

const NONCE_CHARS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** 生成字母数字随机串（nonce / requestId 默认 32 位） */
export function randomCheryNonce(length = 32): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < length; i++)
    out += NONCE_CHARS[bytes[i] % NONCE_CHARS.length];
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++)
    binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function primitive(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === undefined) return "null";
  return JSON.stringify(value) ?? "null";
}

/**
 * NTSP 递归规范化 body（对齐 APK 原生拼接逻辑，含数组无分隔符）。
 */
export function canonicalNtspBody(value: Record<string, unknown>): string {
  let text = "";
  for (const key of Object.keys(value).sort()) {
    const item = value[key];
    if (item === undefined) continue;
    if (item !== null && typeof item === "object" && !Array.isArray(item)) {
      text += `${key}=${canonicalNtspBody(item as Record<string, unknown>)}&`;
    } else if (Array.isArray(item)) {
      text += `${key}=`;
      for (const entry of item) {
        if (
          entry !== null &&
          typeof entry === "object" &&
          !Array.isArray(entry)
        ) {
          const sub = canonicalNtspBody(entry as Record<string, unknown>);
          text += sub.endsWith("&") ? sub.slice(0, -1) : sub;
        } else if (Array.isArray(entry)) {
          throw new Error("NTSP 签名不支持嵌套数组");
        } else {
          text += primitive(entry);
        }
      }
      text += "&";
    } else {
      text += `${key}=${primitive(item)}&`;
    }
  }
  return text;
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
  return bytesToBase64(new Uint8Array(sig));
}

async function sha256Base64(message: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(message));
  return bytesToBase64(new Uint8Array(digest));
}

/**
 * 账号密码登录加密（UAA /api/v1/common/secret 下发 random/iv）：
 *   key = random 的 UTF-8 字节（必须为 16/24/32 字节），iv = iv 的 UTF-8 字节（16 字节）
 *   plaintext = "<password>|<random>"，AES-CBC + PKCS#7 填充，输出标准 Base64。
 */
export async function encryptCheryCnPassword(
  password: string,
  random: string,
  iv: string,
): Promise<string> {
  const keyBytes = encoder.encode(random);
  const ivBytes = encoder.encode(iv);
  if (![16, 24, 32].includes(keyBytes.length) || ivBytes.length !== 16) {
    throw new Error("账号服务返回的登录加密参数格式异常，请稍后重试");
  }
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "AES-CBC" },
    false,
    ["encrypt"],
  );
  const plain = encoder.encode(`${password}|${random}`);
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-CBC", iv: ivBytes },
    key,
    plain,
  );
  return bytesToBase64(new Uint8Array(cipher));
}

/** 生成 NTSP 请求头 sign（结果为 44 字符大写 Base64） */
export async function ntspSign(
  body: Record<string, unknown>,
  secret: string,
  nonce: string,
  timestamp: string,
  brand: string = CHERY_CN_NTSP_BRAND,
): Promise<string> {
  const message = `${canonicalNtspBody(body)}secretKey=${secret}&nonce=${nonce}&timestamp=${timestamp}&x-App-Id=${brand}`;
  return (await hmacSha256Base64(secret, message)).toUpperCase();
}

export interface DtspEnvelope {
  appId: string;
  data: string;
  requestId: string;
  version: string;
  sign: string;
}

/** 构造 DTSP 签名信封（data 为紧凑 JSON 字符串，sign 为大写 Base64） */
export async function buildDtspEnvelope(
  body: Record<string, unknown>,
  opts: { appId?: string; secret?: string; requestId?: string } = {},
): Promise<DtspEnvelope> {
  const appId = opts.appId ?? CHERY_CN_DTSP_APP_ID;
  const secret = opts.secret ?? CHERY_CN_DTSP_APP_SECRET;
  const requestId = opts.requestId ?? randomCheryNonce(32);
  const version = "0100";
  const data = JSON.stringify(body);
  const canonical = `appId=${appId}&data=${data}&requestId=${requestId}&version=${version}&secretKey=${secret}`;
  const sign = (await sha256Base64(canonical)).toUpperCase();
  return { appId, data, requestId, version, sign };
}
