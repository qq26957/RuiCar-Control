/**
 * 本地持久化封装：优先使用 Capacitor Preferences（Android 原生 SharedPreferences），
 * Web 调试环境自动回退到 localStorage。
 */
import { Preferences } from "@capacitor/preferences";

export const storage = {
  async get<T>(key: string, fallback: T): Promise<T> {
    try {
      const { value } = await Preferences.get({ key });
      if (value === null || value === undefined || value === "")
        return fallback;
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  },

  async set<T>(key: string, value: T): Promise<void> {
    try {
      await Preferences.set({ key, value: JSON.stringify(value) });
    } catch {
      /* 存储失败不阻塞主流程 */
    }
  },

  async remove(key: string): Promise<void> {
    try {
      await Preferences.remove({ key });
    } catch {
      /* ignore */
    }
  },
};
