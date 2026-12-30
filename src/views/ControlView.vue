<template>
  <div ref="pageRef" class="page control-page">
    <header class="page-header">
      <div>
        <h1>远程车控</h1>
        <div class="sub">
          {{ currentVehicle?.name || '我的座驾' }} ·
          <span :class="online ? 'green' : 'amber'">{{ online ? '在线' : '离线 / 休眠' }}</span>
        </div>
      </div>
      <button
        type="button"
        class="icon-btn"
        :class="{ spinning: vehicle.refreshing }"
        aria-label="刷新状态"
        @click="manualRefresh"
      >
        <AppIcon name="refresh" :size="19" />
      </button>
    </header>

    <!-- 无状态：加载或错误 -->
    <template v-if="!status">
      <div class="card empty-card">
        <template v-if="vehicle.loading">
          <div class="skeleton" style="height: 20px; width: 40%" />
          <div class="skeleton" style="height: 90px; margin-top: 14px" />
          <div class="skeleton" style="height: 90px; margin-top: 12px" />
        </template>
        <template v-else>
          <AppIcon name="info" :size="22" />
          <p>{{ vehicle.error || '正在等待车辆状态...' }}</p>
          <van-button size="small" round type="primary" @click="manualRefresh">重新加载</van-button>
        </template>
      </div>
    </template>

    <template v-else>
      <!-- ============ 空调 ============ -->
      <div class="card climate-card" :class="climateTone">
        <div class="row-between">
          <div class="row" style="gap: 10px">
            <span class="card-icon" :class="{ on: status.climate.on }">
              <AppIcon
                :name="climateTone === 'heat' ? 'flame' : climateTone === 'auto' ? 'wind' : 'snow'"
                :size="20"
              />
            </span>
            <div>
              <div class="card-title">空调</div>
              <div class="card-sub">
                {{ status.climate.on ? (status.climate.mode === 'heat' ? '制热运行中' : status.climate.mode === 'auto' ? '智能模式' : '制冷运行中') : '已关闭' }}
              </div>
            </div>
          </div>
          <van-switch
            :model-value="status.climate.on"
            :loading="isBusy('climateOn', 'climateOff')"
            size="24"
            @update:model-value="toggleClimate"
          />
        </div>

        <div class="temp-panel" :class="{ off: !status.climate.on }">
          <button
            type="button"
            class="temp-btn pressable"
            :disabled="!status.climate.on || isBusy('setClimateTemp')"
            aria-label="降低温度"
            @click="adjustTemp(-0.5)"
          >
            <AppIcon name="minus" :size="22" />
          </button>

          <div class="temp-display">
            <div class="temp-value">
              {{ sliderValue.toFixed(1) }}<span class="temp-unit">°C</span>
            </div>
            <div class="temp-label">
              {{ status.climate.on ? '目标温度' : '开启空调后可调温' }}
            </div>
          </div>

          <button
            type="button"
            class="temp-btn pressable"
            :disabled="!status.climate.on || isBusy('setClimateTemp')"
            aria-label="升高温度"
            @click="adjustTemp(0.5)"
          >
            <AppIcon name="plus" :size="22" />
          </button>
        </div>

        <div class="temp-slider">
          <span class="temp-bound">15.5°</span>
          <van-slider
            :model-value="sliderValue"
            :min="15.5"
            :max="30.5"
            :step="0.5"
            :disabled="!status.climate.on"
            bar-height="8px"
            button-size="22px"
            @update:model-value="onSliderInput"
            @change="onSliderChange"
          />
          <span class="temp-bound">30.5°</span>
        </div>

        <div class="chip-row">
          <button
            type="button"
            class="chip pressable"
            :class="{ active: status.climate.on && status.climate.mode === 'cool' }"
            :disabled="isBusy('quickCoolOn', 'quickCoolOff')"
            @click="toggleQuick('cool')"
          >
            <AppIcon name="snow" :size="15" /> 快速降温
          </button>
          <button
            type="button"
            class="chip pressable"
            :class="{ active: ventCoolActive }"
            :disabled="ventCooling || isBusy('windowsOpen', 'windowsClose', 'setClimateTemp', 'climateOn', 'climateOff')"
            @click="triggerVentCool"
          >
            <AppIcon name="window" :size="15" /> 开窗散热
          </button>
          <button
            type="button"
            class="chip pressable tone-warm"
            :class="{ active: status.climate.on && status.climate.mode === 'heat' }"
            :disabled="isBusy('quickHeatOn', 'quickHeatOff')"
            @click="toggleQuick('heat')"
          >
            <AppIcon name="flame" :size="15" /> 快速升温
          </button>
          <button
            type="button"
            class="chip pressable"
            :class="{ active: status.defrostFront }"
            :disabled="isBusy('defrostFrontOn', 'defrostFrontOff')"
            @click="toggleDefrost('front')"
          >
            <AppIcon name="defrost" :size="15" /> 前挡除霜
          </button>
          <button
            type="button"
            class="chip pressable"
            :class="{ active: status.defrostRear }"
            :disabled="isBusy('defrostRearOn', 'defrostRearOff')"
            @click="toggleDefrost('rear')"
          >
            <AppIcon name="wave" :size="15" /> 后挡除霜
          </button>
          <button
            v-if="vehicle.capabilities.airPurifier"
            type="button"
            class="chip pressable"
            :class="{ active: status.airPurifier }"
            :disabled="isBusy('airPurifyOn', 'airPurifyOff')"
            @click="toggleAirPurifier"
          >
            <AppIcon name="wind" :size="15" /> 空气净化
          </button>
        </div>
      </div>

      <!-- ============ 座椅与方向盘 ============ -->
      <SectionCard title="座椅与方向盘">
        <div class="card seat-card">
          <div class="seat-grid">
            <div v-for="seat in seats" :key="seat.key" class="seat-col" :class="seat.key">
              <div class="seat-head">
                <span class="seat-name">
                  <span class="seat-icon"><AppIcon name="seat" :size="14" /></span>
                  {{ seat.label }}
                </span>
                <span v-if="seat.heat > 0" class="seat-state warm">加热 {{ seat.heat }}档</span>
                <span v-else-if="seat.vent > 0" class="seat-state cool">通风 {{ seat.vent }}档</span>
                <span v-else class="seat-state idle">未开启</span>
              </div>
              <template v-if="vehicle.capabilities.seatHeat">
                <div class="seat-row heat">
                  <span class="seat-row-label">
                    <AppIcon name="flame" :size="13" class="amber" /> 加热
                  </span>
                  <div class="level-group">
                    <button
                      v-for="lv in LEVELS"
                      :key="lv"
                      type="button"
                      class="level-btn"
                      :class="{ active: seat.heat === lv, on: lv > 0 }"
                      :disabled="seatBusy()"
                      @click="setSeatHeat(seat.key, lv)"
                    >
                      {{ lv === 0 ? '关' : lv }}
                    </button>
                  </div>
                </div>
              </template>
              <template v-if="vehicle.capabilities.seatVent">
                <div class="seat-row vent">
                  <span class="seat-row-label">
                    <AppIcon name="wind" :size="13" class="accent" /> 通风
                  </span>
                  <div class="level-group">
                    <button
                      v-for="lv in LEVELS"
                      :key="lv"
                      type="button"
                      class="level-btn"
                      :class="{ active: seat.vent === lv, on: lv > 0 }"
                      :disabled="seatBusy()"
                      @click="setSeatVent(seat.key, lv)"
                    >
                      {{ lv === 0 ? '关' : lv }}
                    </button>
                  </div>
                </div>
              </template>
            </div>
          </div>

          <div
            v-if="vehicle.capabilities.steeringWheelHeat"
            class="steering-row"
          >
            <span class="row" style="gap: 8px">
              <AppIcon name="steering" :size="19" />
              <span class="steering-label">方向盘加热</span>
            </span>
            <van-switch
              :model-value="status.steeringWheelHeat"
              :loading="isBusy('steeringHeatOn', 'steeringHeatOff')"
              size="22"
              @update:model-value="toggleSteeringHeat"
            />
          </div>
        </div>
      </SectionCard>

      <!-- ============ 车窗与天窗 ============ -->
      <SectionCard title="车窗与天窗">
        <div class="card window-card">
          <div
            class="window-block"
            :class="{ 'focus-flash': focusHighlight === 'windows' }"
            data-focus="windows"
          >
            <div class="window-head">
              <span class="row" style="gap: 8px"><AppIcon name="window" :size="18" /> 车窗</span>
              <span class="dim window-state">{{ windowStateText }}</span>
            </div>
            <div class="segmented">
              <button
                v-for="opt in WINDOW_OPTIONS"
                :key="opt.value"
                type="button"
                class="seg-btn pressable"
                :class="{ active: windowMode === opt.value }"
                :disabled="isBusy('windowsClose', 'windowsVent', 'windowsOpen')"
                @click="setWindows(opt.value)"
              >
                {{ opt.label }}
              </button>
            </div>
          </div>

          <div
            v-if="vehicle.capabilities.sunroof"
            class="window-block"
            :class="{ 'focus-flash': focusHighlight === 'sunroof' }"
            data-focus="sunroof"
          >
            <div class="window-head">
              <span class="row" style="gap: 8px"><AppIcon name="sunroof" :size="18" /> 天窗</span>
              <span class="dim window-state">{{ sunroofText }}</span>
            </div>
            <div class="segmented">
              <button
                v-for="opt in SUNROOF_OPTIONS"
                :key="opt.value"
                type="button"
                class="seg-btn pressable"
                :class="{ active: status.sunroof === opt.value }"
                :disabled="isBusy('sunroofClose', 'sunroofOpen', 'sunroofTilt')"
                @click="setSunroof(opt.value)"
              >
                {{ opt.label }}
              </button>
            </div>
          </div>
        </div>
      </SectionCard>

      <!-- ============ 车辆控制 ============ -->
      <SectionCard title="车辆控制">
        <div class="control-groups">
          <div
            v-for="group in controlGroups"
            :key="group.key"
            class="control-group"
            :class="[
              `tone-${group.tone}`,
              {
                'is-bar': group.layout === 'bar',
                'focus-flash': focusHighlight === group.key,
              },
            ]"
            :data-focus="group.key"
          >
            <!-- 组头：功能图标 + 名称 + 当前状态（右侧同排） -->
            <div class="group-head">
              <span class="group-icon">
                <AppIcon :name="group.icon" :size="16" />
              </span>
              <span class="group-title">{{ group.title }}</span>
              <span v-if="group.statusText" class="group-state">
                <i class="group-state-dot" />
                {{ group.statusText }}
              </span>
            </div>
            <!-- 状态按钮：当前状态高亮，其余按钮长按执行 -->
            <div class="group-actions">
              <HoldActionButton
                v-for="action in group.actions"
                :key="action.key"
                :label="action.label"
                :active="action.active"
                :busy="action.busy"
                :tone="group.tone"
                :shape="group.layout === 'bar' ? 'bar' : 'square'"
                :tap="action.tap"
                @trigger="action.run()"
              />
            </div>
          </div>
        </div>
      </SectionCard>

      <!-- ============ 操作记录 ============ -->
      <SectionCard v-if="vehicle.activity.length" title="本次操作记录">
        <div class="card log-card">
          <div v-for="log in vehicle.activity.slice(0, 8)" :key="log.id" class="log-item">
            <span class="log-dot" :class="{ fail: !log.ok }" />
            <span class="log-text ellipsis">{{ log.text }}</span>
            <span class="log-time">{{ formatRelative(log.time) }}</span>
          </div>
        </div>
      </SectionCard>
    </template>

    <PinDialog
      v-model:show="pinDialogVisible"
      :title="pendingTitle"
      @confirm="onPinConfirm"
      @cancel="onPinCancel"
    />

    <ChargeScheduleDialog
      v-model:show="scheduleDialogVisible"
      :initial="schedulePlan"
      @confirm="onScheduleConfirm"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { showConfirmDialog, showToast } from 'vant'
import AppIcon from '@/components/AppIcon.vue'
import ChargeScheduleDialog from '@/components/ChargeScheduleDialog.vue'
import HoldActionButton from '@/components/HoldActionButton.vue'
import PinDialog from '@/components/PinDialog.vue'
import SectionCard from '@/components/SectionCard.vue'
import { useControl } from '@/composables/useControl'
import { useSessionStore } from '@/stores/session'
import { useSettingsStore } from '@/stores/settings'
import { useVehicleStore } from '@/stores/vehicle'
import { storage } from '@/utils/storage'
import { clamp, formatRelative } from '@/utils/format'
import type { ChargeScheduleInput, ControlCommand } from '@/types/adapter'
import type { WindowPos, SunroofPos } from '@/types/vehicle'

const session = useSessionStore()
const settings = useSettingsStore()
const vehicle = useVehicleStore()
const { pinDialogVisible, pendingTitle, runCommand, runSequence, onPinConfirm, onPinCancel, unlockVerifying } = useControl()

const route = useRoute()
const router = useRouter()
const status = computed(() => vehicle.status)
const pageRef = ref<HTMLElement | null>(null)
/** 从消息中心「去关闭 / 去上锁」跳转时的目标锚点 */
const focusKey = computed(() => (typeof route.query.focus === 'string' ? route.query.focus : ''))
const focusHighlight = ref('')
let focusTimer: number | undefined

/** 滚动到对应控制项并短暂高亮提示 */
async function applyFocusHighlight() {
  const key = focusKey.value
  if (!key || !status.value) return
  await nextTick()
  const el = pageRef.value?.querySelector<HTMLElement>(`[data-focus="${key}"]`)
  if (!el) return
  el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  focusHighlight.value = key
  if (focusTimer !== undefined) window.clearTimeout(focusTimer)
  focusTimer = window.setTimeout(() => {
    if (focusHighlight.value === key) focusHighlight.value = ''
    focusTimer = undefined
    if (route.query.focus) void router.replace({ path: route.path })
  }, 2400)
}

watch(
  [focusKey, () => status.value],
  () => {
    void applyFocusHighlight()
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  if (focusTimer !== undefined) window.clearTimeout(focusTimer)
})

const currentVehicle = computed(() => session.currentVehicle)
const online = computed(() => status.value?.online ?? false)

const LEVELS = [0, 1, 2, 3] as const
const WINDOW_OPTIONS: Array<{ value: 'closed' | 'vent' | 'open'; label: string }> = [
  { value: 'closed', label: '全部关闭' },
  { value: 'vent', label: '通风半开' },
  { value: 'open', label: '全部打开' },
]
const SUNROOF_OPTIONS: Array<{ value: SunroofPos; label: string }> = [
  { value: 'closed', label: '关闭' },
  { value: 'tilt', label: '翘起通风' },
  { value: 'open', label: '滑动打开' },
]

function isBusy(...actions: string[]) {
  return vehicle.busyAction !== null && actions.includes(vehicle.busyAction)
}

onMounted(() => {
  void applyFocusHighlight()
  if (!vehicle.status && !vehicle.loading) {
    vehicle.loadCurrent().catch(() => undefined)
  }
})

async function manualRefresh() {
  await vehicle.refresh()
  if (!vehicle.error) showToast('车辆状态已更新')
}

/* ---------------- 空调 ---------------- */
const sliderValue = ref(24)

/** 空调当前状态的色调：制冷保持主题蓝、制热暖橙、智能模式绿色 */
const climateTone = computed<'off' | 'cool' | 'heat' | 'auto'>(() => {
  const c = status.value?.climate
  if (!c || !c.on) return 'off'
  if (c.mode === 'heat') return 'heat'
  if (c.mode === 'auto') return 'auto'
  return 'cool'
})

watch(
  () => status.value?.climate.targetTempC,
  (t) => {
    if (typeof t === 'number') sliderValue.value = t
  },
  { immediate: true },
)

let tempTimer: number | undefined

function onSliderInput(value: number | number[]) {
  sliderValue.value = Array.isArray(value) ? value[0] : value
}

function onSliderChange(value: number | number[]) {
  const v = Array.isArray(value) ? value[0] : value
  sliderValue.value = v
  scheduleTemp(v)
}

function adjustTemp(delta: number) {
  const next = clamp(Math.round((sliderValue.value + delta) * 2) / 2, 15.5, 30.5)
  if (next === sliderValue.value) return
  sliderValue.value = next
  scheduleTemp(next)
}

function scheduleTemp(temp: number) {
  if (tempTimer) clearTimeout(tempTimer)
  tempTimer = window.setTimeout(() => {
    runCommand({ action: 'setClimateTemp', temperature: temp }, { title: '设置空调温度' })
  }, 650)
}

function toggleClimate(value: boolean) {
  runCommand(
    { action: value ? 'climateOn' : 'climateOff' },
    { title: value ? '开启空调' : '关闭空调' },
  )
}

function toggleQuick(kind: 'cool' | 'heat') {
  if (kind === 'cool') {
    const active = status.value?.climate.on && status.value?.climate.mode === 'cool'
    runCommand({ action: active ? 'quickCoolOff' : 'quickCoolOn' }, { title: active ? '关闭快速降温' : '快速降温' })
  } else {
    const active = status.value?.climate.on && status.value?.climate.mode === 'heat'
    runCommand({ action: active ? 'quickHeatOff' : 'quickHeatOn' }, { title: active ? '关闭快速升温' : '快速升温' })
  }
}

function toggleDefrost(position: 'front' | 'rear') {
  const s = status.value
  if (!s) return
  if (position === 'front') {
    runCommand(
      { action: s.defrostFront ? 'defrostFrontOff' : 'defrostFrontOn' },
      { title: s.defrostFront ? '关闭前挡除霜' : '开启前挡除霜' },
    )
  } else {
    runCommand(
      { action: s.defrostRear ? 'defrostRearOff' : 'defrostRearOn' },
      { title: s.defrostRear ? '关闭后挡除霜' : '开启后挡除霜' },
    )
  }
}

function toggleAirPurifier() {
  const next = !status.value?.airPurifier
  runCommand(
    { action: next ? 'airPurifyOn' : 'airPurifyOff' },
    { title: next ? '开启空气净化' : '关闭空气净化' },
  )
}

/* ---------------- 座椅 ---------------- */
const seats = computed(() => {
  const s = status.value
  return [
    {
      key: 'driver' as const,
      label: '主驾',
      heat: s?.seatHeat.driver ?? 0,
      vent: s?.seatVent.driver ?? 0,
    },
    {
      key: 'passenger' as const,
      label: '副驾',
      heat: s?.seatHeat.passenger ?? 0,
      vent: s?.seatVent.passenger ?? 0,
    },
  ]
})

const seatBusy = () => isBusy('seatHeat', 'seatVent')

/** 座椅加热与通风互斥：开启一项前先关闭另一项 */
function setSeatHeat(seat: 'driver' | 'passenger', level: number) {
  const s = status.value
  if (!s) return
  const current = seat === 'driver' ? s.seatHeat.driver : s.seatHeat.passenger
  if (current === level) return
  const label = `${seat === 'driver' ? '主驾' : '副驾'}座椅加热`
  const ventLevel = seat === 'driver' ? s.seatVent.driver : s.seatVent.passenger
  if (level > 0 && ventLevel > 0) {
    void runSequence(
      [
        { action: 'seatVent', seat, level: 0 },
        { action: 'seatHeat', seat, level },
      ],
      { title: label },
    )
    return
  }
  runCommand({ action: 'seatHeat', seat, level }, { title: label })
}

function setSeatVent(seat: 'driver' | 'passenger', level: number) {
  const s = status.value
  if (!s) return
  const current = seat === 'driver' ? s.seatVent.driver : s.seatVent.passenger
  if (current === level) return
  const label = `${seat === 'driver' ? '主驾' : '副驾'}座椅通风`
  const heatLevel = seat === 'driver' ? s.seatHeat.driver : s.seatHeat.passenger
  if (level > 0 && heatLevel > 0) {
    void runSequence(
      [
        { action: 'seatHeat', seat, level: 0 },
        { action: 'seatVent', seat, level },
      ],
      { title: label },
    )
    return
  }
  runCommand({ action: 'seatVent', seat, level }, { title: label })
}

function toggleSteeringHeat(value: boolean) {
  runCommand(
    { action: value ? 'steeringHeatOn' : 'steeringHeatOff' },
    { title: value ? '开启方向盘加热' : '关闭方向盘加热' },
  )
}

/* ---------------- 车窗 / 天窗 ---------------- */
const windowMode = computed<'closed' | 'vent' | 'open' | 'mixed'>(() => {
  const w = status.value?.windows
  if (!w) return 'closed'
  const values = Object.values(w) as WindowPos[]
  if (values.every((v) => v === 'closed')) return 'closed'
  if (values.every((v) => v === 'vent')) return 'vent'
  if (values.every((v) => v === 'open')) return 'open'
  return 'mixed'
})

const windowStateText = computed(() => {
  switch (windowMode.value) {
    case 'closed':
      return '全部关闭'
    case 'vent':
      return '通风模式'
    case 'open':
      return '全部打开'
    default:
      return '状态不一致'
  }
})

const sunroofText = computed(() => {
  switch (status.value?.sunroof) {
    case 'open':
      return '滑动打开'
    case 'tilt':
      return '翘起通风'
    default:
      return '已关闭'
  }
})

function setWindows(mode: 'closed' | 'vent' | 'open') {
  if (windowMode.value === mode) return
  const action = mode === 'closed' ? 'windowsClose' : mode === 'vent' ? 'windowsVent' : 'windowsOpen'
  const title = mode === 'closed' ? '关闭全部车窗' : mode === 'vent' ? '车窗通风' : '打开全部车窗'
  runCommand({ action }, { title })
}

/* 开窗散热：夏季一键开窗 + 空调吹冷风 */
const ventCooling = ref(false)
const VENT_COOL_TEMP = 20
const ventCoolActive = computed(() => {
  const s = status.value
  return Boolean(
    s && s.climate.on && s.climate.mode === 'cool' && windowMode.value === 'open',
  )
})

function triggerVentCool() {
  const s = status.value
  if (!s || ventCooling.value) return
  const commands: ControlCommand[] = []
  if (ventCoolActive.value) {
    if (windowMode.value !== 'closed') commands.push({ action: 'windowsClose' })
    commands.push({ action: 'climateOff' })
  } else {
    if (windowMode.value !== 'open') commands.push({ action: 'windowsOpen' })
    // 用「开启空调并设定低温」代替一键降温：NTSP / DTSP 都支持，确保真的吹冷风
    const coolingReady =
      s.climate.on &&
      s.climate.mode === 'cool' &&
      (s.climate.targetTempC ?? 99) <= VENT_COOL_TEMP + 2
    if (!coolingReady) {
      commands.push({ action: 'setClimateTemp', temperature: VENT_COOL_TEMP })
    }
  }
  if (commands.length === 0) {
    showToast('车窗已打开，空调制冷已开启')
    return
  }
  void runVentCool(commands, ventCoolActive.value ? '关闭开窗散热' : '开窗散热')
}

async function runVentCool(commands: ControlCommand[], title: string) {
  ventCooling.value = true
  try {
    await runSequence(commands, { title })
  } finally {
    ventCooling.value = false
  }
}

function setSunroof(mode: SunroofPos) {
  if (status.value?.sunroof === mode) return
  const action = mode === 'closed' ? 'sunroofClose' : mode === 'tilt' ? 'sunroofTilt' : 'sunroofOpen'
  const title = mode === 'closed' ? '关闭天窗' : mode === 'tilt' ? '天窗翘起' : '打开天窗'
  runCommand({ action }, { title })
}

/* ---------------- 哨兵模式（国内直连验证阶段提示） ---------------- */
async function runSentinel(action: 'sentinelOn' | 'sentinelOff') {
  const isOn = action === 'sentinelOn'
  if (isOn && settings.dataSource === 'chery-cn') {
    try {
      await showConfirmDialog({
        title: '哨兵模式验证提示',
        message:
          '该功能目前处于验证阶段，指令协议基于实测推导，尚未经完整实车验证，可能出现指令无效、请求超时或车辆唤醒失败等情况。\n确定要继续开启哨兵模式吗？',
        confirmButtonText: '继续开启',
        cancelButtonText: '取消',
      })
    } catch {
      return
    }
  }
  void runCommand({ action }, { title: isOn ? '开启哨兵模式' : '关闭哨兵模式' })
}

/* ---------------- 预约充电（本机计划 + NTSP 实验性指令） ---------------- */
const SCHEDULE_STORAGE_PREFIX = 'chery:chargeSchedule:v1:'

interface SavedChargeSchedule {
  enabled: boolean
  plan: ChargeScheduleInput | null
  updatedAt: number
}

const scheduleDialogVisible = ref(false)
const schedulePlan = ref<ChargeScheduleInput | null>(null)
const scheduleEnabled = ref(false)
const scheduleLoadedFor = ref('')

watch(
  () => currentVehicle.value?.id ?? '',
  (id) => {
    schedulePlan.value = null
    scheduleEnabled.value = false
    scheduleLoadedFor.value = ''
    if (id) loadSchedule(id)
  },
  { immediate: true },
)

async function loadSchedule(vehicleId: string) {
  scheduleLoadedFor.value = vehicleId
  const saved = await storage.get<SavedChargeSchedule | null>(
    `${SCHEDULE_STORAGE_PREFIX}${vehicleId}`,
    null,
  )
  if (scheduleLoadedFor.value !== vehicleId) return
  schedulePlan.value = saved?.plan ?? null
  scheduleEnabled.value = Boolean(saved?.enabled)
}

async function persistSchedule(enabled: boolean, plan: ChargeScheduleInput | null) {
  const vehicleId = currentVehicle.value?.id
  if (!vehicleId) return
  scheduleEnabled.value = enabled
  if (plan) schedulePlan.value = plan
  await storage.set<SavedChargeSchedule>(`${SCHEDULE_STORAGE_PREFIX}${vehicleId}`, {
    enabled,
    plan: schedulePlan.value,
    updatedAt: Date.now(),
  })
}

function openScheduleDialog() {
  scheduleDialogVisible.value = true
}

function onScheduleConfirm(plan: ChargeScheduleInput) {
  runCommand(
    { action: 'chargeScheduleOn', chargeSchedule: plan },
    {
      title: '设置预约充电',
      onSuccess: () => {
        void persistSchedule(true, plan)
      },
    },
  )
}

function disableSchedule() {
  const plan = schedulePlan.value
  runCommand(
    { action: 'chargeScheduleOff', chargeSchedule: plan ?? undefined },
    {
      title: '关闭预约充电',
      onSuccess: () => {
        void persistSchedule(false, plan)
      },
    },
  )
}

/* ---------------- 车辆控制（按功能分组 + 当前状态） ---------------- */
type ControlTone = 'default' | 'accent' | 'green' | 'amber' | 'red'

interface ControlAction {
  key: string
  label: string
  active: boolean
  busy: boolean
  /** true：点击即触发（打开设置弹窗），不走长按确认 */
  tap?: boolean
  run: () => void
}

interface ControlGroup {
  key: string
  icon: string
  title: string
  tone: ControlTone
  statusText: string
  /** square 方块卡片（双状态按钮并排）/ bar 横条卡片（单动作，整行铺开） */
  layout?: 'square' | 'bar'
  actions: ControlAction[]
}

const controlGroups = computed<ControlGroup[]>(() => {
  const s = status.value
  if (!s) return []

  const groups: ControlGroup[] = [
    {
      key: 'lock',
      icon: s.locked ? 'lock' : 'unlock',
      title: '门锁',
      tone: s.locked ? 'green' : 'amber',
      statusText: s.locked ? '已上锁' : '已解锁',
      actions: [
        {
          key: 'lock',
          label: '上锁',
          active: s.locked,
          busy: isBusy('lock'),
          run: () => runCommand({ action: 'lock' }, { title: '上锁车辆' }),
        },
        {
          key: 'unlock',
          label: '解锁',
          active: !s.locked,
          busy: isBusy('unlock') || unlockVerifying.value,
          run: () => runCommand({ action: 'unlock' }, { title: '解锁车辆' }),
        },
      ],
    },
    {
      key: 'trunk',
      icon: 'trunk',
      title: '后备箱',
      tone: s.trunkOpen ? 'amber' : 'green',
      statusText: s.trunkOpen ? '已打开' : '已关闭',
      actions: [
        {
          key: 'trunkOpen',
          label: '打开',
          active: s.trunkOpen,
          busy: isBusy('trunkOpen'),
          run: () => runCommand({ action: 'trunkOpen' }, { title: '打开后备箱' }),
        },
        {
          key: 'trunkClose',
          label: '关闭',
          active: !s.trunkOpen,
          busy: isBusy('trunkClose'),
          run: () => runCommand({ action: 'trunkClose' }, { title: '关闭后备箱' }),
        },
      ],
    },
  ]

  if (vehicle.capabilities.engine) {
    groups.push({
      key: 'engine',
      icon: 'power',
      title: '远程启动',
      tone: s.engineOn ? 'amber' : 'default',
      statusText: s.engineOn ? '运行中' : '已熄火',
      actions: [
        {
          key: 'engineOn',
          label: '启动',
          active: s.engineOn,
          busy: isBusy('engineOn'),
          run: () => runCommand({ action: 'engineOn' }, { title: '启动发动机' }),
        },
        {
          key: 'engineOff',
          label: '熄火',
          active: !s.engineOn,
          busy: isBusy('engineOff'),
          run: () => runCommand({ action: 'engineOff' }, { title: '远程熄火' }),
        },
      ],
    })
  }

  if (vehicle.capabilities.charging) {
    groups.push({
      key: 'charging',
      icon: 'bolt',
      title: '充电',
      tone: s.charging.active ? 'green' : s.charging.complete ? 'accent' : 'default',
      statusText: s.charging.active ? '充电中' : s.charging.complete ? '已充满' : '未充电',
      actions: [
        {
          key: 'chargeStart',
          label: s.charging.complete ? '重新开始' : '开始充电',
          active: s.charging.active,
          busy: isBusy('chargeStart'),
          run: () => runCommand({ action: 'chargeStart' }, { title: '开始充电' }),
        },
        {
          key: 'chargeStop',
          label: '停止充电',
          active: !s.charging.active,
          busy: isBusy('chargeStop'),
          run: () => runCommand({ action: 'chargeStop' }, { title: '停止充电' }),
        },
      ],
    })
  }

  if (vehicle.capabilities.chargeSchedule) {
    const plan = schedulePlan.value
    const scheduled = scheduleEnabled.value && plan !== null
    groups.push({
      key: 'chargeSchedule',
      icon: 'calendar',
      title: '预约充电',
      tone: scheduled ? 'accent' : 'default',
      statusText: scheduled && plan ? plan.startTime : plan ? '已关闭' : '未设置',
      actions: [
        {
          key: 'chargeScheduleSet',
          label: plan ? '修改预约' : '设置预约',
          active: false,
          busy: isBusy('chargeScheduleOn'),
          tap: true,
          run: () => openScheduleDialog(),
        },
        {
          key: 'chargeScheduleOff',
          label: '关闭预约',
          active: !scheduled,
          busy: isBusy('chargeScheduleOff'),
          run: () => disableSchedule(),
        },
      ],
    })
  }

  if (vehicle.capabilities.sentinel) {
    const sentinelOn = s.sentinelOn ?? null
    groups.push({
      key: 'sentinel',
      icon: 'shield',
      title: '哨兵模式',
      tone: sentinelOn === true ? 'green' : 'default',
      statusText:
        sentinelOn === true ? '已开启' : sentinelOn === false ? '未开启' : '未知',
      actions: [
        {
          key: 'sentinelOn',
          label: '开启',
          active: sentinelOn === true,
          busy: isBusy('sentinelOn'),
          run: () => void runSentinel('sentinelOn'),
        },
        {
          key: 'sentinelOff',
          label: '关闭',
          active: sentinelOn === false,
          busy: isBusy('sentinelOff'),
          run: () => void runSentinel('sentinelOff'),
        },
      ],
    })
  }

  // 寻车只有一个动作，放在最后单独一条横条
  groups.push({
    key: 'find',
    icon: 'radar',
    title: '寻车',
    tone: 'accent',
    statusText: '',
    layout: 'bar',
    actions: [
      {
        key: 'findCar',
        label: '寻车',
        active: false,
        busy: isBusy('findCar'),
        run: () => runCommand({ action: 'findCar' }, { title: '寻车' }),
      },
    ],
  })

  return groups
})
</script>

<style scoped>
.icon-btn.spinning .app-icon {
  animation: spin 0.9s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.empty-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 34px 16px;
  text-align: center;
  color: var(--text-2);
  font-size: 13px;
}
.empty-card p {
  margin: 0;
}

.card-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: 13px;
  background: rgba(var(--tint-rgb), 0.12);
  color: var(--text-2);
  transition: all 0.2s ease;
}
.card-icon.on {
  background: var(--accent-soft);
  color: var(--accent);
  box-shadow: 0 0 18px rgba(var(--accent-rgb), 0.2);
}
.card-title {
  font-size: 15px;
  font-weight: 700;
}
.card-sub {
  margin-top: 1px;
  font-size: 12px;
  color: var(--text-3);
}

/* ---- 空调 ---- */
.climate-card {
  padding: 16px;
  background:
    radial-gradient(300px 160px at 100% 0%, rgba(var(--accent-rgb), 0.1), transparent 70%),
    var(--bg-card);
}
.climate-card.heat {
  background:
    radial-gradient(300px 160px at 100% 0%, rgba(var(--amber-rgb), 0.12), transparent 70%),
    var(--bg-card);
}
.climate-card.auto {
  background:
    radial-gradient(300px 160px at 100% 0%, rgba(var(--green-rgb), 0.1), transparent 70%),
    var(--bg-card);
}
.climate-card.heat .card-icon.on {
  background: var(--amber-soft);
  color: var(--amber);
  box-shadow: 0 0 18px rgba(var(--amber-rgb), 0.22);
}
.climate-card.auto .card-icon.on {
  background: var(--green-soft);
  color: var(--green);
  box-shadow: 0 0 18px rgba(var(--green-rgb), 0.2);
}
.climate-card.heat .card-sub {
  color: var(--amber);
}
.climate-card.auto .card-sub {
  color: var(--green);
}
.climate-card.cool .card-sub {
  color: var(--accent);
}
.climate-card.heat .temp-value {
  background: linear-gradient(140deg, var(--amber), var(--orange));
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
.climate-card.auto .temp-value {
  background: linear-gradient(140deg, var(--green), var(--accent));
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}

.temp-panel {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  margin-top: 18px;
  transition: opacity 0.2s ease;
}
.temp-panel.off {
  opacity: 0.6;
}

.temp-btn {
  width: 48px;
  height: 48px;
  border-radius: 50%;
  border: 1px solid var(--line-strong);
  background: var(--icon-btn-bg);
  box-shadow: var(--neu-shadow-sm);
  color: var(--text);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
}
.temp-btn:disabled {
  opacity: 0.4;
}

.temp-display {
  text-align: center;
  flex: 1;
}

.temp-value {
  font-size: 46px;
  font-weight: 800;
  line-height: 1;
  letter-spacing: -1px;
  font-variant-numeric: tabular-nums;
  background: var(--accent-text-grad);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}

.temp-unit {
  font-size: 18px;
  font-weight: 700;
  margin-left: 2px;
}

.temp-label {
  margin-top: 6px;
  font-size: 11px;
  color: var(--text-3);
}

.temp-slider {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 18px;
  padding: 0 2px;
}

.temp-slider :deep(.van-slider) {
  flex: 1;
}

.temp-bound {
  font-size: 11px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}

.chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px solid var(--line);
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 7px 12px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: rgba(var(--tint-rgb), 0.06);
  box-shadow: var(--neu-shadow-sm);
  color: var(--text-2);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.18s ease;
}
.chip:active {
  transform: scale(0.95);
}
.chip.active {
  border-color: rgba(var(--accent-rgb), 0.55);
  background: var(--accent-soft);
  box-shadow: var(--neu-inset);
  color: var(--accent);
}
.chip.tone-warm.active {
  border-color: rgba(var(--amber-rgb), 0.55);
  background: var(--amber-soft);
  color: var(--amber);
}
.chip:disabled {
  opacity: 0.45;
}

/* ---- 座椅 ---- */
.seat-card {
  padding: 14px;
}

.seat-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.seat-col {
  padding: 10px 9px 11px;
  border-radius: 15px;
  background: rgba(var(--tint-rgb), 0.05);
  box-shadow: var(--neu-inset);
  border: 1px solid var(--line);
}
.seat-col.driver {
  background: linear-gradient(180deg, rgba(var(--accent-rgb), 0.07), rgba(var(--tint-rgb), 0.05));
  border-color: rgba(var(--accent-rgb), 0.2);
}
.seat-col.passenger {
  background: linear-gradient(180deg, rgba(var(--green-rgb), 0.07), rgba(var(--tint-rgb), 0.05));
  border-color: rgba(var(--green-rgb), 0.2);
}

.seat-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  margin-bottom: 8px;
}

.seat-name {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  font-size: 13.5px;
  font-weight: 800;
  color: var(--text);
  white-space: nowrap;
}

.seat-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 8px;
  flex-shrink: 0;
}
.seat-col.driver .seat-icon {
  background: var(--accent-soft);
  color: var(--accent);
}
.seat-col.passenger .seat-icon {
  background: var(--green-soft);
  color: var(--green);
}

.seat-state {
  font-size: 9.5px;
  font-weight: 600;
  line-height: 1.4;
  padding: 2px 5px;
  border-radius: 999px;
  white-space: nowrap;
}
.seat-state.warm {
  background: var(--amber-soft);
  color: var(--amber);
}
.seat-state.cool {
  background: var(--accent-soft);
  color: var(--accent);
}
.seat-state.idle {
  padding: 0;
  color: var(--text-3);
  font-weight: 500;
}

.seat-row {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 5px;
  padding: 4px 0;
}
.seat-row + .seat-row {
  margin-top: 4px;
  padding-top: 8px;
  border-top: 1px dashed var(--line);
}

.seat-row-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-2);
}

.level-group {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px;
}

.level-btn {
  min-width: 0;
  width: 100%;
  height: 30px;
  padding: 0 2px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: rgba(var(--tint-rgb), 0.07);
  box-shadow: var(--neu-shadow-sm);
  color: var(--text-2);
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.16s ease;
}
.level-btn:active {
  transform: scale(0.94);
}
.level-btn.active {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
}
.level-btn.active.on {
  box-shadow: 0 0 14px rgba(var(--accent-rgb), 0.2);
}
/* 座椅加热：暖色；座椅通风：冷色，与图标保持一致 */
.seat-row.heat .level-btn.active {
  border-color: rgba(var(--amber-rgb), 0.65);
  background: var(--amber-soft);
  color: var(--amber);
}
.seat-row.heat .level-btn.active.on {
  box-shadow: 0 0 14px rgba(var(--amber-rgb), 0.24);
}
.seat-row.vent .level-btn.active {
  border-color: rgba(var(--accent-rgb), 0.55);
  background: var(--accent-soft);
  color: var(--accent);
}
.seat-row.vent .level-btn.active.on {
  box-shadow: 0 0 14px rgba(var(--accent-rgb), 0.22);
}
.level-btn:disabled {
  opacity: 0.5;
}

.steering-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 12px;
  padding: 12px 12px 4px;
  border-top: 1px solid var(--line);
}

.steering-label {
  font-size: 13px;
  font-weight: 600;
}

/* 从消息中心跳转定位时的短暂高亮 */
.focus-flash {
  outline: 2px solid rgba(var(--amber-rgb), 0.85);
  outline-offset: 2px;
  border-radius: 12px;
  animation: focusPulse 2.2s ease;
}
@keyframes focusPulse {
  0% {
    outline-color: rgba(var(--amber-rgb), 0);
  }
  15%,
  62% {
    outline-color: rgba(var(--amber-rgb), 0.85);
  }
  100% {
    outline-color: rgba(var(--amber-rgb), 0);
  }
}

/* ---- 车窗 / 天窗 ---- */
.window-card {
  padding: 6px 14px 14px;
}

.window-block {
  padding-top: 12px;
}
.window-block + .window-block {
  border-top: 1px solid var(--line);
  margin-top: 12px;
}

.window-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13.5px;
  font-weight: 600;
  margin-bottom: 10px;
}

.window-state {
  font-size: 11.5px;
  font-weight: 400;
}

.segmented {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  padding: 4px;
  border-radius: 14px;
  background: var(--seg-track-bg);
  box-shadow: var(--seg-track-shadow);
  border: 1px solid var(--line);
}

.seg-btn {
  height: 36px;
  border: none;
  border-radius: 10px;
  background: transparent;
  color: var(--text-2);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.18s ease;
}
.seg-btn.active {
  background: var(--seg-active-bg);
  color: var(--seg-active-text);
  box-shadow: var(--seg-active-shadow);
}
.seg-btn:disabled {
  opacity: 0.5;
}

/* ---- 车辆控制（按功能分组的方块卡片） ---- */
.control-groups {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.control-group {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 12px;
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: rgba(var(--tint-rgb), 0.06);
  box-shadow: var(--neu-shadow-sm);
}

.group-head {
  display: flex;
  align-items: center;
  gap: 5px;
}

.group-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 8px;
  background: linear-gradient(160deg, rgba(var(--tint-rgb), 0.16), rgba(var(--tint-rgb), 0.06));
  color: var(--text);
  flex-shrink: 0;
  transition: all 0.18s ease;
}

.group-title {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.3;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.group-state {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 5px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: rgba(var(--tint-rgb), 0.07);
  color: var(--text-2);
  font-size: 10px;
  font-weight: 600;
  white-space: nowrap;
}

.group-state-dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: currentColor;
  flex-shrink: 0;
}

.control-group.tone-green .group-state {
  border-color: rgba(var(--green-rgb), 0.45);
  background: rgba(var(--green-rgb), 0.14);
  color: var(--green);
}
.control-group.tone-amber .group-state {
  border-color: rgba(var(--amber-rgb), 0.45);
  background: rgba(var(--amber-rgb), 0.14);
  color: var(--amber);
}
.control-group.tone-accent .group-state {
  border-color: rgba(var(--accent-rgb), 0.45);
  background: rgba(var(--accent-rgb), 0.14);
  color: var(--accent);
}
.control-group.tone-red .group-state {
  border-color: rgba(var(--red-rgb), 0.45);
  background: rgba(var(--red-rgb), 0.14);
  color: var(--red);
}

.control-group.tone-green .group-icon {
  color: var(--green);
  background: rgba(var(--green-rgb), 0.16);
}
.control-group.tone-amber .group-icon {
  color: var(--amber);
  background: rgba(var(--amber-rgb), 0.16);
}
.control-group.tone-accent .group-icon {
  color: var(--accent);
  background: rgba(var(--accent-rgb), 0.16);
}
.control-group.tone-red .group-icon {
  color: var(--red);
  background: rgba(var(--red-rgb), 0.16);
}

.group-actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

/* 横条卡片（单动作寻车）：整行铺开，按钮靠右 */
.control-group.is-bar {
  grid-column: 1 / -1;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 0;
  padding: 12px 14px;
}

.control-group.is-bar .group-head {
  flex: 1;
  min-width: 0;
}

.control-group.is-bar .group-actions {
  flex: 0 0 auto;
  display: block;
  margin-top: 0;
}

/* ---- 操作记录 ---- */
.log-card {
  padding: 6px 14px;
}

.log-item {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 9px 0;
  font-size: 12.5px;
}
.log-item + .log-item {
  border-top: 1px solid var(--line);
}

.log-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--green);
  flex-shrink: 0;
}
.log-dot.fail {
  background: var(--red);
}

.log-text {
  flex: 1;
  color: var(--text-2);
}

.log-time {
  font-size: 11px;
  color: var(--text-3);
  flex-shrink: 0;
}
</style>
