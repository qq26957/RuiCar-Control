import { onBeforeUnmount, ref } from "vue";

/** 长按触发默认时长（毫秒） */
export const LONG_PRESS_MS = 650;

/** 按住后位移超过该像素视为滚动 / 拖动，取消长按 */
const MOVE_TOLERANCE_PX = 12;

export interface LongPressOptions {
  /** 触发时长（毫秒） */
  duration?: number;
  /** 返回 true 时忽略本次按压（如按钮 busy / disabled） */
  disabled?: () => boolean;
  /** 长按达成后的回调 */
  onTrigger: () => void;
}

/**
 * 长按交互：按住达到 duration 才触发 onTrigger，中途松开、移出或滑动取消。
 * 返回的 handlers 直接用于 v-on 绑定；blockClick 用于吞掉按钮原生 click（防误触）。
 */
export function useLongPress(options: LongPressOptions) {
  const duration = options.duration ?? LONG_PRESS_MS;
  const holding = ref(false);

  let timer: number | null = null;
  let origin = { x: 0, y: 0 };
  let activePointer: number | null = null;

  function clear() {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
    holding.value = false;
    activePointer = null;
  }

  function start() {
    if (holding.value || options.disabled?.()) return;
    clear();
    holding.value = true;
    timer = window.setTimeout(() => {
      timer = null;
      holding.value = false;
      activePointer = null;
      options.onTrigger();
    }, duration);
  }

  function onPointerDown(event: PointerEvent) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (!event.isPrimary) return;
    origin = { x: event.clientX, y: event.clientY };
    activePointer = event.pointerId;
    start();
  }

  function onPointerMove(event: PointerEvent) {
    if (!holding.value || event.pointerId !== activePointer) return;
    const dx = event.clientX - origin.x;
    const dy = event.clientY - origin.y;
    if (dx * dx + dy * dy > MOVE_TOLERANCE_PX * MOVE_TOLERANCE_PX) clear();
  }

  function onPointerEnd(event: PointerEvent) {
    if (activePointer !== null && event.pointerId !== activePointer) return;
    clear();
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== "Enter" && event.key !== " ") return;
    if (event.repeat) return;
    event.preventDefault();
    start();
  }

  function onKeyUp(event: KeyboardEvent) {
    if (event.key !== "Enter" && event.key !== " ") return;
    clear();
  }

  function onContextMenu(event: Event) {
    event.preventDefault();
  }

  /** 长按按钮上用于拦截原生 click（只在长按达成时触发动作） */
  function blockClick(event?: Event) {
    event?.preventDefault();
    event?.stopPropagation();
  }

  onBeforeUnmount(clear);

  return {
    holding,
    duration,
    handlers: {
      pointerdown: onPointerDown,
      pointermove: onPointerMove,
      pointerup: onPointerEnd,
      pointercancel: onPointerEnd,
      pointerleave: onPointerEnd,
      keydown: onKeyDown,
      keyup: onKeyUp,
      blur: () => clear(),
      contextmenu: onContextMenu,
    },
    blockClick,
  };
}
