/**
 * 图片压缩工具：把用户选择的本地图片转为体积可控的 DataURL。
 *
 * 采用 Canvas 等比缩放 + JPEG 循环降质，最终长度控制在 maxChars 以内，
 * 用于「首页车辆照片」与「桌面小组件模型图片」等需要落本地存储的场景。
 */
export interface CompressImageOptions {
  /** 导出图片最长边像素上限 */
  maxEdge: number;
  /** DataURL 字符长度上限（超出则继续降低 JPEG 质量或再次降采样） */
  maxChars: number;
  /** 导出 JPEG 前的填充底色（默认白色，适合浅色卡片场景） */
  fill?: string;
  /** 单文件体积上限（MB） */
  maxFileMb?: number;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("读取图片失败，请重试"));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("无法解析该图片，请换一张试试"));
    image.src = src;
  });
}

function encodeJpeg(
  canvas: HTMLCanvasElement,
  maxChars: number,
  startQuality = 0.86,
): string {
  let quality = startQuality;
  let url = canvas.toDataURL("image/jpeg", quality);
  while (url.length > maxChars && quality > 0.5) {
    quality -= 0.09;
    url = canvas.toDataURL("image/jpeg", quality);
  }
  return url;
}

export async function compressImageToDataUrl(
  file: File,
  options: CompressImageOptions,
): Promise<string> {
  const maxFileMb = options.maxFileMb ?? 25;
  const fill = options.fill ?? "#ffffff";
  if (file.type && !file.type.startsWith("image/")) {
    throw new Error("请选择图片文件");
  }
  if (file.size > maxFileMb * 1024 * 1024) {
    throw new Error(`图片过大，请选择 ${maxFileMb}MB 以内的图片`);
  }
  const dataUrl = await readFileAsDataUrl(file);
  const image = await loadImage(dataUrl);
  let width = image.naturalWidth || image.width;
  let height = image.naturalHeight || image.height;
  if (!width || !height) {
    throw new Error("无法解析该图片，请换一张试试");
  }
  const scale = Math.min(1, options.maxEdge / Math.max(width, height));
  width = Math.max(1, Math.round(width * scale));
  height = Math.max(1, Math.round(height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return dataUrl;
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, width, height);

  let encoded = encodeJpeg(canvas, options.maxChars);
  if (encoded.length > options.maxChars) {
    // 极端复杂的图片：降采样后再压缩一次
    const small = document.createElement("canvas");
    small.width = Math.max(1, Math.round(width * 0.75));
    small.height = Math.max(1, Math.round(height * 0.75));
    const sctx = small.getContext("2d");
    if (sctx) {
      sctx.fillStyle = fill;
      sctx.fillRect(0, 0, small.width, small.height);
      sctx.imageSmoothingEnabled = true;
      sctx.imageSmoothingQuality = "high";
      sctx.drawImage(canvas, 0, 0, small.width, small.height);
      encoded = encodeJpeg(small, options.maxChars, 0.78);
    }
  }
  return encoded;
}
