<template>
  <van-popup
    :show="show"
    position="bottom"
    round
    teleport="body"
    :style="{ background: 'var(--bg-popup)' }"
    @update:show="(v: boolean) => $emit('update:show', v)"
  >
    <div class="rename-dialog">
      <div class="rename-head">
        <div class="rename-title">自定义车辆名称</div>
        <div class="rename-sub">用于首页与桌面小组件展示，留空则恢复车辆原始名称</div>
      </div>

      <input
        ref="inputRef"
        v-model="draft"
        class="rename-input"
        type="text"
        maxlength="16"
        :placeholder="originalName ? `例如：${originalName}` : '例如：我的瑞虎 8'"
        autocomplete="off"
        enterkeyhint="done"
        @keyup.enter="save"
      />

      <div class="rename-meta">
        <span class="ellipsis">原始名称：{{ originalName || '--' }}</span>
        <span class="rename-count">{{ draft.trim().length }}/16</span>
      </div>

      <button
        v-if="draft.trim()"
        type="button"
        class="rename-reset"
        @click="resetToOriginal"
      >
        恢复原始名称
      </button>

      <div class="rename-actions">
        <van-button block round plain @click="close">取消</van-button>
        <van-button block round type="primary" @click="save">保存</van-button>
      </div>
    </div>
  </van-popup>
</template>

<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'

const props = withDefaults(
  defineProps<{
    show: boolean
    /** 当前自定义名称（未自定义时为空串） */
    name?: string
    /** 车辆原始名称 */
    originalName?: string
  }>(),
  { name: '', originalName: '' },
)

const emit = defineEmits<{
  'update:show': [value: boolean]
  save: [name: string]
}>()

const draft = ref('')
const inputRef = ref<HTMLInputElement | null>(null)

watch(
  () => props.show,
  (v) => {
    if (!v) return
    draft.value = props.name
    void nextTick(() => {
      const input = inputRef.value
      if (!input) return
      input.focus()
      input.setSelectionRange(input.value.length, input.value.length)
    })
  },
)

function close() {
  emit('update:show', false)
}

function save() {
  emit('save', draft.value.trim().slice(0, 16))
  close()
}

function resetToOriginal() {
  draft.value = ''
  emit('save', '')
  close()
}
</script>

<style scoped>
.rename-dialog {
  padding: 22px 20px 14px;
}

.rename-head {
  text-align: center;
  margin-bottom: 16px;
}

.rename-title {
  font-size: 17px;
  font-weight: 700;
}

.rename-sub {
  margin-top: 5px;
  font-size: 12px;
  color: var(--text-3);
}

.rename-input {
  width: 100%;
  height: 44px;
  padding: 0 14px;
  border-radius: 14px;
  border: 1px solid var(--line);
  background: var(--bg-input);
  box-shadow: var(--neu-inset);
  color: var(--text);
  font-size: 15px;
  font-family: inherit;
  outline: none;
}

.rename-input::placeholder {
  color: var(--placeholder);
}

.rename-input:focus {
  border-color: rgba(var(--accent-rgb), 0.5);
}

.rename-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 8px;
  padding: 0 2px;
  font-size: 11.5px;
  color: var(--text-3);
}

.rename-count {
  flex-shrink: 0;
}

.rename-reset {
  display: inline-flex;
  align-items: center;
  margin-top: 10px;
  padding: 0;
  border: none;
  background: none;
  color: var(--accent);
  font-size: 12.5px;
  font-family: inherit;
  cursor: pointer;
}

.rename-actions {
  display: flex;
  gap: 12px;
  margin-top: 20px;
  padding-bottom: 6px;
}
</style>
