/**
 * 车外温度兜底：车况未上报 outsideTempC 时，按定位获取天气预报温度。
 * 定位优先取车辆位置（车外温度对应车辆所在地），缺失时回退手机定位。
 */
import { ref, watch, type Ref } from "vue";
import type { VehicleStatus } from "@/types/vehicle";
import { getPhonePosition } from "@/services/native";
import { fetchWeatherByCoords, weatherDescription } from "@/services/weather";
import { storage } from "@/utils/storage";

interface WeatherSnapshot {
  tempC: number;
  description: string;
  lat: number;
  lng: number;
  updatedAt: number;
}

const CACHE_KEY = "chery:weather:v1";
/** 新鲜度：超过该时间重新请求 */
const TTL_MS = 15 * 60 * 1000;
/** 展示上限：过旧缓存不再展示，避免误导 */
const MAX_AGE_MS = 6 * 60 * 60 * 1000;
/** 同一地点判定半径（公里） */
const SAME_PLACE_KM = 5;

const snapshot = ref<WeatherSnapshot | null>(null);
let hydrated = false;
let hydratePromise: Promise<void> | null = null;

function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function validCoords(lat: unknown, lng: unknown): { lat: number; lng: number } | null {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return null;
  if (Math.abs(la) > 90 || Math.abs(ln) > 180) return null;
  if (la === 0 && ln === 0) return null;
  return { lat: la, lng: ln };
}

function ensureHydrated(): Promise<void> {
  if (hydrated) return Promise.resolve();
  if (hydratePromise) return hydratePromise;
  hydratePromise = (async () => {
    const cached = await storage.get<WeatherSnapshot | null>(CACHE_KEY, null);
    if (
      cached &&
      Number.isFinite(cached.tempC) &&
      cached.tempC >= -80 &&
      cached.tempC <= 60 &&
      Date.now() - cached.updatedAt <= MAX_AGE_MS
    ) {
      if (!snapshot.value) snapshot.value = cached;
    }
    hydrated = true;
  })();
  return hydratePromise;
}

export function useWeather(status: Ref<VehicleStatus | null>) {
  const weatherTempC = ref<number | null>(snapshot.value?.tempC ?? null);
  const weatherDesc = ref(snapshot.value?.description ?? "");
  if (snapshot.value) weatherTempC.value = snapshot.value.tempC;

  let phonePosResolved = false;
  let phonePos: { lat: number; lng: number } | null = null;
  let inflight: Promise<void> | null = null;
  let seq = 0;

  async function resolveCoords(force: boolean): Promise<{ lat: number; lng: number } | null> {
    const vehicleLoc = status.value?.location;
    const fromVehicle = validCoords(vehicleLoc?.lat, vehicleLoc?.lng);
    if (fromVehicle) return fromVehicle;
    if (!phonePosResolved || force) {
      phonePos = await getPhonePosition();
      phonePosResolved = true;
    }
    return phonePos;
  }

  async function refresh(force = false): Promise<void> {
    if (inflight && !force) return inflight;
    const run = ++seq;
    inflight = (async () => {
      try {
        await ensureHydrated();
        if (run !== seq) return;
        const coords = await resolveCoords(force);
        if (run !== seq || !coords) return;

        const current = snapshot.value;
        const fresh = current !== null && Date.now() - current.updatedAt < TTL_MS;
        const samePlace =
          current !== null &&
          distanceKm(current.lat, current.lng, coords.lat, coords.lng) < SAME_PLACE_KM;
        if (!force && current && fresh && samePlace) {
          if (weatherTempC.value !== current.tempC) weatherTempC.value = current.tempC;
          if (weatherDesc.value !== current.description) weatherDesc.value = current.description;
          return;
        }

        const weather = await fetchWeatherByCoords(coords.lat, coords.lng);
        if (run !== seq) return;
        const next: WeatherSnapshot = {
          tempC: weather.tempC,
          description: weather.description || weatherDescription(weather.code),
          lat: coords.lat,
          lng: coords.lng,
          updatedAt: Date.now(),
        };
        snapshot.value = next;
        weatherTempC.value = next.tempC;
        weatherDesc.value = next.description;
        await storage.set<WeatherSnapshot>(CACHE_KEY, next);
      } catch {
        /* 天气获取失败保持原值，不影响车况展示 */
      } finally {
        if (run === seq) inflight = null;
      }
    })();
    return inflight;
  }

  watch(
    () => {
      const s = status.value;
      if (!s) return null;
      return [s.outsideTempC, s.location?.lat ?? null, s.location?.lng ?? null] as const;
    },
    (value) => {
      if (!value) return;
      const [outsideTempC] = value;
      // 车况已上报真实车外温度时不请求天气
      if (typeof outsideTempC === "number" && Number.isFinite(outsideTempC)) return;
      void refresh(false);
    },
    { immediate: true },
  );

  return {
    weatherTempC,
    weatherDesc,
    refreshWeather: refresh,
  };
}
