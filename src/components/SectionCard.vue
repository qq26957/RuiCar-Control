<template>
  <section class="section">
    <div class="section-title">
      <span>{{ title }}</span>
      <button v-if="actionText" type="button" class="action" @click="$emit('action')">
        {{ actionText }}
        <AppIcon name="chevronRight" :size="13" />
      </button>
    </div>
    <slot />
  </section>
</template>

<script setup lang="ts">
import AppIcon from './AppIcon.vue'

defineProps<{
  title: string
  actionText?: string
}>()

defineEmits<{ action: [] }>()
</script>

<style scoped>
.section-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 20px 2px 10px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-2);
  letter-spacing: 0.4px;
}

.action {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  background: none;
  border: none;
  padding: 0;
  font-size: 12px;
  font-weight: 500;
  color: var(--accent);
  cursor: pointer;
}
</style>
