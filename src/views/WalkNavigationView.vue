<template>
  <div class="walk-nav-page">
    <!-- 全屏地图 -->
    <div ref="mapEl" class="walk-map" />

    <div v-if="!mapReady && !mapError" class="map-overlay">
      <span class="amap-spinner" />
      <span>正在加载高德地图…</span>
    </div>
    <div v-if="mapError" class="map-overlay error">
      <span>{{ mapError }}</span>
      <div class="overlay-actions">
        <van-button size="mini" round type="primary" @click="retryMap">重试</van-button>
        <van-button size="mini" round plain @click="router.replace({ path: '/settings', query: { section: 'amap' } })">
          检查 Key
        </van-button>
      </div>
    </div>

    <!-- 顶部栏 -->
    <header class="walk-topbar">
      <button type="button" class="top-btn pressable" aria-label="返回" @click="exitNavigation">
        <AppIcon name="chevronLeft" :size="20" />
      </button>
      <div class="top-title">
        <strong>步行导航</strong>
        <span>
          {{ currentVehicle?.name || '我的座驾' }}
          <template v-if="location?.address"> · {{ location.address }}</template>
        </span>
      </div>
      <button
        type="button"
        class="top-btn pressable"
        aria-label="重新定位"
        title="重新定位"
        :disabled="locating"
        @click="refreshPhonePosition({ focus: true })"
      >
        <span v-if="locating" class="amap-spinner sm" />
        <AppIcon v-else name="navigation" :size="18" />
      </button>
    </header>

    <!-- 底部区域：导航文字信息与结束栏融合为一个卡片 -->
    <div class="walk-bottom">
      <section class="guidance-card" :class="{ arrived: walkingArrived }">
        <!-- 第一排：导航信息在左，结束导航按钮在右 -->
        <div class="guidance-head">
          <div class="guidance-head-main">
            <template v-if="walkingPlanning">
              <div class="guidance-planning">
                <span class="amap-spinner sm" />
                正在规划步行路线…
              </div>
            </template>
            <template v-else-if="walkingError">
              <div class="guidance-error">
                <span>{{ walkingError }}</span>
                <button
                  type="button"
                  class="round-btn pressable"
                  :disabled="walkingPlanning"
                  @click="retryNavigation"
                >
                  重试
                </button>
              </div>
            </template>
            <template v-else>
              <div class="guidance-instruction">{{ walkInstruction }}</div>
            </template>
          </div>
          <button
            type="button"
            class="end-btn pressable"
            :class="{ arrived: walkingArrived }"
            @click="exitNavigation"
          >
            <AppIcon :name="walkingArrived ? 'check' : 'x'" :size="17" />
            <span>{{ walkingArrived ? '完成导航' : '结束导航' }}</span>
          </button>
        </div>

        <template v-if="!walkingPlanning && !walkingError">
          <div class="guidance-stats">
            <span>剩余 <strong>{{ formatRouteDistance(walkRemainingM) }}</strong></span>
            <span>约 <strong>{{ formatDuration(walkRemainingSec) }}</strong></span>
            <span v-if="walkingRerouting" class="rerouting">重新规划中…</span>
            <span v-else-if="walkingArrived" class="arrived-tag">已到达</span>
          </div>
          <div class="guidance-progress">
            <span :style="{ width: `${walkProgress}%` }" />
          </div>
        </template>

        <!-- 状态信息（卡片底部） -->
        <div class="guidance-footer">
          <div class="footer-meta">
            <span v-if="phonePos">定位精度 {{ accuracyText || '--' }}</span>
            <span v-else>正在获取手机定位…</span>
            <span v-if="phonePermission === 'coarse'" class="coarse">仅大致位置</span>
            <span>如果定位长时间未变动时，请使用「导航前往」</span>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { showToast } from 'vant'
import AppIcon from '@/components/AppIcon.vue'
import {
  loadAmap,
  normalizeAmapConfig,
  planWalkingRoute,
  type RoutePoint,
  type WalkingRoute,
  type WalkingStep,
} from '@/services/amap'
import {
  ensureLocationPermission,
  getPhonePosition,
  hapticSuccess,
  hapticTap,
  onAppStateChange,
  watchPhoneHeading,
  watchPhonePosition,
  type LocationPermissionLevel,
  type PhonePosition,
} from '@/services/native'
import { useSessionStore } from '@/stores/session'
import { useSettingsStore } from '@/stores/settings'
import { useVehicleStore } from '@/stores/vehicle'
import { clamp, distanceKm } from '@/utils/format'
import { wgs84ToGcj02 } from '@/utils/coord'

const router = useRouter()
const session = useSessionStore()
const settings = useSettingsStore()
const vehicle = useVehicleStore()

const currentVehicle = computed(() => session.currentVehicle)
const location = computed(() => vehicle.status?.location ?? null)
const amapConfig = computed(() =>
  normalizeAmapConfig(settings.amapKey, settings.amapSecurityCode),
)
const hasAmapKey = computed(() => Boolean(amapConfig.value.key))
const locationKey = computed(() =>
  location.value ? `${location.value.lat.toFixed(6)},${location.value.lng.toFixed(6)}` : '',
)

/* ------------------------------ 手机定位与朝向 ------------------------------ */

const phonePos = ref<PhonePosition | null>(null)
const phonePermission = ref<LocationPermissionLevel>('fine')
const locating = ref(false)
let lastPhoneUpdateAt = 0
let stopPhoneWatch: (() => void) | null = null
let phoneWatchToken = 0
let stopHeadingWatch: (() => void) | null = null

// 朝向（手机正前方与正北夹角，顺时针 0~360），用累积角度实现指针平滑旋转
let headingState: number | null = null
let pendingHeading: number | null = null
let headingFrame = 0

const accuracyText = computed(() => {
  const acc = phonePos.value?.accuracy
  if (acc == null || !Number.isFinite(acc) || acc <= 0) return ''
  if (acc >= 1000) return `约 ${(acc / 1000).toFixed(1)} km`
  return `约 ±${Math.round(acc)} m`
})

function applyPhonePosition(pos: PhonePosition) {
  lastPhoneUpdateAt = Date.now()
  // 手机 GNSS 为 WGS-84，高德底图为 GCJ-02；先转换坐标系再上图
  const gcj = wgs84ToGcj02(pos.lat, pos.lng)
  const next: PhonePosition = { lat: gcj.lat, lng: gcj.lng, accuracy: pos.accuracy }
  const prev = phonePos.value
  if (prev && Math.abs(prev.lat - next.lat) < 1e-7 && Math.abs(prev.lng - next.lng) < 1e-7) {
    if (next.accuracy != null && (prev.accuracy == null || next.accuracy < prev.accuracy)) {
      phonePos.value = { lat: prev.lat, lng: prev.lng, accuracy: next.accuracy }
    }
    return
  }
  phonePos.value = next
}

function stopPhonePositionWatch() {
  phoneWatchToken++
  stopPhoneWatch?.()
  stopPhoneWatch = null
}

async function startPhonePositionWatch() {
  // 先停旧监听再启新监听，避免原生端旧监听清理时误停新监听
  stopPhonePositionWatch()
  const token = ++phoneWatchToken
  const stop = await watchPhonePosition((pos) => {
    if (token !== phoneWatchToken) return
    applyPhonePosition(pos)
  })
  if (token !== phoneWatchToken) {
    stop()
    return
  }
  stopPhoneWatch = stop
}

async function refreshPhonePosition(opts: { silent?: boolean; focus?: boolean } = {}) {
  if (locating.value) return
  locating.value = true
  try {
    const level = await ensureLocationPermission()
    phonePermission.value = level
    if (level === 'denied') {
      stopPhonePositionWatch()
      if (!opts.silent) showToast('未授予定位权限，请在系统设置中开启「精确位置」')
      return
    }
    void startPhonePositionWatch()
    const pos = await getPhonePosition()
    if (pos) {
      applyPhonePosition(pos)
      if (opts.focus) focusPhoneOnMap()
      if (!opts.silent) {
        showToast(
          level === 'coarse'
            ? '已更新手机大致位置，请到系统设置开启「精确位置」'
            : '手机定位已更新',
        )
      }
    } else if (!opts.silent) {
      showToast('无法获取手机定位，请检查定位权限是否开启')
    }
  } finally {
    locating.value = false
  }
}

function applyHeading(deg: number) {
  if (!Number.isFinite(deg)) return
  const norm = ((deg % 360) + 360) % 360
  if (headingState === null) {
    headingState = norm
  } else {
    let diff = norm - ((headingState % 360) + 360) % 360
    if (diff > 180) diff -= 360
    if (diff < -180) diff += 360
    headingState += diff
  }
  pendingHeading = headingState
  if (headingFrame) return
  headingFrame = window.requestAnimationFrame(() => {
    headingFrame = 0
    if (pendingHeading === null || !phoneMarkerArrowEl) return
    phoneMarkerArrowEl.style.transform = `rotate(${pendingHeading}deg)`
    pendingHeading = null
  })
}

async function startHeadingWatch() {
  stopHeadingWatch?.()
  stopHeadingWatch = null
  const stop = await watchPhoneHeading(applyHeading)
  stopHeadingWatch = stop
}

/* ------------------------------ 高德地图 ------------------------------ */

const CAR_MARKER_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 16l1.4-5.2A2 2 0 0 1 8.3 9.4h7.4a2 2 0 0 1 1.9 1.4L19 16"/><path d="M4 16h16a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1h-1.5M3 20H4a1 1 0 0 1-1-1v-2a1 1 0 0 1 1-1"/><path d="M8 20h8"/><path d="M7 13h.01M17 13h.01"/></svg>`
const PHONE_ARROW_SVG = `<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><path d="M12 2.6l7.4 18.4-7.4-4.8-7.4 4.8L12 2.6z" fill="currentColor"/></svg>`

const mapEl = ref<HTMLDivElement | null>(null)
const mapLoading = ref(false)
const mapReady = ref(false)
const mapError = ref('')

let amapNs: any = null
let mapInstance: any = null
let vehicleMarker: any = null
let phoneMarker: any = null
let phoneMarkerArrowEl: HTMLElement | null = null
let walkPolyline: any = null
// 初始地 → 目的地的绿色虚线（与步行航线分开管理，重规划时不受影响）
let directPolyline: any = null
let walkStartPoint: RoutePoint | null = null
let mapToken = 0
// 地图初始化中的共享 Promise：重复调用 initMap 复用同一次加载，避免规划早于地图就绪
let mapInitPromise: Promise<void> | null = null

function buildVehicleMarkerEl(): HTMLElement {
  const el = document.createElement('div')
  el.className = 'car-marker'
  el.innerHTML = `<span class="car-marker-pulse"></span><span class="car-marker-body">${CAR_MARKER_SVG}</span>`
  return el
}

function buildPhoneMarkerEl(): HTMLElement {
  const el = document.createElement('div')
  if (!walkingActive.value) {
    el.className = 'phone-marker'
    el.innerHTML = `<span class="phone-marker-pulse"></span><span class="phone-marker-dot"></span>`
    phoneMarkerArrowEl = null
    return el
  }
  el.className = 'nav-phone-marker'
  el.innerHTML = `<span class="nav-phone-pulse"></span><span class="nav-phone-arrow">${PHONE_ARROW_SVG}</span>`
  const arrow = el.querySelector('.nav-phone-arrow') as HTMLElement | null
  phoneMarkerArrowEl = arrow
  if (arrow) {
    arrow.style.transform = `rotate(${headingState ?? 0}deg)`
  }
  return el
}

function syncPhoneMarker() {
  if (!mapInstance || !amapNs) return
  const pos = phonePos.value
  if (!pos) {
    if (phoneMarker) {
      try {
        mapInstance.remove(phoneMarker)
      } catch {
        /* ignore */
      }
      phoneMarker = null
      phoneMarkerArrowEl = null
    }
    return
  }
  if (phoneMarker) {
    try {
      phoneMarker.setPosition([pos.lng, pos.lat])
    } catch {
      /* ignore */
    }
    return
  }
  phoneMarker = new amapNs.Marker({
    position: [pos.lng, pos.lat],
    anchor: 'center',
    zIndex: 140,
    content: buildPhoneMarkerEl(),
  })
  mapInstance.add(phoneMarker)
}

function rebuildPhoneMarker() {
  if (!mapInstance) return
  if (phoneMarker) {
    try {
      mapInstance.remove(phoneMarker)
    } catch {
      /* ignore */
    }
    phoneMarker = null
    phoneMarkerArrowEl = null
  }
  syncPhoneMarker()
}

function syncVehicleMarker() {
  if (!mapInstance || !amapNs) return
  const loc = location.value
  if (!loc) {
    if (vehicleMarker) {
      try {
        mapInstance.remove(vehicleMarker)
      } catch {
        /* ignore */
      }
      vehicleMarker = null
    }
    return
  }
  if (vehicleMarker) {
    try {
      vehicleMarker.setPosition([loc.lng, loc.lat])
    } catch {
      /* ignore */
    }
    return
  }
  vehicleMarker = new amapNs.Marker({
    position: [loc.lng, loc.lat],
    anchor: 'center',
    zIndex: 120,
    content: buildVehicleMarkerEl(),
  })
  mapInstance.add(vehicleMarker)
}

function focusPhoneOnMap() {
  const pos = phonePos.value
  if (!pos || !mapInstance) return
  try {
    if (typeof mapInstance.setZoomAndCenter === 'function') {
      mapInstance.setZoomAndCenter(17, [pos.lng, pos.lat])
    } else {
      mapInstance.setCenter([pos.lng, pos.lat])
      mapInstance.setZoom(17)
    }
  } catch {
    /* ignore */
  }
}

function destroyMap() {
  mapToken++
  walkPolyline = null
  directPolyline = null
  vehicleMarker = null
  phoneMarker = null
  phoneMarkerArrowEl = null
  if (mapInstance) {
    try {
      mapInstance.destroy()
    } catch {
      /* ignore */
    }
  }
  mapInstance = null
  mapInitPromise = null
  mapReady.value = false
  mapLoading.value = false
}

function initMap(): Promise<void> {
  if (mapInitPromise) return mapInitPromise
  if (!hasAmapKey.value) {
    mapError.value = '尚未配置高德地图 Key，请先到设置中填写'
    return Promise.resolve()
  }
  const center = phonePos.value ?? location.value
  if (!center) {
    mapError.value = '暂无车辆位置，请返回定位页刷新'
    return Promise.resolve()
  }
  if (mapInstance) return Promise.resolve()

  const token = ++mapToken
  mapLoading.value = true
  mapError.value = ''
  const task = (async () => {
    try {
      const amap = await loadAmap(amapConfig.value)
      if (token !== mapToken) return
      amapNs = amap
      await nextTick()
      if (token !== mapToken || !mapEl.value) {
        if (token === mapToken) mapLoading.value = false
        return
      }
      const map = new amap.Map(mapEl.value, {
        zoom: 17,
        center: [center.lng, center.lat],
        viewMode: '2D',
        mapStyle:
          document.documentElement.dataset.theme === 'light'
            ? 'amap://styles/normal'
            : 'amap://styles/darkblue',
        resizeEnable: true,
      })
      mapInstance = map

      syncVehicleMarker()
      syncPhoneMarker()
      if (walkStartPoint) drawDirectLine()

      // 等地图图块加载完成（complete 事件）后再返回，保证后续路线规划不会早于地图就绪
      await new Promise<void>((resolve) => {
        let settled = false
        let timer = 0
        const settle = () => {
          if (settled) return
          settled = true
          window.clearTimeout(timer)
          resolve()
        }
        const finish = () => {
          if (token !== mapToken) {
            settle()
            return
          }
          mapReady.value = true
          mapLoading.value = false
          settle()
        }
        try {
          map.on('complete', () => {
            finish()
            if (token === mapToken && walkPolyline && !walkingArrived.value) {
              window.requestAnimationFrame(() => fitWalkingRoute())
            }
          })
        } catch {
          /* ignore */
        }
        // 兜底：高德未触发 complete 事件时也结束等待，避免一直卡在加载遮罩
        timer = window.setTimeout(finish, 4000)
      })
    } catch (err) {
      if (token !== mapToken) return
      mapLoading.value = false
      mapReady.value = false
      mapError.value = err instanceof Error ? err.message : '高德地图加载失败'
    }
  })()
  const tracked = task.finally(() => {
    if (mapInitPromise === tracked) mapInitPromise = null
  })
  mapInitPromise = tracked
  return tracked
}

function retryMap() {
  mapError.value = ''
  if (!phonePos.value) {
    void refreshPhonePosition({ silent: true })
  }
  void initMap().then(() => {
    // 地图重试成功后，若之前因地图未就绪导致导航中断则自动重新开始
    if (mapInstance && !walkingActive.value && !walkingPlanning.value && walkingError.value) {
      walkingError.value = ''
      void startWalkingNavigation()
    }
  })
}

/* ------------------------------ 步行实时导航 ------------------------------ */

const REPLAN_INTERVAL_MS = 60000
const DEVIATION_REROUTE_COOLDOWN_MS = 10000
const NO_PHONE_ERROR = '无法获取手机当前位置，请检查定位权限'

const walkingActive = ref(false)
const walkingPlanning = ref(false)
const walkingRerouting = ref(false)
const walkingArrived = ref(false)
const walkingError = ref('')
const walkInstruction = ref('')
const walkRemainingM = ref(0)
const walkRemainingSec = ref(0)
const walkProgress = ref(0)

let walkingSeq = 0
let walkRoutePoints: RoutePoint[] = []
let walkSteps: WalkingStep[] = []
let walkStepEnds: number[] = []
let walkCumDist: number[] = []
let walkGeomTotalM = 0
let walkTotalM = 0
let walkTotalSec = 0
let walkLastRerouteAt = 0
let replanTimer: number | null = null
let staleTimer: number | null = null

function formatRouteDistance(m: number): string {
  if (!Number.isFinite(m)) return '--'
  return m < 1000 ? `${Math.round(m)} 米` : `${(m / 1000).toFixed(1)} 公里`
}

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '--'
  const mins = Math.max(1, Math.round(sec / 60))
  if (mins < 60) return `${mins} 分钟`
  const hours = Math.floor(mins / 60)
  const rest = mins % 60
  return rest ? `${hours} 小时 ${rest} 分钟` : `${hours} 小时`
}

function metersBetween(a: RoutePoint, b: RoutePoint): number {
  return distanceKm(a, b) * 1000
}

function clearWalkPolyline() {
  if (walkPolyline && mapInstance) {
    try {
      mapInstance.remove(walkPolyline)
    } catch {
      /* ignore */
    }
  }
  walkPolyline = null
}

function clearDirectLine() {
  if (directPolyline && mapInstance) {
    try {
      mapInstance.remove(directPolyline)
    } catch {
      /* ignore */
    }
  }
  directPolyline = null
}

function drawDirectLine() {
  clearDirectLine()
  const dest = location.value
  const start = walkStartPoint
  if (!mapInstance || !amapNs || !start || !dest) return
  try {
    directPolyline = new amapNs.Polyline({
      path: [
        [start.lng, start.lat],
        [dest.lng, dest.lat],
      ],
      strokeColor: '#22c55e',
      strokeWeight: 2,
      strokeOpacity: 0.9,
      strokeStyle: 'dashed',
      strokeDasharray: [8, 8],
      zIndex: 80,
    })
    mapInstance.add(directPolyline)
  } catch {
    directPolyline = null
  }
}

function drawWalkPolyline() {
  // 新航线上图前先移除旧航线，避免地图上残留两条路线
  clearWalkPolyline()
  if (!mapInstance || !amapNs || walkRoutePoints.length < 2) return
  try {
    walkPolyline = new amapNs.Polyline({
      path: walkRoutePoints.map((p) => [p.lng, p.lat]),
      strokeColor: '#3b82f6',
      strokeWeight: 8,
      strokeOpacity: 0.92,
      isOutline: true,
      outlineColor: '#ffffff',
      borderWeight: 1.5,
      lineJoin: 'round',
      lineCap: 'round',
      showDir: true,
      zIndex: 90,
    })
    mapInstance.add(walkPolyline)
  } catch {
    walkPolyline = null
  }
}

function fitWalkingRoute() {
  if (!mapInstance || !walkPolyline) return
  try {
    if (typeof mapInstance.setFitView === 'function') {
      mapInstance.setFitView([walkPolyline], false, [64, 64, 120, 64])
    }
  } catch {
    /* ignore */
  }
}

function applyWalkingRoute(route: WalkingRoute, opts: { fit: boolean }) {
  walkRoutePoints = route.path
  walkSteps = route.steps
  walkTotalM = route.summary.distanceM
  walkTotalSec =
    route.summary.durationSec > 0
      ? route.summary.durationSec
      : Math.max(1, walkTotalM / 1.2)

  walkCumDist = [0]
  for (let i = 1; i < walkRoutePoints.length; i++) {
    walkCumDist.push(
      walkCumDist[i - 1] + metersBetween(walkRoutePoints[i - 1], walkRoutePoints[i]),
    )
  }
  walkGeomTotalM = walkCumDist[walkCumDist.length - 1] ?? 0

  walkStepEnds = []
  let stepAcc = 0
  for (const step of walkSteps) {
    stepAcc += step.distanceM
    walkStepEnds.push(stepAcc)
  }
  if (stepAcc > 0 && walkTotalM > 0) {
    const scale = walkTotalM / stepAcc
    walkStepEnds = walkStepEnds.map((v) => v * scale)
  }

  walkProgress.value = 0
  walkRemainingM.value = walkTotalM
  walkRemainingSec.value = walkTotalSec
  walkInstruction.value = walkSteps[0]?.instruction || '沿路线步行前往车辆'

  drawWalkPolyline()
  if (opts.fit) fitWalkingRoute()
}

function followPhoneOnWalk(pos: RoutePoint) {
  if (!mapInstance || walkingArrived.value) return
  try {
    if (typeof mapInstance.setZoomAndCenter === 'function') {
      mapInstance.setZoomAndCenter(17, [pos.lng, pos.lat])
    } else {
      mapInstance.setCenter([pos.lng, pos.lat])
      mapInstance.setZoom(17)
    }
  } catch {
    /* ignore */
  }
}

function locateOnWalkRoute(pos: RoutePoint): {
  offRouteM: number
  traveledM: number
} | null {
  if (walkRoutePoints.length < 2) return null
  const mPerLat = 110540
  const mPerLng = 111320 * Math.cos((pos.lat * Math.PI) / 180)
  let best: { offRouteM: number; traveledM: number } | null = null

  for (let i = 0; i < walkRoutePoints.length - 1; i++) {
    const a = walkRoutePoints[i]
    const b = walkRoutePoints[i + 1]
    const ax = (a.lng - pos.lng) * mPerLng
    const ay = (a.lat - pos.lat) * mPerLat
    const bx = (b.lng - pos.lng) * mPerLng
    const by = (b.lat - pos.lat) * mPerLat
    const dx = bx - ax
    const dy = by - ay
    const len2 = dx * dx + dy * dy
    const t = len2 > 1e-9 ? clamp(-(ax * dx + ay * dy) / len2, 0, 1) : 0
    const qx = ax + dx * t
    const qy = ay + dy * t
    const offRouteM = Math.hypot(qx, qy)
    if (!best || offRouteM < best.offRouteM) {
      const segLen = walkCumDist[i + 1] - walkCumDist[i]
      best = {
        offRouteM,
        traveledM: walkCumDist[i] + segLen * t,
      }
    }
  }
  return best
}

function walkInstructionAt(traveledM: number): string {
  if (!walkSteps.length) return '沿路线步行前往车辆'
  let idx = walkStepEnds.findIndex((end) => traveledM < end - 0.5)
  if (idx < 0) idx = walkSteps.length - 1
  return walkSteps[idx]?.instruction || '沿路线步行前往车辆'
}

function stopReplanTimer() {
  if (replanTimer !== null) {
    window.clearInterval(replanTimer)
    replanTimer = null
  }
}

function startReplanTimer() {
  stopReplanTimer()
  // 每隔 1 分钟按当前手机位置重新规划一次路线并替换地图上的旧路线
  replanTimer = window.setInterval(() => {
    if (walkingActive.value && !walkingArrived.value) void replanWalking('periodic')
  }, REPLAN_INTERVAL_MS)
}

function stopStaleCheck() {
  if (staleTimer !== null) {
    window.clearInterval(staleTimer)
    staleTimer = null
  }
}

function startStaleCheck() {
  stopStaleCheck()
  // 定位看门狗：长时间没有收到定位推送时主动补取一次，避免图标长时间停在原地
  staleTimer = window.setInterval(() => {
    if (!walkingActive.value || walkingArrived.value) return
    if (Date.now() - lastPhoneUpdateAt < 20000) return
    void refreshPhonePosition({ silent: true })
  }, 10000)
}

function markWalkingArrived() {
  if (walkingArrived.value) return
  walkingArrived.value = true
  walkingRerouting.value = false
  stopReplanTimer()
  walkProgress.value = 100
  walkRemainingM.value = 0
  walkRemainingSec.value = 0
  walkInstruction.value = '已到达车辆附近'
  hapticSuccess(settings.hapticEnabled)
  showToast('已到达车辆附近')
}

async function replanWalking(trigger: 'periodic' | 'deviation' = 'deviation') {
  if (
    !walkingActive.value ||
    walkingPlanning.value ||
    walkingRerouting.value ||
    walkingArrived.value
  ) {
    return
  }
  const loc = location.value
  const pos = phonePos.value
  if (!loc || !pos || !mapInstance || !amapNs) return
  if (trigger === 'deviation' && Date.now() - walkLastRerouteAt < DEVIATION_REROUTE_COOLDOWN_MS) {
    return
  }

  walkLastRerouteAt = Date.now()
  const seq = walkingSeq
  walkingRerouting.value = true
  try {
    const route = await planWalkingRoute(amapNs, mapInstance, pos, loc)
    if (seq !== walkingSeq || !walkingActive.value) return
    // 先移除旧路线再绘制新路线（drawWalkPolyline 内部也会兜底清理）
    clearWalkPolyline()
    applyWalkingRoute(route, { fit: false })
    updateWalkingProgress()
  } catch {
    /* 保留现有路线，等待下一次定位更新 / 定时重规划 */
  } finally {
    if (seq === walkingSeq) walkingRerouting.value = false
  }
}

function updateWalkingProgress(follow = true) {
  const pos = phonePos.value
  if (!walkingActive.value || walkingArrived.value || !pos || walkRoutePoints.length < 2) {
    return
  }
  const hit = locateOnWalkRoute(pos)
  if (!hit) return

  const totalGeom = Math.max(walkGeomTotalM, 1)
  const frac = clamp(hit.traveledM / totalGeom, 0, 1)
  const remainingM = Math.max(0, walkTotalM * (1 - frac))
  walkProgress.value = Math.round(frac * 100)
  walkRemainingM.value = remainingM
  walkRemainingSec.value = walkTotalSec * (1 - frac)

  const loc = location.value
  const nearDest = loc ? metersBetween(pos, loc) <= 20 : false
  if (remainingM <= 20 || nearDest) {
    markWalkingArrived()
    return
  }

  if (hit.offRouteM > 70) {
    const acc = pos.accuracy
    if (acc == null || acc <= 120) void replanWalking('deviation')
  }

  walkInstruction.value = walkInstructionAt(walkTotalM * frac)
  if (follow) followPhoneOnWalk(pos)
}

async function startWalkingNavigation() {
  if (walkingPlanning.value || walkingRerouting.value) return
  const loc = location.value
  if (!loc) {
    walkingError.value = '暂无车辆位置，请返回定位页刷新'
    return
  }
  if (!hasAmapKey.value) {
    walkingError.value = '请先在设置中配置高德地图 Key'
    return
  }

  walkingError.value = ''
  if (!phonePos.value) {
    await refreshPhonePosition({ silent: true, focus: true })
  }
  if (!phonePos.value) {
    walkingError.value = NO_PHONE_ERROR
    return
  }
  // 地图异步初始化：等加载完成后再规划路线，避免早于地图就绪误报错误
  if (!mapInstance || !mapReady.value) {
    await initMap()
  }
  if (!mapInstance || !amapNs) {
    walkingError.value = mapError.value || '地图尚未就绪，请稍后重试'
    return
  }

  const seq = ++walkingSeq
  walkingPlanning.value = true
  try {
    const route = await planWalkingRoute(amapNs, mapInstance, phonePos.value, loc)
    if (seq !== walkingSeq) return
    clearWalkPolyline()
    applyWalkingRoute(route, { fit: true })
    walkingActive.value = true
    walkingArrived.value = false
    // 记录导航初始地（首次开始时所在位置），用于绘制到目的地的绿色虚线
    if (!walkStartPoint && phonePos.value) {
      walkStartPoint = { lat: phonePos.value.lat, lng: phonePos.value.lng }
    }
    drawDirectLine()
    walkLastRerouteAt = Date.now()
    startReplanTimer()
    startStaleCheck()
    updateWalkingProgress(false)
    if (!walkingArrived.value) {
      hapticSuccess(settings.hapticEnabled)
      showToast('已开始步行导航')
    }
  } catch (err) {
    if (seq !== walkingSeq) return
    walkingError.value = err instanceof Error ? err.message : '步行路线规划失败，请稍后重试'
  } finally {
    if (seq === walkingSeq) walkingPlanning.value = false
  }
}

async function retryNavigation() {
  if (walkingPlanning.value) return
  if (!location.value) {
    walkingError.value = '暂无车辆位置，请返回定位页刷新'
    return
  }
  if (!hasAmapKey.value) {
    walkingError.value = '请先在设置中配置高德地图 Key'
    return
  }
  walkingError.value = ''
  if (!phonePos.value) {
    await refreshPhonePosition({ silent: true, focus: true })
  }
  await startWalkingNavigation()
}

function cleanupAll() {
  walkingSeq++
  stopAppStateWatch?.()
  stopAppStateWatch = null
  stopReplanTimer()
  stopStaleCheck()
  stopPhonePositionWatch()
  stopHeadingWatch?.()
  stopHeadingWatch = null
  if (headingFrame) {
    window.cancelAnimationFrame(headingFrame)
    headingFrame = 0
  }
  clearDirectLine()
  clearWalkPolyline()
  walkStartPoint = null
  destroyMap()
}

async function exitNavigation() {
  await hapticTap(settings.hapticEnabled)
  cleanupAll()
  router.replace('/location')
}

/* ------------------------------ 监听与生命周期 ------------------------------ */

watch(phonePos, () => {
  syncPhoneMarker()
  if (walkingActive.value) {
    updateWalkingProgress()
    return
  }
  if (walkingError.value === NO_PHONE_ERROR && !walkingPlanning.value) {
    walkingError.value = ''
    void startWalkingNavigation()
  }
})

watch(walkingActive, (active) => {
  if (active) rebuildPhoneMarker()
})

watch(locationKey, (next, prev) => {
  if (!next) return
  syncVehicleMarker()
  if (walkStartPoint) drawDirectLine()
  if (prev && prev !== next) {
    if (walkingActive.value) {
      void replanWalking('periodic')
    } else if (!walkingPlanning.value && !walkingError.value) {
      void startWalkingNavigation()
    }
  }
})

watch(
  () => `${amapConfig.value.key}|${amapConfig.value.securityCode}`,
  () => {
    const hadMap = Boolean(mapInstance)
    clearDirectLine()
    clearWalkPolyline()
    destroyMap()
    mapError.value = ''
    if (hasAmapKey.value && (phonePos.value || location.value)) {
      void initMap()
    } else if (hadMap && !hasAmapKey.value) {
      mapError.value = '尚未配置高德地图 Key，请先到设置中填写'
    }
  },
)

/* ------------------------------ 前后台切换 ------------------------------ */

// 回到前台时后台停留超过该时长，视为导航已中断，需要按最新位置重新规划路线
const BACKGROUND_RESET_MS = 10 * 60 * 1000
let appInBackground = false
let backgroundedAt = 0
let stopAppStateWatch: (() => void) | null = null

/** 退到后台：立即释放陀螺仪 / 原生定位 / 定时请求，后台不保留任何高耗电任务 */
function handleAppBackground() {
  if (appInBackground) return
  appInBackground = true
  backgroundedAt = Date.now()
  stopPhonePositionWatch()
  stopHeadingWatch?.()
  stopHeadingWatch = null
  stopReplanTimer()
  stopStaleCheck()
}

/** 回到前台：恢复陀螺仪与定位监听；后台超过 10 分钟时重新规划一次路线 */
function handleAppForeground() {
  if (!appInBackground) return
  appInBackground = false
  const pausedMs = backgroundedAt ? Date.now() - backgroundedAt : 0
  backgroundedAt = 0
  const needReplan =
    pausedMs >= BACKGROUND_RESET_MS && walkingActive.value && !walkingArrived.value
  void refreshPhonePosition({ silent: true })
    .then(() => {
      if (needReplan && walkingActive.value && !walkingArrived.value) {
        void replanWalking('periodic')
      }
    })
    .catch(() => undefined)
  startHeadingWatch().catch(() => undefined)
  if (walkingActive.value && !walkingArrived.value) {
    startReplanTimer()
    startStaleCheck()
  }
}

function handleVisibilityChange() {
  if (document.visibilityState === 'visible') {
    handleAppForeground()
  } else {
    handleAppBackground()
  }
}

onMounted(async () => {
  if (!vehicle.status && !vehicle.loading) {
    vehicle.loadCurrent().catch(() => undefined)
  }
  if (!location.value) {
    await vehicle.refreshLocation().catch(() => null)
  }
  document.addEventListener('visibilitychange', handleVisibilityChange)
  // 原生前后台回调兜底（WebView 未派发 visibilitychange 时也能停止 / 恢复传感器与定位）
  stopAppStateWatch = onAppStateChange((active) => {
    if (active) handleAppForeground()
    else handleAppBackground()
  })

  await refreshPhonePosition({ silent: true, focus: true })
  startHeadingWatch().catch(() => undefined)
  void initMap()

  if (!location.value) {
    walkingError.value = '暂无车辆位置，请返回定位页刷新'
    return
  }
  if (!hasAmapKey.value) {
    walkingError.value = '请先在设置中配置高德地图 Key'
    return
  }
  if (!phonePos.value) {
    walkingError.value = NO_PHONE_ERROR
    return
  }
  await startWalkingNavigation()
})

onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  cleanupAll()
})
</script>

<style scoped>
.walk-nav-page {
  position: fixed;
  inset: 0;
  overflow: hidden;
  background: var(--amap-bg);
}

.walk-map {
  position: absolute;
  inset: 0;
}

.map-overlay {
  position: absolute;
  inset: 0;
  z-index: 30;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 24px;
  text-align: center;
  font-size: 13px;
  color: var(--text-2);
  background: var(--amap-overlay-bg);
  backdrop-filter: blur(8px);
}

.map-overlay.error {
  color: var(--red);
}

.overlay-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.amap-spinner {
  display: inline-block;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 2px solid rgba(var(--accent-rgb), 0.22);
  border-top-color: var(--accent);
  animation: amap-spin 0.9s linear infinite;
  flex-shrink: 0;
}

.amap-spinner.sm {
  width: 14px;
  height: 14px;
}

@keyframes amap-spin {
  to {
    transform: rotate(360deg);
  }
}

/* ---- 地图标记（动态 DOM，需 :deep 穿透 scoped） ---- */
.walk-map :deep(.car-marker) {
  position: relative;
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.walk-map :deep(.car-marker-pulse) {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: rgba(var(--accent-rgb), 0.35);
  animation: nav-pulse 2.2s ease-out infinite;
}

.walk-map :deep(.car-marker-body) {
  position: relative;
  z-index: 1;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--accent-ink);
  background: var(--accent-grad);
  border: 2px solid rgba(255, 255, 255, 0.88);
  box-shadow: 0 8px 22px rgba(var(--accent-rgb), 0.5);
}

.walk-map :deep(.phone-marker) {
  position: relative;
  width: 34px;
  height: 34px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.walk-map :deep(.phone-marker-pulse) {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: rgba(59, 130, 246, 0.32);
  animation: nav-pulse 2.2s ease-out infinite;
}

.walk-map :deep(.phone-marker-dot) {
  position: relative;
  z-index: 1;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  background: #3b82f6;
  border: 2px solid #fff;
  box-shadow: 0 2px 10px rgba(59, 130, 246, 0.6);
}

.walk-map :deep(.nav-phone-marker) {
  position: relative;
  width: 52px;
  height: 52px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.walk-map :deep(.nav-phone-pulse) {
  position: absolute;
  inset: 4px;
  border-radius: 50%;
  background: rgba(59, 130, 246, 0.28);
  animation: nav-pulse 2s ease-out infinite;
}

.walk-map :deep(.nav-phone-arrow) {
  position: relative;
  z-index: 1;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #ffffff;
  background: linear-gradient(150deg, #3b82f6, #2563eb);
  border: 2px solid rgba(255, 255, 255, 0.94);
  box-shadow: 0 4px 16px rgba(37, 99, 235, 0.6);
  transition: transform 0.12s linear;
  will-change: transform;
}

@keyframes nav-pulse {
  0% {
    transform: scale(0.9);
    opacity: 0.75;
  }
  100% {
    transform: scale(2.1);
    opacity: 0;
  }
}

/* ---- 顶部栏 ---- */
.walk-topbar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: calc(10px + var(--safe-top)) 12px 10px;
  background: linear-gradient(180deg, rgba(5, 10, 20, 0.72), rgba(5, 10, 20, 0.08));
}

html[data-theme='light'] .walk-topbar {
  background: linear-gradient(180deg, rgba(238, 241, 246, 0.9), rgba(238, 241, 246, 0.1));
}

.top-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  flex-shrink: 0;
  padding: 0;
  border-radius: 50%;
  border: 1px solid var(--line);
  background: var(--bg-card);
  color: var(--text);
  box-shadow: var(--card-shadow-sm);
  backdrop-filter: blur(12px);
  cursor: pointer;
}

.top-btn:disabled {
  opacity: 0.7;
}

.top-title {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 6px 12px;
  border-radius: 14px;
  border: 1px solid var(--line);
  background: var(--bg-card);
  backdrop-filter: blur(12px);
}

.top-title strong {
  font-size: 14px;
  font-weight: 700;
  color: var(--text);
}


.top-title span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: var(--text-2);
}

/* ---- 底部区域：导航信息与结束栏融合 ---- */
.walk-bottom {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 20;
  padding-bottom: calc(12px + var(--safe-bottom));
  pointer-events: none;
}

.walk-bottom > * {
  pointer-events: auto;
}

/* ---- 导航指令卡片 ---- */
.guidance-card {
  position: relative;
  margin: 0 12px;
  padding: 12px 14px;
  border-radius: 16px;
  border: 1px solid rgba(59, 130, 246, 0.36);
  background:
    radial-gradient(260px 120px at 100% 0%, rgba(59, 130, 246, 0.16), transparent 70%),
    var(--bg-card);
  box-shadow: var(--card-shadow);
  backdrop-filter: blur(14px);
}

.guidance-card.arrived {
  border-color: rgba(var(--green-rgb), 0.42);
  background:
    radial-gradient(260px 120px at 100% 0%, rgba(var(--green-rgb), 0.16), transparent 70%),
    var(--bg-card);
}

/* 卡片第一排：信息在左、结束按钮在右 */
.guidance-head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.guidance-head-main {
  flex: 1;
  min-width: 0;
}

.guidance-planning {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--text-2);
}

.guidance-error {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--red);
}

.round-btn {
  flex-shrink: 0;
  padding: 5px 12px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: rgba(var(--tint-rgb), 0.1);
  color: var(--text);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.guidance-instruction {
  font-size: 17px;
  font-weight: 700;
  line-height: 1.45;
  color: var(--text);
}

.guidance-stats {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 12px;
  margin-top: 8px;
  font-size: 12px;
  color: var(--text-3);
}

.guidance-stats strong {
  color: var(--text);
  font-size: 13.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.rerouting {
  color: #60a5fa;
  font-size: 11px;
}

.arrived-tag {
  color: var(--green);
  font-size: 11.5px;
  font-weight: 700;
}

.guidance-progress {
  height: 4px;
  margin-top: 10px;
  border-radius: 999px;
  background: rgba(59, 130, 246, 0.16);
  overflow: hidden;
}

.guidance-progress span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: #3b82f6;
  transition: width 0.35s ease;
}

.guidance-card.arrived .guidance-progress span {
  background: var(--green);
}

/* ---- 卡片底部：状态信息与结束按钮 ---- */
.guidance-footer {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--line);
}

.footer-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  font-size: 11px;
  line-height: 1.4;
  color: var(--text-2);
}

.footer-meta .coarse {
  color: var(--amber);
  font-weight: 600;
}

.end-btn {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 8px 14px;
  margin-top: 1px;
  border-radius: 999px;
  border: 1px solid rgba(var(--red-rgb), 0.45);
  background: rgba(var(--red-rgb), 0.16);
  color: var(--red-ink);
  font-size: 12.5px;
  font-weight: 700;
  white-space: nowrap;
  cursor: pointer;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.25);
}

.end-btn.arrived {
  border-color: rgba(var(--green-rgb), 0.5);
  background: rgba(var(--green-rgb), 0.18);
  color: var(--green);
}
</style>
