<template>
  <Teleport to="body">
    <transition name="energy-alert">
      <div
        v-if="visible"
        class="energy-alert-mask"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="energy-alert-title"
        @click.self="dismiss"
      >
        <div class="energy-alert-card">
          <span class="energy-alert-glow" aria-hidden="true" />
          <span class="energy-alert-icon" aria-hidden="true">
            <span class="energy-alert-pulse" />
            <span class="energy-alert-pulse delay" />
            <AppIcon :name="dialogIcon" :size="26" />
          </span>
          <div id="energy-alert-title" class="energy-alert-title">{{ dialogTitle }}</div>
          <div class="energy-alert-sub">{{ dialogSub }}</div>

          <div class="energy-alert-list">
            <div
              v-for="notice in notices"
              :key="notice.id"
              class="energy-alert-item"
              :class="notice.kind"
            >
              <span class="energy-alert-item-icon">
                <AppIcon :name="noticeIcon(notice)" :size="16" />
              </span>
              <div class="energy-alert-item-main">
                <div class="energy-alert-item-title">{{ notice.title }}</div>
                <TyreAlertTags
                  v-if="notice.kind === 'tyre' && notice.tyres.length"
                  class="energy-alert-item-tyres"
                  :items="notice.tyres"
                />
                <div v-else class="energy-alert-item-desc">{{ notice.detail }}</div>
              </div>
              <span
                class="energy-alert-item-value"
                :class="{ text: notice.kind === 'tyre' }"
              >
                <template v-if="notice.kind === 'tyre'">异常</template>
                <template v-else>
                  {{ Math.round(notice.percent) }}<i>%</i>
                </template>
              </span>
            </div>
          </div>

          <p class="energy-alert-advice">
            <AppIcon name="info" :size="14" />
            <span>{{ advice }}</span>
          </p>

          <div class="energy-alert-actions">
            <van-button block round plain @click="goMessages">查看消息中心</van-button>
            <van-button block round type="primary" @click="dismiss">知道了</van-button>
          </div>
        </div>
      </div>
    </transition>
  </Teleport>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import AppIcon from '@/components/AppIcon.vue'
import TyreAlertTags from '@/components/TyreAlertTags.vue'
import { hapticTap } from '@/services/native'
import { useEnergyAlertStore } from '@/stores/energyAlert'
import type { EnergyNotice } from '@/stores/notices'
import { useSettingsStore } from '@/stores/settings'

const router = useRouter()
const settings = useSettingsStore()
const energyAlert = useEnergyAlertStore()

const notices = computed(() => energyAlert.popupNotices)
const visible = computed(() => energyAlert.popupVisible && notices.value.length > 0)
const vehicleName = computed(() => notices.value[0]?.vehicleName || '我的座驾')
const hasTyre = computed(() => notices.value.some((n) => n.kind === 'tyre'))
const hasEnergy = computed(() =>
  notices.value.some((n) => n.kind === 'battery' || n.kind === 'fuel'),
)
const dialogTitle = computed(() => {
  if (!hasTyre.value) return '能源告警'
  return hasEnergy.value ? '车辆告警' : '胎压告警'
})
const dialogSub = computed(() => {
  if (!hasTyre.value) return `${vehicleName.value} · 能源储量偏低`
  return hasEnergy.value
    ? `${vehicleName.value} · 胎压及能源异常`
    : `${vehicleName.value} · 胎压低于安全阈值`
})
const dialogIcon = computed(() => {
  if (hasTyre.value) return hasEnergy.value ? 'shield' : 'tyre'
  return 'bolt'
})

function noticeIcon(notice: EnergyNotice): string {
  if (notice.kind === 'tyre') return 'tyre'
  return notice.kind === 'battery' ? 'bolt' : 'fuel'
}

const advice = computed(() => {
  const kinds = new Set(notices.value.map((n) => n.kind))
  if (kinds.has('tyre')) {
    if (kinds.has('battery') || kinds.has('fuel')) {
      return '建议尽快检查轮胎气压并补充能源，确保行车安全。'
    }
    return '建议尽快检查轮胎气压并补充至标准值，避免影响行车安全。'
  }
  if (kinds.has('battery') && kinds.has('fuel')) {
    return '建议尽快充电并加油，避免电量或燃油耗尽影响行程。'
  }
  if (kinds.has('battery')) {
    return '建议尽快连接充电桩补电，避免电量耗尽导致车辆进入深度休眠或动力受限。'
  }
  return '建议尽快前往附近加油站加油，避免燃油耗尽影响行程。'
})

function dismiss() {
  hapticTap(settings.hapticEnabled)
  energyAlert.dismissPopup()
}

function goMessages() {
  hapticTap(settings.hapticEnabled)
  energyAlert.dismissPopup()
  router.push('/messages')
}
</script>

<style scoped>
.energy-alert-mask {
  position: fixed;
  inset: 0;
  z-index: 5000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(5, 10, 22, 0.58);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
}

.energy-alert-card {
  position: relative;
  width: 100%;
  max-width: 350px;
  padding: 26px 20px 20px;
  border-radius: 26px;
  background: var(--bg-popup);
  border: 1px solid var(--line-strong);
  box-shadow:
    0 26px 64px rgba(0, 0, 0, 0.42),
    var(--card-sheen);
  text-align: center;
  overflow: hidden;
}

.energy-alert-glow {
  position: absolute;
  left: 50%;
  top: -110px;
  width: 300px;
  height: 200px;
  transform: translateX(-50%);
  background: radial-gradient(
    closest-side,
    rgba(var(--red-rgb), 0.3),
    rgba(var(--amber-rgb), 0.12) 55%,
    transparent 75%
  );
  pointer-events: none;
}

.energy-alert-icon {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 64px;
  height: 64px;
  margin-bottom: 12px;
  border-radius: 22px;
  color: var(--red);
  background: linear-gradient(150deg, rgba(var(--red-rgb), 0.22), rgba(var(--amber-rgb), 0.14));
  border: 1px solid rgba(var(--red-rgb), 0.38);
  box-shadow:
    0 12px 28px rgba(var(--red-rgb), 0.24),
    var(--neu-shadow-sm);
}

.energy-alert-pulse {
  position: absolute;
  inset: -1px;
  border-radius: 23px;
  border: 1.5px solid rgba(var(--red-rgb), 0.55);
  animation: alert-pulse 2.2s ease-out infinite;
  pointer-events: none;
}

.energy-alert-pulse.delay {
  animation-delay: 1.1s;
}

@keyframes alert-pulse {
  0% {
    transform: scale(1);
    opacity: 0.7;
  }
  100% {
    transform: scale(1.55);
    opacity: 0;
  }
}

.energy-alert-title {
  position: relative;
  z-index: 1;
  font-size: 20px;
  font-weight: 800;
  letter-spacing: 0.4px;
}

.energy-alert-sub {
  position: relative;
  z-index: 1;
  margin-top: 4px;
  font-size: 12px;
  color: var(--text-3);
}

.energy-alert-list {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 16px;
  text-align: left;
}

.energy-alert-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 12px;
  border-radius: 16px;
  border: 1px solid rgba(var(--red-rgb), 0.26);
  background: rgba(var(--red-rgb), 0.08);
  box-shadow: var(--neu-inset);
}

.energy-alert-item.fuel {
  border-color: rgba(var(--amber-rgb), 0.3);
  background: rgba(var(--amber-rgb), 0.1);
}

.energy-alert-item-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 12px;
  flex-shrink: 0;
  color: var(--red);
  background: rgba(var(--red-rgb), 0.16);
}

.energy-alert-item.fuel .energy-alert-item-icon {
  color: var(--amber);
  background: rgba(var(--amber-rgb), 0.18);
}

.energy-alert-item-main {
  flex: 1;
  min-width: 0;
}

.energy-alert-item-title {
  font-size: 12.5px;
  font-weight: 700;
  line-height: 1.4;
}

.energy-alert-item-desc {
  margin-top: 2px;
  font-size: 11px;
  line-height: 1.5;
  color: var(--text-2);
}

.energy-alert-item-tyres {
  margin-top: 5px;
}

.energy-alert-item-value {
  flex-shrink: 0;
  font-size: 22px;
  font-weight: 800;
  line-height: 1;
  letter-spacing: -0.5px;
  color: var(--red);
  font-variant-numeric: tabular-nums;
}

.energy-alert-item.fuel .energy-alert-item-value {
  color: var(--amber);
}

.energy-alert-item-value i {
  margin-left: 1px;
  font-size: 11px;
  font-style: normal;
  font-weight: 700;
}

.energy-alert-item-value.text {
  font-size: 13px;
  letter-spacing: 0;
}

.energy-alert-advice {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 14px 0 0;
  padding: 10px 12px;
  border-radius: 14px;
  background: rgba(var(--tint-rgb), 0.07);
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--text-2);
  text-align: left;
}

.energy-alert-advice .app-icon {
  margin-top: 2px;
  flex-shrink: 0;
  color: var(--amber);
}

.energy-alert-actions {
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-top: 16px;
}

/* 过渡动画 */
.energy-alert-enter-active,
.energy-alert-leave-active {
  transition: opacity 0.22s ease;
}

.energy-alert-enter-active .energy-alert-card,
.energy-alert-leave-active .energy-alert-card {
  transition:
    transform 0.26s cubic-bezier(0.22, 1, 0.36, 1),
    opacity 0.22s ease;
}

.energy-alert-enter-from,
.energy-alert-leave-to {
  opacity: 0;
}

.energy-alert-enter-from .energy-alert-card,
.energy-alert-leave-to .energy-alert-card {
  transform: translateY(16px) scale(0.94);
  opacity: 0;
}
</style>
