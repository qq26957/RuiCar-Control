import { defineStore } from "pinia";
import type { LoginCredentials, VehicleAdapter } from "@/types/adapter";
import type { VehicleInfo } from "@/types/vehicle";
import { getAdapter } from "@/services/adapters";
import { storage } from "@/utils/storage";
import { useSettingsStore } from "./settings";

const SESSION_KEY = "chery:session:v1";

interface StoredSession {
  loggedIn: boolean;
  vehicleId: string | null;
  loginAt: number;
}

export const useSessionStore = defineStore("session", {
  state: () => ({
    loggedIn: false,
    loading: false,
    vehicles: [] as VehicleInfo[],
    currentVehicleId: null as string | null,
    /** 是否已经尝试过恢复会话（App 冷启动只恢复一次） */
    restored: false,
  }),
  getters: {
    currentVehicle(state): VehicleInfo | null {
      return (
        state.vehicles.find((v) => v.id === state.currentVehicleId) ??
        state.vehicles[0] ??
        null
      );
    },
    adapter(): VehicleAdapter {
      const settings = useSettingsStore();
      return getAdapter(settings.dataSource);
    },
  },
  actions: {
    buildCredentials(): LoginCredentials {
      const s = useSettingsStore();
      return {
        baseUrl: s.baseUrl,
        dashboardPassword: s.dashboardPassword,
        region: s.region,
        email: s.email,
        password: s.dataSource === "chery-cn" ? s.cnPassword : s.password,
        token: s.token,
        vehicleId: s.vehicleId,
        deviceSn: s.deviceSn,
        phone: s.phone,
        smsCode: s.smsCode,
        pin: s.vehiclePin,
        nickname: s.nickname,
      };
    },

    async saveSession() {
      await storage.set<StoredSession>(SESSION_KEY, {
        loggedIn: this.loggedIn,
        vehicleId: this.currentVehicleId,
        loginAt: Date.now(),
      });
    },

    /** 登录并拉取车辆列表 */
    async login(): Promise<{ ok: boolean; message: string }> {
      this.loading = true;
      try {
        const adapter = this.adapter;
        const result = await adapter.login(this.buildCredentials());
        if (!result.ok) return { ok: false, message: result.message };

        const vehicles = await adapter.listVehicles();
        if (!vehicles.length) return { ok: false, message: "账号下未发现车辆" };

        const saved = await storage.get<StoredSession | null>(
          SESSION_KEY,
          null,
        );
        const preferred =
          saved?.vehicleId && vehicles.some((v) => v.id === saved.vehicleId)
            ? saved.vehicleId
            : vehicles[0].id;

        this.vehicles = vehicles;
        this.currentVehicleId = preferred;
        this.loggedIn = true;
        await this.saveSession();
        // CarLinko 直连：把最新 token 与当前车辆信息回写到本地设置，便于展示与自动续期
        const settings = useSettingsStore();
        if (settings.dataSource === "carlinko") {
          const current = vehicles.find((v) => v.id === preferred);
          await settings.update({
            token: result.token ?? settings.token,
            vehicleId: preferred,
            deviceSn: current?.deviceSn ?? settings.deviceSn,
          });
        }
        // 国内「奇瑞汽车」直连：验证码只用于本次登录，成功后清空并规范化手机号
        if (settings.dataSource === "chery-cn") {
          await settings.update({
            phone: settings.phone.replace(/\D/g, "") || settings.phone,
            smsCode: "",
            vehicleId: preferred,
          });
        }
        return { ok: true, message: result.message || "登录成功" };
      } catch (err: any) {
        return { ok: false, message: err?.message ?? "登录失败，请稍后重试" };
      } finally {
        this.loading = false;
      }
    },

    /** 冷启动恢复上次会话 */
    async restore(): Promise<boolean> {
      if (this.restored) return this.loggedIn;
      const settings = useSettingsStore();
      await settings.hydrate();
      const saved = await storage.get<StoredSession | null>(SESSION_KEY, null);
      this.restored = true;
      if (!saved?.loggedIn) return false;
      this.restored = false; // login() 内会重新恢复，不提前标记导致守卫误判
      const res = await this.login();
      this.restored = true;
      return res.ok;
    },

    async logout() {
      try {
        await this.adapter.logout();
      } catch {
        /* ignore */
      }
      this.loggedIn = false;
      this.vehicles = [];
      this.currentVehicleId = null;
      await storage.remove(SESSION_KEY);
    },

    async selectVehicle(id: string) {
      if (!this.vehicles.some((v) => v.id === id)) return;
      this.currentVehicleId = id;
      await this.saveSession();
    },
  },
});
