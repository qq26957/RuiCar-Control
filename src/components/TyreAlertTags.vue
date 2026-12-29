<template>
  <span class="tyre-alert-tags" :class="{ lg: size === 'lg' }">
    <span v-for="item in items" :key="item.label" class="tyre-alert-tag">
      <span class="tag-pos">{{ item.label }}</span>
      <span v-if="item.pressureKpa !== null" class="tag-value">
        {{ (item.pressureKpa / 100).toFixed(2) }}<i>bar</i>
      </span>
      <span v-else class="tag-value text">
        {{ item.status === 'incompatible' ? '监测异常' : '胎压偏低' }}
      </span>
    </span>
  </span>
</template>

<script setup lang="ts">
import type { TyreAlertInfo } from '@/stores/notices'

withDefaults(defineProps<{ items: TyreAlertInfo[]; size?: 'sm' | 'lg' }>(), {
  size: 'sm',
})
</script>

<style scoped>
.tyre-alert-tags {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 6px;
}

.tyre-alert-tag {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  padding: 3px 9px;
  border-radius: 999px;
  border: 1px solid rgba(var(--red-rgb), 0.4);
  background: rgba(var(--red-rgb), 0.13);
  color: var(--red);
  font-weight: 800;
  font-variant-numeric: tabular-nums;
}

.tag-pos {
  font-size: 11.5px;
  font-weight: 700;
}

.tag-value {
  font-size: 13px;
}

.tag-value i {
  margin-left: 2px;
  font-size: 9.5px;
  font-style: normal;
  font-weight: 700;
  opacity: 0.8;
}

.tag-value.text {
  font-size: 11.5px;
}

.tyre-alert-tags.lg .tyre-alert-tag {
  padding: 7px 13px;
  gap: 6px;
  border-radius: 12px;
}

.lg .tag-pos {
  font-size: 13px;
}

.lg .tag-value {
  font-size: 18px;
}

.lg .tag-value i {
  font-size: 11px;
}
</style>
