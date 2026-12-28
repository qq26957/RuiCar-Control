/**
 * 坐标系转换：手机 GNSS 返回 WGS-84，高德地图使用 GCJ-02（国测局坐标）。
 * 国内范围将 WGS-84 转为 GCJ-02，避免蓝点/标记与底图偏移；境外原样返回。
 */

const PI = Math.PI;
const EARTH_SEMI_MAJOR = 6378245.0;
const EARTH_ECCENTRICITY_SQUARED = 0.006693421622965943;

function outOfChina(lat: number, lng: number): boolean {
  return lat < 3.86 || lat > 53.55 || lng < 73.66 || lng > 135.05;
}

function transformLat(x: number, y: number): number {
  let result =
    -100 +
    2 * x +
    3 * y +
    0.2 * y * y +
    0.1 * x * y +
    0.2 * Math.sqrt(Math.abs(x));
  result += ((20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2) / 3;
  result += ((20 * Math.sin(y * PI) + 40 * Math.sin((y / 3) * PI)) * 2) / 3;
  result +=
    ((160 * Math.sin((y / 12) * PI) + 320 * Math.sin((y * PI) / 30)) * 2) / 3;
  return result;
}

function transformLng(x: number, y: number): number {
  let result =
    300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  result += ((20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2) / 3;
  result += ((20 * Math.sin(x * PI) + 40 * Math.sin((x / 3) * PI)) * 2) / 3;
  result +=
    ((150 * Math.sin((x / 12) * PI) + 300 * Math.sin((x / 30) * PI)) * 2) / 3;
  return result;
}

/** WGS-84 → GCJ-02；坐标保留原始浮点精度，不做四舍五入截断 */
export function wgs84ToGcj02(
  lat: number,
  lng: number,
): { lat: number; lng: number } {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { lat, lng };
  if (outOfChina(lat, lng)) return { lat, lng };
  const x = lng - 105;
  const y = lat - 35;
  let deltaLat = transformLat(x, y);
  let deltaLng = transformLng(x, y);
  const radLat = (lat / 180) * PI;
  const magic = 1 - EARTH_ECCENTRICITY_SQUARED * Math.sin(radLat) ** 2;
  const sqrtMagic = Math.sqrt(magic);
  deltaLat =
    (deltaLat * 180) /
    (((EARTH_SEMI_MAJOR * (1 - EARTH_ECCENTRICITY_SQUARED)) /
      (magic * sqrtMagic)) *
      PI);
  deltaLng =
    (deltaLng * 180) / ((EARTH_SEMI_MAJOR / sqrtMagic) * Math.cos(radLat) * PI);
  return { lat: lat + deltaLat, lng: lng + deltaLng };
}

/** 经纬度展示统一保留 6 位小数（约 0.1 米级） */
export function formatCoord(value: number): string {
  return Number.isFinite(value) ? value.toFixed(6) : "--";
}
