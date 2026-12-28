<template>
  <van-popup
    :show="show"
    position="bottom"
    round
    teleport="body"
    :style="{ background: 'var(--bg-popup)' }"
    @update:show="(v: boolean) => $emit('update:show', v)"
  >
    <div class="schedule-dialog">
      <div class="sd-head">
        <div class="sd-title">预约充电</div>
        <div class="sd-sub">设置开始充电时间与重复周期（需车辆支持预约充电）</div>
      </div>

      <div class="sd-body">
        <!-- 开始时间 -->
        <div class="sd-row">
          <span class="sd-label">开始时间</span>
          <input
            class="sd-time"
            type="time"
            :value="startTime"
            step="300"
            aria-label="开始充电时间"
            @input="onTimeInput"
          />
        </div>

        <!-- 充电时长 -->
        <div class="sd-row">
          <span class="sd-label">充电时长</span>
          <div class="sd-stepper">
            <button
              type="button"
              class="sd-step-btn pressable"
              :disabled="durationMin <= MIN_DURATION"
              aria-label="减少时长"
              @click="stepDuration(-STEP_DURATION)"
            >
              <AppIcon name="minus" :size="16" />
            </button>
            <span class="sd-step-value">{{ durationText }}</span>
            <button
              type="button"
              class="sd-step-btn pressable"
              :disabled="durationMin >= MAX_DURATION"
              aria-label="增加时长"
              @click="stepDuration(STEP_DURATION)"
            >
              <AppIcon name="plus" :size="16" />
            </button>
          </div>
        </div>

        <!-- 重复星期 -->
        <div class="sd-row sd-row-col">
          <span class="sd-label">重复</span>
          <div class="sd-week">
            <button
              v-for="day in WEEKDAYS"
              :key="day.value"
              type="button"
              class="sd-week-btn pressable"
              :class="{ active: weekdays.includes(day.value) }"
              @click="toggleWeekday(day.value)"
            >
              {{ day.label }}
            </button>
          </div>
        </div>

        <!-- 目标电量 -->
        <div class="sd-row sd-row-col">
          <div class="sd-target-head">
            <span class="sd-label">目标电量</span>
            <span class="sd-target-value">{{ targetSoc }}%</span>
          </div>
          <div class="sd-slider">
            <van-slider
              :model-value="targetSoc"
              :min="50"
              :max="100"
              :step="5"
              bar-height="8px"
              button-size="22px"
              @update:model-value="onSocInput"
            />
          </div>
        </div>
      </div>

      <div class="sd-actions">
        <van-button block round plain type="default" @click="close">取消</van-button>
        <van-button block round type="primary" @click="confirm">确认预约</van-button>
      </div>
    </div>
  </van-popup>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { showToast } from 'vant'
import AppIcon from '@/components/AppIcon.vue'
import type { ChargeScheduleInput } from '@/types/adapter'

const props = withDefaults(
  defineProps<{
    show: boolean
    initial?: ChargeScheduleInput | null
  }>(),
  { initial: null },
)

const emit = defineEmits<{
  'update:show': [value: boolean]
  confirm: [plan: ChargeScheduleInput]
}>()

const WEEKDAYS = [
  { value: 1, label: '一' },
  { value: 2, label: '二' },
  { value: 3, label: '三' },
  { value: 4, label: '四' },
  { value: 5, label: '五' },
  { value: 6, label: '六' },
  { value: 7, label: '日' },
] as const

const MIN_DURATION = 30
const MAX_DURATION = 720
const STEP_DURATION = 30
const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7]

const startTime = ref('22:00')
const durationMin = ref(360)
const weekdays = ref<number[]>([...ALL_DAYS])
const targetSoc = ref(90)

function clampDuration(value: number): number {
  const n = Math.round(value / STEP_DURATION) * STEP_DURATION
  return Math.min(MAX_DURATION, Math.max(MIN_DURATION, n))
}

function clampSoc(value: number): number {
  return Math.min(100, Math.max(50, Math.round(value / 5) * 5))
}

function normalizeTime(value: string | undefined): string {
  if (typeof value === 'string' && /^\d{2}:\d{2}$/.test(value)) return value
  return '22:00'
}

watch(
  () => props.show,
  (visible) => {
    if (!visible) return
    const init = props.initial
    startTime.value = normalizeTime(init?.startTime)
    durationMin.value = clampDuration(init?.durationMin ?? 360)
    weekdays.value =
      init?.weekdays?.length ?
        [...init.weekdays].filter((d) => d >= 1 && d <= 7).sort((a, b) => a - b)
      : [...ALL_DAYS]
    if (!weekdays.value.length) weekdays.value = [...ALL_DAYS]
    targetSoc.value = clampSoc(init?.targetSoc ?? 90)
  },
  { immediate: true },
)

const durationText = computed(() => {
  const hours = Math.floor(durationMin.value / 60)
  const minutes = durationMin.value % 60
  if (hours && minutes) return `${hours} 小时 ${minutes} 分`
  if (hours) return `${hours} 小时`
  return `${minutes} 分钟`
})

function stepDuration(delta: number) {
  durationMin.value = clampDuration(durationMin.value + delta)
}

function onTimeInput(event: Event) {
  const raw = (event.target as HTMLInputElement | null)?.value ?? ''
  const match = /^(\d{2}):(\d{2})/.exec(raw)
  if (match) startTime.value = `${match[1]}:${match[2]}`
}

function toggleWeekday(day: number) {
  if (weekdays.value.includes(day)) {
    weekdays.value = weekdays.value.filter((d) => d !== day)
  } else {
    weekdays.value = [...weekdays.value, day].sort((a, b) => a - b)
  }
}

function onSocInput(value: number | number[]) {
  targetSoc.value = clampSoc(Array.isArray(value) ? value[0] : value)
}

function close() {
  emit('update:show', false)
}

function confirm() {
  if (!/^\d{2}:\d{2}$/.test(startTime.value)) {
    showToast({ message: '请选择开始时间', icon: 'warning' })
    return
  }
  if (!weekdays.value.length) {
    showToast({ message: '请至少选择一天', icon: 'warning' })
    return
  }
  emit('confirm', {
    startTime: startTime.value,
    durationMin: durationMin.value,
    weekdays: [...weekdays.value].sort((a, b) => a - b),
    targetSoc: targetSoc.value,
  })
  emit('update:show', false)
}
</script>

<style scoped>
.schedule-dialog {
  padding: 22px 20px calc(14px + var(--safe-bottom));
}

.sd-head {
  text-align: center;
  margin-bottom: 16px;
}

.sd-title {
  font-size: 17px;
  font-weight: 700;
}

.sd-sub {
  margin-top: 5px;
  font-size: 12px;
  color: var(--text-3);
}

.sd-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.sd-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: rgba(var(--tint-rgb), 0.06);
}

.sd-row-col {
  flex-direction: column;
  align-items: stretch;
  gap: 10px;
}

.sd-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-2);
}

.sd-time {
  padding: 6px 12px;
  border-radius: 10px;
  border: 1px solid var(--line-strong);
  background: var(--bg-input);
  color: var(--text);
  font-size: 18px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  outline: none;
  color-scheme: inherit;
}

.sd-stepper {
  display: flex;
  align-items: center;
  gap: 10px;
}

.sd-step-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 10px;
  border: 1px solid var(--line-strong);
  background: var(--icon-btn-bg);
  color: var(--text);
  cursor: pointer;
}

.sd-step-btn:disabled {
  opacity: 0.4;
}

.sd-step-value {
  min-width: 96px;
  text-align: center;
  font-size: 14px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.sd-week {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 6px;
}

.sd-week-btn {
  height: 34px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: rgba(var(--tint-rgb), 0.07);
  color: var(--text-2);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.16s ease;
}

.sd-week-btn.active {
  border-color: rgba(var(--accent-rgb), 0.55);
  background: var(--accent-soft);
  color: var(--accent);
}

.sd-target-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.sd-target-value {
  font-size: 15px;
  font-weight: 700;
  color: var(--accent);
  font-variant-numeric: tabular-nums;
}

.sd-slider {
  padding: 4px 2px 2px;
}

.sd-actions {
  display: flex;
  gap: 12px;
  margin-top: 18px;
  padding-bottom: 6px;
}
</style>
