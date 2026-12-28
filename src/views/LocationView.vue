<template>
  <div class="page location-page">
    <header class="page-header">
      <div>
        <h1>车辆定位</h1>
        <div class="sub">
          {{ currentVehicle?.name || '我的座驾' }} ·
          <template v-if="location">更新于 {{ formatRelative(location.updatedAt) }}</template>
          <template v-else>暂无位置</template>
        </div>
      </div>
      <button
        type="button"
        class="icon-btn"
        :class="{ spinning: refreshing }"
        aria-label="刷新定位"
        @click="refreshLocation"
      >
        <AppIcon name="refresh" :size="19" />
      </button>
    </header>

    <!-- 首次加载骨架 -->
    <div v-if="!location && vehicle.loading" class="card map-card">
      <div class="skeleton" style="height: 180px" />
      <div class="skeleton" style="height: 42px; margin-top: 14px" />
    </div>

    <template v-else>
      <!-- ============ 地图卡片 ============ -->
      <div class="card map-card">
        <template v-if="location">
          <!-- 高德地图 -->
          <div v-if="hasAmapKey" class="amap-wrap" :class="{ expanded: walkingActive }">
            <div ref="mapEl" class="amap-container" />
            <div v-if="!mapReady && !mapError" class="amap-overlay">
              <span class="amap-spinner" />
              <span>正在加载高德地图…</span>
            </div>
            <div v-if="mapError" class="amap-overlay">
              <span class="amap-error-text">{{ mapError }}</span>
              <div class="amap-error-actions">
                <van-button size="mini" round type="primary" @click="initMap">重试</van-button>
                <van-button size="mini" round plain @click="router.push('/settings')">
                  检查 Key
                </van-button>
              </div>
            </div>
            <span class="map-badge">{{ location.moving ? '行驶中' : '已驻车' }}</span>
            <span class="map-coord">{{ formatCoord(location.lat) }}, {{ formatCoord(location.lng) }}</span>
            <button
              type="button"
              class="map-locate-btn pressable"
              :class="{ loading: locating }"
              aria-label="刷新当前定位"
              title="刷新当前定位"
              :disabled="locating"
              @click="refreshCurrentLocation"
            >
              <span v-if="locating" class="amap-spinner sm" />
              <AppIcon v-else name="navigation" :size="17" />
            </button>
          </div>

          <!-- 未配置高德 Key 时的示意地图 -->
          <template v-else>
            <div class="map-canvas" :class="{ expanded: walkingActive }">
              <div class="map-grid" />
              <div class="map-ring ring-1" />
              <div class="map-ring ring-2" />
              <div class="map-ring ring-3" />
              <div class="map-pin">
                <span class="pin-pulse" />
                <span class="pin-body">
                  <AppIcon name="car" :size="22" />
                </span>
              </div>
              <div v-if="phoneCanvasStyle" class="map-phone-pin" :style="phoneCanvasStyle" aria-label="我的位置">
                <span class="map-phone-pulse" />
                <span class="map-phone-dot" />
              </div>
              <span class="map-badge">{{ location.moving ? '行驶中' : '已驻车' }}</span>
              <span class="map-coord">{{ formatCoord(location.lat) }}, {{ formatCoord(location.lng) }}</span>
              <button
                type="button"
                class="map-locate-btn pressable"
                :class="{ loading: locating }"
                aria-label="刷新当前定位"
                title="刷新当前定位"
                :disabled="locating"
                @click="refreshCurrentLocation"
              >
                <span v-if="locating" class="amap-spinner sm" />
                <AppIcon v-else name="navigation" :size="17" />
              </button>
            </div>
            <button type="button" class="map-config-tip pressable" @click="router.push('/settings')">
              <AppIcon name="pin" :size="14" />
              <span>配置高德地图 Key 后显示真实地图</span>
              <AppIcon name="chevronRight" :size="14" />
            </button>
          </template>

          <!-- 步行实时导航 -->
          <div
            v-if="walkingPlanning || walkingActive || walkingError"
            class="walk-panel"
            :class="{ arrived: walkingArrived }"
          >
            <div class="walk-panel-head">
              <span class="walk-title">
                <AppIcon name="walk" :size="15" />
                步行导航
              </span>
              <button
                v-if="walkingActive"
                type="button"
                class="walk-exit pressable"
                @click="endWalkingNavigation"
              >
                {{ walkingArrived ? '完成' : '结束' }}
              </button>
            </div>
            <template v-if="walkingPlanning">
              <div class="walk-instruction planning">
                <span class="amap-spinner sm" />
                正在规划步行路线…
              </div>
            </template>
            <template v-else-if="walkingActive">
              <div class="walk-instruction">{{ walkInstruction }}</div>
              <div class="walk-stats">
                <span>剩余 <strong>{{ formatRouteDistance(walkRemainingM) }}</strong></span>
                <span>约 <strong>{{ formatDuration(walkRemainingSec) }}</strong></span>
                <span v-if="walkingRerouting" class="walk-rerouting">重新规划中…</span>
              </div>
              <div class="walk-progress">
                <span :style="{ width: `${walkProgress}%` }" />
              </div>
            </template>
            <div v-else-if="walkingError" class="walk-error">
              <span>{{ walkingError }}</span>
              <button
                type="button"
                class="text-btn pressable"
                :disabled="walkingPlanning"
                @click="startWalkingNavigation"
              >
                重试
              </button>
            </div>
          </div>

          <div class="map-address">
            <span class="address-icon"><AppIcon name="pin" :size="17" /></span>
            <div class="address-text">
              <div class="address-main">{{ location.address || '未解析到街道地址' }}</div>
              <div class="address-sub">
                最后上报 {{ formatRelative(location.updatedAt) }}
                <template v-if="location.ageSec !== undefined"> · 数据龄 {{ location.ageSec }}s</template>
              </div>
            </div>
            <div class="address-actions">
              <button
                type="button"
                class="address-action pressable"
                :class="{ spinning: refreshing }"
                aria-label="刷新定位"
                title="刷新定位"
                :disabled="refreshing"
                @click="refreshLocation"
              >
                <AppIcon name="refresh" :size="17" />
              </button>
            </div>
          </div>
        </template>

        <div v-else class="map-empty">
          <span class="empty-icon"><AppIcon name="pin" :size="26" /></span>
          <div class="empty-title">暂无车辆位置</div>
          <p class="empty-desc">{{ emptyHint }}</p>
          <van-button size="small" round type="primary" :loading="refreshing" @click="refreshLocation">
            重新获取定位
          </van-button>
        </div>
      </div>

      <!-- ============ 快捷操作 ============ -->
      <div class="action-row">
        <button
          type="button"
          class="action-btn pressable"
          :class="{ walking: walkingActive }"
          :disabled="walkingPlanning"
          @click="toggleWalkingNavigation"
        >
          <span class="action-icon walk">
            <span v-if="walkingPlanning" class="amap-spinner sm" />
            <AppIcon v-else name="walk" :size="20" />
          </span>
          <span class="action-label">
            {{
              walkingPlanning
                ? '规划中…'
                : walkingActive
                  ? walkingArrived
                    ? '完成导航'
                    : '结束导航'
                  : '步行导航'
            }}
          </span>
        </button>
        <button
          type="button"
          class="action-btn pressable long-press"
          :class="{ holding: findCarHolding }"
          :disabled="isBusy('findCar')"
          v-on="findCarHandlers"
          @click="findCarBlockClick"
        >
          <span class="action-icon amber"><AppIcon name="radar" :size="20" /></span>
          <span class="action-label">{{ findCarHolding ? '继续按住…' : '长按寻车' }}</span>
        </button>
        <button
          type="button"
          class="action-btn pressable"
          :disabled="!location"
          @click="navigateToCar"
        >
          <span class="action-icon green"><AppIcon name="navigation" :size="20" /></span>
          <span class="action-label">导航前往</span>
        </button>
      </div>

      <!-- ============ 附近加油站 / 充电站 ============ -->
      <SectionCard title="附近加油站 / 充电站">
        <div class="card nearby-card">
          <div class="nearby-tabs">
            <button
              type="button"
              class="nearby-tab fuel pressable"
              :class="{ active: nearbyKind === 'fuel' }"
              :disabled="stationsLoading"
              @click="searchStations('fuel')"
            >
              <span class="nearby-tab-icon"><AppIcon name="fuel" :size="18" /></span>
              <span class="nearby-tab-text">
                <strong>加油站</strong>
                <small>车辆周边 5 公里</small>
              </span>
              <span v-if="stationsLoading && nearbyKind === 'fuel'" class="amap-spinner sm" />
            </button>
            <button
              type="button"
              class="nearby-tab charge pressable"
              :class="{ active: nearbyKind === 'charge' }"
              :disabled="stationsLoading"
              @click="searchStations('charge')"
            >
              <span class="nearby-tab-icon"><AppIcon name="bolt" :size="18" /></span>
              <span class="nearby-tab-text">
                <strong>充电站</strong>
                <small>车辆周边 5 公里</small>
              </span>
              <span v-if="stationsLoading && nearbyKind === 'charge'" class="amap-spinner sm" />
            </button>
          </div>

          <div v-if="!location" class="nearby-state">
            <AppIcon name="info" :size="18" />
            <span>获取车辆定位后，可查询附近加油站与充电站。</span>
          </div>

          <div v-else-if="!hasAmapKey" class="nearby-state column">
            <span>配置高德地图 Key 后，即可查询车辆附近的加油站与充电站并规划路线。</span>
            <van-button size="small" round type="primary" @click="router.push('/settings')">
              去设置高德 Key
            </van-button>
          </div>

          <template v-else>
            <div v-if="stationsLoading" class="nearby-state">
              <span class="amap-spinner" />
              <span>正在搜索附近{{ nearbyKindLabel }}…</span>
            </div>

            <div v-else-if="stationsError" class="nearby-state column error">
              <span>{{ stationsError }}</span>
              <van-button
                v-if="nearbyKind"
                size="small"
                round
                plain
                type="primary"
                @click="retrySearch"
              >
                重新查询
              </van-button>
            </div>

            <div v-else-if="!stationsLoaded" class="nearby-state">
              <AppIcon name="info" :size="18" />
              <span>点击上方「加油站」或「充电站」，查看车辆周边站点。</span>
            </div>

            <div v-else-if="!stations.length" class="nearby-state">
              <AppIcon name="info" :size="18" />
              <span>车辆周边 5 公里内未找到{{ nearbyKindLabel }}。</span>
            </div>

            <template v-else>
              <div class="station-summary">
                <span>车辆周边 {{ stations.length }} 个{{ nearbyKindLabel }}</span>
                <span>按距离排序</span>
              </div>
              <div class="station-list" role="list">
                <button
                  v-for="station in stations"
                  :key="station.id"
                  type="button"
                  class="station-item pressable"
                  :class="{ selected: selectedStation?.id === station.id }"
                  role="listitem"
                  @click="selectStation(station)"
                >
                  <span class="station-icon" :class="station.kind">
                    <AppIcon :name="station.kind === 'fuel' ? 'fuel' : 'bolt'" :size="17" />
                  </span>
                  <span class="station-main">
                    <span class="station-name">{{ station.name }}</span>
                    <span class="station-addr">{{ station.address || station.typeName }}</span>
                  </span>
                  <span class="station-side">
                    <span v-if="station.priceText" class="station-price" :class="station.kind">
                      {{ station.priceText }}
                    </span>
                    <span class="station-dist-row">
                      <span class="station-dist">{{ formatMeters(station.distanceM) }}</span>
                      <AppIcon name="chevronRight" :size="14" class="dim" />
                    </span>
                  </span>
                </button>
              </div>

              <!-- 选中站点详情 -->
              <div v-if="selectedStation" ref="stationDetailEl" class="station-detail">
                <div class="station-detail-head">
                  <div class="station-detail-title">
                    <span
                      class="pill"
                      :class="selectedStation.kind === 'fuel' ? 'amber' : 'green'"
                    >
                      {{ FUEL_KIND_META[selectedStation.kind].label }}
                    </span>
                    <span class="station-detail-name">{{ selectedStation.name }}</span>
                  </div>
                  <button
                    type="button"
                    class="station-detail-close pressable"
                    aria-label="关闭站点详情"
                    @click="closeStation"
                  >
                    <AppIcon name="x" :size="16" />
                  </button>
                </div>

                <div class="station-detail-rows">
                  <div class="station-detail-row">
                    <span class="sd-label">距车辆</span>
                    <span class="sd-value accent">{{ formatMeters(selectedStation.distanceM) }}</span>
                  </div>
                  <div v-if="selectedStation.priceText" class="station-detail-row">
                    <span class="sd-label">{{ selectedStation.kind === 'fuel' ? '油价' : '电价' }}</span>
                    <span class="sd-value accent">{{ selectedStation.priceText }}</span>
                  </div>
                  <div class="station-detail-row">
                    <span class="sd-label">地址</span>
                    <span class="sd-value">{{ selectedStation.address || '暂无地址信息' }}</span>
                  </div>
                  <div v-if="selectedStation.tel" class="station-detail-row">
                    <span class="sd-label">电话</span>
                    <span class="sd-value">{{ selectedStation.tel }}</span>
                  </div>
                  <div class="station-detail-row">
                    <span class="sd-label">类型</span>
                    <span class="sd-value">{{ selectedStation.typeName }}</span>
                  </div>
                </div>

                <!-- 路线规划结果 -->
                <div v-if="routeSummary" class="route-result">
                  <div class="route-main">
                    <span class="route-dist">{{ formatRouteDistance(routeSummary.distanceM) }}</span>
                    <span class="route-time">约 {{ formatDuration(routeSummary.durationSec) }}</span>
                  </div>
                  <div class="route-sub">驾车路线已在地图上标出，点击下方按钮可跳转高德地图</div>
                </div>
                <div v-if="routeError" class="route-error">{{ routeError }}</div>

                <div class="station-actions">
                  <template v-if="routeSummary">
                    <van-button block round type="primary" class="amap-nav-btn" @click="openInAmap">
                      <template #icon>
                        <AppIcon name="navigation" :size="16" />
                      </template>
                      高德导航
                    </van-button>
                    <button
                      type="button"
                      class="text-btn station-replan pressable"
                      :disabled="routeLoading"
                      @click="planRoute"
                    >
                      {{ routeLoading ? '正在重新规划…' : '重新规划路线' }}
                    </button>
                  </template>
                  <van-button
                    v-else
                    block
                    round
                    type="primary"
                    :loading="routeLoading"
                    loading-text="正在规划路线…"
                    @click="planRoute"
                  >
                    <template #icon>
                      <AppIcon name="navigation" :size="16" />
                    </template>
                    {{ FUEL_KIND_META[selectedStation.kind].verb }}
                  </van-button>
                </div>
              </div>
            </template>
          </template>
        </div>
      </SectionCard>

      <!-- ============ 距离我 ============ -->
      <SectionCard title="距离我的位置">
        <div class="card distance-card">
          <template v-if="distance !== null">
            <div class="distance-main">
              <span class="distance-num">{{ distanceText }}</span>
              <span class="distance-unit">km</span>
            </div>
            <div class="distance-meta">
              <div class="distance-desc">
                手机与爱车的直线距离（Haversine）
                <span v-if="accuracyText" class="distance-accuracy">· {{ accuracyText }}</span>
              </div>
              <button type="button" class="text-btn pressable" :disabled="locating" @click="locateMe">
                {{ locating ? '定位中...' : '重新定位手机' }}
              </button>
            </div>
          </template>
          <template v-else>
            <div class="distance-empty">
              <span class="distance-emoji"><AppIcon name="navigation" :size="22" /></span>
              <div class="distance-empty-text">
                <div class="distance-empty-title">想知道爱车离你多远？</div>
                <div class="distance-empty-sub">获取手机当前位置后自动计算直线距离</div>
              </div>
            </div>
            <van-button
              block
              round
              size="small"
              type="primary"
              :loading="locating"
              loading-text="正在获取定位..."
              @click="locateMe"
            >
              获取我的位置
            </van-button>
          </template>
          <div v-if="phonePermission === 'coarse'" class="permission-hint">
            <span>当前仅授权「大致位置」，定位可能偏差较大</span>
            <button type="button" class="text-btn pressable" @click="openSystemSettings">
              去开启精确定位
            </button>
          </div>
        </div>
      </SectionCard>

      <!-- ============ 位置详情 ============ -->
      <SectionCard v-if="location" title="位置详情">
        <div class="card detail-card">
          <div class="detail-row">
            <span class="detail-label">纬度 Latitude</span>
            <span class="detail-value">{{ location.lat.toFixed(6) }}</span>
          </div>
          <div class="detail-row">
            <span class="detail-label">经度 Longitude</span>
            <span class="detail-value">{{ location.lng.toFixed(6) }}</span>
          </div>
          <div class="detail-row">
            <span class="detail-label">车辆状态</span>
            <span class="detail-value">{{ location.moving ? '行驶中' : '已驻车' }}</span>
          </div>
          <div class="detail-row">
            <span class="detail-label">最后上报</span>
            <span class="detail-value">{{ formatTime(location.updatedAt) }}</span>
          </div>
          <div class="detail-row">
            <span class="detail-label">数据来源</span>
            <span class="detail-value">{{ settings.sourceMeta.name }}</span>
          </div>
        </div>
      </SectionCard>

      <p class="foot-note">
        <AppIcon name="shield" :size="13" />
        位置数据来自车辆 T-Box 最后一次上报；地图、周边站点与路线由高德地图提供，站点油价/电价来自高德 POI 仅供参考；「导航前往」会调起手机上的高德 / 系统地图；「步行导航」会按手机当前位置到车辆位置规划步行路线并进入实时导航。
      </p>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { showToast } from 'vant'
import AppIcon from '@/components/AppIcon.vue'
import SectionCard from '@/components/SectionCard.vue'
import { useControl } from '@/composables/useControl'
import { LONG_PRESS_MS, useLongPress } from '@/composables/useLongPress'
import {
  FUEL_KIND_META,
  loadAmap,
  normalizeAmapConfig,
  planDrivingRoute,
  planWalkingRoute,
  searchNearbyStations,
  type DrivingHandle,
  type FuelKind,
  type NearbyStation,
  type RoutePoint,
  type RouteSummary,
  type WalkingRoute,
  type WalkingStep,
} from '@/services/amap'
import {
  ensureLocationPermission,
  getPhonePosition,
  hapticSuccess,
  hapticTap,
  openAmapSearch,
  openAppSettings,
  openNavigation,
  watchPhonePosition,
  type LocationPermissionLevel,
  type PhonePosition,
} from '@/services/native'
import { useSessionStore } from '@/stores/session'
import { useSettingsStore } from '@/stores/settings'
import { useVehicleStore } from '@/stores/vehicle'
import { clamp, distanceKm, formatRelative, formatTime } from '@/utils/format'
import { formatCoord, wgs84ToGcj02 } from '@/utils/coord'

const router = useRouter()
const session = useSessionStore()
const settings = useSettingsStore()
const vehicle = useVehicleStore()
const { runCommand } = useControl()

const phonePos = ref<PhonePosition | null>(null)
// 定位权限等级：仅「大致位置」时提示用户去系统设置开启「精确位置」
const phonePermission = ref<LocationPermissionLevel>('fine')
// 最近一次手机位置更新时间（毫秒），用于低精度漂移过滤
let phonePosUpdatedAt = 0
const locating = ref(false)
// 持续定位监听：重启 / 离开页面时释放旧回调，避免过期定位覆盖新位置
let stopPhoneWatch: (() => void) | null = null
let phoneWatchToken = 0

const currentVehicle = computed(() => session.currentVehicle)
const location = computed(() => vehicle.status?.location ?? null)
const refreshing = computed(() => vehicle.refreshingLocation)

const distance = computed(() => {
  if (!phonePos.value || !location.value) return null
  return distanceKm(phonePos.value, location.value)
})

const distanceText = computed(() => {
  if (distance.value === null) return '--'
  return distance.value < 1 ? distance.value.toFixed(2) : distance.value.toFixed(1)
})

// 手机定位精度文案：accuracy 为约 68% 置信半径（米）
const accuracyText = computed(() => {
  const acc = phonePos.value?.accuracy
  if (acc == null || !Number.isFinite(acc) || acc <= 0) return ''
  if (acc >= 1000) return `精度约 ${(acc / 1000).toFixed(1)} km`
  return `精度约 ±${Math.round(acc)} m`
})

const emptyHint = computed(() => {
  switch (settings.dataSource) {
    case 'openlinko':
      return 'OpenLinko 网关未开启定位接口，或车辆 T-Box 暂未上报位置。确认网关已配置定位后点击重试。'
    case 'carlinko':
      return 'CarLinko 云端暂无该车辆的定位缓存（车辆休眠或该区域/车型未上报位置），请唤醒车辆后重试。'
    case 'chery-cn':
      return '奇瑞云端暂无该车辆的定位缓存（车辆休眠、未上报位置或 DTSP 平台未返回经纬度），请唤醒车辆后重试。'
    default:
      return '演示车辆暂未上报位置，点击下方按钮可模拟重新获取。'
  }
})

/* ------------------------------ 高德地图 ------------------------------ */

const CAR_MARKER_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 16l1.4-5.2A2 2 0 0 1 8.3 9.4h7.4a2 2 0 0 1 1.9 1.4L19 16"/><path d="M4 16h16a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1h-1.5M3 20H4a1 1 0 0 1-1-1v-2a1 1 0 0 1 1-1"/><path d="M8 20h8"/><path d="M7 13h.01M17 13h.01"/></svg>`

const STATION_ICON_SVG: Record<FuelKind, string> = {
  fuel: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16"/><path d="M4 10h10M3 21h12"/><path d="M14 8l3 2v7a2 2 0 0 0 4 0v-6l-2-3"/></svg>`,
  charge: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/></svg>`,
}

// 示意地图（未配置 Key）下手机定位相对于车辆位置的近似像素偏移
const phoneCanvasStyle = computed<Record<string, string> | null>(() => {
  const pos = phonePos.value
  const loc = location.value
  if (!pos || !loc) return null
  const latRad = (loc.lat * Math.PI) / 180
  const dxKm = (pos.lng - loc.lng) * 111.32 * Math.cos(latRad)
  const dyKm = (pos.lat - loc.lat) * 110.57
  const pxPerKm = 55
  const x = Math.max(-130, Math.min(130, dxKm * pxPerKm))
  const y = Math.max(-72, Math.min(72, -dyKm * pxPerKm))
  return {
    left: `calc(50% + ${x.toFixed(1)}px)`,
    top: `calc(50% + ${y.toFixed(1)}px)`,
  }
})

const mapEl = ref<HTMLDivElement | null>(null)
const mapLoading = ref(false)
const mapReady = ref(false)
const mapError = ref('')

let amapNs: any = null
let mapInstance: any = null
let vehicleMarker: any = null
let phoneMarker: any = null
let stationMarkers: any[] = []
let drivingHandle: DrivingHandle | null = null
let walkPolyline: any = null
let mapToken = 0
let stationsToken = 0
let routeSeq = 0

const amapConfig = computed(() =>
  normalizeAmapConfig(settings.amapKey, settings.amapSecurityCode),
)
const hasAmapKey = computed(() => Boolean(amapConfig.value.key))
const locationKey = computed(() =>
  location.value ? `${location.value.lat.toFixed(6)},${location.value.lng.toFixed(6)}` : '',
)

function buildVehicleMarkerEl(): HTMLElement {
  const el = document.createElement('div')
  el.className = 'car-marker'
  el.innerHTML = `<span class="car-marker-pulse"></span><span class="car-marker-body">${CAR_MARKER_SVG}</span>`
  return el
}

function buildPhoneMarkerEl(): HTMLElement {
  const el = document.createElement('div')
  el.className = 'phone-marker'
  el.innerHTML = `<span class="phone-marker-pulse"></span><span class="phone-marker-dot"></span>`
  return el
}

function buildStationMarkerEl(kind: FuelKind, selected: boolean): HTMLElement {
  const el = document.createElement('div')
  el.className = `station-marker ${kind}${selected ? ' selected' : ''}`
  el.innerHTML = `<span class="station-marker-body">${STATION_ICON_SVG[kind]}</span>`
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
    zIndex: 130,
    content: buildPhoneMarkerEl(),
  })
  mapInstance.add(phoneMarker)
}

function focusPhoneOnMap() {
  const pos = phonePos.value
  if (!pos || !mapInstance) return
  try {
    if (typeof mapInstance.setZoomAndCenter === 'function') {
      mapInstance.setZoomAndCenter(16, [pos.lng, pos.lat])
    } else {
      mapInstance.setCenter([pos.lng, pos.lat])
      mapInstance.setZoom(16)
    }
  } catch {
    /* ignore */
  }
}

function destroyMap() {
  for (const marker of stationMarkers) {
    try {
      mapInstance?.remove(marker)
    } catch {
      /* ignore */
    }
  }
  stationMarkers = []
  vehicleMarker = null
  phoneMarker = null
  walkPolyline = null
  if (mapInstance) {
    try {
      mapInstance.destroy()
    } catch {
      /* ignore */
    }
  }
  mapInstance = null
  mapReady.value = false
  mapLoading.value = false
}

async function initMap() {
  if (!hasAmapKey.value || !location.value) return
  if (mapLoading.value || mapInstance) return
  const token = ++mapToken
  mapLoading.value = true
  mapError.value = ''
  try {
    const amap = await loadAmap(amapConfig.value)
    if (token !== mapToken) return
    amapNs = amap
    await nextTick()
    if (token !== mapToken || !mapEl.value || !location.value) {
      if (token === mapToken) mapLoading.value = false
      return
    }
    const loc = location.value
    const map = new amap.Map(mapEl.value, {
      zoom: 15,
      center: [loc.lng, loc.lat],
      viewMode: '2D',
      mapStyle: document.documentElement.dataset.theme === 'light' ? 'amap://styles/normal' : 'amap://styles/darkblue',
      resizeEnable: true,
    })
    mapInstance = map

    map.on('complete', () => {
      if (token !== mapToken) return
      mapReady.value = true
      mapLoading.value = false
    })

    vehicleMarker = new amap.Marker({
      position: [loc.lng, loc.lat],
      anchor: 'center',
      zIndex: 120,
      content: buildVehicleMarkerEl(),
    })
    map.add(vehicleMarker)
    syncPhoneMarker()
    renderStationMarkers()

    // 兑底：高德未触发 complete 事件时也移除加载遮罩
    window.setTimeout(() => {
      if (token !== mapToken) return
      if (mapLoading.value) {
        mapLoading.value = false
        mapReady.value = true
      }
    }, 4000)
  } catch (err) {
    if (token !== mapToken) return
    mapLoading.value = false
    mapReady.value = false
    mapError.value = err instanceof Error ? err.message : '高德地图加载失败'
  }
}

/* ------------------------------ 附近站点与路线 ------------------------------ */

const nearbyKind = ref<FuelKind | null>(null)
const stations = ref<NearbyStation[]>([])
const stationsLoading = ref(false)
const stationsLoaded = ref(false)
const stationsError = ref('')
const selectedStation = ref<NearbyStation | null>(null)
const stationDetailEl = ref<HTMLDivElement | null>(null)
const routeLoading = ref(false)
const routeError = ref('')
const routeSummary = ref<RouteSummary | null>(null)

// ── 步行实时导航 ──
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

const nearbyKindLabel = computed(() =>
  nearbyKind.value ? FUEL_KIND_META[nearbyKind.value].label : '加油站 / 充电站',
)

function resetRoute() {
  routeSeq++
  if (drivingHandle) {
    drivingHandle.clear()
    drivingHandle = null
  }
  routeLoading.value = false
  routeError.value = ''
  routeSummary.value = null
  stopWalkingNavigation()
}

function renderStationMarkers() {
  if (!mapInstance || !amapNs) return
  for (const marker of stationMarkers) {
    try {
      mapInstance.remove(marker)
    } catch {
      /* ignore */
    }
  }
  stationMarkers = []
  const selectedId = selectedStation.value?.id
  for (const station of stations.value) {
    const selected = station.id === selectedId
    const marker = new amapNs.Marker({
      position: [station.lng, station.lat],
      anchor: 'center',
      zIndex: selected ? 160 : 100,
      content: buildStationMarkerEl(station.kind, selected),
    })
    marker.on('click', () => selectStation(station))
    mapInstance.add(marker)
    stationMarkers.push(marker)
  }
}

function formatMeters(m: number | null): string {
  if (m === null || !Number.isFinite(m)) return '--'
  if (m < 1000) return `${Math.round(m)} m`
  return `${(m / 1000).toFixed(1)} km`
}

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

async function searchStations(kind: FuelKind) {
  if (stationsLoading.value) return
  await hapticTap(settings.hapticEnabled)
  const loc = location.value
  if (!loc) {
    showToast('请先获取车辆定位')
    return
  }
  if (!hasAmapKey.value) {
    showToast('请先在设置中配置高德地图 Key')
    return
  }

  const token = ++stationsToken
  nearbyKind.value = kind
  selectedStation.value = null
  resetRoute()
  stations.value = []
  stationsLoaded.value = false
  stationsError.value = ''
  stationsLoading.value = true

  try {
    const amap = amapNs ?? (await loadAmap(amapConfig.value))
    amapNs = amap
    const list = await searchNearbyStations(amap, {
      kind,
      lat: loc.lat,
      lng: loc.lng,
      radius: 5000,
    })
    if (token !== stationsToken) return
    stations.value = list
    stationsLoaded.value = true
    renderStationMarkers()
  } catch (err) {
    if (token !== stationsToken) return
    stationsError.value = err instanceof Error ? err.message : '附近站点查询失败，请稍后重试'
  } finally {
    if (token === stationsToken) stationsLoading.value = false
  }
}

function retrySearch() {
  if (nearbyKind.value) searchStations(nearbyKind.value)
}

function selectStation(station: NearbyStation) {
  hapticTap(settings.hapticEnabled)
  selectedStation.value = station
  resetRoute()
  renderStationMarkers()
  if (mapInstance) {
    try {
      if (typeof mapInstance.setZoomAndCenter === 'function') {
        mapInstance.setZoomAndCenter(16, [station.lng, station.lat])
      } else {
        mapInstance.setCenter([station.lng, station.lat])
        mapInstance.setZoom(16)
      }
    } catch {
      /* ignore */
    }
  }
  nextTick(() => {
    stationDetailEl.value?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  })
}

function closeStation() {
  selectedStation.value = null
  resetRoute()
  renderStationMarkers()
}

async function planRoute() {
  const station = selectedStation.value
  const loc = location.value
  if (!station || !loc) return
  if (routeLoading.value) return
  await hapticTap(settings.hapticEnabled)

  if (!mapInstance) {
    if (!hasAmapKey.value) {
      showToast('请先在设置中配置高德地图 Key')
      return
    }
    await initMap()
  }
  if (selectedStation.value?.id !== station.id) return
  if (!mapInstance || !amapNs) {
    routeError.value = mapError.value || '地图尚未就绪，请稍后重试'
    return
  }

  if (drivingHandle) {
    drivingHandle.clear()
    drivingHandle = null
  }
  const seq = ++routeSeq
  routeError.value = ''
  routeSummary.value = null
  routeLoading.value = true
  try {
    const res = await planDrivingRoute(amapNs, mapInstance, loc, station)
    if (seq !== routeSeq || selectedStation.value?.id !== station.id) {
      res.handle.clear()
      return
    }
    drivingHandle = res.handle
    routeSummary.value = res.summary
    hapticSuccess(settings.hapticEnabled)
  } catch (err) {
    if (seq !== routeSeq) return
    routeError.value = err instanceof Error ? err.message : '路线规划失败，请稍后重试'
  } finally {
    if (seq === routeSeq) routeLoading.value = false
  }
}

async function openInAmap() {
  const station = selectedStation.value
  if (!station) return
  await hapticTap(settings.hapticEnabled)
  const ok = await openAmapSearch(station.name, station.lat, station.lng)
  if (!ok) showToast('未找到可用的高德地图应用')
}

/* ------------------------------ 步行实时导航 ------------------------------ */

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

function stopWalkingNavigation() {
  walkingSeq++
  walkingActive.value = false
  walkingPlanning.value = false
  walkingRerouting.value = false
  walkingArrived.value = false
  walkingError.value = ''
  walkInstruction.value = ''
  walkRemainingM.value = 0
  walkRemainingSec.value = 0
  walkProgress.value = 0
  walkRoutePoints = []
  walkSteps = []
  walkStepEnds = []
  walkCumDist = []
  walkGeomTotalM = 0
  walkTotalM = 0
  walkTotalSec = 0
  clearWalkPolyline()
}

function endWalkingNavigation() {
  if (!walkingActive.value && !walkingPlanning.value) return
  stopWalkingNavigation()
  showToast('已结束步行导航')
}

function drawWalkPolyline() {
  clearWalkPolyline()
  if (!mapInstance || !amapNs || walkRoutePoints.length < 2) return
  try {
    walkPolyline = new amapNs.Polyline({
      path: walkRoutePoints.map((p) => [p.lng, p.lat]),
      strokeColor: '#3b82f6',
      strokeWeight: 6,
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
      mapInstance.setFitView([walkPolyline], false, [44, 44, 44, 44])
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

function markWalkingArrived() {
  if (walkingArrived.value) return
  walkingArrived.value = true
  walkingRerouting.value = false
  walkProgress.value = 100
  walkRemainingM.value = 0
  walkRemainingSec.value = 0
  walkInstruction.value = '已到达车辆附近'
  hapticSuccess(settings.hapticEnabled)
  showToast('已到达车辆附近')
}

async function rerouteWalking() {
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
  if (Date.now() - walkLastRerouteAt < 12000) return

  walkLastRerouteAt = Date.now()
  const seq = walkingSeq
  walkingRerouting.value = true
  try {
    const route = await planWalkingRoute(amapNs, mapInstance, pos, loc)
    if (seq !== walkingSeq || !walkingActive.value) return
    applyWalkingRoute(route, { fit: false })
    updateWalkingProgress()
  } catch {
    /* 保留原路线，等待下一次定位更新后重试 */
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
    if (acc == null || acc <= 120) void rerouteWalking()
  }

  walkInstruction.value = walkInstructionAt(walkTotalM * frac)
  if (follow) followPhoneOnWalk(pos)
}

async function startWalkingNavigation() {
  if (walkingPlanning.value) return
  const loc = location.value
  if (!loc) {
    showToast('请先获取车辆定位')
    return
  }
  if (!hasAmapKey.value) {
    showToast('请先在设置中配置高德地图 Key')
    return
  }
  await hapticTap(settings.hapticEnabled)

  if (!phonePos.value) {
    await refreshPhonePosition({ silent: true })
  }
  if (!phonePos.value) {
    showToast('无法获取手机当前位置，请检查定位权限')
    return
  }
  if (!mapInstance) {
    if (!hasAmapKey.value) {
      showToast('请先在设置中配置高德地图 Key')
      return
    }
    await initMap()
  }
  if (!mapInstance || !amapNs) {
    showToast(mapError.value || '地图尚未就绪，请稍后重试')
    return
  }

  const start: RoutePoint = { lat: phonePos.value.lat, lng: phonePos.value.lng }
  const end: RoutePoint = { lat: loc.lat, lng: loc.lng }

  selectedStation.value = null
  resetRoute()
  renderStationMarkers()
  const seq = ++walkingSeq
  walkingPlanning.value = true
  walkingError.value = ''

  try {
    const route = await planWalkingRoute(amapNs, mapInstance, start, end)
    if (seq !== walkingSeq) return
    applyWalkingRoute(route, { fit: true })
    walkingActive.value = true
    walkingArrived.value = false
    walkLastRerouteAt = Date.now()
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

async function toggleWalkingNavigation() {
  if (walkingActive.value) {
    endWalkingNavigation()
    return
  }
  if (walkingPlanning.value) return
  await startWalkingNavigation()
}

/* ------------------------------ 监听与生命周期 ------------------------------ */

watch(phonePos, () => {
  syncPhoneMarker()
  updateWalkingProgress()
})

watch(walkingActive, async (active) => {
  await nextTick()
  if (!mapInstance) return
  try {
    mapInstance.resize?.()
  } catch {
    /* ignore */
  }
  if (active && walkPolyline) {
    window.requestAnimationFrame(() => fitWalkingRoute())
  }
})

watch(locationKey, (next, prev) => {
  if (!next) return
  const loc = location.value
  if (!loc) return
  if (mapInstance && amapNs) {
    try {
      vehicleMarker?.setPosition([loc.lng, loc.lat])
      mapInstance.setCenter([loc.lng, loc.lat])
    } catch {
      /* ignore */
    }
  } else if (hasAmapKey.value && !mapLoading.value && !mapError.value) {
    initMap()
  }
  // 车辆位置变化后，旧路线需重新规划
  if (prev && prev !== next) resetRoute()
})

watch(
  () => `${amapConfig.value.key}|${amapConfig.value.securityCode}`,
  () => {
    mapToken++
    destroyMap()
    resetRoute()
    mapError.value = ''
    if (hasAmapKey.value && location.value) initMap()
  },
)

onBeforeUnmount(() => {
  mapToken++
  stationsToken++
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  stopPhonePositionWatch()
  resetRoute()
  destroyMap()
})

function isBusy(action: string) {
  return vehicle.busyAction === action
}

async function refreshLocation() {
  await hapticTap(settings.hapticEnabled)
  const loc = await vehicle.refreshLocation()
  if (loc) {
    showToast('车辆定位已更新')
  } else {
    showToast('未能获取车辆位置')
  }
}

function applyPhonePosition(pos: PhonePosition) {
  // 手机 GNSS 为 WGS-84，高德底图为 GCJ-02；先转换坐标系再上图，保留完整浮点精度
  const gcj = wgs84ToGcj02(pos.lat, pos.lng)
  const next: PhonePosition = { lat: gcj.lat, lng: gcj.lng, accuracy: pos.accuracy }
  const prev = phonePos.value
  // 坐标未变化时不替换对象，避免触发无意义的地图重绘；精度提升时仅更新精度
  if (prev && Math.abs(prev.lat - next.lat) < 1e-7 && Math.abs(prev.lng - next.lng) < 1e-7) {
    if (next.accuracy != null && (prev.accuracy == null || next.accuracy < prev.accuracy)) {
      phonePos.value = { lat: prev.lat, lng: prev.lng, accuracy: next.accuracy }
    }
    return
  }
  // 已有新近的高精度定位时，忽略精度明显更差的低精度点（避免网络定位把 GPS 点拉偏）
  if (
    prev?.accuracy != null &&
    prev.accuracy > 0 &&
    next.accuracy != null &&
    next.accuracy > Math.max(60, prev.accuracy * 3) &&
    phonePosUpdatedAt > 0 &&
    Date.now() - phonePosUpdatedAt < 30000
  ) {
    return
  }
  phonePos.value = next
  phonePosUpdatedAt = Date.now()
}

function stopPhonePositionWatch() {
  phoneWatchToken++
  stopPhoneWatch?.()
  stopPhoneWatch = null
}

async function startPhonePositionWatch() {
  const token = ++phoneWatchToken
  const stop = await watchPhonePosition((pos) => {
    if (token !== phoneWatchToken) return
    applyPhonePosition(pos)
  })
  if (token !== phoneWatchToken) {
    stop()
    return
  }
  stopPhoneWatch?.()
  stopPhoneWatch = stop
}

async function refreshPhonePosition(opts: { silent?: boolean; focus?: boolean } = {}) {
  if (locating.value) return
  locating.value = true
  try {
    // 先确认权限等级：完全未授权时弹出系统权限框，仅「大致位置」时保留提示
    const level = await ensureLocationPermission()
    phonePermission.value = level
    if (level === 'denied') {
      stopPhonePositionWatch()
      if (!opts.silent) showToast('未授予定位权限，请在系统设置中开启「精确位置」')
      return
    }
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
      showToast(
        level === 'coarse'
          ? '无法获取精确位置，请到系统设置将位置权限改为「精确位置」'
          : '无法获取手机定位，请检查定位权限是否开启',
      )
    }
    // 每次定位后重启持续监听，确保移动过程中蓝点与距离持续刷新
    void startPhonePositionWatch()
  } finally {
    locating.value = false
  }
}

/** 跳转系统应用设置页，引导用户将定位权限改为「精确位置」 */
async function openSystemSettings() {
  await hapticTap(settings.hapticEnabled)
  const opened = await openAppSettings()
  if (!opened) showToast('请到系统设置 > 应用 > 权限中开启「精确位置」')
}

function handleVisibilityChange() {
  if (document.visibilityState === 'visible') {
    refreshPhonePosition({ silent: true }).catch(() => undefined)
  }
}

async function locateMe() {
  await refreshPhonePosition()
}

async function refreshCurrentLocation() {
  await hapticTap(settings.hapticEnabled)
  await refreshPhonePosition({ focus: true })
}

async function findCar() {
  await runCommand({ action: 'findCar' }, { title: '寻车' })
}

// ── 远程寻车：长按防误触 ──
const {
  holding: findCarHolding,
  handlers: findCarHandlers,
  blockClick: findCarBlockClick,
} = useLongPress({
  duration: LONG_PRESS_MS,
  disabled: () => isBusy('findCar'),
  onTrigger: () => {
    void findCar()
  },
})

async function navigateToCar() {
  const loc = location.value
  if (!loc) return
  await hapticTap(settings.hapticEnabled)
  const ok = await openNavigation(
    loc.lat,
    loc.lng,
    loc.address || currentVehicle.value?.name || '车辆位置',
  )
  if (!ok) showToast('未找到可用的地图应用')
}

onMounted(async () => {
  if (!vehicle.status && !vehicle.loading) {
    vehicle.loadCurrent().catch(() => undefined)
  }
  // 位置需要单独拉取（OpenLinko 网关 / CarLinko 云端 / 奇瑞国内云端）
  if (
    vehicle.status &&
    !vehicle.status.location &&
    (settings.dataSource === 'openlinko' ||
      settings.dataSource === 'carlinko' ||
      settings.dataSource === 'chery-cn')
  ) {
    vehicle.refreshLocation().catch(() => undefined)
  }
  if (hasAmapKey.value && location.value) {
    initMap().catch(() => undefined)
  }
  // 自动获取手机当前定位并上图（失败静默，可点击地图右下角按钮重试）
  refreshPhonePosition({ silent: true }).catch(() => undefined)
  // 从后台回到前台时重新取位并恢复持续监听
  document.addEventListener('visibilitychange', handleVisibilityChange)
})
</script>

<style scoped>
.icon-btn.spinning .app-icon {
  animation: spin 0.9s linear infinite;
}

/* ---- 地图卡片 ---- */
.map-card {
  padding: 12px;
}

.map-canvas {
  position: relative;
  height: 200px;
  border-radius: var(--radius-md);
  overflow: hidden;
  background: var(--map-canvas-bg);
  border: 1px solid var(--line);
}

.map-grid {
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(var(--map-canvas-line) 1px, transparent 1px),
    linear-gradient(90deg, var(--map-canvas-line) 1px, transparent 1px);
  background-size: 34px 34px;
  mask-image: radial-gradient(circle at 50% 50%, #000 35%, transparent 92%);
  -webkit-mask-image: radial-gradient(circle at 50% 50%, #000 35%, transparent 92%);
}

.map-ring {
  position: absolute;
  top: 50%;
  left: 50%;
  border-radius: 50%;
  border: 1px solid rgba(var(--accent-rgb), 0.22);
  transform: translate(-50%, -50%);
}
.ring-1 {
  width: 84px;
  height: 84px;
}
.ring-2 {
  width: 150px;
  height: 150px;
  border-color: rgba(var(--accent-rgb), 0.14);
}
.ring-3 {
  width: 230px;
  height: 230px;
  border-color: rgba(var(--accent-rgb), 0.08);
}

.map-pin {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 46px;
  height: 46px;
  transform: translate(-50%, -50%);
  display: flex;
  align-items: center;
  justify-content: center;
}

.pin-body {
  position: relative;
  z-index: 1;
  width: 46px;
  height: 46px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--accent-ink);
  background: var(--accent-grad);
  box-shadow: var(--accent-glow);
}

.pin-pulse {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: rgba(var(--accent-rgb), 0.35);
  animation: pulse 2.2s ease-out infinite;
}

@keyframes pulse {
  0% {
    transform: scale(0.9);
    opacity: 0.75;
  }
  100% {
    transform: scale(2.2);
    opacity: 0;
  }
}

.map-badge {
  position: absolute;
  top: 10px;
  left: 10px;
  z-index: 4;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  color: var(--green);
  background: var(--map-badge-bg);
  border: 1px solid rgba(var(--green-rgb), 0.35);
  backdrop-filter: blur(8px);
}

.map-coord {
  position: absolute;
  top: 10px;
  right: 10px;
  z-index: 4;
  padding: 3px 8px;
  border-radius: 8px;
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  color: var(--text-2);
  background: var(--map-coord-bg);
  border: 1px solid var(--line);
  backdrop-filter: blur(8px);
}

.map-locate-btn {
  position: absolute;
  right: 10px;
  bottom: 10px;
  z-index: 5;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  padding: 0;
  border-radius: 50%;
  border: 1px solid var(--line);
  background: var(--map-coord-bg);
  color: var(--accent);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.32);
  backdrop-filter: blur(8px);
  cursor: pointer;
  transition: transform 0.14s ease;
}

.map-locate-btn:active {
  transform: scale(0.94);
}

.map-locate-btn:disabled {
  opacity: 0.7;
  cursor: default;
}

.map-phone-pin {
  position: absolute;
  z-index: 3;
  width: 18px;
  height: 18px;
  transform: translate(-50%, -50%);
  display: flex;
  align-items: center;
  justify-content: center;
}

.map-phone-pulse {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: rgba(59, 130, 246, 0.35);
  animation: pulse 2.2s ease-out infinite;
}

.map-phone-dot {
  position: relative;
  z-index: 1;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #3b82f6;
  border: 2px solid #fff;
  box-shadow: 0 2px 8px rgba(59, 130, 246, 0.55);
}

.map-address {
  display: flex;
  align-items: flex-start;
  gap: 11px;
  margin-top: 12px;
  padding: 4px 2px 2px;
}

.address-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 11px;
  background: var(--accent-soft);
  color: var(--accent);
  flex-shrink: 0;
}

.address-text {
  flex: 1;
  min-width: 0;
}

.address-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
  margin-top: 1px;
}

.address-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  padding: 0;
  border-radius: 12px;
  border: 1px solid rgba(59, 130, 246, 0.34);
  background: rgba(59, 130, 246, 0.1);
  color: #60a5fa;
  cursor: pointer;
}

.address-action:disabled {
  opacity: 0.6;
  cursor: default;
}

.address-action.spinning .app-icon {
  animation: amap-spin 0.9s linear infinite;
}

.address-action.walk {
  color: #60a5fa;
  background: rgba(59, 130, 246, 0.1);
  border-color: rgba(59, 130, 246, 0.34);
}

.address-action.walk.active {
  color: #ffffff;
  background: #3b82f6;
  border-color: #3b82f6;
  box-shadow: 0 4px 14px rgba(59, 130, 246, 0.38);
}

/* ---- 步行实时导航 ---- */
.walk-panel {
  margin-top: 12px;
  padding: 12px 13px;
  border-radius: 14px;
  border: 1px solid rgba(59, 130, 246, 0.34);
  background:
    radial-gradient(260px 120px at 100% 0%, rgba(59, 130, 246, 0.14), transparent 70%),
    var(--detail-bg);
  box-shadow: var(--neu-inset);
}

.walk-panel.arrived {
  border-color: rgba(var(--green-rgb), 0.4);
  background:
    radial-gradient(260px 120px at 100% 0%, rgba(var(--green-rgb), 0.14), transparent 70%),
    var(--detail-bg);
}

.walk-panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.walk-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #60a5fa;
  font-size: 12px;
  font-weight: 700;
}

.walk-panel.arrived .walk-title {
  color: var(--green);
}

.walk-exit {
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: rgba(var(--tint-rgb), 0.08);
  color: var(--text-2);
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
}

.walk-instruction {
  margin-top: 9px;
  font-size: 15px;
  font-weight: 700;
  line-height: 1.45;
  color: var(--text);
}

.walk-instruction.planning {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-2);
}

.walk-stats {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 12px;
  margin-top: 8px;
  font-size: 12px;
  color: var(--text-3);
}

.walk-stats strong {
  color: var(--text);
  font-size: 13px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.walk-rerouting {
  color: #60a5fa;
  font-size: 11px;
}

.walk-progress {
  height: 4px;
  margin-top: 10px;
  border-radius: 999px;
  background: rgba(59, 130, 246, 0.16);
  overflow: hidden;
}

.walk-progress span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: #3b82f6;
  transition: width 0.35s ease;
}

.walk-panel.arrived .walk-progress span {
  background: var(--green);
}

.walk-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 8px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--red);
}

.address-main {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.45;
}

.address-sub {
  margin-top: 2px;
  font-size: 11.5px;
  color: var(--text-3);
}

.map-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 30px 14px 22px;
  text-align: center;
}

.empty-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 56px;
  height: 56px;
  border-radius: 18px;
  background: rgba(var(--tint-rgb), 0.1);
  color: var(--text-3);
  margin-bottom: 4px;
}

.empty-title {
  font-size: 15px;
  font-weight: 700;
}

.empty-desc {
  margin: 0 0 8px;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--text-3);
  max-width: 300px;
}

/* ---- 高德地图 ---- */
.amap-wrap {
  position: relative;
  isolation: isolate;
  height: 240px;
  border-radius: var(--radius-md);
  overflow: hidden;
  border: 1px solid var(--line);
  background: var(--amap-bg);
}

.amap-wrap.expanded,
.map-canvas.expanded {
  height: 60vh;
  height: 60dvh;
}

.amap-container {
  width: 100%;
  height: 100%;
}

.amap-overlay {
  position: absolute;
  inset: 0;
  z-index: 20;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 9px;
  padding: 14px;
  text-align: center;
  font-size: 12px;
  color: var(--text-2);
  background: var(--amap-overlay-bg);
  backdrop-filter: blur(2px);
}

.amap-error-text {
  max-width: 260px;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--red);
}

.amap-error-actions {
  display: flex;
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
  border-width: 2px;
}

@keyframes amap-spin {
  to {
    transform: rotate(360deg);
  }
}

.amap-wrap .map-badge,
.amap-wrap .map-coord {
  z-index: 15;
}

.amap-wrap .map-locate-btn {
  z-index: 16;
}

.map-config-tip {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  margin-top: 10px;
  padding: 9px 12px;
  border-radius: var(--radius-sm);
  border: 1px dashed rgba(var(--accent-rgb), 0.35);
  background: rgba(var(--accent-rgb), 0.06);
  color: var(--accent);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

/* 地图内自定义标记（动态创建 DOM，需 :deep 穿透 scoped） */
.amap-wrap :deep(.car-marker) {
  position: relative;
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.amap-wrap :deep(.car-marker-pulse) {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: rgba(var(--accent-rgb), 0.35);
  animation: pulse 2.2s ease-out infinite;
}

.amap-wrap :deep(.car-marker-body) {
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

.amap-wrap :deep(.phone-marker) {
  position: relative;
  width: 34px;
  height: 34px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.amap-wrap :deep(.phone-marker-pulse) {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: rgba(59, 130, 246, 0.32);
  animation: pulse 2.2s ease-out infinite;
}

.amap-wrap :deep(.phone-marker-dot) {
  position: relative;
  z-index: 1;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  background: #3b82f6;
  border: 2px solid #fff;
  box-shadow: 0 2px 10px rgba(59, 130, 246, 0.6);
}

.amap-wrap :deep(.station-marker) {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
}

.amap-wrap :deep(.station-marker.selected)::before {
  content: '';
  position: absolute;
  inset: -4px;
  border-radius: 50%;
  border: 2px solid rgba(var(--accent-rgb), 0.85);
  background: rgba(var(--accent-rgb), 0.16);
  animation: station-ring 1.6s ease-out infinite;
  pointer-events: none;
}

@keyframes station-ring {
  0% {
    transform: scale(0.9);
    opacity: 0.9;
  }
  100% {
    transform: scale(1.9);
    opacity: 0;
  }
}

.amap-wrap :deep(.station-marker-body) {
  position: relative;
  z-index: 1;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 0;
  color: #1a1205;
  background: var(--amber);
  border: 2px solid rgba(255, 255, 255, 0.9);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.45);
  transition:
    transform 0.16s ease,
    box-shadow 0.16s ease;
}

.amap-wrap :deep(.station-marker.charge .station-marker-body) {
  color: #042018;
  background: var(--green);
}

.amap-wrap :deep(.station-marker.selected .station-marker-body) {
  transform: scale(1.35);
  box-shadow:
    0 0 0 4px rgba(var(--accent-rgb), 0.4),
    0 6px 18px rgba(0, 0, 0, 0.55);
}

/* ---- 附近加油站 / 充电站 ---- */
.nearby-card {
  padding: 14px;
}

.nearby-tabs {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
}

.nearby-tab {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 12px;
  border-radius: 14px;
  border: 1px solid var(--line);
  background: rgba(var(--tint-rgb), 0.06);
  box-shadow: var(--neu-shadow-sm);
  color: var(--text-2);
  cursor: pointer;
  text-align: left;
}

.nearby-tab:disabled {
  opacity: 0.6;
}

.nearby-tab-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 11px;
  flex-shrink: 0;
  background: rgba(var(--tint-rgb), 0.1);
}

.nearby-tab.fuel .nearby-tab-icon {
  color: var(--amber);
  background: var(--amber-soft);
}

.nearby-tab.charge .nearby-tab-icon {
  color: var(--green);
  background: var(--green-soft);
}

.nearby-tab-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.nearby-tab-text strong {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--text);
}

.nearby-tab-text small {
  font-size: 10.5px;
  color: var(--text-3);
  white-space: nowrap;
}

.nearby-tab.active {
  border-color: rgba(var(--accent-rgb), 0.42);
  background: linear-gradient(150deg, rgba(var(--accent-rgb), 0.2), rgba(var(--accent-rgb), 0.06));
  box-shadow: var(--neu-inset);
}

.nearby-tab.fuel.active {
  border-color: rgba(var(--amber-rgb), 0.45);
  background: linear-gradient(150deg, rgba(var(--amber-rgb), 0.2), rgba(var(--amber-rgb), 0.05));
}

.nearby-tab.charge.active {
  border-color: rgba(var(--green-rgb), 0.45);
  background: linear-gradient(150deg, rgba(var(--green-rgb), 0.2), rgba(var(--green-rgb), 0.05));
}

.nearby-state {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin-top: 12px;
  padding: 18px 12px;
  border-radius: var(--radius-sm);
  background: rgba(var(--tint-rgb), 0.05);
  box-shadow: var(--neu-inset);
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--text-2);
  text-align: center;
}

.nearby-state.column {
  flex-direction: column;
}

.nearby-state.error {
  color: var(--red);
  background: var(--red-soft);
}

.station-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 14px 2px 8px;
  font-size: 11.5px;
  color: var(--text-3);
}

.station-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 288px;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}

.station-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 10px 11px;
  border-radius: 13px;
  border: 1px solid var(--line);
  background: rgba(var(--tint-rgb), 0.05);
  box-shadow: var(--neu-shadow-sm);
  color: var(--text);
  cursor: pointer;
  text-align: left;
  flex-shrink: 0;
}

.station-item.selected {
  border-color: rgba(var(--accent-rgb), 0.45);
  background: rgba(var(--accent-rgb), 0.09);
  box-shadow: var(--neu-inset);
}

.station-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 11px;
  flex-shrink: 0;
}

.station-icon.fuel {
  color: var(--amber);
  background: var(--amber-soft);
}

.station-icon.charge {
  color: var(--green);
  background: var(--green-soft);
}

.station-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  min-width: 0;
}

.station-name {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.4;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.station-addr {
  font-size: 11px;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.station-side {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 3px;
  flex-shrink: 0;
  color: var(--text-3);
}

.station-dist-row {
  display: flex;
  align-items: center;
  gap: 2px;
}

.station-price {
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 700;
  line-height: 1.5;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.station-price.fuel {
  color: var(--amber);
  background: var(--amber-soft);
  border: 1px solid rgba(var(--amber-rgb), 0.35);
}

.station-price.charge {
  color: var(--green);
  background: var(--green-soft);
  border: 1px solid rgba(var(--green-rgb), 0.35);
}

.station-dist {
  font-size: 12px;
  font-weight: 700;
  color: var(--text-2);
  font-variant-numeric: tabular-nums;
}

/* ---- 站点详情 ---- */
.station-detail {
  margin-top: 12px;
  padding: 13px;
  border-radius: 14px;
  border: 1px solid rgba(var(--accent-rgb), 0.3);
  background:
    radial-gradient(240px 120px at 100% 0%, rgba(var(--accent-rgb), 0.1), transparent 70%),
    var(--detail-bg);
  box-shadow: var(--neu-inset);
}

.station-detail-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.station-detail-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  min-width: 0;
}

.station-detail-name {
  font-size: 14.5px;
  font-weight: 700;
  line-height: 1.4;
  word-break: break-word;
}

.station-detail-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 9px;
  border: 1px solid var(--line);
  background: rgba(var(--tint-rgb), 0.08);
  color: var(--text-2);
  flex-shrink: 0;
  cursor: pointer;
}

.station-detail-rows {
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin-top: 11px;
}

.station-detail-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  font-size: 12.5px;
  line-height: 1.55;
}

.sd-label {
  flex-shrink: 0;
  width: 44px;
  color: var(--text-3);
}

.sd-value {
  flex: 1;
  min-width: 0;
  color: var(--text);
  word-break: break-word;
}

.sd-value.accent {
  color: var(--accent);
  font-weight: 600;
}

.route-result {
  margin-top: 11px;
  padding: 10px 12px;
  border-radius: 12px;
  background: rgba(var(--accent-rgb), 0.1);
  border: 1px solid rgba(var(--accent-rgb), 0.24);
}

.route-main {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.route-dist {
  font-size: 18px;
  font-weight: 800;
  color: var(--accent);
  font-variant-numeric: tabular-nums;
}

.route-time {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text);
}

.route-sub {
  margin-top: 3px;
  font-size: 11px;
  color: var(--text-3);
}

.route-error {
  margin-top: 10px;
  padding: 9px 12px;
  border-radius: 12px;
  background: var(--red-soft);
  color: var(--red);
  font-size: 12px;
  line-height: 1.5;
}

.station-actions {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  margin-top: 13px;
}

.station-replan {
  font-size: 12px;
}

/* ---- 快捷操作 ---- */
.action-row {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
  margin-top: 12px;
}

.action-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  padding: 14px 6px;
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: var(--bg-card);
  color: var(--text);
  cursor: pointer;
}

.action-btn:disabled {
  opacity: 0.45;
}

/* 长按模式：按住时底部进度条，普通点击不触发 */
.action-btn.long-press {
  position: relative;
  overflow: hidden;
  touch-action: pan-y;
  -webkit-touch-callout: none;
  -webkit-user-select: none;
  user-select: none;
}

.action-btn.long-press.holding {
  border-color: rgba(var(--amber-rgb), 0.55);
}

.action-btn.long-press.holding::after {
  content: '';
  position: absolute;
  left: 0;
  bottom: 0;
  width: 100%;
  height: 3px;
  background: linear-gradient(90deg, var(--amber), var(--green));
  transform-origin: left center;
  animation: hold-btn-fill 650ms linear forwards;
}

@keyframes hold-btn-fill {
  from {
    transform: scaleX(0);
  }
  to {
    transform: scaleX(1);
  }
}

.action-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: 13px;
  background: rgba(var(--tint-rgb), 0.1);
  color: var(--text-2);
}

.action-icon.accent {
  background: var(--accent-soft);
  color: var(--accent);
}
.action-icon.amber {
  background: var(--amber-soft);
  color: var(--amber);
}
.action-icon.green {
  background: var(--green-soft);
  color: var(--green);
}
.action-icon.walk {
  background: rgba(59, 130, 246, 0.14);
  color: #60a5fa;
}

.action-btn.walking {
  border-color: rgba(59, 130, 246, 0.5);
  background: rgba(59, 130, 246, 0.08);
}

.action-label {
  font-size: 12px;
  font-weight: 600;
}

/* ---- 距离卡片 ---- */
.distance-card {
  padding: 16px;
  background:
    radial-gradient(260px 140px at 0% 0%, rgba(var(--accent-rgb), 0.09), transparent 70%),
    var(--bg-card);
}

.distance-main {
  display: flex;
  align-items: baseline;
  gap: 4px;
  line-height: 1;
}

.distance-num {
  font-size: 40px;
  font-weight: 800;
  letter-spacing: -1px;
  font-variant-numeric: tabular-nums;
  background: var(--accent-text-grad);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}

.distance-unit {
  font-size: 15px;
  font-weight: 700;
  color: var(--text-2);
}

.distance-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--line);
}

.distance-desc {
  font-size: 12px;
  color: var(--text-3);
}

.distance-accuracy {
  color: var(--text-3);
  opacity: 0.85;
}

.permission-hint {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 10px;
  padding: 8px 10px;
  border-radius: 10px;
  background: var(--amber-soft);
  color: var(--amber);
  font-size: 12px;
  line-height: 1.4;
}

.text-btn {
  border: none;
  background: none;
  padding: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--accent);
  cursor: pointer;
  white-space: nowrap;
}
.text-btn:disabled {
  opacity: 0.5;
}

.distance-empty {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 14px;
}

.distance-emoji {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: 14px;
  background: rgba(var(--tint-rgb), 0.1);
  color: var(--text-2);
  flex-shrink: 0;
}

.distance-empty-title {
  font-size: 13.5px;
  font-weight: 600;
}

.distance-empty-sub {
  margin-top: 2px;
  font-size: 11.5px;
  color: var(--text-3);
}

/* ---- 位置详情 ---- */
.detail-card {
  padding: 6px 16px;
}

.detail-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 11px 0;
  font-size: 13px;
}
.detail-row + .detail-row {
  border-top: 1px solid var(--line);
}

.detail-label {
  color: var(--text-3);
  font-size: 12px;
}

.detail-value {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  text-align: right;
  word-break: break-all;
}

.foot-note {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 16px 4px 0;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--text-3);
}
</style>
