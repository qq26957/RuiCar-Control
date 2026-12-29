<template>
  <div class="page messages-page">
    <header class="page-header">
      <div>
        <h1>消息中心</h1>
        <div class="sub">
          {{
            session.vehicles.length > 1
              ? `${session.vehicles.length} 台车辆`
              : currentVehicle?.name || '我的座驾'
          }} ·
          {{ alerts.length ? `${alerts.length} 条车辆提醒` : '暂无车辆提醒' }} ·
          {{
            notices.notices.length ? `${notices.notices.length} 条告警消息` : '暂无告警消息'
          }}{{ energyAlertEnabled ? '' : '（能源告警已关闭）' }} · 保养提醒：{{ maintenanceHeadline }}
        </div>
      </div>
      <button
        type="button"
        class="icon-btn"
        :class="{ spinning: vehicle.refreshing || vehicle.statusesLoading }"
        aria-label="刷新"
        @click="manualRefresh"
      >
        <AppIcon name="refresh" :size="19" />
      </button>
    </header>

    <!-- 概览条 -->
    <div class="summary-row">
      <div class="summary-item" :class="{ active: alerts.length > 0 }">
        <span class="summary-num">{{ alerts.length }}</span>
        <span class="summary-label">车辆提醒</span>
      </div>
      <div
        class="summary-item"
        :class="{
          active: notices.unreadCount > 0,
          off: !energyAlertEnabled && !hasTyreNotice,
        }"
      >
        <span class="summary-num">{{ notices.notices.length }}</span>
        <span class="summary-label">告警消息</span>
      </div>
      <div class="summary-item">
        <span class="summary-num">{{ warnCount }}</span>
        <span class="summary-label">需关注</span>
      </div>
      <div class="summary-item">
        <span class="summary-num">{{ activityLogs.length }}</span>
        <span class="summary-label">操作记录</span>
      </div>
    </div>

    <!-- ============ 告警消息（能源低量 + 胎压异常） ============ -->
    <SectionCard
      v-if="energyAlertEnabled || visibleNotices.length"
      title="告警消息"
      :action-text="notices.notices.length ? '清空' : undefined"
      @action="clearNotices"
    >
      <div v-if="visibleNotices.length" class="card notice-card">
        <button
          v-for="n in visibleNotices"
          :key="n.id"
          type="button"
          class="notice-row"
          :class="{ unread: !n.read }"
          @click="openNotice(n)"
        >
          <span class="notice-icon" :class="n.kind">
            <AppIcon :name="noticeIcon(n)" :size="18" />
          </span>
          <span class="notice-main">
            <span class="notice-title-row">
              <span class="notice-title">{{ n.title }}</span>
              <span v-if="!n.read" class="notice-unread" aria-label="未读" />
              <span class="notice-percent" :class="{ text: n.kind === 'tyre' }">
                {{ noticeValue(n) }}
              </span>
            </span>
            <TyreAlertTags
              v-if="n.kind === 'tyre' && n.tyres.length"
              class="notice-tyres"
              :items="n.tyres"
            />
            <span v-else class="notice-detail">{{ n.detail }}</span>
            <span class="notice-meta">
              <span
                v-if="n.vehicleId && n.vehicleId !== currentVehicle?.id"
                class="notice-other-tag"
              >其他车辆</span>
              {{ n.vehicleName }}
              <template v-if="n.vehiclePlate"> · {{ n.vehiclePlate }}</template>
              · {{ formatRelative(n.time) }} · 点击查看
            </span>
          </span>
          <AppIcon name="chevronRight" :size="15" class="dim notice-chevron" />
        </button>
      </div>

      <div v-else class="card empty-card compact">
        <span class="empty-icon"><AppIcon name="bell" :size="24" /></span>
        <div class="empty-title">暂无告警消息</div>
        <p class="empty-desc">
          首次打开 App 时若电量低于 10%、油量低于 5%，或检测到胎压异常，告警消息会保存在这里，可点开查看详情。
        </p>
      </div>
    </SectionCard>

    <!-- ============ 车辆提醒 ============ -->
    <SectionCard title="车辆提醒">
      <div v-if="alerts.length" class="card alert-card">
        <div v-for="a in alerts" :key="`${a.vehicleId}-${a.id}`" class="alert-row">
          <span class="alert-icon" :class="a.tone">
            <AppIcon :name="a.icon" :size="18" />
          </span>
          <div class="alert-main">
            <div class="alert-title-row">
              <span class="alert-title" :class="a.tone">{{ a.title }}</span>
              <span class="alert-level" :class="a.tone">{{ levelText(a.level) }}</span>
            </div>
            <div class="alert-owner-row">
              <span class="alert-owner">
                {{ a.vehicleName }}<template v-if="a.vehiclePlate"> · {{ a.vehiclePlate }}</template>
              </span>
              <span v-if="!a.isCurrent" class="alert-other-tag">其他车辆</span>
            </div>
            <div v-if="a.detail" class="alert-detail">{{ a.detail }}</div>
            <div class="alert-foot">
              <span class="alert-time">
                {{ formatRelative(a.time) }} · {{ formatTime(a.time) }}
              </span>
              <button
                v-if="a.action"
                type="button"
                class="alert-action"
                :class="a.tone"
                @click="handleAlertAction(a)"
              >
                {{ a.action.label }}
                <AppIcon name="chevronRight" :size="13" />
              </button>
            </div>
          </div>
        </div>
      </div>

      <div v-else-if="vehicle.statusesLoading" class="card empty-card">
        <van-loading size="22" />
        <div class="empty-title">正在汇总车辆提醒</div>
        <p class="empty-desc">
          正在读取账户下 {{ session.vehicles.length }} 台车辆的状态，请稍候。
        </p>
      </div>

      <div v-else class="card empty-card">
        <span class="empty-icon ok"><AppIcon name="shield" :size="26" /></span>
        <div class="empty-title">车辆状态良好</div>
        <p class="empty-desc">
          账户下车辆未检测到车门、车窗、胎压、电量或充电相关的异常提醒，车辆状态更新于
          {{ statusUpdatedAt ? formatRelative(statusUpdatedAt) : '--' }}。
        </p>
      </div>
    </SectionCard>

    <!-- ============ 保养提醒 ============ -->
    <SectionCard
      title="保养提醒"
      action-text="保养详情"
      @action="router.push('/maintenance')"
    >
      <div v-if="!maintenanceOn" class="card empty-card compact">
        <span class="empty-icon"><AppIcon name="wrench" :size="24" /></span>
        <div class="empty-title">保养提醒已关闭</div>
        <p class="empty-desc">
          可在「我的 → 汽车保养」中重新开启保养到期提醒（时间剩余 10 天或里程剩余 100 km 时提醒）。
        </p>
        <van-button size="small" round plain type="primary" @click="router.push('/maintenance')">
          前往汽车保养
        </van-button>
      </div>

      <div v-else-if="!maintenanceEval?.hasRecord" class="card empty-card compact">
        <span class="empty-icon"><AppIcon name="wrench" :size="24" /></span>
        <div class="empty-title">尚未记录保养信息</div>
        <p class="empty-desc">
          记录上次保养时间与保养时里程后可自动推算下次保养；当前车型规则：
          {{ maintenanceEval?.policy.label || '--' }}。
        </p>
        <van-button size="small" round plain type="primary" @click="router.push('/maintenance')">
          去记录保养
        </van-button>
      </div>

      <div
        v-else-if="maintenanceEval"
        class="card maint-notice-card"
        :class="maintenanceTone"
      >
        <button type="button" class="maint-notice-row" @click="router.push('/maintenance')">
          <span class="maint-notice-icon" :class="maintenanceTone">
            <AppIcon name="wrench" :size="18" />
          </span>
          <span class="maint-notice-main">
            <span class="maint-notice-title-row">
              <span class="maint-notice-title">{{ maintenanceReminderTitle(maintenanceEval) }}</span>
              <span class="maint-notice-tag" :class="maintenanceTone">
                {{ maintenanceStatusTag }}
              </span>
            </span>
            <span class="maint-notice-detail">{{ maintenanceReminderDetail(maintenanceEval) }}</span>
            <span class="maint-notice-meta">
              {{ maintenanceEval.policy.label }}
              <template v-if="maintenanceEval.lastRecord">
                · 上次保养 {{ formatDateFullCN(maintenanceEval.lastRecord.dateKey) }} ·
                {{ formatNumber(maintenanceEval.lastRecord.odometerKm) }} km
              </template>
            </span>
            <span v-if="maintenanceEval.lastRecord" class="maint-notice-chips">
              <span class="maint-chip" :class="{ due: maintenanceEval.timeDue }">
                时间：{{ maintenanceDaysText(maintenanceEval.daysLeft) }}
              </span>
              <span class="maint-chip" :class="{ due: maintenanceEval.kmDue }">
                里程：{{ maintenanceKmText(maintenanceEval.kmLeft) }}
              </span>
            </span>
          </span>
          <AppIcon name="chevronRight" :size="15" class="dim maint-notice-chevron" />
        </button>
      </div>
    </SectionCard>

    <!-- ============ 操作记录 ============ -->
    <SectionCard
      title="操作记录"
      :action-text="activityLogs.length ? '清空' : undefined"
      @action="clearActivity"
    >
      <div v-if="activityLogs.length" class="card log-card">
        <div v-for="log in activityLogs" :key="log.id" class="log-row">
          <span class="log-icon" :class="{ fail: !log.ok }">
            <AppIcon :name="log.ok ? 'check' : 'x'" :size="13" />
          </span>
          <div class="log-main">
            <div class="log-text">{{ log.text }}</div>
            <div class="log-time">{{ formatTime(log.time) }} · {{ formatRelative(log.time) }}</div>
          </div>
          <span class="log-tag" :class="{ fail: !log.ok }">{{ log.ok ? '成功' : '失败' }}</span>
        </div>
      </div>

      <div v-else class="card empty-card">
        <span class="empty-icon"><AppIcon name="history" :size="26" /></span>
        <div class="empty-title">暂无操作记录</div>
        <p class="empty-desc">在车控页执行远程指令后，成功或失败的结果都会记录在这里（保存近 7 天）。</p>
        <van-button size="small" round plain type="primary" @click="router.push('/control')">
          前往车控
        </van-button>
      </div>
    </SectionCard>

    <p class="foot-note">
      <AppIcon name="info" :size="13" />
      车辆提醒由车辆遥测数据实时生成；保养提醒按奇瑞车型保养政策与最近一次保养记录推算，实际以随车保养手册为准。
    </p>

    <!-- 能源告警详情弹窗 -->
    <van-popup
      v-model:show="detailVisible"
      position="bottom"
      round
      teleport="body"
      class="notice-popup"
    >
      <div v-if="selectedNotice" class="notice-detail-panel" :class="selectedNotice.kind">
        <span class="notice-detail-emblem" :class="selectedNotice.kind">
          <AppIcon :name="noticeIcon(selectedNotice)" :size="26" />
        </span>
        <div class="notice-detail-title">{{ selectedNotice.title }}</div>
        <div class="notice-detail-badges">
          <span class="pill" :class="levelPillClass(selectedNotice.level)">
            {{ levelText(selectedNotice.level) }}
          </span>
          <span class="pill accent">{{ selectedNotice.vehicleName }}</span>
          <span v-if="selectedNotice.vehiclePlate" class="pill">
            {{ selectedNotice.vehiclePlate }}
          </span>
          <span v-if="selectedNoticeIsOther" class="pill amber">其他车辆</span>
        </div>
        <div v-if="selectedNotice.kind !== 'tyre'" class="notice-detail-gauge">
          <span class="notice-detail-value">
            {{ Math.round(selectedNotice.percent) }}<i>%</i>
          </span>
          <span class="notice-detail-threshold">
            低于安全阈值 {{ selectedNotice.threshold }}%
          </span>
        </div>
        <div
          v-if="selectedNotice.kind === 'tyre' && selectedNotice.tyres.length"
          class="notice-detail-tyres"
        >
          <TyreAlertTags :items="selectedNotice.tyres" size="lg" />
        </div>
        <p v-else class="notice-detail-text">{{ selectedNotice.detail }}</p>
        <div
          v-if="selectedNotice.kind === 'tyre'"
          class="notice-detail-threshold tyre-threshold"
        >
          安全阈值 {{ (selectedNotice.threshold / 100).toFixed(2) }} bar，当前低于阈值
        </div>
        <div class="notice-detail-advice">
          <AppIcon name="info" :size="15" />
          <span>{{ noticeAdvice(selectedNotice) }}</span>
        </div>
        <div class="notice-detail-meta">
          <span>{{ formatTime(selectedNotice.time) }}</span>
          <span>{{ formatRelative(selectedNotice.time) }}</span>
        </div>
        <div v-if="selectedNoticeIsOther" class="notice-detail-switch-tip">
          <AppIcon name="info" :size="14" />
          <span>该告警来自「{{ selectedNotice.vehicleName }}」，处理时将切换到该车辆</span>
        </div>
        <div class="notice-detail-actions" :class="{ single: selectedNotice.kind === 'tyre' }">
          <van-button block round plain @click="detailVisible = false">关闭</van-button>
          <van-button block round type="primary" @click="onNoticePrimary">
            {{ noticePrimaryLabel }}
          </van-button>
        </div>
      </div>
    </van-popup>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { showConfirmDialog, showToast } from 'vant'
import AppIcon from '@/components/AppIcon.vue'
import SectionCard from '@/components/SectionCard.vue'
import TyreAlertTags from '@/components/TyreAlertTags.vue'
import {
  maintenanceDaysText,
  maintenanceKmText,
  maintenanceReminderDetail,
  maintenanceReminderTitle,
} from '@/services/maintenance-policy'
import { useEnergyAlertStore } from '@/stores/energyAlert'
import { useMaintenanceStore } from '@/stores/maintenance'
import { useNoticesStore, type EnergyNotice } from '@/stores/notices'
import { useSessionStore } from '@/stores/session'
import { useSettingsStore } from '@/stores/settings'
import { ACTIVITY_RETENTION_MS, useVehicleStore } from '@/stores/vehicle'
import { formatDateFullCN, formatNumber } from '@/utils/dates'
import { formatRelative, formatTime } from '@/utils/format'
import type { AlertLevel, VehicleAlert, VehicleStatus } from '@/types/vehicle'

const router = useRouter()
const session = useSessionStore()
const vehicle = useVehicleStore()
const notices = useNoticesStore()
const settings = useSettingsStore()
const maintenance = useMaintenanceStore()
const energyAlert = useEnergyAlertStore()

type AlertTone = 'red' | 'amber' | 'blue'
/** 车控页定位锚点：车窗 / 天窗 / 后备箱 / 门锁 */
type AlertFocus = 'windows' | 'sunroof' | 'trunk' | 'lock'
interface AlertAction {
  label: string
  focus: AlertFocus
}
interface AlertRow extends VehicleAlert {
  /** 告警所属车辆（消息中心会汇总账户下全部车辆） */
  vehicleId: string
  vehicleName: string
  vehiclePlate: string
  isCurrent: boolean
  tone: AlertTone
  icon: string
  action?: AlertAction
}

interface VehicleTarget {
  id: string
  name: string
  plate?: string
}

/** 高一级（橙色）告警：车窗、天窗、后备箱、解锁；严重告警为红色，其余提醒为蓝色 */
const ALERT_ACTIONS: Record<string, AlertAction> = {
  'window-open': { label: '去关闭', focus: 'windows' },
  'sunroof-open': { label: '去关闭', focus: 'sunroof' },
  'trunk-open': { label: '去关闭', focus: 'trunk' },
  unlocked: { label: '去上锁', focus: 'lock' },
}
const ALERT_ICONS: Record<string, string> = {
  'window-open': 'window',
  'sunroof-open': 'sunroof',
  'trunk-open': 'trunk',
  unlocked: 'unlock',
  'tyre-warn': 'tyre',
}
const ALERT_TONE_ORDER: Record<AlertTone, number> = { red: 0, amber: 1, blue: 2 }

const detailVisible = ref(false)
const selectedNotice = ref<EnergyNotice | null>(null)

const currentVehicle = computed(() => session.currentVehicle)
const status = computed(() => vehicle.status)
/** 当前详情弹窗中的告警是否来自其他车辆 */
const selectedNoticeIsOther = computed(
  () =>
    !!selectedNotice.value?.vehicleId &&
    selectedNotice.value.vehicleId !== currentVehicle.value?.id,
)
/** 账户下全部车辆的最新状态（当前车辆以实时状态为准） */
const accountStatuses = computed<Record<string, VehicleStatus>>(() => {
  const merged: Record<string, VehicleStatus> = { ...vehicle.allStatuses }
  if (currentVehicle.value && status.value) {
    merged[currentVehicle.value.id] = status.value
  }
  return merged
})
/** 账户下车辆状态的最近更新时间 */
const statusUpdatedAt = computed<number | null>(() => {
  const times = Object.values(accountStatuses.value)
    .map((s) => s.updatedAt)
    .filter((t): t is number => typeof t === 'number' && Number.isFinite(t))
  return times.length ? Math.max(...times) : null
})
/** 「不提醒」模式下不再展示能源告警框 */
const energyAlertEnabled = computed(() => settings.energyAlertMode !== 'none')
/** 胎压异常消息属于严重告警，不受能源低量告警开关影响 */
const visibleNotices = computed(() =>
  notices.notices.filter((n) => n.kind === 'tyre' || energyAlertEnabled.value),
)
const hasTyreNotice = computed(() => notices.notices.some((n) => n.kind === 'tyre'))

const alerts = computed<AlertRow[]>(() => {
  const order: Record<AlertLevel, number> = { danger: 0, warn: 1, info: 2 }
  const rows: AlertRow[] = []
  for (const v of session.vehicles) {
    const vehicleStatus = accountStatuses.value[v.id]
    if (!vehicleStatus) continue
    for (const a of vehicleStatus.alerts ?? []) {
      const action = ALERT_ACTIONS[a.id]
      const tone: AlertTone = a.level === 'danger' ? 'red' : action ? 'amber' : 'blue'
      rows.push({
        ...a,
        vehicleId: v.id,
        vehicleName: v.name || '我的座驾',
        vehiclePlate: v.plate || '',
        isCurrent: v.id === currentVehicle.value?.id,
        tone,
        icon: ALERT_ICONS[a.id] ?? iconFor(a.level),
        action,
      })
    }
  }
  return rows.sort((a, b) => {
    // 当前车辆优先，其次按严重程度、级别与时间排序
    if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1
    if (a.tone !== b.tone) return ALERT_TONE_ORDER[a.tone] - ALERT_TONE_ORDER[b.tone]
    if (order[a.level] !== order[b.level]) return order[a.level] - order[b.level]
    return b.time - a.time
  })
})

const warnCount = computed(() => alerts.value.filter((a) => a.tone !== 'blue').length)

/** 操作记录仅展示近 7 天 */
const activityLogs = computed(() => {
  const cutoff = Date.now() - ACTIVITY_RETENTION_MS
  return vehicle.activity.filter((log) => log.time >= cutoff)
})

/* ---- 保养提醒 ---- */
const maintenanceOn = computed(() => settings.maintenanceReminderEnabled)
const maintenanceEval = computed(() => {
  const current = currentVehicle.value
  if (!current) return null
  return maintenance.evaluate(current, vehicle.status?.odometerKm ?? null)
})
const maintenanceTone = computed(() => {
  const ev = maintenanceEval.value
  if (!ev || !ev.hasRecord) return 'none'
  if (!maintenanceOn.value) return 'off'
  if (ev.triggered) return ev.overdue ? 'danger' : 'due'
  return 'ok'
})
const maintenanceStatusTag = computed(() => {
  const ev = maintenanceEval.value
  if (!ev || !ev.hasRecord) return '未记录'
  if (!maintenanceOn.value) return '已关闭'
  if (ev.triggered) return ev.overdue ? '已超期' : '即将到期'
  return '正常'
})
const maintenanceHeadline = computed(() => {
  if (!maintenanceOn.value) return '已关闭'
  const ev = maintenanceEval.value
  if (!ev || !ev.hasRecord) return '待记录'
  if (ev.triggered) return maintenanceReminderTitle(ev)
  return '正常'
})

function iconFor(level: AlertLevel): string {
  if (level === 'danger') return 'shield'
  if (level === 'warn') return 'info'
  return 'bell'
}

function levelText(level: AlertLevel): string {
  if (level === 'danger') return '严重'
  if (level === 'warn') return '提醒'
  return '提示'
}

function levelPillClass(level: AlertLevel): string {
  if (level === 'danger') return 'red'
  if (level === 'warn') return 'amber'
  return 'accent'
}

function noticeIcon(notice: EnergyNotice): string {
  if (notice.kind === 'tyre') return 'tyre'
  return notice.kind === 'battery' ? 'bolt' : 'fuel'
}

function noticeValue(notice: EnergyNotice): string {
  return notice.kind === 'tyre' ? '异常' : `${Math.round(notice.percent)}%`
}

function noticeAdvice(notice: EnergyNotice): string {
  if (notice.kind === 'tyre') {
    return '请尽快检查轮胎气压，将胎压补充至标准值后再行驶，避免影响行车安全。'
  }
  if (notice.kind === 'battery') {
    return '建议尽快连接充电桩补电，避免电量耗尽导致车辆进入深度休眠或动力受限。'
  }
  return '建议尽快前往附近加油站加油，避免燃油耗尽影响行程。'
}

const noticePrimaryLabel = computed(() => {
  if (selectedNotice.value?.kind === 'tyre') return '查看胎压监测'
  return `查找附近${selectedNotice.value?.kind === 'battery' ? '充电站' : '加油站'}`
})

function openNotice(notice: EnergyNotice) {
  selectedNotice.value = notice
  detailVisible.value = true
  if (!notice.read) void notices.markRead(notice.id)
}

async function onNoticePrimary() {
  const notice = selectedNotice.value
  if (!notice) return
  // 告警属于其他车辆时，先确认是否切换车辆再处理
  const switched = await confirmSwitchVehicle({
    id: notice.vehicleId,
    name: notice.vehicleName,
    plate: notice.vehiclePlate,
  })
  if (!switched) return
  detailVisible.value = false
  if (notice.kind === 'tyre') {
    // 跳转首页并定位到胎压监测区
    router.push({ path: '/home', query: { section: 'tyre' } })
    return
  }
  router.push('/location')
}

/** 告警不属于当前车辆时，先确认并切换到对应车辆 */
async function confirmSwitchVehicle(target: VehicleTarget): Promise<boolean> {
  const current = currentVehicle.value
  if (!current || !target.id || target.id === current.id) return true
  const targetVehicle = session.vehicles.find((v) => v.id === target.id)
  if (!targetVehicle) {
    showToast('该车辆已不在当前账户下')
    return false
  }
  const targetName = targetVehicle.name || target.name || '我的座驾'
  const targetPlate = targetVehicle.plate || target.plate || ''
  try {
    await showConfirmDialog({
      title: '切换车辆',
      message: `该告警来自「${targetName}」${targetPlate ? `（${targetPlate}）` : ''}，当前选中的是「${current.name || '我的座驾'}」。是否切换到该车辆并处理？`,
      messageAlign: 'left',
      confirmButtonText: '切换并处理',
      cancelButtonText: '取消',
    })
  } catch {
    return false
  }
  await session.selectVehicle(targetVehicle.id)
  await vehicle.loadCurrent(true)
  return true
}

/** 车辆提醒的处理入口：其他车辆需先确认切换 */
async function handleAlertAction(row: AlertRow) {
  if (!row.action) return
  const switched = await confirmSwitchVehicle({
    id: row.vehicleId,
    name: row.vehicleName,
    plate: row.vehiclePlate,
  })
  if (!switched) return
  goFix(row.action.focus)
}

/** 跳转到车控页对应控制项并自动定位高亮 */
function goFix(focus: AlertFocus) {
  router.push({ path: '/control', query: { focus } })
}

/** 拉取全部车辆状态，并为其他车辆补生成能源 / 胎压告警消息 */
async function syncAccountNotices() {
  await settings.hydrate()
  await notices.hydrate()
  await vehicle.loadAccountStatuses()
  const currentId = currentVehicle.value?.id
  await Promise.all(
    session.vehicles
      .filter((v) => v.id !== currentId)
      .map(async (v) => {
        const vehicleStatus = accountStatuses.value[v.id]
        if (!vehicleStatus) return
        try {
          await energyAlert.syncVehicleNotices(v, vehicleStatus)
        } catch {
          /* 单台车告警生成失败不影响其他车辆 */
        }
      }),
  )
}

async function clearNotices() {
  try {
    await showConfirmDialog({
      title: '清空告警消息',
      message: '确定清空全部告警消息吗？',
      confirmButtonText: '清空',
    })
  } catch {
    return
  }
  await notices.clear()
  showToast('告警消息已清空')
}

async function manualRefresh() {
  await vehicle.refresh()
  await syncAccountNotices()
  if (!vehicle.error) showToast('已刷新车辆提醒')
}

async function clearActivity() {
  try {
    await showConfirmDialog({
      title: '清空操作记录',
      message: '确定清空近 7 天的全部操作记录吗？',
      confirmButtonText: '清空',
    })
  } catch {
    return
  }
  await vehicle.clearActivity()
  showToast('操作记录已清空')
}

onMounted(() => {
  notices.hydrate().catch(() => undefined)
  maintenance
    .hydrate()
    .then(() => maintenance.migrateLegacy(session.currentVehicle))
    .catch(() => undefined)
  vehicle.hydrateActivity().catch(() => undefined)
  if (!vehicle.status && !vehicle.loading) {
    vehicle.loadCurrent().catch(() => undefined)
  }
  // 汇总账户下全部车辆的提醒与告警消息
  syncAccountNotices().catch(() => undefined)
})
</script>

<style scoped>
.icon-btn.spinning .app-icon {
  animation: spin 0.9s linear infinite;
}

/* ---- 概览 ---- */
.summary-row {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
}

.summary-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 12px 4px;
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: var(--bg-card);
  box-shadow: var(--card-shadow-sm), var(--card-sheen);
}

.summary-item.active {
  border-color: rgba(var(--amber-rgb), 0.4);
  background: linear-gradient(150deg, rgba(var(--amber-rgb), 0.12), var(--bg-card));
  box-shadow: var(--neu-inset);
}

.summary-num {
  font-size: 22px;
  font-weight: 800;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
}

.summary-item.active .summary-num {
  color: var(--amber);
}

.summary-item.off .summary-num {
  color: var(--text-3);
}

.summary-label {
  font-size: 11px;
  color: var(--text-3);
  white-space: nowrap;
}

/* ---- 能源告警 ---- */
.notice-card {
  padding: 2px 0;
  overflow: hidden;
}

.empty-card .van-loading {
  margin-bottom: 8px;
}

.notice-row {
  display: flex;
  align-items: center;
  gap: 11px;
  width: 100%;
  padding: 13px 14px;
  border: none;
  background: none;
  color: var(--text);
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition: background 0.18s ease;
}

.notice-row + .notice-row {
  border-top: 1px solid var(--line);
}

.notice-row:active {
  background: rgba(var(--tint-rgb), 0.08);
}

.notice-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  border-radius: 13px;
  flex-shrink: 0;
  background: rgba(var(--red-rgb), 0.14);
  color: var(--red);
}

.notice-icon.fuel {
  background: rgba(var(--amber-rgb), 0.16);
  color: var(--amber);
}

.notice-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.notice-title-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.notice-title {
  font-size: 13.5px;
  font-weight: 700;
  line-height: 1.4;
}

.notice-unread {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--red);
  box-shadow: 0 0 8px rgba(var(--red-rgb), 0.8);
  flex-shrink: 0;
}

.notice-percent {
  margin-left: auto;
  font-size: 13px;
  font-weight: 800;
  color: var(--red);
  font-variant-numeric: tabular-nums;
}

.notice-percent.text {
  font-size: 11.5px;
}

.notice-tyres {
  margin-top: 3px;
}

.notice-row .notice-icon.fuel ~ .notice-main .notice-percent {
  color: var(--amber);
}

.notice-detail {
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.notice-meta {
  font-size: 10.5px;
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.notice-other-tag {
  display: inline-block;
  margin-right: 5px;
  padding: 0 5px;
  border-radius: 5px;
  background: var(--amber-soft);
  color: var(--amber);
  font-size: 10px;
  font-weight: 600;
  line-height: 1.5;
}

.notice-chevron {
  flex-shrink: 0;
}

.empty-card.compact {
  padding: 20px 16px 18px;
}

/* ---- 能源告警详情弹窗 ---- */
.notice-popup {
  background: var(--bg-popup) !important;
}

.notice-detail-panel {
  padding: 26px 20px calc(20px + var(--safe-bottom));
  text-align: center;
}

.notice-detail-emblem {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 58px;
  height: 58px;
  border-radius: 20px;
  margin-bottom: 12px;
  color: var(--red);
  background: linear-gradient(150deg, rgba(var(--red-rgb), 0.22), rgba(var(--red-rgb), 0.08));
  border: 1px solid rgba(var(--red-rgb), 0.32);
  box-shadow: 0 12px 26px rgba(var(--red-rgb), 0.2), var(--neu-shadow-sm);
}

.notice-detail-emblem.fuel {
  color: var(--amber);
  background: linear-gradient(150deg, rgba(var(--amber-rgb), 0.25), rgba(var(--amber-rgb), 0.08));
  border-color: rgba(var(--amber-rgb), 0.36);
  box-shadow: 0 12px 26px rgba(var(--amber-rgb), 0.2), var(--neu-shadow-sm);
}

.notice-detail-title {
  font-size: 18px;
  font-weight: 800;
  letter-spacing: 0.3px;
}

.notice-detail-badges {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin-top: 10px;
}

.notice-detail-gauge {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  margin-top: 18px;
  padding: 16px 12px 14px;
  border-radius: 18px;
  background: rgba(var(--tint-rgb), 0.05);
  border: 1px solid var(--line);
  box-shadow: var(--neu-inset);
}

.notice-detail-value {
  font-size: 42px;
  font-weight: 800;
  line-height: 1;
  letter-spacing: -1px;
  color: var(--red);
  font-variant-numeric: tabular-nums;
}

.notice-detail-panel.fuel .notice-detail-value {
  color: var(--amber);
}

.notice-detail-value i {
  margin-left: 2px;
  font-size: 16px;
  font-style: normal;
  font-weight: 700;
}

.notice-detail-threshold {
  font-size: 11.5px;
  color: var(--text-3);
}

.notice-detail-threshold.tyre-threshold {
  display: block;
  margin-top: 9px;
}

.notice-detail-tyres {
  display: flex;
  justify-content: center;
  margin-top: 18px;
}

.notice-detail-text {
  margin: 14px 0 0;
  font-size: 13px;
  line-height: 1.65;
  color: var(--text-2);
}

.notice-detail-advice {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  margin-top: 12px;
  padding: 11px 12px;
  border-radius: 14px;
  background: rgba(var(--tint-rgb), 0.06);
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-2);
  text-align: left;
}

.notice-detail-advice .app-icon {
  margin-top: 2px;
  flex-shrink: 0;
  color: var(--amber);
}

.notice-detail-meta {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 12px;
  font-size: 11px;
  color: var(--text-3);
}

.notice-detail-switch-tip {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 12px;
  padding: 10px 11px;
  border-radius: 12px;
  background: var(--amber-soft);
  color: var(--amber);
  font-size: 11.5px;
  line-height: 1.55;
  text-align: left;
}

.notice-detail-switch-tip .app-icon {
  margin-top: 2px;
  flex-shrink: 0;
}

.notice-detail-actions {
  display: grid;
  grid-template-columns: 1fr 1.4fr;
  gap: 10px;
  margin-top: 18px;
}

/* ---- 提醒列表 ---- */
.alert-card {
  padding: 4px 14px;
}

.alert-row {
  display: flex;
  align-items: flex-start;
  gap: 11px;
  padding: 12px 0;
}
.alert-row + .alert-row {
  border-top: 1px solid var(--line);
}

.alert-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 12px;
  flex-shrink: 0;
  background: var(--accent-soft);
  color: var(--accent);
}
.alert-icon.amber {
  background: var(--amber-soft);
  color: var(--amber);
}
.alert-icon.red {
  background: var(--red-soft);
  color: var(--red);
}
.alert-icon.blue {
  background: var(--accent-soft);
  color: var(--accent);
}

.alert-main {
  flex: 1;
  min-width: 0;
}

.alert-title-row {
  display: flex;
  align-items: center;
  gap: 7px;
}

.alert-owner-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 2px;
  font-size: 10.5px;
  color: var(--text-3);
}

.alert-owner {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.alert-other-tag {
  flex-shrink: 0;
  padding: 0 5px;
  border-radius: 5px;
  background: var(--amber-soft);
  color: var(--amber);
  font-size: 10px;
  font-weight: 600;
  line-height: 1.5;
}

.alert-title {
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.4;
}
.alert-title.amber {
  color: var(--amber);
}
.alert-title.red {
  color: var(--red);
}
.alert-title.blue {
  color: var(--accent);
}

.alert-level {
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: 6px;
  font-size: 10px;
  font-weight: 600;
  background: var(--accent-soft);
  color: var(--accent);
}
.alert-level.amber {
  background: var(--amber-soft);
  color: var(--amber);
}
.alert-level.red {
  background: var(--red-soft);
  color: var(--red);
}
.alert-level.blue {
  background: var(--accent-soft);
  color: var(--accent);
}

.alert-detail {
  margin-top: 3px;
  font-size: 12px;
  line-height: 1.55;
  color: var(--text-2);
}

.alert-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 6px;
}

.alert-time {
  font-size: 11px;
  color: var(--text-3);
}

/* 可操作告警的快捷按钮：跳转车控页对应控制项 */
.alert-action {
  display: inline-flex;
  align-items: center;
  gap: 1px;
  flex-shrink: 0;
  padding: 3px 6px 3px 10px;
  border: 1px solid transparent;
  border-radius: 999px;
  font-family: inherit;
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.4;
  cursor: pointer;
  transition: transform 0.15s ease, opacity 0.15s ease;
}
.alert-action.amber {
  color: var(--amber);
  background: var(--amber-soft);
  border-color: rgba(var(--amber-rgb), 0.32);
}
.alert-action.blue {
  color: var(--accent);
  background: var(--accent-soft);
  border-color: rgba(var(--accent-rgb), 0.3);
}
.alert-action:active {
  transform: scale(0.96);
  opacity: 0.85;
}

/* ---- 保养提醒 ---- */
.maint-notice-card {
  padding: 0;
  overflow: hidden;
}

.maint-notice-card.due {
  border-color: rgba(var(--amber-rgb), 0.42);
}

.maint-notice-card.danger {
  border-color: rgba(var(--red-rgb), 0.42);
}

.maint-notice-row {
  display: flex;
  align-items: flex-start;
  gap: 11px;
  width: 100%;
  padding: 13px 14px;
  border: none;
  background: none;
  color: var(--text);
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  transition: background 0.18s ease;
}

.maint-notice-row:active {
  background: rgba(var(--tint-rgb), 0.08);
}

.maint-notice-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 12px;
  flex-shrink: 0;
  background: var(--green-soft);
  color: var(--green);
}

.maint-notice-icon.due {
  background: var(--amber-soft);
  color: var(--amber);
}

.maint-notice-icon.danger {
  background: var(--red-soft);
  color: var(--red);
}

.maint-notice-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.maint-notice-title-row {
  display: flex;
  align-items: center;
  gap: 7px;
}

.maint-notice-title {
  font-size: 13.5px;
  font-weight: 700;
  line-height: 1.4;
}

.maint-notice-card.due .maint-notice-title {
  color: var(--amber);
}

.maint-notice-card.danger .maint-notice-title {
  color: var(--red);
}

.maint-notice-tag {
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: 6px;
  font-size: 10px;
  font-weight: 600;
  background: var(--green-soft);
  color: var(--green);
}

.maint-notice-tag.due {
  background: var(--amber-soft);
  color: var(--amber);
}

.maint-notice-tag.danger {
  background: var(--red-soft);
  color: var(--red);
}

.maint-notice-detail {
  font-size: 12px;
  line-height: 1.55;
  color: var(--text-2);
}

.maint-notice-meta {
  font-size: 11px;
  line-height: 1.5;
  color: var(--text-3);
  word-break: break-word;
}

.maint-notice-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 3px;
}

.maint-chip {
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 600;
  background: rgba(var(--tint-rgb), 0.1);
  color: var(--text-2);
  font-variant-numeric: tabular-nums;
}

.maint-chip.due {
  background: var(--amber-soft);
  color: var(--amber);
}

.maint-notice-chevron {
  flex-shrink: 0;
  margin-top: 10px;
}

/* ---- 操作记录 ---- */
.log-card {
  padding: 4px 14px;
}

.log-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 0;
}
.log-row + .log-row {
  border-top: 1px solid var(--line);
}

.log-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: var(--green-soft);
  color: var(--green);
  flex-shrink: 0;
}
.log-icon.fail {
  background: var(--red-soft);
  color: var(--red);
}

.log-main {
  flex: 1;
  min-width: 0;
}

.log-text {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.4;
  word-break: break-word;
}

.log-time {
  margin-top: 2px;
  font-size: 11px;
  color: var(--text-3);
}

.log-tag {
  flex-shrink: 0;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 600;
  background: var(--green-soft);
  color: var(--green);
}
.log-tag.fail {
  background: var(--red-soft);
  color: var(--red);
}

/* ---- 空状态 ---- */
.empty-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 28px 16px 24px;
  text-align: center;
}

.empty-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 54px;
  height: 54px;
  border-radius: 18px;
  background: rgba(var(--tint-rgb), 0.1);
  color: var(--text-3);
  margin-bottom: 2px;
}
.empty-icon.ok {
  background: var(--green-soft);
  color: var(--green);
}

.empty-title {
  font-size: 15px;
  font-weight: 700;
}

.empty-desc {
  margin: 0 0 6px;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--text-3);
  max-width: 300px;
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
