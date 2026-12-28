/**
 * 根据经纬度查询实时天气（Open-Meteo，无需 Key）。
 * 用于车况接口未上报车外温度时，按车辆定位/手机定位估算车外温度。
 */

export interface WeatherNow {
  /** 摄氏温度 */
  tempC: number;
  /** WMO 天气码 */
  code: number;
  /** 中文天气描述 */
  description: string;
}

const WMO_TEXT: ReadonlyArray<{ range: [number, number]; text: string }> = [
  { range: [0, 0], text: "晴" },
  { range: [1, 2], text: "多云" },
  { range: [3, 3], text: "阴" },
  { range: [45, 48], text: "雾" },
  { range: [51, 57], text: "毛毛雨" },
  { range: [61, 67], text: "雨" },
  { range: [71, 77], text: "雪" },
  { range: [80, 82], text: "阵雨" },
  { range: [85, 86], text: "阵雪" },
  { range: [95, 99], text: "雷雨" },
];

export function weatherDescription(code: number): string {
  if (!Number.isFinite(code)) return "";
  const hit = WMO_TEXT.find((item) => code >= item.range[0] && code <= item.range[1]);
  return hit?.text ?? "天气";
}

export async function fetchWeatherByCoords(
  lat: number,
  lng: number,
  timeoutMs = 8000,
): Promise<WeatherNow> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url =
      "https://api.open-meteo.com/v1/forecast" +
      `?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}` +
      "&current=temperature_2m,weather_code&timezone=auto";
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (!res.ok) throw new Error(`天气服务返回 ${res.status}`);
    const data = (await res.json()) as {
      current?: { temperature_2m?: number | string; weather_code?: number | string };
    };
    const temp = Number(data?.current?.temperature_2m);
    if (!Number.isFinite(temp) || temp < -80 || temp > 60) {
      throw new Error("天气数据无效");
    }
    const code = Number(data?.current?.weather_code);
    const safeCode = Number.isFinite(code) ? code : -1;
    return {
      tempC: Math.round(temp * 10) / 10,
      code: safeCode,
      description: weatherDescription(safeCode),
    };
  } finally {
    window.clearTimeout(timer);
  }
}
