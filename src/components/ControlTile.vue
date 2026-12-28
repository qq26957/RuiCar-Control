<template>
  <button
    type="button"
    class="control-tile pressable"
    :class="[tone, { active, busy, disabled, 'long-press': longPress, holding }]"
    :style="holdStyle"
    :disabled="disabled || busy"
    :aria-label="ariaLabel"
    @click="onClick"
    v-on="longPress ? holdHandlers : {}"
  >
    <span class="tile-icon">
      <AppIcon v-if="!busy" :name="icon" :size="23" />
      <span v-else class="tile-spinner" />
    </span>
    <span class="tile-title">{{ title }}</span>
    <span v-if="subtitle" class="tile-sub ellipsis">{{ subtitle }}</span>
    <template v-if="longPress">
      <span class="tile-hold-track" aria-hidden="true">
        <span class="tile-hold-fill" />
      </span>
    </template>
  </button>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from './AppIcon.vue'
import { LONG_PRESS_MS, useLongPress } from '@/composables/useLongPress'

const props = withDefaults(
  defineProps<{
    icon: string
    title: string
    subtitle?: string
    active?: boolean
    busy?: boolean
    disabled?: boolean
    tone?: 'default' | 'accent' | 'green' | 'amber' | 'red'
    /** 长按模式：按住约 650ms 才执行，普通点击被忽略（防误触） */
    longPress?: boolean
  }>(),
  { tone: 'default', active: false, busy: false, disabled: false, longPress: false },
)

const emit = defineEmits<{ click: [] }>()

// ── 长按交互 ──
const { holding, handlers: holdHandlers } = useLongPress({
  duration: LONG_PRESS_MS,
  disabled: () => props.disabled || props.busy,
  onTrigger: () => emit('click'),
})

const holdStyle = computed<Record<string, string>>(() => ({
  '--hold-ms': `${LONG_PRESS_MS}ms`,
}))

const ariaLabel = computed(() =>
  props.longPress ? `${props.title}（长按执行）` : props.title,
)

function onClick(event: MouseEvent) {
  // 长按模式下普通点击一律忽略，只有长按达成后才触发 click
  if (props.longPress) {
    event.preventDefault()
    event.stopPropagation()
    return
  }
  emit('click')
}
</script>

<style scoped>
.control-tile {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 13px 5px 12px;
  min-height: 94px;
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: rgba(var(--tint-rgb), 0.06);
  box-shadow: var(--neu-shadow-sm);
  color: var(--text);
  text-align: center;
  overflow: hidden;
  transition: all 0.18s ease;
}

.control-tile::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: radial-gradient(120px 60px at 50% 0%, rgba(255, 255, 255, 0.08), transparent 70%);
  pointer-events: none;
}

.control-tile:active {
  transform: scale(0.96);
}

.control-tile:disabled {
  opacity: 0.55;
  transform: none;
}

/* 长按模式：按压时底部显示进度条 */
.control-tile.long-press {
  touch-action: pan-y;
  -webkit-touch-callout: none;
  -webkit-user-select: none;
  user-select: none;
}

.control-tile.long-press.holding {
  border-color: rgba(var(--accent-rgb), 0.5);
}

.tile-hold-track {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 2;
  height: 3px;
  background: rgba(var(--accent-rgb), 0.12);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.12s ease;
}

.control-tile.holding .tile-hold-track {
  opacity: 1;
}

.tile-hold-fill {
  display: block;
  width: 0;
  height: 100%;
  border-radius: 0 2px 2px 0;
  background: linear-gradient(90deg, var(--accent), var(--green));
}

.control-tile.holding .tile-hold-fill {
  animation: tile-hold-fill var(--hold-ms, 650ms) linear forwards;
}

@keyframes tile-hold-fill {
  from {
    width: 0;
  }
  to {
    width: 100%;
  }
}

.tile-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: 13px;
  background: linear-gradient(160deg, rgba(var(--tint-rgb), 0.16), rgba(var(--tint-rgb), 0.06));
  color: var(--text);
  margin-bottom: 6px;
  transition: all 0.18s ease;
}

.tile-title {
  width: 100%;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.35;
  text-align: center;
}

.tile-sub {
  width: 100%;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 10.5px;
  line-height: 1.4;
  color: var(--text-3);
  text-align: center;
}

/* 激活态：高亮主题色 */
.control-tile.active {
  border-color: rgba(var(--accent-rgb), 0.45);
  background: linear-gradient(160deg, rgba(var(--accent-rgb), 0.18), rgba(var(--accent-rgb), 0.05));
  box-shadow: 0 8px 22px rgba(var(--accent-rgb), 0.14);
}

.control-tile.active .tile-icon {
  background: rgba(var(--accent-rgb), 0.22);
  color: var(--accent);
}

.control-tile.active .tile-sub {
  color: var(--accent);
  opacity: 0.8;
}

.control-tile.tone-accent.active {
  border-color: rgba(var(--accent-rgb), 0.5);
}

.control-tile.tone-green.active {
  border-color: rgba(var(--green-rgb), 0.5);
  background: linear-gradient(160deg, rgba(var(--green-rgb), 0.18), rgba(var(--green-rgb), 0.04));
  box-shadow: 0 8px 22px rgba(var(--green-rgb), 0.14);
}
.control-tile.tone-green.active .tile-icon {
  background: rgba(var(--green-rgb), 0.22);
  color: var(--green);
}

.control-tile.tone-amber.active {
  border-color: rgba(var(--amber-rgb), 0.5);
  background: linear-gradient(160deg, rgba(var(--amber-rgb), 0.18), rgba(var(--amber-rgb), 0.04));
  box-shadow: 0 8px 22px rgba(var(--amber-rgb), 0.12);
}
.control-tile.tone-amber.active .tile-icon {
  background: rgba(var(--amber-rgb), 0.22);
  color: var(--amber);
}

.control-tile.tone-red.active {
  border-color: rgba(var(--red-rgb), 0.5);
  background: linear-gradient(160deg, rgba(var(--red-rgb), 0.18), rgba(var(--red-rgb), 0.04));
}
.control-tile.tone-red.active .tile-icon {
  background: rgba(var(--red-rgb), 0.22);
  color: var(--red);
}

.tile-spinner {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 2px solid rgba(var(--accent-rgb), 0.25);
  border-top-color: var(--accent);
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
