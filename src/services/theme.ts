/**
 * 主题模式定义与系统深浅色适配。
 * 主题实际视觉由 styles/global.css 中的 CSS 变量控制：
 *  - 深色：深邃玻璃科技风（:root 默认）
 *  - 浅色：苹果拟态风格（html[data-theme='light']）
 */
export type ThemeMode = "dark" | "light" | "system";
export type ResolvedTheme = "dark" | "light";

export interface ThemeOption {
  value: ThemeMode;
  label: string;
  desc: string;
  icon: string;
}

export const THEME_OPTIONS: ThemeOption[] = [
  { value: "dark", label: "深色", desc: "深邃玻璃", icon: "moon" },
  { value: "light", label: "浅色", desc: "苹果拟态", icon: "sun" },
  { value: "system", label: "跟随系统", desc: "自动切换", icon: "monitor" },
];

const LIGHT_QUERY = "(prefers-color-scheme: light)";

function lightMedia(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
  return window.matchMedia(LIGHT_QUERY);
}

export function normalizeThemeMode(value: unknown): ThemeMode {
  return value === "dark" || value === "light" ? value : "system";
}

export function systemPrefersLight(): boolean {
  return lightMedia()?.matches ?? false;
}

export function resolveTheme(mode: ThemeMode): ResolvedTheme {
  if (mode === "system") return systemPrefersLight() ? "light" : "dark";
  return mode === "light" ? "light" : "dark";
}

/** 监听系统深浅色变化，返回取消监听函数 */
export function watchSystemTheme(onChange: (theme: ResolvedTheme) => void): () => void {
  const media = lightMedia();
  if (!media) return () => undefined;
  const handler = (event: MediaQueryListEvent) => onChange(event.matches ? "light" : "dark");
  if (typeof media.addEventListener === "function") {
    media.addEventListener("change", handler);
    return () => media.removeEventListener("change", handler);
  }
  // 兼容旧版 WebView
  if (typeof media.addListener === "function") {
    media.addListener(handler);
    return () => media.removeListener(handler);
  }
  return () => undefined;
}

const THEME_COLORS: Record<ResolvedTheme, string> = {
  dark: "#070b16",
  light: "#e8ecf3",
};

/** 把解析后的主题写入 <html data-theme>、color-scheme 与浏览器主题色 */
export function applyDocumentTheme(theme: ResolvedTheme): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (root.dataset.theme !== theme) root.dataset.theme = theme;
  root.style.colorScheme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", THEME_COLORS[theme]);
}
