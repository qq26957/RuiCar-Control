import { computed, ref, watchEffect, type ComputedRef } from 'vue'
import { applyDocumentTheme, resolveTheme, watchSystemTheme, type ResolvedTheme } from '@/services/theme'
import { syncStatusBarTheme } from '@/services/native'
import { useSettingsStore } from '@/stores/settings'

/** 系统当前深浅色（响应式，全局只注册一次媒体查询监听） */
const systemTheme = ref<ResolvedTheme>(resolveTheme('system'))
let systemWatching = false

function ensureSystemWatch(): void {
  if (systemWatching || typeof window === 'undefined') return
  systemWatching = true
  watchSystemTheme((theme) => {
    systemTheme.value = theme
  })
}

/** 当前实际生效的主题（已处理「跟随系统」） */
export function useResolvedTheme(): ComputedRef<ResolvedTheme> {
  const settings = useSettingsStore()
  ensureSystemWatch()
  return computed<ResolvedTheme>(() => {
    if (settings.theme === 'system') return systemTheme.value
    return settings.theme === 'light' ? 'light' : 'dark'
  })
}

/** 把解析后的主题同步到 <html data-theme> 与系统主题色，并返回响应式主题 */
export function useDocumentTheme(): ComputedRef<ResolvedTheme> {
  const resolved = useResolvedTheme()
  watchEffect(() => {
    applyDocumentTheme(resolved.value)
    syncStatusBarTheme(resolved.value).catch(() => undefined)
  })
  return resolved
}
