<template>
  <van-popup
    :show="show"
    position="bottom"
    round
    teleport="body"
    :style="{ background: 'var(--bg-popup)' }"
    @update:show="(v: boolean) => $emit('update:show', v)"
  >
    <div class="pin-dialog">
      <div class="pin-head">
        <div class="pin-title">{{ title }}</div>
        <div class="pin-sub">{{ subtitle || '请输入 4 位车辆远程控制 PIN 码' }}</div>
      </div>

      <van-password-input
        :value="pin"
        :length="length"
        :mask="true"
        :gutter="10"
        :focused="show"
        @focus="keyboardShow = true"
      />

      <div class="pin-actions">
        <van-button block round plain type="default" @click="close">取消</van-button>
        <van-button block round type="primary" :disabled="pin.length < length" @click="confirm">
          确认
        </van-button>
      </div>
    </div>

    <van-number-keyboard
      :show="keyboardShow"
      :model-value="pin"
      theme="custom"
      close-button-text="完成"
      :maxlength="length"
      @input="onKeyInput"
      @delete="onDelete"
      @close="keyboardShow = false"
    />
  </van-popup>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'

const props = withDefaults(
  defineProps<{
    show: boolean
    title?: string
    subtitle?: string
    length?: number
  }>(),
  { title: '验证操作', length: 4 },
)

const emit = defineEmits<{
  'update:show': [value: boolean]
  confirm: [pin: string]
  cancel: []
}>()

const pin = ref('')
const keyboardShow = ref(false)

watch(
  () => props.show,
  (v) => {
    if (v) {
      pin.value = ''
      keyboardShow.value = true
    } else {
      keyboardShow.value = false
    }
  },
)

function onKeyInput(key: string) {
  if (pin.value.length < props.length) {
    pin.value += key
  }
  if (pin.value.length >= props.length) {
    keyboardShow.value = false
    setTimeout(() => {
      if (props.show) confirm()
    }, 180)
  }
}

function onDelete() {
  pin.value = pin.value.slice(0, -1)
}

function close() {
  keyboardShow.value = false
  emit('cancel')
  emit('update:show', false)
}

function confirm() {
  if (pin.value.length < props.length) return
  const value = pin.value
  keyboardShow.value = false
  emit('confirm', value)
  emit('update:show', false)
}
</script>

<style scoped>
.pin-dialog {
  padding: 22px 20px 14px;
}

.pin-head {
  text-align: center;
  margin-bottom: 18px;
}

.pin-title {
  font-size: 17px;
  font-weight: 700;
}

.pin-sub {
  margin-top: 5px;
  font-size: 12px;
  color: var(--text-3);
}

.pin-actions {
  display: flex;
  gap: 12px;
  margin-top: 22px;
  padding-bottom: 6px;
}
</style>
