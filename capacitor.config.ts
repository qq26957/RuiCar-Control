import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.chery.carcontrol",
  appName: "小瑞车控",
  webDir: "dist",
  server: {
    androidScheme: "https",
  },
  android: {
    // 允许 WebView 访问局域网 http 网关（OpenLinko）
    allowMixedContent: true,
  },
  plugins: {
    // 启用原生 HTTP：WebView 内直接请求 CarLinko 云端 / 局域网网关时绕过浏览器 CORS 限制
    CapacitorHttp: {
      enabled: true,
    },
    StatusBar: {
      style: "DARK",
      backgroundColor: "#0b1020",
    },
  },
};

export default config;
