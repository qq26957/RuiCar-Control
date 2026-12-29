<template>
  <div class="page home-page">
    <!-- 顶部 -->
    <header class="home-header">
      <div class="header-text">
        <div class="greeting">{{ greeting }}，{{ displayName }}</div>
        <button
          type="button"
          class="vehicle-name-btn"
          :aria-label="`修改车辆名称：${homeVehicleName}`"
          @click="openRenameDialog"
        >
          <span class="vehicle-name ellipsis">{{ homeVehicleName }}</span>
          <AppIcon name="edit" :size="14" class="vehicle-name-edit" />
        </button>
      </div>
      <div class="header-actions">
        <button
          v-if="session.vehicles.length > 1"
          type="button"
          class="icon-btn"
          aria-label="切换车辆"
          @click="showVehicleSheet = true"
        >
          <AppIcon name="car" :size="19" />
        </button>
        <button
          type="button"
          class="icon-btn"
          aria-label="行驶记录"
          @click="router.push('/trips')"
        >
          <AppIcon name="history" :size="19" />
        </button>
        <button
          type="button"
          class="icon-btn"
          :class="{ spinning: vehicle.refreshing }"
          aria-label="刷新"
          @click="manualRefresh"
        >
          <AppIcon name="refresh" :size="19" />
        </button>
      </div>
    </header>

    <!-- 车辆主卡片 -->
    <div
      class="hero card"
      :class="{
        'is-charging': chargingActive,
        'energy-flash': energyAlert.flashing,
      }"
    >
      <div v-if="chargingActive" class="hero-charge-aura" aria-hidden="true" />
      <!-- 首次加载骨架 -->
      <template v-if="!status && vehicle.loading">
        <div class="skeleton" style="height: 26px; width: 60%" />
        <div class="skeleton" style="height: 140px; margin-top: 18px" />
        <div class="skeleton" style="height: 64px; margin-top: 16px" />
      </template>

      <template v-else-if="status">
        <div class="hero-top row-between">
          <div class="row" style="gap: 8px">
            <span class="pill" :class="online ? 'green' : 'amber'">
              <span class="status-dot" :class="{ on: online }" />
              {{ online ? '在线' : '深度休眠' }}
            </span>
            <span class="pill accent" :class="{ 'charge-pill': chargingActive }">
              <AppIcon v-if="chargingActive" name="bolt" :size="11" />
              {{ vehicle.accountLabel }}
            </span>
          </div>
          <span class="updated">更新于 {{ formatRelative(status.updatedAt) }}</span>
        </div>

        <div
          class="car-stage"
          :class="{
            'has-photo': Boolean(carPhoto),
            pressing: carPressing,
            blink: blinking && Boolean(carPhoto),
            charging: chargingActive,
          }"
          role="button"
          tabindex="0"
          :aria-label="carPhoto ? `${homeVehicleName}自定义车辆照片` : `${homeVehicleName}${bodyTypeLabel}模型，长按更换车辆照片`"
          @pointerdown="onCarPointerDown"
          @pointerup="onCarPointerEnd"
          @pointercancel="onCarPointerEnd"
          @pointerleave="onCarPointerEnd"
          @pointermove="onCarPointerMove"
          @contextmenu.prevent="onCarContextMenu"
          @keydown.enter.prevent="openCarPhotoSheet"
          @keydown.space.prevent="openCarPhotoSheet"
        >
          <div class="car-stage-inner">
            <div v-if="carPhoto" class="car-photo-frame">
              <img :src="carPhoto" alt="自定义车辆照片" draggable="false" />
              <span v-if="status.charging.active" class="car-photo-charge">
                <AppIcon name="bolt" :size="14" />
              </span>
            </div>
            <CarIllustration
              v-else
              :type="carBodyType"
              :charging="status.charging.active"
              :blink="blinking"
            />
          </div>
          <span v-if="!carPhoto" class="car-stage-tip">
            <AppIcon name="image" :size="12" />
            长按换图
          </span>
        </div>

        <div class="energy-wrap">
          <button
            v-if="energyWarnText"
            type="button"
            class="energy-warn-tag"
            :class="energyWarnTone"
            aria-label="查看能源告警详情"
            @click="router.push('/messages')"
          >
            <AppIcon name="info" :size="11" />
            {{ energyWarnText }}
          </button>
          <div class="energy-panel" :class="{ charging: chargingActive }">
            <div class="energy" :class="{ single: !showBattery || !showFuel }">
              <div
                v-if="showBattery"
                class="energy-tile battery"
                :class="{ low: batteryLow, charging: chargingActive }"
              >
                <div class="energy-tile-head">
                  <AppIcon name="bolt" :size="13" class="accent" />
                  <span>电量</span>
                </div>
                <div class="pie-wrap">
                  <svg class="pie" viewBox="0 0 80 80" aria-hidden="true">
                    <circle class="pie-track" cx="40" cy="40" :r="RING_RADIUS" />
                    <circle
                      class="pie-fill"
                      :class="{ empty: !evPercent }"
                      cx="40"
                      cy="40"
                      :r="RING_RADIUS"
                      :stroke-dasharray="ringDash(evPercent)"
                    />
                  </svg>
                  <div class="pie-center" :class="{ empty: evPercent === null }">
                    <span class="pie-value">
                      <span class="pie-num">{{ percentText(evPercent) }}</span>
                      <span v-if="evPercent !== null" class="pie-unit">%</span>
                    </span>
                  </div>
                </div>
                <div class="energy-range">
                  <span>纯电续航</span>
                  <b>{{ formatKm(status.evRangeKm) }}</b>
                </div>
              </div>

              <div v-if="showFuel" class="energy-tile fuel">
                <div class="energy-tile-head">
                  <AppIcon name="fuel" :size="13" class="amber" />
                  <span>油量</span>
                </div>
                <div class="pie-wrap">
                  <svg class="pie" viewBox="0 0 80 80" aria-hidden="true">
                    <circle class="pie-track" cx="40" cy="40" :r="RING_RADIUS" />
                    <circle
                      class="pie-fill"
                      :class="{ empty: !fuelPercent }"
                      cx="40"
                      cy="40"
                      :r="RING_RADIUS"
                      :stroke-dasharray="ringDash(fuelPercent)"
                    />
                  </svg>
                  <div class="pie-center" :class="{ empty: fuelPercent === null }">
                    <span class="pie-value">
                      <span class="pie-num">{{ percentText(fuelPercent) }}</span>
                      <span v-if="fuelPercent !== null" class="pie-unit">%</span>
                    </span>
                  </div>
                </div>
                <div class="energy-range">
                  <span>燃油续航</span>
                  <b>{{ formatKm(status.fuelRangeKm) }}</b>
                </div>
              </div>
            </div>

            <div v-if="showBattery && showFuel" class="energy-total">
              <span class="energy-total-label">综合续航</span>
              <span class="energy-total-value">{{ formatKm(totalRangeKm) }}</span>
            </div>
          </div>
        </div>

        <div v-if="chargingActive" class="hero-charge-strip">
          <div class="hero-charge-cell">
            <span class="hero-charge-val">
              <AppIcon name="bolt" :size="14" />
              {{ chargingPowerText }}
            </span>
            <span class="hero-charge-label">充电功率</span>
          </div>
          <span class="hero-charge-divider" aria-hidden="true" />
          <div class="hero-charge-cell">
            <span class="hero-charge-val">{{ chargingRemainText }}</span>
            <span class="hero-charge-label">预计剩余</span>
          </div>
        </div>

        <div class="hero-stats" :class="{ 'two-cols': !hasVolt12 }">
          <div class="stat">
            <span class="stat-val">{{ formatKm(status.odometerKm) }}</span>
            <span class="stat-label">总里程</span>
          </div>
          <div class="stat">
            <span class="stat-val">{{ formatTemp(outsideTempC) }}</span>
            <span class="stat-label" :title="outsideTempHint">车外温度</span>
          </div>
          <div v-if="hasVolt12" class="stat volt12" :class="{ alert: volt12Abnormal }">
            <span class="stat-val">{{ volt12Value !== null ? `${volt12Value.toFixed(1)}V` : '' }}</span>
            <span class="stat-label">
              <AppIcon v-if="volt12Abnormal" name="info" :size="11" />
              {{ volt12Abnormal ? '12V 电瓶异常' : '12V 电瓶' }}
            </span>
          </div>
        </div>
      </template>

      <template v-else>
        <div class="load-error">
          <AppIcon name="info" :size="22" />
          <p>{{ vehicle.error || '车辆状态加载失败' }}</p>
          <van-button size="small" round type="primary" @click="manualRefresh">重新加载</van-button>
        </div>
      </template>
    </div>

    <template v-if="status">
      <!-- 快捷控制 -->
      <SectionCard title="快捷控制">
        <div class="tile-grid">
          <ControlTile
            :icon="status.locked ? 'lock' : 'unlock'"
            :title="status.locked ? '已上锁' : '已解锁'"
            :subtitle="status.locked ? '指纹解锁' : '点按上锁'"
            :active="status.locked"
            tone="green"
            :busy="isBusy('lock', 'unlock') || unlockVerifying"
            @click="toggleLock"
          />
          <ControlTile
            icon="snow"
            :title="status.climate.on ? '空调已开' : '空调'"
            :subtitle="status.climate.on ? '长按关闭' : '长按开启'"
            :active="status.climate.on"
            tone="accent"
            long-press
            :busy="isBusy('climateOn', 'climateOff')"
            @click="toggleClimate"
          />
          <ControlTile
            icon="radar"
            title="寻车"
            subtitle="长按鸣笛"
            long-press
            :busy="isBusy('findCar')"
            @click="findCar"
          />
          <ControlTile
            icon="trunk"
            :title="status.trunkOpen ? '后备箱开' : '后备箱'"
            :subtitle="status.trunkOpen ? '长按关闭' : '长按打开'"
            :active="status.trunkOpen"
            tone="amber"
            long-press
            :busy="isBusy('trunkOpen', 'trunkClose')"
            @click="toggleTrunk"
          />
          <ControlTile
            icon="window"
            :title="windowsClosed ? '车窗已关' : '车窗未关'"
            :subtitle="windowsClosed ? '长按通风' : '长按关闭'"
            :active="!windowsClosed"
            tone="accent"
            long-press
            :busy="isBusy('windowsClose', 'windowsVent', 'windowsOpen')"
            @click="handleWindows"
          />
          <ControlTile
            v-if="vehicle.capabilities.engine"
            icon="power"
            :title="status.engineOn ? '已启动' : '远程启动'"
            :subtitle="status.engineOn ? '长按熄火' : '长按启动'"
            :active="status.engineOn"
            tone="amber"
            long-press
            :busy="isBusy('engineOn', 'engineOff')"
            @click="toggleEngine"
          />
          <ControlTile
            v-if="vehicle.capabilities.charging"
            icon="bolt"
            :title="status.charging.active ? '充电中' : status.charging.complete ? '已充满' : '开始充电'"
            :subtitle="status.charging.active ? '长按停止' : status.charging.complete ? '长按重启' : '长按开始'"
            :active="status.charging.active"
            tone="green"
            long-press
            :busy="isBusy('chargeStart', 'chargeStop')"
            @click="toggleCharge"
          />
          <ControlTile
            icon="navigation"
            title="查看车控"
            subtitle="全部功能"
            @click="router.push('/control')"
          />
        </div>
      </SectionCard>

      <!-- 车辆状态 -->
      <SectionCard title="车辆状态">
        <div class="card status-card">
          <div class="status-grid">
            <div
              v-for="item in statusItems"
              :key="item.label"
              class="status-item"
              :class="{ warn: item.warn }"
            >
              <span class="status-icon">
                <AppIcon :name="item.icon" :size="19" />
              </span>
              <span class="status-text">
                <span class="status-label">{{ item.label }}</span>
                <span class="status-value">{{ item.value }}</span>
              </span>
            </div>
          </div>
        </div>
      </SectionCard>

      <!-- 充电中 -->
      <SectionCard
        v-if="vehicle.capabilities.charging && (status.charging.active || status.charging.complete)"
        title="充电状态"
      >
        <div class="card charging-card" :class="{ charging: status.charging.active }">
          <div class="charging-top">
            <span class="charging-icon" :class="{ active: status.charging.active }">
              <AppIcon name="bolt" :size="22" />
            </span>
            <div class="charging-info">
              <div class="charging-title">
                {{ status.charging.active ? '正在充电' : '充电已完成' }}
                <span v-if="status.charging.mode !== 'none'" class="pill accent">
                  {{ status.charging.mode === 'dc' ? '直流快充' : '交流慢充' }}
                </span>
              </div>
              <div class="charging-sub">
                <template v-if="status.charging.active">
                  功率 {{ chargingPowerText }}
                  · 预计剩余 {{ chargingRemainText }}
                </template>
                <template v-else>当前电量 {{ status.batteryPercent ?? '--' }}%</template>
              </div>
            </div>
            <button
              v-if="status.charging.active"
              type="button"
              class="stop-charge-btn pressable"
              :class="{ holding: stopChargeHolding }"
              :disabled="isBusy('chargeStop')"
              v-on="stopChargeHandlers"
              @click="blockStopChargeClick"
            >
              {{ stopChargeHolding ? '继续按住…' : isBusy('chargeStop') ? '停止中…' : '停止充电' }}
            </button>
          </div>
        </div>
      </SectionCard>

      <!-- 胎压 -->
      <SectionCard id="home-tyre" title="胎压监测">
        <div class="card tyres">
          <div
            v-for="t in tyreList"
            :key="t.key"
            class="tyre"
            :class="{ alert: t.alert }"
          >
            <span class="tyre-pos">{{ t.label }}</span>
            <span class="tyre-val">{{ t.text }}</span>
            <span class="tyre-unit">{{ t.unit }}</span>
          </div>
        </div>
      </SectionCard>

      <!-- 提醒 -->
      <SectionCard
        v-if="status.alerts.length"
        title="车辆提醒"
        action-text="查看全部"
        @action="router.push('/messages')"
      >
        <div class="card alerts-card">
          <div v-for="a in status.alerts.slice(0, 3)" :key="a.id" class="alert-item" :class="a.level">
            <span class="alert-dot" :class="a.level" />
            <div class="alert-main">
              <div class="alert-title">{{ a.title }}</div>
              <div v-if="a.detail" class="alert-detail">{{ a.detail }}</div>
            </div>
          </div>
        </div>
      </SectionCard>
    </template>

    <van-action-sheet
      v-model:show="showVehicleSheet"
      :actions="vehicleActions"
      cancel-text="取消"
      title="切换车辆"
      close-on-click-action
      teleport="body"
      @select="onSelectVehicle"
    />

    <van-action-sheet
      v-model:show="showCarPhotoSheet"
      :actions="carPhotoActions"
      :close-on-click-action="true"
      cancel-text="取消"
      title="更换车辆照片"
      :description="carPhotoSheetDesc"
      teleport="body"
      @select="onCarPhotoAction"
    />

    <input
      ref="carPhotoInput"
      class="car-photo-input"
      type="file"
      accept="image/*"
      @change="onCarPhotoChange"
    />

    <VehicleNameDialog
      v-model:show="showRenameDialog"
      :name="customVehicleName"
      :original-name="currentVehicle?.name || ''"
      @save="onVehicleNameSave"
    />

    <PinDialog
      v-model:show="pinDialogVisible"
      :title="pendingTitle"
      @confirm="onPinConfirm"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { showToast } from 'vant'
import AppIcon from '@/components/AppIcon.vue'
import CarIllustration from '@/components/CarIllustration.vue'
import ControlTile from '@/components/ControlTile.vue'
import PinDialog from '@/components/PinDialog.vue'
import SectionCard from '@/components/SectionCard.vue'
import VehicleNameDialog from '@/components/VehicleNameDialog.vue'
import { useControl } from '@/composables/useControl'
import { LONG_PRESS_MS, useLongPress } from '@/composables/useLongPress'
import { useResolvedTheme } from '@/composables/useTheme'
import { useWeather } from '@/composables/useWeather'
import { ENERGY_BATTERY_THRESHOLD, ENERGY_FUEL_THRESHOLD, useEnergyAlertStore } from '@/stores/energyAlert'
import { useSessionStore } from '@/stores/session'
import { useSettingsStore } from '@/stores/settings'
import { useVehicleStore } from '@/stores/vehicle'
import { hapticSuccess, hapticTap } from '@/services/native'
import { formatKm, formatPressure, formatRelative, formatTemp } from '@/utils/format'
import { inferVehicleBodyType, VEHICLE_BODY_LABELS } from '@/utils/vehicleBody'
import { isTyreAbnormal, TYRE_POSITIONS } from '@/utils/tyre'
import { isVolt12Abnormal, normalizeVolt12 } from '@/utils/volt12'
import type { WindowPos } from '@/types/vehicle'

const router = useRouter()
const route = useRoute()
const session = useSessionStore()
const settings = useSettingsStore()
const vehicle = useVehicleStore()
const energyAlert = useEnergyAlertStore()
const { pinDialogVisible, pendingTitle, runCommand, onPinConfirm, unlockVerifying } = useControl()

const showVehicleSheet = ref(false)
const showCarPhotoSheet = ref(false)
const carPhotoInput = ref<HTMLInputElement | null>(null)
const carPressing = ref(false)
const blinking = ref(false)
const resolvedTheme = useResolvedTheme()

const status = computed(() => vehicle.status)
const volt12Value = computed(() => normalizeVolt12(status.value?.volt12))
/** 云端未上报 12V 电压时直接隐藏该模块 */
const hasVolt12 = computed(() => volt12Value.value !== null)
const volt12Abnormal = computed(() => isVolt12Abnormal(volt12Value.value))
const currentVehicle = computed(() => session.currentVehicle)
const chargingActive = computed(
  () => vehicle.capabilities.charging && Boolean(status.value?.charging.active),
)

/* ---- 充电中：功率与预计剩余时间 ---- */
const chargingPowerText = computed(() => {
  const kw = status.value?.charging.powerKw
  return kw !== null && kw !== undefined && kw >= 0 ? `${kw.toFixed(1)} kW` : '--'
})

const chargingRemainText = computed(() => {
  const minutes = status.value?.charging.remainingMin
  if (minutes === null || minutes === undefined) return '--'
  if (minutes <= 0) return '即将充满'
  const total = Math.round(minutes)
  const hours = Math.floor(total / 60)
  const mins = total % 60
  if (hours <= 0) return `约${mins}分钟`
  if (mins === 0) return `约${hours}小时`
  return `约${hours}小时${mins}分`
})

/* ---- 车外温度：车况未上报时按定位查天气预报 ---- */
const { weatherTempC, weatherDesc, refreshWeather } = useWeather(status)
const outsideTempC = computed<number | null>(() => {
  const fromVehicle = status.value?.outsideTempC
  if (typeof fromVehicle === 'number' && Number.isFinite(fromVehicle)) return fromVehicle
  return weatherTempC.value
})
const outsideTempHint = computed(() => {
  const fromVehicle = status.value?.outsideTempC
  if (typeof fromVehicle === 'number' && Number.isFinite(fromVehicle)) return '车辆上报'
  return weatherDesc.value ? `根据定位天气预报：${weatherDesc.value}` : '根据定位查询天气预报'
})

/* ---- 车型拟态模型 & 自定义车辆照片 ---- */
const carBodyType = computed(() => inferVehicleBodyType(currentVehicle.value))
const bodyTypeLabel = computed(() => VEHICLE_BODY_LABELS[carBodyType.value])
const carPhoto = computed(() => {
  const id = currentVehicle.value?.id
  return id ? (settings.carPhotos[id] ?? '') : ''
})

/* ---- 自定义车辆名称（首页 / 小组件共用） ---- */
const homeVehicleName = computed(() => settings.vehicleDisplayName(currentVehicle.value))
const customVehicleName = computed(() => {
  const id = currentVehicle.value?.id
  return id ? (settings.vehicleNames[id] ?? '') : ''
})
const showRenameDialog = ref(false)

function openRenameDialog() {
  if (!currentVehicle.value) return
  hapticTap(settings.hapticEnabled)
  showRenameDialog.value = true
}

async function onVehicleNameSave(name: string) {
  const id = currentVehicle.value?.id
  if (!id) return
  const trimmed = name.trim().slice(0, 16)
  if (trimmed === customVehicleName.value) return
  await settings.setVehicleName(id, trimmed)
  if (trimmed) hapticSuccess(settings.hapticEnabled)
  showToast(trimmed ? '已更新车辆名称' : '已恢复原始车辆名称')
}

const carPhotoSheetDesc = computed(
  () => `当前车型：${bodyTypeLabel.value} · ${carPhoto.value ? '自定义照片' : '默认拟态模型'}`,
)
const carPhotoActions = computed(() => {
  const actions = [
    {
      key: 'pick',
      name: carPhoto.value ? '更换本地照片' : '选择本地照片',
      subname: '从相册或文件中选择车辆照片',
      icon: 'photo-o',
    },
  ]
  if (carPhoto.value) {
    actions.push({
      key: 'reset',
      name: '恢复默认模型',
      subname: `还原为 ${bodyTypeLabel.value} 拟态模型`,
      icon: 'replay',
    })
  }
  return actions
})
const online = computed(() => status.value?.online ?? false)
const showBattery = computed(
  () => (currentVehicle.value?.powertrain ?? 'PHEV') !== 'ICE',
)
const showFuel = computed(
  () => (currentVehicle.value?.powertrain ?? 'PHEV') !== 'BEV' && vehicle.capabilities.fuel,
)

/* 能量饼图 */
const RING_RADIUS = 30
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

const evPercent = computed<number | null>(() => {
  if (!showBattery.value) return null
  const v = status.value?.batteryPercent
  return v === null || v === undefined ? null : Math.max(0, Math.min(100, v))
})
const fuelPercent = computed<number | null>(() => {
  if (!showFuel.value) return null
  const v = status.value?.fuelPercent
  return v === null || v === undefined ? null : Math.max(0, Math.min(100, v))
})
const batteryLow = computed(() => evPercent.value !== null && evPercent.value <= 20)
const batteryCritical = computed(
  () => evPercent.value !== null && evPercent.value < ENERGY_BATTERY_THRESHOLD,
)
const fuelCritical = computed(
  () => fuelPercent.value !== null && fuelPercent.value < ENERGY_FUEL_THRESHOLD,
)
// 弹窗提醒模式下，在能源面板右上角展示小标注告警（低于阈值时持续显示）
const energyWarnText = computed(() => {
  if (settings.energyAlertMode !== 'popup') return ''
  const parts: string[] = []
  if (batteryCritical.value && evPercent.value !== null) {
    parts.push(`低电量 ${Math.round(evPercent.value)}%`)
  }
  if (fuelCritical.value && fuelPercent.value !== null) {
    parts.push(`低油量 ${Math.round(fuelPercent.value)}%`)
  }
  return parts.join(' · ')
})
const energyWarnTone = computed(() => (batteryCritical.value ? 'danger' : 'warn'))
const totalRangeKm = computed<number | null>(() => {
  const ev = showBattery.value ? (status.value?.evRangeKm ?? null) : null
  const fuel = showFuel.value ? (status.value?.fuelRangeKm ?? null) : null
  if (ev === null && fuel === null) return null
  return (ev ?? 0) + (fuel ?? 0)
})

function percentText(value: number | null): string {
  return value === null ? '--' : String(Math.round(value))
}

function ringDash(value: number | null): string {
  const ratio = value === null ? 0 : Math.max(0, Math.min(100, value)) / 100
  return `${RING_CIRCUMFERENCE * ratio} ${RING_CIRCUMFERENCE}`
}

const greeting = computed(() => {
  const h = new Date().getHours()
  if (h < 6) return '夜深了'
  if (h < 9) return '早上好'
  if (h < 12) return '上午好'
  if (h < 14) return '中午好'
  if (h < 18) return '下午好'
  return '晚上好'
})

const displayName = computed(() => {
  if (settings.nickname) return settings.nickname
  if (settings.dataSource === 'mock') return '车主'
  return settings.sourceMeta.name
})

const windowsClosed = computed(() => {
  const w = status.value?.windows
  if (!w) return true
  return Object.values(w).every((p) => p === 'closed')
})

const windowsVented = computed(() => {
  const w = status.value?.windows
  if (!w) return false
  return Object.values(w).every((p: WindowPos) => p === 'vent')
})

function isBusy(...actions: string[]) {
  return vehicle.busyAction !== null && actions.includes(vehicle.busyAction)
}

const statusItems = computed(() => {
  const s = status.value
  if (!s) return []
  const winText = windowsClosed.value
    ? '全部关闭'
    : windowsVented.value
      ? '通风模式'
      : Object.values(s.windows).some((p) => p === 'open')
        ? '有车窗打开'
        : '部分半开'
  const sunroofText = s.sunroof === 'open' ? '已开启' : s.sunroof === 'tilt' ? '翘起通风' : '已关闭'
  const doorsOpen = Object.values(s.doors).filter(Boolean).length
  return [
    {
      label: '门锁',
      value: s.locked ? '已上锁' : '未上锁',
      icon: s.locked ? 'lock' : 'unlock',
      warn: !s.locked,
    },
    {
      label: '车门',
      value: doorsOpen ? `${doorsOpen} 个车门未关` : '全部关闭',
      icon: 'door',
      warn: doorsOpen > 0,
    },
    { label: '车窗', value: winText, icon: 'window', warn: !windowsClosed.value },
    { label: '后备箱', value: s.trunkOpen ? '已打开' : '已关闭', icon: 'trunk', warn: s.trunkOpen },
    { label: '天窗', value: sunroofText, icon: 'sunroof', warn: s.sunroof !== 'closed' },
    {
      label: '空调',
      value: s.climate.on ? `开启 · ${formatTemp(s.climate.targetTempC)}` : '已关闭',
      icon: 'snow',
      warn: false,
    },
  ]
})

const tyreList = computed(() => {
  const t = status.value?.tyres
  if (!t) return []
  return TYRE_POSITIONS.map(({ key, label }) => {
    const info = t[key]
    const alert = isTyreAbnormal(info)
    let text = '--'
    let unit = '未上报'
    if (info.pressureKpa !== null) {
      text = (info.pressureKpa / 100).toFixed(2)
      unit = 'bar'
    } else if (info.status === 'low') {
      text = '偏低'
      unit = '请检查'
    } else if (info.status === 'incompatible') {
      text = '异常'
      unit = '请检查'
    } else if (info.status === 'normal') {
      text = '正常'
      unit = '间接监测'
    }
    return { key, label, text, unit, alert }
  })
})

const vehicleActions = computed(() =>
  session.vehicles.map((v) => ({
    name: settings.vehicleDisplayName(v),
    subname: [v.plate, v.model].filter(Boolean).join(' · ') || v.vin,
    color: v.id === session.currentVehicleId ? (resolvedTheme.value === 'light' ? '#007aff' : '#22d3ee') : undefined,
    id: v.id,
  })),
)

function onSelectVehicle(action: { id?: string }) {
  showVehicleSheet.value = false
  if (action?.id) session.selectVehicle(action.id)
}

/* ---- 长按车辆模型更换照片 ---- */
const CAR_LONG_PRESS_MS = 520
const MAX_PHOTO_EDGE = 900
const MAX_PHOTO_CHARS = 420000

let carPressTimer: number | null = null
let carPressOrigin = { x: 0, y: 0 }

function clearCarPress() {
  if (carPressTimer !== null) {
    window.clearTimeout(carPressTimer)
    carPressTimer = null
  }
  carPressing.value = false
}

function onCarPointerDown(event: PointerEvent) {
  if (event.pointerType === 'mouse' && event.button !== 0) return
  clearCarPress()
  carPressOrigin = { x: event.clientX, y: event.clientY }
  carPressing.value = true
  carPressTimer = window.setTimeout(() => {
    carPressTimer = null
    carPressing.value = false
    openCarPhotoSheet()
  }, CAR_LONG_PRESS_MS)
}

function onCarPointerMove(event: PointerEvent) {
  if (!carPressing.value) return
  const dx = event.clientX - carPressOrigin.x
  const dy = event.clientY - carPressOrigin.y
  if (dx * dx + dy * dy > 144) clearCarPress()
}

function onCarPointerEnd() {
  clearCarPress()
}

function onCarContextMenu() {
  clearCarPress()
  openCarPhotoSheet()
}

function openCarPhotoSheet() {
  if (!currentVehicle.value || showCarPhotoSheet.value) return
  hapticTap(settings.hapticEnabled)
  showCarPhotoSheet.value = true
}

function onCarPhotoAction(action: unknown) {
  const key = (action as { key?: string } | null)?.key
  if (key === 'pick') {
    const input = carPhotoInput.value
    if (!input) return
    input.value = ''
    input.click()
  } else if (key === 'reset') {
    void resetCarPhoto()
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(new Error('读取照片失败，请重试'))
    reader.readAsDataURL(file)
  })
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('无法解析该图片，请换一张照片'))
    image.src = src
  })
}

function encodeJpeg(canvas: HTMLCanvasElement, startQuality = 0.86): string {
  let quality = startQuality
  let url = canvas.toDataURL('image/jpeg', quality)
  while (url.length > MAX_PHOTO_CHARS && quality > 0.5) {
    quality -= 0.09
    url = canvas.toDataURL('image/jpeg', quality)
  }
  return url
}

async function compressCarPhoto(file: File): Promise<string> {
  if (file.type && !file.type.startsWith('image/')) throw new Error('请选择图片文件')
  if (file.size > 25 * 1024 * 1024) throw new Error('图片过大，请选择 25MB 以内的照片')
  const dataUrl = await readFileAsDataUrl(file)
  const image = await loadImage(dataUrl)
  let width = image.naturalWidth || image.width
  let height = image.naturalHeight || image.height
  if (!width || !height) throw new Error('无法解析该图片，请换一张照片')
  const scale = Math.min(1, MAX_PHOTO_EDGE / Math.max(width, height))
  width = Math.max(1, Math.round(width * scale))
  height = Math.max(1, Math.round(height * scale))

  const fill = resolvedTheme.value === 'light' ? '#e8ecf3' : '#0b1020'
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return dataUrl
  ctx.fillStyle = fill
  ctx.fillRect(0, 0, width, height)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, 0, 0, width, height)

  let encoded = encodeJpeg(canvas)
  if (encoded.length > MAX_PHOTO_CHARS) {
    // 极端复杂的图片：降采样后再压缩一次
    const small = document.createElement('canvas')
    small.width = Math.max(1, Math.round(width * 0.75))
    small.height = Math.max(1, Math.round(height * 0.75))
    const sctx = small.getContext('2d')
    if (sctx) {
      sctx.fillStyle = fill
      sctx.fillRect(0, 0, small.width, small.height)
      sctx.imageSmoothingEnabled = true
      sctx.imageSmoothingQuality = 'high'
      sctx.drawImage(canvas, 0, 0, small.width, small.height)
      encoded = encodeJpeg(small, 0.78)
    }
  }
  return encoded
}

async function onCarPhotoChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  const vehicleId = currentVehicle.value?.id
  if (!file || !vehicleId) return
  try {
    const photo = await compressCarPhoto(file)
    await settings.setCarPhoto(vehicleId, photo)
    hapticSuccess(settings.hapticEnabled)
    showToast('已更换车辆照片')
  } catch (error) {
    showToast(error instanceof Error ? error.message : '照片处理失败，请重试')
  }
}

async function resetCarPhoto() {
  const vehicleId = currentVehicle.value?.id
  if (!vehicleId || !settings.carPhotos[vehicleId]) return
  await settings.clearCarPhoto(vehicleId)
  hapticTap(settings.hapticEnabled)
  showToast('已恢复默认模型')
}

onBeforeUnmount(clearCarPress)

// 从消息中心「查看胎压监测」跳转而来时，滚动到首页胎压监测区
onMounted(async () => {
  if (route.query.section !== 'tyre') return
  await nextTick()
  document.getElementById('home-tyre')?.scrollIntoView({
    behavior: 'smooth',
    block: 'start',
  })
})

async function manualRefresh() {
  await vehicle.refresh()
  const outside = status.value?.outsideTempC
  if (typeof outside !== 'number' || !Number.isFinite(outside)) {
    void refreshWeather(true)
  }
  if (!vehicle.error) showToast('车辆状态已更新')
}

function toggleLock() {
  const locked = status.value?.locked ?? true
  runCommand({ action: locked ? 'unlock' : 'lock' }, { title: locked ? '解锁车辆' : '上锁车辆' })
}

function toggleClimate() {
  const on = status.value?.climate.on ?? false
  runCommand({ action: on ? 'climateOff' : 'climateOn' }, { title: on ? '关闭空调' : '开启空调' })
}

function toggleTrunk() {
  const open = status.value?.trunkOpen ?? false
  runCommand({ action: open ? 'trunkClose' : 'trunkOpen' }, { title: open ? '关闭后备箱' : '打开后备箱' })
}

function toggleEngine() {
  const on = status.value?.engineOn ?? false
  runCommand({ action: on ? 'engineOff' : 'engineOn' }, { title: on ? '远程熄火' : '远程启动' })
}

function toggleCharge() {
  const charging = status.value?.charging
  if (charging?.active) {
    runCommand({ action: 'chargeStop' }, { title: '停止充电' })
  } else {
    runCommand({ action: 'chargeStart' }, { title: '开始充电' })
  }
}

// ── 充电卡片内的「停止充电」按钮：同样需要长按防误触 ──
const {
  holding: stopChargeHolding,
  handlers: stopChargeHandlers,
  blockClick: blockStopChargeClick,
} = useLongPress({
  duration: LONG_PRESS_MS,
  disabled: () => isBusy('chargeStop'),
  onTrigger: () => {
    runCommand({ action: 'chargeStop' }, { title: '停止充电' })
  },
})

function handleWindows() {
  if (windowsClosed.value) {
    runCommand({ action: 'windowsVent' }, { title: '车窗通风' })
  } else {
    runCommand({ action: 'windowsClose' }, { title: '关闭车窗' })
  }
}

async function findCar() {
  const before = Date.now()
  const result = await runCommand({ action: 'findCar' }, { title: '寻车' })
  if (result?.ok || pendingCommandActive()) {
    blinking.value = true
    setTimeout(() => (blinking.value = false), 2600)
  }
  void before
}

function pendingCommandActive() {
  // PIN 弹窗打开时也触发闪烁反馈
  return pinDialogVisible.value
}
</script>

<style scoped>
.home-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
}

.header-text {
  flex: 1;
  min-width: 0;
}

.greeting {
  font-size: 12px;
  color: var(--text-3);
}

.vehicle-name-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  padding: 0;
  border: none;
  background: none;
  color: inherit;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
}

.vehicle-name-btn .vehicle-name {
  min-width: 0;
}

.vehicle-name-edit {
  flex-shrink: 0;
  margin-top: 2px;
  color: var(--text-3);
}

.vehicle-name {
  margin-top: 2px;
  font-size: 21px;
  font-weight: 800;
  letter-spacing: 0.3px;
}

.header-actions {
  display: flex;
  gap: 8px;
  flex-shrink: 0;
}

.icon-btn.spinning .app-icon {
  animation: spin 0.9s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

/* ---- 车辆主卡片 ---- */
@property --hero-ring-angle {
  syntax: '<angle>';
  inherits: false;
  initial-value: 0deg;
}

.hero {
  position: relative;
  padding: 16px 16px 18px;
  background:
    radial-gradient(360px 200px at 80% 0%, rgba(var(--accent-rgb), 0.1), transparent 70%),
    var(--bg-card);
  transition: border-color 0.35s ease;
}

.hero.is-charging {
  border-color: rgba(var(--accent-rgb), 0.34);
}

/* 充电中：卡片内部呼吸光晕 */
.hero-charge-aura {
  position: absolute;
  inset: 0;
  z-index: 0;
  border-radius: inherit;
  pointer-events: none;
  background:
    radial-gradient(280px 160px at 78% 10%, rgba(var(--accent-rgb), 0.24), transparent 70%),
    radial-gradient(260px 180px at 16% 90%, rgba(var(--green-rgb), 0.18), transparent 72%);
  animation: hero-aura-breathe 3.2s ease-in-out infinite;
}

/* 充电中：卡片边缘流转光环 */
.hero.is-charging::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 2;
  padding: 1.5px;
  border-radius: inherit;
  background: conic-gradient(
    from var(--hero-ring-angle),
    transparent 0deg,
    rgba(var(--accent-rgb), 0.12) 48deg,
    rgba(var(--accent-rgb), 0.95) 118deg,
    rgba(var(--green-rgb), 0.92) 178deg,
    rgba(var(--accent-rgb), 0.12) 248deg,
    transparent 310deg
  );
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  mask-composite: exclude;
  animation: hero-ring-spin 4.2s linear infinite;
  pointer-events: none;
}

/* 能源告警：卡片周围闪烁 3 次 */
.hero.energy-flash::after {
  content: '';
  position: absolute;
  inset: -2px;
  z-index: 3;
  border-radius: calc(var(--radius-lg) + 2px);
  border: 2px solid rgba(var(--red-rgb), 0.92);
  opacity: 0;
  pointer-events: none;
  animation: energy-frame-flash 0.72s ease-in-out 3;
}

.hero-top,
.energy-wrap,
.hero-stats {
  position: relative;
  z-index: 1;
}

@keyframes hero-aura-breathe {
  0%,
  100% {
    opacity: 0.4;
  }
  50% {
    opacity: 1;
  }
}

@keyframes hero-ring-spin {
  to {
    --hero-ring-angle: 360deg;
  }
}

@keyframes energy-frame-flash {
  0%,
  100% {
    opacity: 0;
    box-shadow:
      0 0 0 0 rgba(var(--red-rgb), 0),
      0 0 0 0 rgba(var(--red-rgb), 0);
  }
  50% {
    opacity: 1;
    box-shadow:
      0 0 0 5px rgba(var(--red-rgb), 0.28),
      0 0 34px 8px rgba(var(--red-rgb), 0.52);
  }
}

.pill.charge-pill {
  color: var(--green);
  background: linear-gradient(
    110deg,
    rgba(var(--green-rgb), 0.16) 0%,
    rgba(var(--accent-rgb), 0.26) 45%,
    rgba(var(--green-rgb), 0.16) 100%
  );
  background-size: 200% 100%;
  animation: charge-pill-flow 2.2s linear infinite;
}

@keyframes charge-pill-flow {
  to {
    background-position: -200% 0;
  }
}

.hero-top {
  gap: 10px;
}

.updated {
  font-size: 11px;
  color: var(--text-3);
  white-space: nowrap;
}

.status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--text-3);
  display: inline-block;
}

.status-dot.on {
  background: var(--green);
  box-shadow: 0 0 8px rgba(var(--green-rgb), 0.8);
}

.car-stage {
  position: relative;
  padding: 22px 0 4px;
  border-radius: 20px;
  cursor: pointer;
  touch-action: pan-y;
  -webkit-touch-callout: none;
  -webkit-user-select: none;
  user-select: none;
  outline: none;
}

.car-stage:focus-visible {
  box-shadow: 0 0 0 2px rgba(var(--accent-rgb), 0.55);
}

.car-stage-inner {
  position: relative;
  z-index: 1;
  transition: transform 0.18s ease;
}

.car-stage.pressing .car-stage-inner {
  transform: scale(0.975);
}

/* 充电中：车身后方的呼吸光晕 */
.car-stage.charging::before {
  content: '';
  position: absolute;
  left: 50%;
  top: 54%;
  z-index: 0;
  width: 82%;
  height: 64%;
  transform: translate(-50%, -50%);
  border-radius: 50%;
  background: radial-gradient(
    closest-side,
    rgba(var(--accent-rgb), 0.2),
    rgba(var(--accent-rgb), 0.06) 55%,
    transparent 78%
  );
  animation: car-aura-breathe 3s ease-in-out infinite;
  pointer-events: none;
}

@keyframes car-aura-breathe {
  0%,
  100% {
    opacity: 0.5;
    transform: translate(-50%, -50%) scale(0.96);
  }
  50% {
    opacity: 1;
    transform: translate(-50%, -50%) scale(1.05);
  }
}

.car-stage-tip {
  position: absolute;
  top: 0;
  right: 2px;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 600;
  line-height: 1.4;
  color: var(--text-3);
  background: rgba(var(--tint-rgb), 0.08);
  border: 1px solid rgba(var(--tint-rgb), 0.12);
  backdrop-filter: blur(8px);
  pointer-events: none;
  transition: opacity 0.2s ease;
}

.car-stage.pressing .car-stage-tip {
  opacity: 0.45;
}

/* 自定义本地照片：内凹相框 + 拟态投影 */
.car-photo-frame {
  position: relative;
  width: 100%;
  max-width: 380px;
  margin: 0 auto;
  aspect-ratio: 12 / 5;
  padding: 5px;
  border-radius: 20px;
  background: rgba(var(--tint-rgb), 0.08);
  border: 1px solid rgba(var(--tint-rgb), 0.14);
  box-shadow: var(--neu-inset);
}

.car-photo-frame img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 15px;
  box-shadow: var(--card-shadow-sm);
  pointer-events: none;
  -webkit-user-drag: none;
}

.car-photo-charge {
  position: absolute;
  right: 10px;
  top: 10px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  color: var(--accent);
  background: var(--bg-card-strong);
  border: 1px solid rgba(var(--accent-rgb), 0.45);
  box-shadow: 0 0 0 4px rgba(var(--accent-rgb), 0.12), var(--neu-shadow-sm);
  animation: photo-charge-pulse 1.8s ease-in-out infinite;
}

.car-stage.blink .car-photo-frame img {
  animation: photo-blink 0.55s steps(2, start) infinite;
}

@keyframes photo-charge-pulse {
  0%,
  100% {
    opacity: 0.7;
  }
  50% {
    opacity: 1;
  }
}

@keyframes photo-blink {
  0%,
  100% {
    filter: brightness(1.35) drop-shadow(0 0 12px rgba(255, 209, 102, 0.85));
  }
  50% {
    filter: brightness(0.82);
  }
}

.car-photo-input {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  overflow: hidden;
  pointer-events: none;
}

/* ---- 能量饼图：电量/油量 + 综合续航统一放在一块浅色面板里 ---- */
.energy-wrap {
  position: relative;
  margin-top: 6px;
}

/* 能源低量小标注告警 */
.energy-warn-tag {
  position: absolute;
  top: -10px;
  right: 12px;
  z-index: 3;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 9px 2px 7px;
  border-radius: 999px;
  border: 1px solid rgba(var(--red-rgb), 0.5);
  background: var(--bg-card-strong);
  color: var(--red);
  font-family: inherit;
  font-size: 10px;
  font-weight: 700;
  line-height: 1.6;
  letter-spacing: 0.2px;
  white-space: nowrap;
  cursor: pointer;
  box-shadow:
    0 4px 14px rgba(var(--red-rgb), 0.22),
    var(--neu-shadow-sm);
  animation: energy-tag-pulse 1.7s ease-in-out infinite;
}

.energy-warn-tag.warn {
  color: var(--amber);
  border-color: rgba(var(--amber-rgb), 0.55);
  box-shadow:
    0 4px 14px rgba(var(--amber-rgb), 0.22),
    var(--neu-shadow-sm);
}

.energy-warn-tag:focus-visible {
  outline: 2px solid rgba(var(--red-rgb), 0.55);
  outline-offset: 2px;
}

@keyframes energy-tag-pulse {
  0%,
  100% {
    transform: scale(1);
    filter: brightness(1);
  }
  50% {
    transform: scale(1.04);
    filter: brightness(1.12);
  }
}

.energy-panel {
  position: relative;
  overflow: hidden;
  margin-top: 0;
  padding: 12px 10px 10px;
  border-radius: 18px;
  background: rgba(var(--tint-rgb), 0.04);
  border: 1px solid rgba(var(--tint-rgb), 0.07);
  transition:
    border-color 0.35s ease,
    box-shadow 0.35s ease;
}

/* 充电中：面板边缘光晕 + 能量流光扫过 */
.energy-panel.charging {
  border-color: rgba(var(--accent-rgb), 0.28);
  box-shadow:
    0 0 0 1px rgba(var(--accent-rgb), 0.1),
    0 12px 30px -14px rgba(var(--accent-rgb), 0.45);
}

.energy-panel.charging::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 2;
  pointer-events: none;
  background: linear-gradient(
    105deg,
    transparent 28%,
    rgba(var(--accent-rgb), 0.16) 44%,
    rgba(var(--green-rgb), 0.14) 52%,
    transparent 68%
  );
  transform: translateX(-110%);
  animation: energy-panel-sweep 3.4s ease-in-out infinite;
}

@keyframes energy-panel-sweep {
  0% {
    transform: translateX(-110%);
  }
  60%,
  100% {
    transform: translateX(110%);
  }
}

.energy {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.energy.single {
  grid-template-columns: 1fr;
}

/* 单能源车型（纯电 / 纯油）：左右布局，左侧电量饼图 + 右侧名称与续航里程 */
.energy.single .energy-tile {
  display: grid;
  grid-template-columns: auto auto;
  grid-template-areas:
    'pie head'
    'pie range';
  align-items: center;
  align-content: center;
  justify-content: center;
  column-gap: 60px;
  row-gap: 8px;
  padding: 10px 16px;
}

.energy.single .energy-tile .pie-wrap {
  grid-area: pie;
  width: 104px;
  height: 104px;
}

.energy.single .energy-tile .pie-num {
  font-size: 26px;
}

.energy.single .energy-tile .pie-unit {
  font-size: 12px;
}

.energy.single .energy-tile .energy-tile-head {
  grid-area: head;
  align-self: end;
  font-size: 13px;
}

.energy.single .energy-tile .energy-range {
  grid-area: range;
  align-self: start;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  font-size: 12px;
  color: var(--text-3);
}

.energy.single .energy-tile .energy-range b {
  font-size: 22px;
  font-weight: 800;
  line-height: 1.1;
  letter-spacing: -0.3px;
  color: var(--text);
}

.energy-tile {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 2px 6px;
  border-radius: 14px;
}

/* 两列之间用极淡竖线分隔，替代原来各自的深色底块 */
.energy-tile.fuel::before {
  content: '';
  position: absolute;
  left: -5px;
  top: 16px;
  bottom: 16px;
  width: 1px;
  background: rgba(var(--tint-rgb), 0.14);
}

.energy.single .energy-tile.fuel::before {
  display: none;
}

.energy-tile-head {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-2);
}

.pie-wrap {
  position: relative;
  width: 80px;
  height: 80px;
}

.pie {
  width: 100%;
  height: 100%;
  transform: rotate(-90deg);
}

.pie-track {
  fill: none;
  stroke: rgba(var(--tint-rgb), 0.16);
  stroke-width: 8;
}

.pie-fill {
  fill: none;
  stroke-width: 8;
  stroke-linecap: round;
  transition: stroke-dasharray 0.55s ease;
}

.pie-fill.empty {
  stroke: transparent;
}

.energy-tile.battery .pie-fill {
  stroke: var(--accent);
  filter: drop-shadow(0 0 5px rgba(var(--accent-rgb), 0.45));
}

.energy-tile.battery.low .pie-fill {
  stroke: var(--orange);
  filter: drop-shadow(0 0 5px rgba(var(--orange-rgb), 0.45));
}

.energy-tile.battery.charging .pie-fill {
  stroke: var(--green);
  filter: none;
}

/* 充电脉冲光晕挂在圆形 .pie-wrap 上：直接动画 SVG 的 filter 会在 WebView 中暴露矩形图层 */
.energy-tile.battery.charging .pie-wrap {
  border-radius: 50%;
  animation: ring-charge-glow 1.8s ease-in-out infinite;
}

.energy-tile.battery.charging .pie-wrap::after {
  content: '';
  position: absolute;
  inset: 6px;
  border-radius: 50%;
  border: 1px solid rgba(var(--green-rgb), 0.45);
  animation: pie-ripple 2s ease-out infinite;
  pointer-events: none;
}

.energy-tile.battery.charging .pie-num {
  color: var(--green);
  text-shadow: 0 0 18px rgba(var(--green-rgb), 0.35);
}

.energy-tile.battery.charging .energy-tile-head span {
  color: var(--green);
}

.energy-tile.battery.charging .energy-tile-head .app-icon {
  color: var(--green);
  animation: bolt-flicker 1.4s ease-in-out infinite;
}

@keyframes ring-charge-glow {
  0%,
  100% {
    box-shadow: 0 0 6px rgba(var(--green-rgb), 0.2);
  }
  50% {
    box-shadow: 0 0 20px rgba(var(--green-rgb), 0.55);
  }
}

@keyframes pie-ripple {
  0% {
    transform: scale(0.92);
    opacity: 0.75;
  }
  100% {
    transform: scale(1.38);
    opacity: 0;
  }
}

@keyframes bolt-flicker {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.55;
  }
}

.energy-tile.fuel .pie-fill {
  stroke: var(--amber);
  filter: drop-shadow(0 0 5px rgba(var(--amber-rgb), 0.4));
}

.pie-center {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

.pie-value {
  display: inline-flex;
  align-items: baseline;
  line-height: 1;
}

.pie-num {
  font-size: 23px;
  font-weight: 800;
  letter-spacing: -0.5px;
  color: var(--text);
}

.pie-center.empty .pie-num {
  color: var(--text-3);
}

.pie-unit {
  margin-left: 1px;
  font-size: 11px;
  font-weight: 700;
  color: var(--text-2);
}

.energy-range {
  display: flex;
  align-items: baseline;
  gap: 5px;
  font-size: 12px;
  color: var(--text-2);
  white-space: nowrap;
}

.energy-range b {
  font-size: 13px;
  font-weight: 700;
  color: var(--text);
}

.energy-total {
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 8px;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid rgba(var(--tint-rgb), 0.12);
}

.energy-total-label {
  font-size: 12px;
  color: var(--text-3);
}

.energy-total-value {
  font-size: 17px;
  font-weight: 800;
  letter-spacing: 0.2px;
  color: var(--text);
}

.hero-stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
}

.hero-stats.two-cols {
  grid-template-columns: repeat(2, 1fr);
}

/* 充电中：卡片内充电功率与预计剩余时间 */
.hero-charge-strip {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  margin-top: 12px;
  padding: 9px 6px;
  border-radius: 14px;
  background: linear-gradient(110deg, rgba(var(--green-rgb), 0.12), rgba(var(--accent-rgb), 0.1));
  border: 1px solid rgba(var(--green-rgb), 0.22);
}

.hero-charge-cell {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

.hero-charge-val {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  font-size: 15px;
  font-weight: 700;
  line-height: 1.25;
  color: var(--green);
  white-space: nowrap;
}

.hero-charge-label {
  font-size: 11px;
  color: var(--text-3);
}

.hero-charge-divider {
  width: 1px;
  height: 26px;
  background: rgba(var(--green-rgb), 0.24);
}

.stat {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

.stat-val {
  font-size: 15px;
  font-weight: 700;
}

.stat-label {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  font-size: 11px;
  color: var(--text-3);
}

.stat.volt12 {
  margin: -5px 4px;
  padding: 5px 4px;
  border-radius: 12px;
  border: 1px solid transparent;
}

.stat.volt12.alert {
  border-color: rgba(var(--red-rgb), 0.5);
  background: var(--red-soft);
  animation: volt12-alert-glow 1.8s ease-in-out infinite;
}

.stat.volt12.alert .stat-val,
.stat.volt12.alert .stat-label {
  color: var(--red);
}

.stat.volt12.alert .stat-val {
  font-size: 16px;
  font-weight: 800;
}

@keyframes volt12-alert-glow {
  0%,
  100% {
    box-shadow: 0 0 0 1px rgba(var(--red-rgb), 0.16), 0 4px 14px rgba(var(--red-rgb), 0.16);
  }
  50% {
    box-shadow: 0 0 0 2px rgba(var(--red-rgb), 0.34), 0 4px 18px rgba(var(--red-rgb), 0.38);
  }
}

.load-error {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 34px 12px;
  color: var(--text-2);
  text-align: center;
}

.load-error p {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
}

/* ---- 快捷控制网格 ---- */
.tile-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px;
}

@media (max-width: 380px) {
  .tile-grid {
    grid-template-columns: repeat(3, 1fr);
  }
}

/* ---- 车辆状态 ---- */
.status-card {
  padding: 8px 12px;
}

.status-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 2px;
}

.status-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 4px;
}

.status-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 11px;
  background: rgba(var(--tint-rgb), 0.1);
  color: var(--text-2);
  flex-shrink: 0;
}

.status-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.status-label {
  font-size: 11px;
  color: var(--text-3);
}

.status-value {
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.status-item.warn .status-icon {
  background: var(--amber-soft);
  color: var(--amber);
}

.status-item.warn .status-value {
  color: var(--amber);
}

/* ---- 充电卡片 ---- */
.charging-card {
  padding: 14px;
}

.charging-card.charging {
  position: relative;
  overflow: hidden;
}

.charging-card.charging::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(
    105deg,
    transparent 30%,
    rgba(var(--accent-rgb), 0.12) 48%,
    transparent 66%
  );
  transform: translateX(-100%);
  animation: charging-card-sweep 3.6s ease-in-out infinite;
}

@keyframes charging-card-sweep {
  0% {
    transform: translateX(-100%);
  }
  55%,
  100% {
    transform: translateX(100%);
  }
}

.charging-top {
  display: flex;
  align-items: center;
  gap: 12px;
}

.charging-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: 14px;
  background: rgba(var(--tint-rgb), 0.12);
  color: var(--text-2);
  flex-shrink: 0;
}

.charging-icon.active {
  background: var(--accent-soft);
  color: var(--accent);
  animation: charge-icon-glow 2s ease-in-out infinite;
}

@keyframes charge-icon-glow {
  0%,
  100% {
    box-shadow: 0 0 14px rgba(var(--accent-rgb), 0.2);
  }
  50% {
    box-shadow: 0 0 28px rgba(var(--accent-rgb), 0.5);
  }
}

.charging-info {
  flex: 1;
  min-width: 0;
}

.charging-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  font-weight: 700;
}

.charging-sub {
  margin-top: 3px;
  font-size: 12px;
  color: var(--text-3);
}

/* 充电卡片内的长按停止充电按钮 */
.stop-charge-btn {
  position: relative;
  flex-shrink: 0;
  overflow: hidden;
  padding: 6px 14px;
  border-radius: 999px;
  border: 1px solid rgba(var(--accent-rgb), 0.45);
  background: rgba(var(--accent-rgb), 0.08);
  color: var(--accent);
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.4;
  cursor: pointer;
  touch-action: pan-y;
  -webkit-touch-callout: none;
  -webkit-user-select: none;
  user-select: none;
  transition: all 0.18s ease;
}

.stop-charge-btn:disabled {
  opacity: 0.55;
}

.stop-charge-btn.holding {
  border-color: rgba(var(--accent-rgb), 0.75);
  background: rgba(var(--accent-rgb), 0.16);
}

.stop-charge-btn.holding::after {
  content: '';
  position: absolute;
  left: 0;
  bottom: 0;
  width: 100%;
  height: 2px;
  background: linear-gradient(90deg, var(--accent), var(--green));
  transform-origin: left center;
  animation: hold-btn-fill 650ms linear forwards;
}

@keyframes hold-btn-fill {
  from {
    transform: scaleX(0);
  }
  to {
    transform: scaleX(1);
  }
}

/* ---- 胎压 ---- */
.tyres {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
  padding: 12px;
}

.tyre {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 10px 4px;
  border-radius: var(--radius-sm);
  background: rgba(var(--tint-rgb), 0.06);
  box-shadow: var(--neu-inset);
  border: 1px solid transparent;
}

.tyre.alert {
  border-color: rgba(var(--red-rgb), 0.48);
  background: var(--red-soft);
}

.tyre-pos {
  font-size: 11px;
  color: var(--text-3);
}

.tyre-val {
  font-size: 16px;
  font-weight: 700;
}

.tyre.alert .tyre-pos,
.tyre.alert .tyre-unit {
  color: var(--red);
}

.tyre.alert .tyre-val {
  color: var(--red);
}

.tyre-unit {
  font-size: 10px;
  color: var(--text-3);
}

/* ---- 提醒 ---- */
.alerts-card {
  padding: 6px 14px;
}

.alert-item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 0;
}

.alert-item + .alert-item {
  border-top: 1px solid var(--line);
}

.alert-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  margin-top: 5px;
  flex-shrink: 0;
  background: var(--accent);
}

.alert-dot.warn {
  background: var(--amber);
}

.alert-dot.danger {
  background: var(--red);
}

.alert-title {
  font-size: 13px;
  font-weight: 600;
}

.alert-item.danger .alert-title {
  color: var(--red);
}

.alert-detail {
  margin-top: 1px;
  font-size: 11.5px;
  color: var(--text-3);
}
</style>
