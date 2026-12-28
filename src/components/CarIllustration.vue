<template>
  <div class="car-illustration" :class="[type, { charging, blink }]">
    <span class="car-glow" aria-hidden="true" />
    <span class="car-ground" aria-hidden="true" />
    <img class="car-model" :src="carSrc" :alt="ariaLabel" draggable="false" />
    <span v-if="charging" class="charge-badge" aria-hidden="true">
      <svg viewBox="0 0 40 40">
        <circle class="charge-ripple ripple-1" cx="20" cy="20" r="13" />
        <circle class="charge-ripple ripple-2" cx="20" cy="20" r="13" />
        <circle class="charge-core" cx="20" cy="20" r="13" />
        <path class="charge-bolt" d="M22.2 11.6 L13.8 22.2 H19 L18.5 28.4 L26.6 18.2 H21.4 Z" />
      </svg>
    </span>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import carSedan from '@/assets/cars/car-sedan.webp'
import carSuv from '@/assets/cars/car-suv.webp'
import type { VehicleBodyType } from '@/utils/vehicleBody'

const props = withDefaults(
  defineProps<{
    /** 是否展示充电徽章 */
    charging?: boolean
    /** 寻车 / 指令闪烁效果 */
    blink?: boolean
    /** 车身形态：SUV / 轿车 */
    type?: VehicleBodyType
  }>(),
  { charging: false, blink: false, type: 'sedan' },
)

const isSuv = computed(() => props.type === 'suv')
const carSrc = computed(() => (isSuv.value ? carSuv : carSedan))
const ariaLabel = computed(() => (isSuv.value ? 'SUV 车辆模型' : '轿车车辆模型'))
</script>

<style scoped>
.car-illustration {
  position: relative;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  width: 100%;
  max-width: 380px;
  margin: 0 auto;
  user-select: none;
}

/* 车底柔和接地光斑，避免透明车图悬空 */
.car-ground {
  position: absolute;
  left: 50%;
  bottom: -2px;
  width: 78%;
  height: 20px;
  transform: translateX(-50%);
  border-radius: 50%;
  background: radial-gradient(closest-side, var(--car-ground-shadow) 0%, transparent 72%);
  filter: blur(2px);
}

/* 充电中车身后方的呼吸光晕 */
.car-glow {
  position: absolute;
  left: 50%;
  bottom: 6%;
  width: 86%;
  height: 46%;
  transform: translateX(-50%);
  opacity: 0;
  background: radial-gradient(
    closest-side,
    rgba(var(--accent-rgb, 34, 211, 238), 0.34) 0%,
    rgba(var(--accent-rgb, 34, 211, 238), 0.1) 45%,
    transparent 78%
  );
  pointer-events: none;
}

.car-model {
  position: relative;
  z-index: 1;
  display: block;
  width: auto;
  max-width: 100%;
  max-height: 172px;
  filter: drop-shadow(var(--car-shadow, 0 14px 26px rgba(0, 0, 0, 0.4)));
}

.charging .car-glow {
  opacity: 0.8;
  animation: glow-breathe 2.8s ease-in-out infinite;
}

.blink .car-model {
  animation: car-blink 0.55s steps(2, start) infinite;
}

.charge-badge {
  position: absolute;
  right: 2px;
  top: 2px;
  z-index: 2;
  width: 34px;
  height: 34px;
  animation: badge-pulse 1.8s ease-in-out infinite;
}

.charge-badge svg {
  width: 100%;
  height: 100%;
  overflow: visible;
}

.charge-ripple {
  fill: none;
  stroke: rgba(var(--accent-rgb, 34, 211, 238), 0.5);
  stroke-width: 1.4;
  transform-box: fill-box;
  transform-origin: center;
  animation: charge-ripple 2.4s ease-out infinite;
}

.charge-ripple.ripple-2 {
  animation-delay: 1.2s;
}

.charge-core {
  fill: rgba(var(--accent-rgb, 34, 211, 238), 0.16);
  stroke: rgba(var(--accent-rgb, 34, 211, 238), 0.72);
  stroke-width: 1.5;
}

.charge-bolt {
  fill: var(--accent, #22d3ee);
}

@keyframes charge-ripple {
  0% {
    transform: scale(1);
    opacity: 0.75;
  }
  100% {
    transform: scale(2.05);
    opacity: 0;
  }
}

@keyframes glow-breathe {
  0%,
  100% {
    opacity: 0.45;
  }
  50% {
    opacity: 0.9;
  }
}

@keyframes badge-pulse {
  0%,
  100% {
    opacity: 0.65;
  }
  50% {
    opacity: 1;
  }
}

@keyframes car-blink {
  0%,
  100% {
    filter: drop-shadow(0 0 12px rgba(255, 209, 102, 0.85));
  }
  50% {
    filter: drop-shadow(var(--car-shadow, 0 14px 26px rgba(0, 0, 0, 0.4)));
  }
}

@media (prefers-reduced-motion: reduce) {
  .charging .car-glow,
  .charge-ripple,
  .charge-badge,
  .blink .car-model {
    animation: none;
  }
}
</style>
