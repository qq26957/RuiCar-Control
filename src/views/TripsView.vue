<template>
  <div class="page trips-page">
    <header class="page-header trips-header">
      <div class="header-left">
        <button type="button" class="icon-btn" aria-label="返回首页" @click="goBack">
          <AppIcon name="chevronLeft" :size="20" />
        </button>
        <div class="header-text">
          <h1>行驶记录</h1>
          <div class="sub ellipsis">
            {{ settings.vehicleDisplayName(currentVehicle) }}
            <template v-if="currentVehicle?.plate"> · {{ currentVehicle.plate }}</template>
          </div>
        </div>
      </div>
      <button
        type="button"
        class="icon-btn"
        :class="{ spinning: activeRefreshing }"
        aria-label="刷新"
        @click="refreshActive"
      >
        <AppIcon name="refresh" :size="19" />
      </button>
    </header>

    <!-- 顶部 Tab -->
    <div class="segmented tabs" role="tablist">
      <button
        type="button"
        role="tab"
        class="seg-btn"
        :class="{ active: tab === 'trips' }"
        :aria-selected="tab === 'trips'"
        @click="switchTab('trips')"
      >
        <AppIcon name="history" :size="15" />
        行驶记录
      </button>
      <button
        type="button"
        role="tab"
        class="seg-btn"
        :class="{ active: tab === 'stats' }"
        :aria-selected="tab === 'stats'"
        @click="switchTab('stats')"
      >
        <AppIcon name="calendar" :size="15" />
        行驶统计
      </button>
    </div>

    <!-- ==================== 行驶记录 ==================== -->
    <template v-if="tab === 'trips'">
      <div v-if="!tripsSupported" class="card state-card">
        <span class="state-icon"><AppIcon name="info" :size="24" /></span>
        <div class="state-title">当前数据源暂不支持行驶记录查询</div>
        <p class="state-desc">
          当前为「{{ settings.sourceMeta.name }}」，请切换为「奇瑞汽车直连（国内）」或「演示模式」后再试。
        </p>
      </div>

      <template v-else>
        <!-- 近 7 天小日历 -->
        <div class="card calendar-card">
          <div class="calendar-head">
            <span class="calendar-title">
              <AppIcon name="calendar" :size="14" />
              近 7 天
            </span>
            <span class="calendar-hint">
              7 天合计
              <strong class="calendar-total">{{ tripsLoading && !tripsLoaded ? '--' : formatNumber(weekTotalKm, 1) }}</strong>
              km
            </span>
          </div>
          <div class="calendar-grid" role="group" aria-label="近 7 天日期选择">
            <button
              v-for="day in calendarDays"
              :key="day.key"
              type="button"
              class="cal-day pressable"
              :class="{ selected: day.key === selectedDate, today: day.isToday }"
              :aria-label="`${formatDateCN(day.key, true)}${day.hasTrips ? '，有行驶记录' : ''}`"
              :aria-pressed="day.key === selectedDate"
              @click="selectDate(day.key)"
            >
              <span class="cal-week">{{ day.weekday }}</span>
              <span class="cal-num">{{ day.dayNum }}</span>
              <span class="day-dot" :class="{ on: day.hasTrips }" />
            </button>
          </div>
        </div>

        <!-- 当天汇总 -->
        <div class="card day-summary">
          <div class="summary-left">
            <div class="summary-date">{{ selectedDateLabel }}</div>
            <div class="summary-sub">
              <template v-if="tripsLoading && !tripsLoaded">正在查询行驶记录...</template>
              <template v-else-if="tripsError && !tripsLoaded">查询失败</template>
              <template v-else-if="dayTrips.length">
                共 {{ realTripCount }} 段行程<template v-if="hasSummaryOnly"> · 含云端当日汇总</template>
              </template>
              <template v-else>当天暂无行驶记录</template>
            </div>
          </div>
          <div class="summary-right">
            <span class="summary-num">{{ tripsLoading && !tripsLoaded ? '--' : formatNumber(dayTotalKm, 1) }}</span>
            <span class="summary-unit">km</span>
          </div>
        </div>

        <!-- 加载中 -->
        <div v-if="tripsLoading && !tripsLoaded" class="timeline">
          <div v-for="n in 2" :key="n" class="timeline-item">
            <div class="rail"><span class="rail-dot muted-dot" /></div>
            <div class="trip-card">
              <div class="skeleton" style="height: 18px; width: 55%" />
              <div class="skeleton" style="height: 14px; width: 85%; margin-top: 12px" />
              <div class="skeleton" style="height: 14px; width: 70%; margin-top: 8px" />
            </div>
          </div>
        </div>

        <!-- 查询失败 -->
        <div v-else-if="tripsError && !tripsLoaded" class="card state-card">
          <span class="state-icon error"><AppIcon name="info" :size="24" /></span>
          <div class="state-title">行驶记录查询失败</div>
          <p class="state-desc">{{ tripsError }}</p>
          <van-button size="small" round type="primary" :loading="tripsLoading" @click="loadTrips(true)">
            重新查询
          </van-button>
        </div>

        <!-- 当天无记录 -->
        <div v-else-if="!dayTrips.length" class="card state-card">
          <span class="state-icon"><AppIcon name="car" :size="24" /></span>
          <div class="state-title">当天没有行驶记录</div>
          <p class="state-desc">
            {{ selectedDate === todayKey ? '今天还没有开始行驶，可点击日历查看其他日期。' : '点击上方日历可查看其他日期的行驶记录。' }}
          </p>
        </div>

        <!-- 时间线 -->
        <div v-else class="timeline">
          <div v-for="(trip, i) in dayTrips" :key="trip.id" class="timeline-item">
            <div class="rail">
              <span class="rail-dot" :class="{ summary: trip.summaryOnly }" />
              <span v-if="i < dayTrips.length - 1" class="rail-line" />
            </div>
            <div class="trip-card">
              <div class="trip-head">
                <span class="trip-time">{{ tripTimeText(trip) }}</span>
                <span class="trip-dist">
                  <b>{{ formatNumber(trip.distanceKm, 1) }}</b>
                  <i>km</i>
                </span>
              </div>

              <div v-if="trip.summaryOnly" class="trip-summary-note">
                云端仅返回当日汇总里程，暂无起止时间与地点明细。
              </div>

              <div v-else class="trip-places">
                <div class="trip-place">
                  <span class="place-dot start" />
                  <div class="place-text">
                    <span class="place-label">起点</span>
                    <span class="place-name">{{ placeText(trip, 'start') }}</span>
                  </div>
                </div>
                <div class="trip-place">
                  <span class="place-dot end" />
                  <div class="place-text">
                    <span class="place-label">终点</span>
                    <span class="place-name">{{ placeText(trip, 'end') }}</span>
                  </div>
                </div>
              </div>

              <div v-if="!trip.summaryOnly" class="trip-tags">
                <span v-if="tripDurationMin(trip) !== null" class="pill">
                  用时 {{ tripDurationMin(trip) }} 分钟
                </span>
                <span v-if="trip.evDistanceKm !== null && trip.evDistanceKm !== undefined" class="pill accent">
                  纯电 {{ formatNumber(trip.evDistanceKm, 1) }} km
                </span>
                <span
                  v-if="trip.fuelDistanceKm !== null && trip.fuelDistanceKm !== undefined"
                  class="pill amber"
                >
                  燃油 {{ formatNumber(trip.fuelDistanceKm, 1) }} km
                </span>
              </div>
            </div>
          </div>
        </div>

        <p class="foot-note">
          <AppIcon name="shield" :size="13" />
          行驶记录来自云端行程接口（近 7 天）；地点为车辆上报的起止坐标，原生端会尝试解析为中文地址，解析失败时展示坐标。
        </p>
      </template>
    </template>

    <!-- ==================== 行驶统计 ==================== -->
    <template v-else>
      <!-- 总里程 / 纯电 / 混动 -->
      <template v-if="!statsSupported">
        <div class="card stats-hero">
          <div class="hero-label">历史总行驶里程</div>
          <div class="hero-value">
            <span class="hero-num">{{ formatNumber(fallbackTotalKm, 1) }}</span>
            <span class="hero-unit">km</span>
          </div>
          <div class="hero-hint">当前数据源不支持历史里程细分统计，以下为车况中的当前总里程。</div>
        </div>
        <div class="card state-card compact">
          <span class="state-icon"><AppIcon name="info" :size="22" /></span>
          <div class="state-title">暂不支持纯电 / 混动里程统计</div>
          <p class="state-desc">
            当前为「{{ settings.sourceMeta.name }}」，请切换为「奇瑞汽车直连（国内）」或「演示模式」后查看完整统计。
          </p>
        </div>
      </template>

      <template v-else>
        <div v-if="statsLoading && !stats" class="card stats-hero">
          <div class="skeleton" style="height: 14px; width: 40%" />
          <div class="skeleton" style="height: 44px; width: 62%; margin-top: 14px" />
          <div class="skeleton" style="height: 12px; width: 55%; margin-top: 14px" />
        </div>

        <div v-else-if="statsError && !stats" class="card state-card">
          <span class="state-icon error"><AppIcon name="info" :size="24" /></span>
          <div class="state-title">行驶统计查询失败</div>
          <p class="state-desc">{{ statsError }}</p>
          <van-button size="small" round type="primary" :loading="statsLoading" @click="loadStats(true)">
            重新查询
          </van-button>
        </div>

        <template v-else-if="stats">
          <div class="card stats-hero">
            <div class="hero-label">历史总行驶里程</div>
            <div class="hero-value">
              <span class="hero-num">{{ formatNumber(stats.totalKm, 1) }}</span>
              <span class="hero-unit">km</span>
            </div>
            <div class="hero-hint">
              查询于 {{ formatRelative(stats.updatedAt) }} · 总里程来自车辆实时车况
            </div>
          </div>

          <div class="stats-grid">
            <div class="stats-tile ev">
              <div class="tile-head">
                <span class="tile-icon accent"><AppIcon name="bolt" :size="15" /></span>
                <span class="tile-label">纯电里程</span>
              </div>
              <div class="tile-value">
                <b>{{ formatNumber(displayEvKm, 1) }}</b>
                <span>km</span>
              </div>
              <template v-if="evShare !== null">
                <div class="share-row">
                  <span>占总里程 {{ evShare }}%<template v-if="evIsManual"> · 手动录入</template></span>
                </div>
                <div class="share-track">
                  <span class="share-fill accent-fill" :style="{ width: `${evShare}%` }" />
                </div>
              </template>
              <div v-else class="tile-hint">{{ evIsManual ? '手动录入' : '云端未上报该字段' }}</div>
            </div>

            <div class="stats-tile hybrid">
              <div class="tile-head">
                <span class="tile-icon amber"><AppIcon name="fuel" :size="15" /></span>
                <span class="tile-label">混动里程</span>
              </div>
              <div class="tile-value">
                <b>{{ formatNumber(displayHybridKm, 1) }}</b>
                <span>km</span>
              </div>
              <template v-if="hybridShare !== null">
                <div class="share-row">
                  <span>占总里程 {{ hybridShare }}%<template v-if="hybridIsManual"> · 手动录入</template></span>
                </div>
                <div class="share-track">
                  <span class="share-fill amber-fill" :style="{ width: `${hybridShare}%` }" />
                </div>
              </template>
              <div v-else class="tile-hint">{{ hybridIsManual ? '手动录入' : '云端未上报该字段' }}</div>
            </div>
          </div>

          <!-- 纯电 / 混动里程手动录入（云端未上报时使用车机显示值） -->
          <div v-if="needsMileageInput" class="card maint-card mileage-card">
            <div class="maint-head">
              <span class="maint-icon"><AppIcon name="bolt" :size="17" /></span>
              <div class="maint-title-box">
                <div class="maint-title">纯电 / 混动里程</div>
                <div class="maint-sub">云端未上报，可录入车机仪表显示值</div>
              </div>
              <button
                v-if="localMileage && !editingMileage"
                type="button"
                class="text-btn"
                @click="startEditMileage"
              >
                修改
              </button>
            </div>

            <template v-if="editingMileage">
              <div v-if="cloudEvKm === null" class="maint-input-row">
                <input
                  v-model="evInput"
                  class="maint-input"
                  type="text"
                  inputmode="decimal"
                  placeholder="车机显示的纯电里程"
                  maxlength="10"
                  aria-label="纯电里程（km）"
                  @keyup.enter="saveMileage"
                />
                <span class="maint-input-unit">km</span>
              </div>
              <div v-if="cloudHybridKm === null" class="maint-input-row">
                <input
                  v-model="hybridInput"
                  class="maint-input"
                  type="text"
                  inputmode="decimal"
                  placeholder="车机显示的混动里程"
                  maxlength="10"
                  aria-label="混动里程（km）"
                  @keyup.enter="saveMileage"
                />
                <span class="maint-input-unit">km</span>
              </div>
              <p class="maint-tip">
                可只填一项，另一项会按总里程自动计算；仅保存在本机，除非清除应用数据，否则不会删除。
              </p>
              <div class="maint-actions">
                <van-button size="small" round :disabled="savingMileage" @click="cancelEditMileage">
                  取消
                </van-button>
                <van-button size="small" round type="primary" :loading="savingMileage" @click="saveMileage">
                  保存到本机
                </van-button>
              </div>
            </template>

            <template v-else-if="localMileage">
              <div class="mileage-values">
                <div class="mileage-value-item ev">
                  <span class="mileage-cap">纯电里程</span>
                  <span class="maint-num">{{ formatNumber(displayEvKm, 1) }}</span>
                  <span class="maint-unit">km</span>
                </div>
                <div class="mileage-value-item hybrid">
                  <span class="mileage-cap">混动里程</span>
                  <span class="maint-num">{{ formatNumber(displayHybridKm, 1) }}</span>
                  <span class="maint-unit">km</span>
                </div>
              </div>
              <div class="maint-meta">
                <span class="pill accent">手动录入</span>
                <span class="maint-date">
                  保存于 {{ formatDateFullCN(toDateKey(localMileage.savedAt)) }}
                </span>
              </div>
              <p class="maint-tip">已保存在本机，只有清除应用数据才会删除。</p>
            </template>

            <template v-else>
              <div class="maint-empty">
                <div class="maint-empty-title">未查询到纯电 / 混动累计里程</div>
                <p class="maint-empty-desc">
                  云端车况与行程接口未返回这两项累计里程，而车机仪表上有显示，可手动录入车机数值，记录仅保存在本机。
                </p>
                <van-button size="small" round type="primary" @click="startEditMileage">
                  手动录入
                </van-button>
              </div>
            </template>
          </div>
        </template>
      </template>

      <!-- 上次保养里程（与「我的 → 汽车保养」共用同一份保养记录） -->
      <div class="card maint-card">
        <div class="maint-head">
          <span class="maint-icon"><AppIcon name="wrench" :size="17" /></span>
          <div class="maint-title-box">
            <div class="maint-title">上次保养里程</div>
            <div class="maint-sub">用于估算下次保养周期</div>
          </div>
          <button
            v-if="latestMaintenance && !editingMaintenance"
            type="button"
            class="text-btn"
            @click="startEditMaintenance"
          >
            修改
          </button>
        </div>

        <!-- 手动录入（编辑中） -->
        <template v-if="editingMaintenance">
          <div class="maint-input-row">
            <input
              v-model="maintenanceInput"
              class="maint-input"
              type="text"
              inputmode="decimal"
              placeholder="请输入上次保养时的仪表里程"
              maxlength="10"
              aria-label="上次保养里程（km）"
              @keyup.enter="saveMaintenance"
            />
            <span class="maint-input-unit">km</span>
          </div>
          <div class="maint-actions">
            <van-button size="small" round :disabled="savingMaintenance" @click="cancelEditMaintenance">
              取消
            </van-button>
            <van-button size="small" round type="primary" :loading="savingMaintenance" @click="saveMaintenance">
              保存到本机
            </van-button>
          </div>
          <p class="maint-tip">保存后将同步到「我的 → 汽车保养」，仅保存在本机。</p>
        </template>

        <!-- 已有保养记录 -->
        <template v-else-if="latestMaintenance">
          <div class="maint-value">
            <span class="maint-num">{{ formatNumber(latestMaintenance.odometerKm, 1) }}</span>
            <span class="maint-unit">km</span>
          </div>
          <div class="maint-meta">
            <span class="pill" :class="maintenanceSourcePillClass">
              {{ maintenanceSourceLabel(latestMaintenance.source) }}
            </span>
            <span class="maint-date">
              {{ formatDateFullCN(latestMaintenance.dateKey) }}
            </span>
          </div>
          <p class="maint-tip">与「我的 → 汽车保养」同步，已保存在本机，清除应用数据后才会删除。</p>
        </template>

        <!-- 云端查不到且本地无记录 -->
        <template v-else>
          <div class="maint-empty">
            <div class="maint-empty-title">未查询到保养里程记录</div>
            <p class="maint-empty-desc">
              云端车况未返回保养里程，可手动录入上次保养时的仪表里程，保存后会同步到「我的 → 汽车保养」。
            </p>
            <van-button size="small" round type="primary" @click="startEditMaintenance">
              手动录入
            </van-button>
          </div>
        </template>
      </div>

      <p class="foot-note">
        <AppIcon name="shield" :size="13" />
        总里程取自车辆实时车况；纯电 / 混动里程取决于云端车况是否上报对应字段，未上报时可手动录入车机显示值；
        保养记录与「我的 → 汽车保养」共用同一份数据，与手动录入的里程均仅存本机，清除应用数据后才会删除。
      </p>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { showToast } from 'vant'
import AppIcon from '@/components/AppIcon.vue'
import { hapticSuccess, hapticTap, isNative, reverseGeocode } from '@/services/native'
import { useMaintenanceStore } from '@/stores/maintenance'
import { useSessionStore } from '@/stores/session'
import { useSettingsStore } from '@/stores/settings'
import { useVehicleStore } from '@/stores/vehicle'
import type { MaintenanceRecord } from '@/services/maintenance-policy'
import type { TripRecord, TripStats } from '@/types/vehicle'
import {
  addDays,
  formatClock,
  formatDateCN,
  formatDateFullCN,
  formatNumber,
  parseDateKey,
  toDateKey,
  weekdayLabel,
} from '@/utils/dates'
import { formatRelative } from '@/utils/format'
import { storage } from '@/utils/storage'

type TabKey = 'trips' | 'stats'

interface CalendarDay {
  key: string
  weekday: string
  dayNum: number
  isToday: boolean
  hasTrips: boolean
}

interface LocalMileage {
  evKm: number | null
  hybridKm: number | null
  savedAt: number
}

const router = useRouter()
const session = useSessionStore()
const settings = useSettingsStore()
const vehicleStore = useVehicleStore()
const maintenanceStore = useMaintenanceStore()

const currentVehicle = computed(() => session.currentVehicle)
const adapter = computed(() => session.adapter)
const tripsSupported = computed(() => typeof adapter.value.getTrips === 'function')
const statsSupported = computed(() => typeof adapter.value.getTripStats === 'function')

/* ------------------------------ 通用 / Tab ------------------------------ */

const tab = ref<TabKey>('trips')
const todayKey = ref(toDateKey(new Date()))

const activeRefreshing = computed(() =>
  tab.value === 'trips' ? tripsLoading.value : statsLoading.value,
)

function goBack() {
  hapticTap(settings.hapticEnabled)
  router.replace('/home')
}

function switchTab(next: TabKey) {
  if (tab.value === next) return
  hapticTap(settings.hapticEnabled)
  tab.value = next
  if (next === 'trips') loadTrips()
  else loadStats()
}

async function refreshActive() {
  await hapticTap(settings.hapticEnabled)
  if (tab.value === 'trips') await loadTrips(true)
  else await loadStats(true)
}

/* ------------------------------ 行驶记录 ------------------------------ */

const trips = ref<TripRecord[]>([])
const tripsLoading = ref(false)
const tripsLoaded = ref(false)
const tripsError = ref('')
const selectedDate = ref(todayKey.value)
const placeMap = reactive<Record<string, string>>({})
const geoRequested = new Set<string>()

const calendarDays = computed<CalendarDay[]>(() => {
  const base = parseDateKey(todayKey.value)
  if (!base) return []
  const datesWithTrips = new Set(trips.value.map((t) => t.date))
  const out: CalendarDay[] = []
  for (let i = 6; i >= 0; i--) {
    const d = addDays(base, -i)
    const key = toDateKey(d)
    out.push({
      key,
      weekday: key === todayKey.value ? '今天' : `周${weekdayLabel(d)}`,
      dayNum: d.getDate(),
      isToday: key === todayKey.value,
      hasTrips: datesWithTrips.has(key),
    })
  }
  return out
})

const weekTotalKm = computed(() => {
  const keys = new Set(calendarDays.value.map((d) => d.key))
  const sum = trips.value.reduce((acc, t) => (keys.has(t.date) ? acc + t.distanceKm : acc), 0)
  return Math.round(sum * 10) / 10
})

const selectedDateLabel = computed(() => formatDateCN(selectedDate.value, true))

const dayTrips = computed<TripRecord[]>(() => {
  const list = trips.value.filter((t) => t.date === selectedDate.value)
  return [...list].sort((a, b) => {
    if (!!a.summaryOnly !== !!b.summaryOnly) return a.summaryOnly ? 1 : -1
    return (a.startTime ?? 0) - (b.startTime ?? 0)
  })
})

const dayTotalKm = computed(() => {
  const sum = dayTrips.value.reduce((acc, t) => acc + t.distanceKm, 0)
  return Math.round(sum * 10) / 10
})

const hasSummaryOnly = computed(() => dayTrips.value.some((t) => t.summaryOnly))
const realTripCount = computed(
  () => dayTrips.value.filter((t) => !t.summaryOnly).length || dayTrips.value.length,
)

function selectDate(key: string) {
  if (selectedDate.value === key) return
  hapticTap(settings.hapticEnabled)
  selectedDate.value = key
}

function tripTimeText(trip: TripRecord): string {
  if (trip.summaryOnly) return '当日汇总'
  const start = trip.startTime ? formatClock(trip.startTime) : '--:--'
  const end = trip.endTime ? formatClock(trip.endTime) : '--:--'
  return `${start} - ${end}`
}

function tripDurationMin(trip: TripRecord): number | null {
  if (!trip.startTime || !trip.endTime || trip.endTime <= trip.startTime) return null
  return Math.max(1, Math.round((trip.endTime - trip.startTime) / 60000))
}

function placeKey(lat?: number | null, lng?: number | null): string {
  if (lat === null || lat === undefined || lng === null || lng === undefined) return ''
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return ''
  return `${lat.toFixed(6)},${lng.toFixed(6)}`
}

function placeText(trip: TripRecord, side: 'start' | 'end'): string {
  const addr = side === 'start' ? trip.startAddress : trip.endAddress
  if (addr) return addr
  const lat = side === 'start' ? trip.startLat : trip.endLat
  const lng = side === 'start' ? trip.startLng : trip.endLng
  const key = placeKey(lat, lng)
  if (!key) return '未上报位置'
  if (placeMap[key]) return placeMap[key]
  return `${(lat as number).toFixed(6)}, ${(lng as number).toFixed(6)}`
}

/** 原生端：对缺少地址的起止坐标做逆地理编码（Web 端自动跳过） */
async function resolveMissingPlaces(records: TripRecord[]) {
  if (!isNative()) return
  const pending: Array<{ key: string; lat: number; lng: number }> = []
  for (const trip of records) {
    if (trip.summaryOnly) continue
    const sides = [
      { addr: trip.startAddress, lat: trip.startLat, lng: trip.startLng },
      { addr: trip.endAddress, lat: trip.endLat, lng: trip.endLng },
    ]
    for (const side of sides) {
      if (side.addr) continue
      const key = placeKey(side.lat, side.lng)
      if (!key || geoRequested.has(key) || placeMap[key]) continue
      geoRequested.add(key)
      pending.push({ key, lat: side.lat as number, lng: side.lng as number })
    }
  }
  for (const item of pending.slice(0, 10)) {
    const addr = await reverseGeocode(item.lat, item.lng)
    if (addr) placeMap[item.key] = addr
  }
}

async function loadTrips(force = false) {
  const vehicle = currentVehicle.value
  const activeAdapter = adapter.value
  if (!vehicle || typeof activeAdapter.getTrips !== 'function') return
  if (tripsLoading.value) return
  if (tripsLoaded.value && !force) return
  tripsLoading.value = true
  tripsError.value = ''
  const now = new Date()
  todayKey.value = toDateKey(now)
  const startDate = toDateKey(addDays(now, -6))
  const endDate = todayKey.value
  if (selectedDate.value < startDate || selectedDate.value > endDate) {
    selectedDate.value = endDate
  }
  try {
    const list = await activeAdapter.getTrips(vehicle, startDate, endDate)
    trips.value = list
    tripsLoaded.value = true
  } catch (err: any) {
    tripsError.value = err?.message ?? '行驶记录查询失败，请稍后重试'
  } finally {
    tripsLoading.value = false
  }
}

/* ------------------------------ 行驶统计 ------------------------------ */

const stats = ref<TripStats | null>(null)
const statsLoading = ref(false)
const statsLoaded = ref(false)
const statsError = ref('')

const fallbackTotalKm = computed(() => vehicleStore.status?.odometerKm ?? null)

function sharePercent(
  part: number | null | undefined,
  total: number | null | undefined,
): number | null {
  if (part === null || part === undefined || total === null || total === undefined) return null
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return null
  const pct = (part / total) * 100
  if (!Number.isFinite(pct)) return null
  return Math.round(Math.max(0, Math.min(100, pct)))
}

const localMileage = ref<LocalMileage | null>(null)
const cloudEvKm = computed(() => stats.value?.evKm ?? null)
const cloudHybridKm = computed(() => stats.value?.hybridKm ?? null)
const displayEvKm = computed<number | null>(() => cloudEvKm.value ?? localMileage.value?.evKm ?? null)
const displayHybridKm = computed<number | null>(
  () => cloudHybridKm.value ?? localMileage.value?.hybridKm ?? null,
)
const evIsManual = computed(() => cloudEvKm.value === null && localMileage.value?.evKm != null)
const hybridIsManual = computed(
  () => cloudHybridKm.value === null && localMileage.value?.hybridKm != null,
)
const needsMileageInput = computed(() => cloudEvKm.value === null || cloudHybridKm.value === null)

const evShare = computed(() => sharePercent(displayEvKm.value, stats.value?.totalKm))
const hybridShare = computed(() => sharePercent(displayHybridKm.value, stats.value?.totalKm))

async function loadStats(force = false) {
  const vehicle = currentVehicle.value
  const activeAdapter = adapter.value
  if (!vehicle || typeof activeAdapter.getTripStats !== 'function') return
  if (statsLoading.value) return
  if (statsLoaded.value && !force) return
  statsLoading.value = true
  statsError.value = ''
  try {
    stats.value = await activeAdapter.getTripStats(vehicle)
    statsLoaded.value = true
    await syncCloudMaintenance()
  } catch (err: any) {
    statsError.value = err?.message ?? '行驶统计查询失败，请稍后重试'
  } finally {
    statsLoading.value = false
  }
}

/* ------------------------------ 纯电 / 混动里程（本地缓存） ------------------------------ */

const editingMileage = ref(false)
const evInput = ref('')
const hybridInput = ref('')
const savingMileage = ref(false)

const mileageKey = computed(() => {
  const v = currentVehicle.value
  if (!v) return ''
  return `chery:mileage:${v.vin || v.id}`
})

function normalizeMileage(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

async function loadLocalMileage() {
  editingMileage.value = false
  evInput.value = ''
  hybridInput.value = ''
  const key = mileageKey.value
  if (!key) {
    localMileage.value = null
    return
  }
  const saved = await storage.get<LocalMileage | null>(key, null)
  if (!saved) {
    localMileage.value = null
    return
  }
  const evKm = normalizeMileage(saved.evKm)
  const hybridKm = normalizeMileage(saved.hybridKm)
  if (evKm === null && hybridKm === null) {
    localMileage.value = null
    return
  }
  localMileage.value = {
    evKm,
    hybridKm,
    savedAt: Number.isFinite(Number(saved.savedAt)) ? Number(saved.savedAt) : Date.now(),
  }
}

function startEditMileage() {
  if (!needsMileageInput.value) return
  hapticTap(settings.hapticEnabled)
  const localEv = localMileage.value?.evKm ?? null
  const localHybrid = localMileage.value?.hybridKm ?? null
  evInput.value = cloudEvKm.value === null && localEv !== null ? String(localEv) : ''
  hybridInput.value = cloudHybridKm.value === null && localHybrid !== null ? String(localHybrid) : ''
  editingMileage.value = true
}

function cancelEditMileage() {
  editingMileage.value = false
  evInput.value = ''
  hybridInput.value = ''
}

function parseMileageInput(raw: string): number | null | undefined {
  const text = raw.trim().replace(/,/g, '')
  if (!text) return null
  const value = Number(text)
  if (!Number.isFinite(value) || value < 0 || value > 2000000) return undefined
  return Math.round(value * 10) / 10
}

async function saveMileage() {
  if (savingMileage.value) return
  let evKm: number | null | undefined =
    cloudEvKm.value !== null ? cloudEvKm.value : parseMileageInput(evInput.value)
  let hybridKm: number | null | undefined =
    cloudHybridKm.value !== null ? cloudHybridKm.value : parseMileageInput(hybridInput.value)
  if (evKm === undefined || hybridKm === undefined) {
    showToast('请输入有效的里程（km）')
    return
  }
  if (evKm === null && hybridKm === null) {
    showToast('请至少输入一项里程')
    return
  }
  const totalKm = stats.value?.totalKm ?? null
  if (evKm === null && hybridKm !== null) {
    if (totalKm === null || totalKm < hybridKm) {
      showToast('总里程未知或小于混动里程，请手动填写纯电里程')
      return
    }
    evKm = Math.round((totalKm - hybridKm) * 10) / 10
  }
  if (hybridKm === null && evKm !== null) {
    if (totalKm === null || totalKm < evKm) {
      showToast('总里程未知或小于纯电里程，请手动填写混动里程')
      return
    }
    hybridKm = Math.round((totalKm - evKm) * 10) / 10
  }
  if (evKm === null || hybridKm === null) return
  const key = mileageKey.value
  if (!key) return
  const record: LocalMileage = {
    evKm,
    hybridKm,
    savedAt: Date.now(),
  }
  savingMileage.value = true
  try {
    await storage.set(key, record)
    localMileage.value = record
    editingMileage.value = false
    evInput.value = ''
    hybridInput.value = ''
    await hapticSuccess(settings.hapticEnabled)
    showToast('纯电 / 混动里程已保存到本机')
  } finally {
    savingMileage.value = false
  }
}

/* ------------------------------ 保养里程（与「我的 → 汽车保养」共用保养记录） ------------------------------ */

const editingMaintenance = ref(false)
const maintenanceInput = ref('')
const savingMaintenance = ref(false)

const maintenanceRecords = computed(() => maintenanceStore.recordsFor(currentVehicle.value))
const latestMaintenance = computed(() => maintenanceRecords.value[0] ?? null)
const cloudMaintenanceKm = computed(() => {
  const km = stats.value?.maintenanceKm ?? null
  return typeof km === 'number' && Number.isFinite(km) && km > 0 ? km : null
})
const maintenanceSourcePillClass = computed(() => {
  const source = latestMaintenance.value?.source
  if (source === 'cloud') return 'green'
  if (source === 'manual') return 'accent'
  return ''
})

function maintenanceSourceLabel(source: MaintenanceRecord['source']): string {
  if (source === 'cloud') return '云端同步'
  if (source === 'legacy') return '历史记录'
  return '手动录入'
}

async function prepareMaintenance() {
  editingMaintenance.value = false
  maintenanceInput.value = ''
  await maintenanceStore.hydrate()
  await maintenanceStore.migrateLegacy(currentVehicle.value)
}

/** 行驶统计接口返回的云端保养里程同步写入共享保养记录，保证与「我的 → 汽车保养」一致 */
async function syncCloudMaintenance() {
  const v = currentVehicle.value
  const s = stats.value
  if (!v || !s) return
  const km = s.maintenanceKm
  const date = s.maintenanceDate
  if (typeof km !== 'number' || !Number.isFinite(km) || km <= 0) return
  if (typeof date !== 'number' || !Number.isFinite(date) || date <= 0) return
  await maintenanceStore.hydrate()
  await maintenanceStore.migrateLegacy(v)
  await maintenanceStore.importCloudRecord(v, km, date)
}

function startEditMaintenance() {
  hapticTap(settings.hapticEnabled)
  const current = latestMaintenance.value?.odometerKm ?? cloudMaintenanceKm.value
  maintenanceInput.value = current !== null ? String(current) : ''
  editingMaintenance.value = true
}

function cancelEditMaintenance() {
  editingMaintenance.value = false
  maintenanceInput.value = ''
}

async function saveMaintenance() {
  if (savingMaintenance.value) return
  const raw = maintenanceInput.value.trim().replace(/,/g, '')
  const value = Number(raw)
  if (!raw || !Number.isFinite(value) || value <= 0) {
    showToast('请输入有效的保养里程（km）')
    return
  }
  if (value > 2000000) {
    showToast('里程数值过大，请检查是否输入正确')
    return
  }
  const current = currentVehicle.value
  if (!current) return
  savingMaintenance.value = true
  try {
    const res = await maintenanceStore.addRecord(current, {
      dateKey: toDateKey(Date.now()),
      odometerKm: value,
      source: 'manual',
    })
    if (!res.ok) {
      showToast(res.message)
      return
    }
    editingMaintenance.value = false
    maintenanceInput.value = ''
    await hapticSuccess(settings.hapticEnabled)
    showToast(res.added ? '保养里程已保存，已同步到汽车保养' : res.message)
  } finally {
    savingMaintenance.value = false
  }
}

/* ------------------------------ 状态重置 / 生命周期 ------------------------------ */

function resetPageState() {
  trips.value = []
  tripsLoaded.value = false
  tripsError.value = ''
  stats.value = null
  statsLoaded.value = false
  statsError.value = ''
  editingMaintenance.value = false
  maintenanceInput.value = ''
  localMileage.value = null
  editingMileage.value = false
  evInput.value = ''
  hybridInput.value = ''
  for (const key of Object.keys(placeMap)) delete placeMap[key]
  geoRequested.clear()
  const now = new Date()
  todayKey.value = toDateKey(now)
  selectedDate.value = todayKey.value
}

watch(dayTrips, (list) => {
  if (list.length) resolveMissingPlaces(list).catch(() => undefined)
})

watch(
  () => session.currentVehicleId,
  () => {
    resetPageState()
    prepareMaintenance()
    loadLocalMileage()
    if (tab.value === 'trips') loadTrips()
    else loadStats()
  },
)

onMounted(async () => {
  await prepareMaintenance()
  await loadLocalMileage()
  if (tab.value === 'trips') await loadTrips()
  else await loadStats()
})

onBeforeUnmount(() => {
  geoRequested.clear()
})
</script>

<style scoped>
.page.trips-page {
  padding-bottom: calc(28px + var(--safe-bottom));
}

/* ---- 顶部 ---- */
.trips-header .header-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.trips-header .header-text {
  min-width: 0;
}

.trips-header h1 {
  font-size: 20px;
  line-height: 1.25;
}

.icon-btn.spinning .app-icon {
  animation: spin 0.9s linear infinite;
}

/* ---- Tab ---- */
.segmented {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 6px;
  padding: 4px;
  border-radius: 14px;
  background: var(--seg-track-bg);
  box-shadow: var(--seg-track-shadow);
  border: 1px solid var(--line);
}

.seg-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 36px;
  border: none;
  border-radius: 10px;
  background: transparent;
  color: var(--text-2);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.18s ease;
}
.seg-btn.active {
  background: var(--seg-active-bg);
  color: var(--seg-active-text);
  box-shadow: var(--seg-active-shadow);
}

/* ---- 空态 / 错误态 ---- */
.state-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 8px;
  padding: 26px 18px;
  margin-top: 12px;
}
.state-card.compact {
  padding: 18px 16px;
}

.state-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 52px;
  height: 52px;
  border-radius: 17px;
  background: rgba(var(--tint-rgb), 0.1);
  box-shadow: var(--neu-inset);
  color: var(--text-3);
}
.state-icon.error {
  background: var(--red-soft);
  color: var(--red);
}

.state-title {
  font-size: 14.5px;
  font-weight: 700;
}

.state-desc {
  margin: 0 0 6px;
  max-width: 300px;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--text-3);
  word-break: break-word;
}

/* ---- 近 7 天日历 ---- */
.calendar-card {
  margin-top: 12px;
  padding: 14px 12px 10px;
}

.calendar-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 4px 10px;
}

.calendar-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-2);
}

.calendar-hint {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  flex-shrink: 0;
  font-size: 11px;
  color: var(--text-3);
}

.calendar-total {
  font-size: 13px;
  font-weight: 600;
  color: var(--accent);
  font-variant-numeric: tabular-nums;
}

.calendar-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 4px;
}

.cal-day {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 8px 0 7px;
  border-radius: 12px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-2);
}

.cal-day.today .cal-num {
  color: var(--accent);
}

.cal-day.selected {
  background: var(--seg-active-bg);
  border-color: rgba(var(--accent-rgb), 0.38);
  box-shadow: var(--seg-active-shadow);
  color: var(--seg-active-text);
}

.cal-week {
  font-size: 10.5px;
  line-height: 1.2;
  color: var(--text-3);
}
.cal-day.selected .cal-week {
  color: var(--seg-active-text);
  opacity: 0.75;
}

.cal-num {
  font-size: 16px;
  font-weight: 700;
  line-height: 1.25;
  font-variant-numeric: tabular-nums;
  color: var(--text);
}

.day-dot {
  width: 5px;
  height: 5px;
  margin-top: 2px;
  border-radius: 50%;
  background: transparent;
}
.day-dot.on {
  background: var(--accent);
  box-shadow: 0 0 6px rgba(var(--accent-rgb), 0.85);
}
.cal-day.selected .day-dot.on {
  background: var(--seg-active-text);
}

/* ---- 当天汇总 ---- */
.day-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 12px;
  padding: 15px 16px;
  background:
    radial-gradient(240px 130px at 0% 0%, rgba(var(--accent-rgb), 0.1), transparent 70%),
    var(--bg-card);
}

.summary-left {
  min-width: 0;
}

.summary-date {
  font-size: 14px;
  font-weight: 700;
}

.summary-sub {
  margin-top: 3px;
  font-size: 11.5px;
  color: var(--text-3);
}

.summary-right {
  display: flex;
  align-items: baseline;
  gap: 4px;
  flex-shrink: 0;
}

.summary-num {
  font-size: 28px;
  font-weight: 800;
  line-height: 1;
  letter-spacing: -0.5px;
  font-variant-numeric: tabular-nums;
  background: var(--accent-text-grad);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}

.summary-unit {
  font-size: 13px;
  font-weight: 700;
  color: var(--text-2);
}

/* ---- 时间线 ---- */
.timeline {
  margin-top: 14px;
}

.timeline-item {
  display: flex;
  gap: 10px;
}

.rail {
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 14px;
  flex-shrink: 0;
  padding-top: 17px;
}

.rail-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 0 3px rgba(var(--accent-rgb), 0.18);
  flex-shrink: 0;
}
.rail-dot.summary {
  background: var(--amber);
  box-shadow: 0 0 0 3px rgba(var(--amber-rgb), 0.18);
}
.rail-dot.muted-dot {
  background: rgba(var(--tint-rgb), 0.35);
  box-shadow: none;
}

.rail-line {
  flex: 1;
  width: 2px;
  margin-top: 5px;
  border-radius: 1px;
  background: linear-gradient(180deg, rgba(var(--accent-rgb), 0.45), rgba(var(--tint-rgb), 0.1));
}

.trip-card {
  flex: 1;
  min-width: 0;
  margin-bottom: 10px;
  padding: 12px 14px;
  border-radius: var(--radius-md);
  background: var(--bg-card);
  border: 1px solid var(--card-border);
  backdrop-filter: blur(14px);
  box-shadow: var(--card-shadow-sm), var(--card-sheen);
}

.trip-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.trip-time {
  font-size: 14px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.trip-dist {
  display: inline-flex;
  align-items: baseline;
  gap: 3px;
  flex-shrink: 0;
}
.trip-dist b {
  font-size: 16px;
  font-weight: 800;
  color: var(--accent);
  font-variant-numeric: tabular-nums;
}
.trip-dist i {
  font-style: normal;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-3);
}

.trip-places {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 10px;
}

.trip-place {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.place-dot {
  width: 8px;
  height: 8px;
  margin-top: 5px;
  border-radius: 50%;
  flex-shrink: 0;
}
.place-dot.start {
  background: var(--green);
}
.place-dot.end {
  background: var(--amber);
}

.place-text {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}

.place-label {
  flex-shrink: 0;
  font-size: 11px;
  color: var(--text-3);
}

.place-name {
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--text-2);
  word-break: break-all;
}

.trip-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 10px;
}
.trip-tags .pill {
  font-size: 11px;
  padding: 3px 8px;
}

.trip-summary-note {
  margin-top: 8px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-3);
}

/* ---- 行驶统计 ---- */
.stats-hero {
  margin-top: 12px;
  padding: 18px 16px;
  background:
    radial-gradient(280px 150px at 0% 0%, rgba(var(--accent-rgb), 0.1), transparent 70%),
    var(--bg-card);
}

.hero-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-2);
  letter-spacing: 0.3px;
}

.hero-value {
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin-top: 8px;
  line-height: 1;
}

.hero-num {
  font-size: 40px;
  font-weight: 800;
  letter-spacing: -1px;
  font-variant-numeric: tabular-nums;
  background: var(--accent-text-grad);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}

.hero-unit {
  font-size: 15px;
  font-weight: 700;
  color: var(--text-2);
}

.hero-hint {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--line);
  font-size: 11.5px;
  color: var(--text-3);
}

.stats-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
  margin-top: 10px;
}

.stats-tile {
  min-width: 0;
  padding: 14px 14px 13px;
  border-radius: var(--radius-md);
  background: var(--bg-card);
  border: 1px solid var(--card-border);
  backdrop-filter: blur(14px);
  box-shadow: var(--card-shadow-sm), var(--card-sheen);
}

.tile-head {
  display: flex;
  align-items: center;
  gap: 7px;
}

.tile-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 9px;
}
.tile-icon.accent {
  background: var(--accent-soft);
  color: var(--accent);
}
.tile-icon.amber {
  background: var(--amber-soft);
  color: var(--amber);
}

.tile-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-2);
}

.tile-value {
  display: flex;
  align-items: baseline;
  gap: 4px;
  margin-top: 10px;
  line-height: 1.1;
}
.tile-value b {
  font-size: 23px;
  font-weight: 800;
  letter-spacing: -0.4px;
  font-variant-numeric: tabular-nums;
  color: var(--text);
  word-break: break-all;
}
.tile-value span {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-3);
}

.share-row {
  margin-top: 9px;
  font-size: 11px;
  color: var(--text-3);
}

.share-track {
  height: 4px;
  margin-top: 6px;
  border-radius: 2px;
  background: rgba(var(--tint-rgb), 0.16);
  overflow: hidden;
}

.share-fill {
  display: block;
  height: 100%;
  border-radius: 2px;
  transition: width 0.4s ease;
}
.share-fill.accent-fill {
  background: linear-gradient(90deg, var(--accent), var(--accent-bright));
}
.share-fill.amber-fill {
  background: linear-gradient(90deg, var(--amber), var(--amber-bright));
}

.tile-hint {
  margin-top: 9px;
  font-size: 11px;
  color: var(--text-3);
}

/* ---- 保养里程卡片 ---- */
.maint-card {
  margin-top: 12px;
  padding: 16px;
}

.maint-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.maint-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 11px;
  background: var(--green-soft);
  color: var(--green);
  flex-shrink: 0;
}

.maint-title-box {
  flex: 1;
  min-width: 0;
}

.maint-title {
  font-size: 14px;
  font-weight: 700;
}

.maint-sub {
  margin-top: 1px;
  font-size: 11.5px;
  color: var(--text-3);
}

.text-btn {
  flex-shrink: 0;
  border: none;
  background: none;
  padding: 4px 2px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--accent);
  cursor: pointer;
}

.maint-value {
  display: flex;
  align-items: baseline;
  gap: 5px;
  margin-top: 14px;
  line-height: 1;
}

.maint-num {
  font-size: 32px;
  font-weight: 800;
  letter-spacing: -0.6px;
  font-variant-numeric: tabular-nums;
  background: var(--green-text-grad);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}

.maint-unit {
  font-size: 13px;
  font-weight: 700;
  color: var(--text-2);
}

.maint-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 10px;
}

.maint-date {
  font-size: 11.5px;
  color: var(--text-3);
}

.maint-tip {
  margin: 10px 0 0;
  font-size: 11px;
  line-height: 1.6;
  color: var(--text-3);
}

.maint-input-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 14px;
}

.maint-input {
  flex: 1;
  min-width: 0;
  height: 42px;
  padding: 0 12px;
  border-radius: 12px;
  border: 1px solid var(--line-strong);
  background: var(--bg-input);
  box-shadow: var(--neu-inset);
  color: var(--text);
  font-size: 15px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  outline: none;
  transition: border-color 0.18s ease;
}
.maint-input::placeholder {
  color: var(--placeholder);
  font-weight: 400;
  font-size: 13px;
}
.maint-input:focus {
  border-color: var(--accent);
}

.maint-input-unit {
  flex-shrink: 0;
  font-size: 13px;
  font-weight: 700;
  color: var(--text-2);
}

.maint-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 12px;
}

.maint-empty {
  margin-top: 12px;
}

.maint-empty-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-2);
}

.maint-empty-desc {
  margin: 6px 0 12px;
  font-size: 12px;
  line-height: 1.65;
  color: var(--text-3);
}

/* ---- 纯电 / 混动里程手动录入 ---- */
.mileage-card .maint-icon {
  background: var(--accent-soft);
  color: var(--accent);
}

.mileage-values {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-top: 14px;
}

.mileage-value-item {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px;
  min-width: 0;
}

.mileage-cap {
  width: 100%;
  margin-bottom: 2px;
  font-size: 11px;
  color: var(--text-3);
}

.mileage-value-item .maint-num {
  font-size: 24px;
}

.mileage-value-item.hybrid .maint-num {
  background: none;
  color: var(--amber);
  -webkit-text-fill-color: var(--amber);
}

/* ---- 底部注释 ---- */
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
