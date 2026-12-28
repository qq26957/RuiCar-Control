<template>
  <van-config-provider :theme="resolvedTheme" class="app-shell">
    <router-view v-slot="{ Component }">
      <transition name="fade" mode="out-in">
        <component :is="Component" />
      </transition>
    </router-view>
  </van-config-provider>
</template>

<script setup lang="ts">
import { onMounted } from 'vue'
import { useDocumentTheme } from '@/composables/useTheme'
import { useDesktopWidget } from '@/composables/useDesktopWidget'
import { useSettingsStore } from '@/stores/settings'

// 主题在深色（深邃玻璃）与浅色（苹果拟态）之间切换，Vant 主题类与 CSS 变量同步联动
const settings = useSettingsStore()
const resolvedTheme = useDocumentTheme()

// 桌面小组件：同步车辆状态摘要，并处理指纹验证通过后转发的车控动作
useDesktopWidget()

onMounted(() => {
  // 尽早读取本地保存的主题偏好，避免停留在默认深色
  settings.hydrate().catch(() => undefined)
})
</script>

<style>
.app-shell {
  min-height: 100vh;
  background: transparent;
}
</style>
