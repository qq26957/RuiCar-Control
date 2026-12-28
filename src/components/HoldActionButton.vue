<template>
  <button
    type="button"
    class="hold-action pressable"
    :class="[`tone-${tone}`, `shape-${shape}`, { active, busy, holding }]"
    :style="holdStyle"
    :disabled="disabled || busy || active"
    :aria-label="ariaLabel"
    @click="onClick"
    v-on="active || tap ? {} : holdHandlers"
  >
    <span v-if="busy" class="hold-spinner" />
    <template v-else>
      <span class="hold-main">
        <AppIcon v-if="active" name="check" :size="shape === 'bar' ? 14 : 13" />
        <span class="hold-label">{{ displayText }}</span>
      </span>
      <span v-if="shape === 'square'" class="hold-hint">{{ hintText }}</span>
    </template>
    <span v-if="!active && !busy" class="hold-track" aria-hidden="true">
      <span class="hold-fill" />
    </span>
  </button>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from './AppIcon.vue'
import { LONG_PRESS_MS, useLongPress } from '@/composables/useLongPress'

const props = withDefaults(
  defineProps<{
    /** 动作名（如「上锁」「打开」） */
    label: string
    /** 对应当前状态：高亮展示 + 不可再触发 */
    active?: boolean
    busy?: boolean
    disabled?: boolean
    tone?: 'default' | 'accent' | 'green' | 'amber' | 'red'
    /** 按钮形态：square 方块（功能卡片内）/ bar 横条（单动作） */
    shape?: 'square' | 'bar'
    /** 点击即触发（如打开设置弹窗），不走长按确认 */
    tap?: boolean
  }>(),
  { active: false, busy: false, disabled: false, tone: 'default', shape: 'square', tap: false },
)

const emit = defineEmits<{ trigger: [] }>()

// ── 文案展示 ──
const displayText = computed(() => {
  // 横条按钮没有副提示，直接把「长按/点击」写进主文案
  if (props.shape === 'bar') {
    if (props.active) return props.label
    return `${props.tap ? '点击' : '长按'}${props.label}`
  }
  return props.label
})

const hintText = computed(() =>
  props.active ? '当前状态' : props.tap ? '点击打开' : '长按执行',
)

const ariaLabel = computed(() =>
  props.active
    ? `${props.label}（当前状态）`
    : `${props.tap ? '点击' : '长按'}${props.label}执行`,
)

// ── 长按交互：按住约 650ms 才触发，防止误触 ──
const { holding, handlers: holdHandlers } = useLongPress({
  duration: LONG_PRESS_MS,
  disabled: () => props.disabled || props.busy || props.active,
  onTrigger: () => emit('trigger'),
})

const holdStyle = computed<Record<string, string>>(() => ({
  '--hold-ms': `${LONG_PRESS_MS}ms`,
}))

function onClick(event: MouseEvent) {
  event.preventDefault()
  event.stopPropagation()
  // 点击模式（tap）：普通点击即触发；长按模式仅长按达成才发指令，普通点击一律忽略
  if (props.tap && !props.disabled && !props.busy && !props.active) {
    emit('trigger')
  }
}
</script>

<style scoped>
.hold-action {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  border: 1px solid var(--line);
  background: rgba(var(--tint-rgb), 0.08);
  box-shadow: var(--neu-shadow-sm);
  color: var(--text);
  font-weight: 600;
  touch-action: pan-y;
  -webkit-touch-callout: none;
  -webkit-user-select: none;
  user-select: none;
  transition: all 0.16s ease;
}

/* 方块形态：功能卡片内的状态按钮 */
.hold-action.shape-square {
  flex-direction: column;
  gap: 3px;
  width: 100%;
  aspect-ratio: 1 / 1;
  padding: 4px 2px;
  border-radius: 12px;
}

/* 横条形态：单动作按钮（寻车） */
.hold-action.shape-bar {
  flex-direction: row;
  gap: 4px;
  height: 40px;
  padding: 0 14px;
  border-radius: 12px;
  font-size: 13px;
  white-space: nowrap;
}

.hold-main {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  max-width: 100%;
}

.hold-label {
  line-height: 1.25;
  text-align: center;
}
.shape-square .hold-label {
  font-size: 12px;
}

.hold-hint {
  font-size: 10px;
  font-weight: 500;
  line-height: 1;
  color: var(--text-3);
}
.hold-action.active .hold-hint {
  color: currentColor;
  opacity: 0.85;
}

.hold-action:disabled {
  opacity: 0.55;
  cursor: default;
  transform: none;
}

.hold-action.holding {
  border-color: rgba(var(--accent-rgb), 0.55);
  opacity: 1;
}

/* 当前状态：高亮展示，不可再触发 */
.hold-action.active {
  opacity: 1;
  cursor: default;
}
.hold-action.active.tone-accent {
  border-color: rgba(var(--accent-rgb), 0.55);
  background: linear-gradient(160deg, rgba(var(--accent-rgb), 0.2), rgba(var(--accent-rgb), 0.06));
  color: var(--accent);
  box-shadow: 0 8px 20px rgba(var(--accent-rgb), 0.14);
}
.hold-action.active.tone-green {
  border-color: rgba(var(--green-rgb), 0.5);
  background: linear-gradient(160deg, rgba(var(--green-rgb), 0.2), rgba(var(--green-rgb), 0.05));
  color: var(--green);
  box-shadow: 0 8px 20px rgba(var(--green-rgb), 0.14);
}
.hold-action.active.tone-amber {
  border-color: rgba(var(--amber-rgb), 0.5);
  background: linear-gradient(160deg, rgba(var(--amber-rgb), 0.2), rgba(var(--amber-rgb), 0.05));
  color: var(--amber);
  box-shadow: 0 8px 20px rgba(var(--amber-rgb), 0.12);
}
.hold-action.active.tone-red {
  border-color: rgba(var(--red-rgb), 0.5);
  background: linear-gradient(160deg, rgba(var(--red-rgb), 0.2), rgba(var(--red-rgb), 0.05));
  color: var(--red);
}
.hold-action.active.tone-default {
  border-color: rgba(var(--tint-rgb), 0.4);
  background: linear-gradient(160deg, rgba(var(--tint-rgb), 0.18), rgba(var(--tint-rgb), 0.08));
  color: var(--text);
}

/* 长按进度条 */
.hold-track {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 3px;
  background: rgba(var(--accent-rgb), 0.12);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.12s ease;
}
.hold-action.holding .hold-track {
  opacity: 1;
}

.hold-fill {
  display: block;
  width: 0;
  height: 100%;
  border-radius: 0 2px 2px 0;
  background: linear-gradient(90deg, var(--accent), var(--green));
}
.hold-action.holding .hold-fill {
  animation: hold-fill var(--hold-ms, 650ms) linear forwards;
}

@keyframes hold-fill {
  from {
    width: 0;
  }
  to {
    width: 100%;
  }
}

.hold-spinner {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 2px solid rgba(var(--accent-rgb), 0.25);
  border-top-color: var(--accent);
  animation: hold-spin 0.8s linear infinite;
}

@keyframes hold-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
