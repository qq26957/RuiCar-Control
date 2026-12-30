import { fileURLToPath, URL } from "node:url";
import { defineConfig, type ProxyOptions } from "vite";
import vue from "@vitejs/plugin-vue";

/**
 * 本地网页端调试代理（仅 vite dev / preview 生效）：
 * 浏览器直连奇瑞云端时无法发送 User-Agent（okhttp）、agent、appVersion 等请求头，
 * 且跨域请求会带上 Origin；通过同源代理转发可补齐官方 App 请求头并移除浏览器附加头。
 * 安卓 App 内不经过代理，由 CapacitorHttp 以原生 HTTP 直接请求。
 */
function cheryProxy(target: string, stripPrefix: string): ProxyOptions {
  return {
    target,
    changeOrigin: true,
    secure: true,
    rewrite: (path) => path.replace(new RegExp(`^${stripPrefix}`), ""),
    configure(proxy) {
      proxy.on("proxyReq", (proxyReq) => {
        proxyReq.setHeader("user-agent", "okhttp/5.2.1");
        proxyReq.removeHeader("origin");
        proxyReq.removeHeader("referer");
        proxyReq.removeHeader("sec-fetch-site");
        proxyReq.removeHeader("sec-fetch-mode");
        proxyReq.removeHeader("sec-fetch-dest");
      });
    },
  };
}

const cheryProxyMap: Record<string, ProxyOptions> = {
  "/chery-uaa": cheryProxy("https://uaa2c.chery.cn", "/chery-uaa"),
  "/chery-bff": cheryProxy(
    "https://mobile-consumer-sapp.chery.cn",
    "/chery-bff",
  ),
  "/chery-ntsp": cheryProxy("https://app-lioncloud.mychery.com", "/chery-ntsp"),
  "/chery-dtsp": cheryProxy(
    "https://cloudrivechery.mychery.com:443",
    "/chery-dtsp",
  ),
};

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    host: true,
    port: 5173,
    proxy: cheryProxyMap,
  },
  preview: {
    host: true,
    port: 4173,
    proxy: cheryProxyMap,
  },
  build: {
    target: "es2020",
    outDir: "dist",
    chunkSizeWarningLimit: 1500,
  },
});
