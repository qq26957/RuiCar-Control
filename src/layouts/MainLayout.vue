<template>
  <div class="main-layout">
    <transition name="banner">
      <div v-if="offline" class="offline-banner">
        <AppIcon name="wifiOff" :size="14" />
        <span>当前网络不可用，显示的是缓存数据</span>
      </div>
    </transition>

    <router-view v-slot="{ Component }">
      <component :is="Component" />
    </router-view>

    <van-tabbar
      v-if="!route.meta.hideTabbar"
      route
      :border="false"
      fixed
      safe-area-inset-bottom
      class="app-tabbar"
    >
      <van-tabbar-item replace to="/home" icon="home-o">首页</van-tabbar-item>
      <van-tabbar-item replace to="/control" icon="cluster-o">车控</van-tabbar-item>
      <van-tabbar-item replace to="/location" icon="location-o">定位</van-tabbar-item>
      <van-tabbar-item
        replace
        to="/messages"
        icon="bell"
        :badge="alertCount > 0 ? alertCount : undefined"
      >
        消息
      </van-tabbar-item>
      <van-tabbar-item replace to="/settings" icon="user-o">我的</van-tabbar-item>
    </van-tabbar>

    <EnergyAlertDialog />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { showToast } from 'vant'
import AppIcon from '@/components/AppIcon.vue'
import EnergyAlertDialog from '@/components/EnergyAlertDialog.vue'
import {
  exitApp,
  hapticTap,
  isOnline,
  onBackButton,
  onNetworkChange,
} from '@/services/native'
import { evaluateMaintenance, maintenanceReminderTitle } from '@/services/maintenance-policy'
import { useEnergyAlertStore } from '@/stores/energyAlert'
import { useMaintenanceStore } from '@/stores/maintenance'
import { useNoticesStore } from '@/stores/notices'
import { useSessionStore } from '@/stores/session'
import { useSettingsStore } from '@/stores/settings'
import { useVehicleStore } from '@/stores/vehicle'
import { toDateKey } from '@/utils/dates'
import { storage } from '@/utils/storage'

const MAINTENANCE_PROMPT_KEY = 'chery:maintenance-prompt:v1'

const router = useRouter()
const route = useRoute()
const session = useSessionStore()
const settings = useSettingsStore()
const vehicle = useVehicleStore()
const notices = useNoticesStore()
const energyAlert = useEnergyAlertStore()
const maintenance = useMaintenanceStore()

const offline = ref(false)

/** 当前车辆的保养提醒（关闭保养提醒时不计入） */
const maintenanceAlert = computed(() => {
  if (!settings.maintenanceReminderEnabled) return null
  const current = session.currentVehicle
  if (!current) return null
  const ev = evaluateMaintenance(
    current,
    maintenance.recordsFor(current),
    vehicle.status?.odometerKm ?? null,
  )
  return ev.triggered ? ev : null
})

const alertCount = computed(
  () => (vehicle.status?.alerts?.length ?? 0) + notices.unreadCount + (maintenanceAlert.value ? 1 : 0),
)

let maintenancePrompting = false

/** 保养到期主动提醒：同一车辆每天只弹一次提示 */
async function promptMaintenanceIfNeeded() {
  const ev = maintenanceAlert.value
  const current = session.currentVehicle
  if (!ev || !current || !settings.maintenanceReminderEnabled) return
  if (maintenancePrompting) return
  maintenancePrompting = true
  try {
    const vehicleKey = current.vin || current.id
    if (!vehicleKey) return
    const today = toDateKey(new Date())
    const saved = await storage.get<Record<string, string>>(MAINTENANCE_PROMPT_KEY, {})
    if (saved[vehicleKey] === today) return
    saved[vehicleKey] = today
    await storage.set(MAINTENANCE_PROMPT_KEY, saved)
    showToast(`保养提醒：${maintenanceReminderTitle(ev)}`)
  } finally {
    maintenancePrompting = false
  }
}

let refreshTimer: number | undefined
let offBack: (() => void) | undefined
let offNet: (() => void) | undefined
let lastBackAt = 0

function restartTimer() {
  if (refreshTimer) {
    clearInterval(refreshTimer)
    refreshTimer = undefined
  }
  const sec = settings.autoRefreshSec
  if (sec > 0) {
    refreshTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && session.loggedIn) {
        vehicle.refresh()
      }
    }, sec * 1000)
  }
}

function handleVisibility() {
  if (document.visibilityState === 'visible' && session.loggedIn) {
    vehicle.refresh()
  }
}

onMounted(async () => {
  await settings.hydrate()
  await notices.hydrate()
  await vehicle.hydrateActivity()
  await maintenance.hydrate()
  // 兼容旧版行驶统计页的本地保养里程记录
  await Promise.all(session.vehicles.map((v) => maintenance.migrateLegacy(v)))
  vehicle.loadCurrent().catch(() => undefined)
  restartTimer()

  offline.value = !(await isOnline())
  offNet = onNetworkChange((connected) => {
    const wasOffline = offline.value
    offline.value = !connected
    if (connected && wasOffline) {
      showToast('网络已恢复，正在刷新车辆状态')
      vehicle.refresh()
    }
  })

  // Android 硬件返回键：子页面返回指定页面或首页，首页双击退出
  offBack = onBackButton(async () => {
    if (route.name !== 'home') {
      const back = typeof route.meta.back === 'string' ? route.meta.back : '/home'
      router.replace(back)
      return
    }
    const now = Date.now()
    if (now - lastBackAt < 2000) {
      await exitApp()
      return
    }
    lastBackAt = now
    await hapticTap(settings.hapticEnabled)
    showToast('再按一次退出应用')
  })

  document.addEventListener('visibilitychange', handleVisibility)
})

watch(() => settings.autoRefreshSec, restartTimer)
watch(
  () => session.currentVehicleId,
  () => {
    vehicle.loadCurrent().catch(() => undefined)
  },
)
// 首次拿到车辆状态后按设置评估能源告警（每次 App 启动每辆车仅评估一次）
watch(
  () => [vehicle.status, settings.hydrated] as const,
  () => {
    if (settings.hydrated && vehicle.status) {
      void energyAlert.evaluate()
    }
  },
  { immediate: true },
)
// 保养到期主动提醒：状态 / 保养记录 / 提醒开关就绪后评估，命中时当天首次弹提示
watch(
  () =>
    [
      maintenance.hydrated,
      settings.hydrated,
      settings.maintenanceReminderEnabled,
      session.currentVehicleId,
      maintenanceAlert.value,
    ] as const,
  () => {
    void promptMaintenanceIfNeeded()
  },
  { immediate: true },
)

onUnmounted(() => {
  if (refreshTimer) clearInterval(refreshTimer)
  offBack?.()
  offNet?.()
  document.removeEventListener('visibilitychange', handleVisibility)
})
</script>

<style scoped>
.main-layout {
  min-height: 100vh;
}

.layout-body {
  min-height: 100vh;
}

.offline-banner {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 300;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: calc(6px + var(--safe-top)) 12px 6px;
  font-size: 12px;
  color: var(--amber);
  background: var(--offline-bg);
  backdrop-filter: blur(10px);
  border-bottom: 1px solid var(--offline-line);
}

.banner-enter-active,
.banner-leave-active {
  transition: transform 0.25s ease;
}
.banner-enter-from,
.banner-leave-to {
  transform: translateY(-100%);
}

.app-tabbar {
  --van-tabbar-height: calc(var(--tabbar-h) + var(--safe-bottom));
  padding-bottom: var(--safe-bottom);
}
</style>
