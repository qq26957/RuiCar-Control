<template>
  <div class="page maintenance-page">
    <header class="page-header maintenance-header">
      <div class="header-left">
        <button type="button" class="icon-btn" aria-label="返回" @click="goBack">
          <AppIcon name="chevronLeft" :size="20" />
        </button>
        <div class="header-text">
          <h1>汽车保养</h1>
          <div class="sub ellipsis">
            {{ settings.vehicleDisplayName(currentVehicle) }}
            <template v-if="currentVehicle?.plate"> · {{ currentVehicle.plate }}</template>
          </div>
        </div>
      </div>
      <button
        type="button"
        class="icon-btn"
        :class="{ spinning: syncing }"
        aria-label="同步云端保养记录"
        @click="syncFromCloud(false)"
      >
        <AppIcon name="refresh" :size="19" />
      </button>
    </header>

    <!-- ============ 当前保养状态 ============ -->
    <div class="card status-card" :class="statusTone">
      <div class="status-head">
        <span class="status-icon"><AppIcon name="wrench" :size="19" /></span>
        <div class="status-title-box">
          <div class="status-title">{{ statusTitle }}</div>
          <div class="status-sub ellipsis">{{ evaluation?.policy.label ?? '--' }}</div>
        </div>
        <span class="pill" :class="statusPill">{{ statusBadge }}</span>
      </div>

      <template v-if="evaluation?.hasRecord && evaluation.lastRecord">
        <div class="status-grid">
          <div class="status-cell">
            <span class="cell-label">下次保养时间</span>
            <span class="cell-value">
              {{ evaluation.nextDateKey ? formatDateFullCN(evaluation.nextDateKey) : '--' }}
            </span>
            <span class="cell-extra" :class="{ due: evaluation.timeDue }">
              {{ maintenanceDaysText(evaluation.daysLeft) }}
            </span>
          </div>
          <div class="status-cell">
            <span class="cell-label">下次保养里程</span>
            <span class="cell-value">
              {{
                evaluation.nextOdometerKm !== null
                  ? `${formatNumber(evaluation.nextOdometerKm)} km`
                  : '--'
              }}
            </span>
            <span class="cell-extra" :class="{ due: evaluation.kmDue }">
              {{ maintenanceKmText(evaluation.kmLeft) }}
            </span>
          </div>
        </div>

        <div class="progress-block">
          <div class="progress-row">
            <span>时间进度（{{ evaluation.policy.intervalMonths }} 个月）</span>
            <b>{{ evaluation.timeProgress ?? 0 }}%</b>
          </div>
          <div class="progress-track">
            <span
              class="progress-fill"
              :class="{ due: evaluation.timeDue }"
              :style="{ width: `${evaluation.timeProgress ?? 0}%` }"
            />
          </div>
          <div class="progress-row">
            <span>里程进度（{{ formatNumber(evaluation.policy.intervalKm, 0) }} km）</span>
            <b>{{ evaluation.kmProgress ?? 0 }}%</b>
          </div>
          <div class="progress-track">
            <span
              class="progress-fill"
              :class="{ due: evaluation.kmDue }"
              :style="{ width: `${evaluation.kmProgress ?? 0}%` }"
            />
          </div>
        </div>

        <div class="last-record">
          <span class="pill accent">{{ sourceLabel(evaluation.lastRecord.source) }}</span>
          <span class="last-record-text">
            上次保养：{{ formatDateFullCN(evaluation.lastRecord.dateKey) }} ·
            {{ formatNumber(evaluation.lastRecord.odometerKm) }} km
          </span>
        </div>
      </template>

      <p v-else class="status-empty">
        尚未记录保养时间和里程。可手动填写，或点击右上角刷新按钮从云端同步保养记录，保存后自动推算下次保养。
      </p>

      <div class="reminder-row">
        <div class="reminder-text">
          <div class="reminder-title">保养到期提醒</div>
          <div class="reminder-desc">
            时间剩余 10 天或里程剩余 100 km 时主动提醒；关闭后不再提醒保养
          </div>
        </div>
        <van-switch
          :model-value="settings.maintenanceReminderEnabled"
          size="22"
          @update:model-value="onToggleReminder"
        />
      </div>
    </div>

    <!-- ============ 记录保养 ============ -->
    <SectionCard title="记录保养">
      <div class="card form-card">
        <div class="form-row">
          <label class="form-label" for="maint-date">保养日期</label>
          <input
            id="maint-date"
            v-model="dateInput"
            type="date"
            class="form-input"
            :max="todayKey"
          />
        </div>
        <div class="form-row">
          <label class="form-label" for="maint-odo">保养时里程</label>
          <div class="odo-input-wrap">
            <input
              id="maint-odo"
              v-model="odometerInput"
              type="text"
              inputmode="decimal"
              maxlength="10"
              class="form-input"
              placeholder="例如 12500"
              @keyup.enter="saveRecord"
            />
            <span class="odo-unit">km</span>
          </div>
        </div>
        <div class="form-actions">
          <van-button size="small" round :loading="syncing" @click="syncFromCloud(false)">
            同步云端记录
          </van-button>
          <van-button size="small" round type="primary" :loading="saving" @click="saveRecord">
            保存保养记录
          </van-button>
        </div>
        <p class="form-tip">
          当前车辆总里程：{{ currentOdoText }}。保存后下次保养时间与里程自动顺延，保养提醒随之取消。
        </p>
      </div>
    </SectionCard>

    <!-- ============ 奇瑞保养政策 ============ -->
    <SectionCard title="奇瑞保养政策">
      <div v-if="policy" class="card policy-card">
        <div class="policy-head">
          <span class="policy-icon"><AppIcon name="shield" :size="18" /></span>
          <div class="policy-title-box">
            <div class="policy-title">{{ policy.label }}</div>
            <div class="policy-sub">按车型与动力类型自动匹配</div>
          </div>
        </div>
        <div class="policy-grid">
          <div class="policy-item">
            <span class="policy-cap">首保</span>
            <b>{{ formatNumber(policy.firstKm, 0) }} km / {{ policy.firstMonths }} 个月</b>
          </div>
          <div class="policy-item">
            <span class="policy-cap">常规周期</span>
            <b>{{ formatNumber(policy.intervalKm, 0) }} km / {{ policy.intervalMonths }} 个月</b>
          </div>
        </div>
        <div class="policy-items">
          <div class="policy-items-title">常规保养项目</div>
          <ul>
            <li v-for="item in policy.items" :key="item">{{ item }}</li>
          </ul>
        </div>
        <div class="policy-basis">
          <AppIcon name="info" :size="13" />
          <span>{{ policy.basis }}</span>
        </div>
        <p class="policy-note">
          不同年款 / 配置的保养政策可能略有差异，实际请以随车《用户保养手册》与授权服务店为准。
        </p>
      </div>
    </SectionCard>

    <!-- ============ 保养记录 ============ -->
    <SectionCard title="保养记录">
      <div v-if="records.length" class="card history-card">
        <div v-for="rec in records" :key="rec.id" class="history-row">
          <span class="history-icon"><AppIcon name="check" :size="13" /></span>
          <div class="history-main">
            <div class="history-title">
              {{ formatDateFullCN(rec.dateKey) }} · {{ formatNumber(rec.odometerKm) }} km
            </div>
            <div class="history-sub">
              <span
                class="pill"
                :class="rec.source === 'cloud' ? 'green' : rec.source === 'manual' ? 'accent' : ''"
              >
                {{ sourceLabel(rec.source) }}
              </span>
              <span class="history-time">记录于 {{ formatRelative(rec.createdAt) }}</span>
            </div>
          </div>
          <button
            type="button"
            class="history-del"
            aria-label="删除保养记录"
            @click="deleteRecord(rec)"
          >
            <AppIcon name="x" :size="14" />
          </button>
        </div>
      </div>
      <div v-else class="card empty-card">
        <span class="empty-icon"><AppIcon name="wrench" :size="24" /></span>
        <div class="empty-title">暂无保养记录</div>
        <p class="empty-desc">
          在上方填写保养日期与保养时里程，或从云端同步；保存后自动推算下次保养并提醒。
        </p>
      </div>
    </SectionCard>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { showConfirmDialog, showToast } from 'vant'
import AppIcon from '@/components/AppIcon.vue'
import SectionCard from '@/components/SectionCard.vue'
import {
  maintenanceDaysText,
  maintenanceKmText,
  maintenanceReminderTitle,
  type MaintenanceRecord,
} from '@/services/maintenance-policy'
import { hapticSuccess, hapticTap } from '@/services/native'
import { useMaintenanceStore } from '@/stores/maintenance'
import { useSessionStore } from '@/stores/session'
import { useSettingsStore } from '@/stores/settings'
import { useVehicleStore } from '@/stores/vehicle'
import { formatDateFullCN, formatNumber, toDateKey } from '@/utils/dates'
import { formatRelative } from '@/utils/format'

const router = useRouter()
const session = useSessionStore()
const settings = useSettingsStore()
const vehicle = useVehicleStore()
const maintenance = useMaintenanceStore()

const todayKey = ref(toDateKey(new Date()))
const dateInput = ref(todayKey.value)
const odometerInput = ref('')
const saving = ref(false)
const syncing = ref(false)
const cloudTotalKm = ref<number | null>(null)
let odometerPrefilled = false

const currentVehicle = computed(() => session.currentVehicle)
const currentVehicleId = computed(() => session.currentVehicleId ?? currentVehicle.value?.id ?? '')

/** 当前总里程：优先车况遥测，其次云端行驶统计 */
const effectiveOdometerKm = computed<number | null>(() => {
  const odo = vehicle.status?.odometerKm
  if (typeof odo === 'number' && Number.isFinite(odo)) return odo
  return cloudTotalKm.value
})

const currentOdoText = computed(() =>
  effectiveOdometerKm.value === null
    ? '未获取'
    : `${formatNumber(effectiveOdometerKm.value)} km`,
)

const records = computed(() => maintenance.recordsFor(currentVehicle.value))

const evaluation = computed(() =>
  maintenance.evaluate(currentVehicle.value, effectiveOdometerKm.value),
)

const policy = computed(() => evaluation.value?.policy ?? null)

const statusTone = computed(() => {
  const ev = evaluation.value
  if (!ev || !ev.hasRecord) return 'none'
  if (!settings.maintenanceReminderEnabled) return 'muted'
  if (ev.triggered) return ev.overdue ? 'danger' : 'due'
  return 'ok'
})

const statusTitle = computed(() => {
  const ev = evaluation.value
  if (!ev || !ev.hasRecord) return '尚未记录保养信息'
  if (!settings.maintenanceReminderEnabled) return '保养提醒已关闭'
  if (ev.triggered) return `保养提醒：${maintenanceReminderTitle(ev)}`
  return '保养状态正常'
})

const statusBadge = computed(() => {
  const ev = evaluation.value
  if (!ev || !ev.hasRecord) return '未记录'
  if (!settings.maintenanceReminderEnabled) return '已关闭'
  if (ev.triggered) return ev.overdue ? '已超期' : '即将到期'
  return '正常'
})

const statusPill = computed(() => {
  if (statusTone.value === 'ok') return 'green'
  if (statusTone.value === 'due') return 'amber'
  if (statusTone.value === 'danger') return 'red'
  return ''
})

function sourceLabel(source: MaintenanceRecord['source']): string {
  if (source === 'cloud') return '云端同步'
  if (source === 'legacy') return '历史记录'
  return '手动记录'
}

function goBack() {
  hapticTap(settings.hapticEnabled)
  if (window.history.length > 1) router.back()
  else router.replace('/settings')
}

function resetForm() {
  todayKey.value = toDateKey(new Date())
  dateInput.value = todayKey.value
  odometerPrefilled = false
  odometerInput.value =
    effectiveOdometerKm.value !== null ? String(Math.round(effectiveOdometerKm.value)) : ''
  if (odometerInput.value) odometerPrefilled = true
}

function onToggleReminder(value: boolean) {
  hapticTap(settings.hapticEnabled)
  void settings.update({ maintenanceReminderEnabled: value })
  showToast(value ? '已开启保养到期提醒' : '已关闭保养到期提醒')
}

/** 联动云端查询保养时间与里程（adapter.getTripStats 的 maintenanceKm / maintenanceDate） */
async function syncFromCloud(silent = false) {
  const v = currentVehicle.value
  const adapter = session.adapter
  if (!v) return
  if (typeof adapter.getTripStats !== 'function') {
    if (!silent) showToast('当前数据源暂不支持云端保养记录查询')
    return
  }
  if (syncing.value) return
  syncing.value = true
  try {
    const stats = await adapter.getTripStats(v)
    if (typeof stats.totalKm === 'number' && Number.isFinite(stats.totalKm)) {
      cloudTotalKm.value = stats.totalKm
    }
    const km = stats.maintenanceKm
    const date = stats.maintenanceDate
    if (km === null || !Number.isFinite(km) || km <= 0) {
      if (!silent) showToast('云端暂未查询到保养记录，可手动填写保养时间和里程')
      return
    }
    const res = await maintenance.importCloudRecord(v, km, date)
    if (res.ok && res.added) {
      await hapticSuccess(settings.hapticEnabled)
      showToast(`已同步云端保养记录：${formatNumber(km)} km`)
    } else if (!res.ok) {
      // 云端只有里程没有日期：预填保养里程，提示用户补充日期
      if (date === null || !Number.isFinite(date)) {
        odometerInput.value = String(Math.round(km))
      }
      if (!silent) showToast(res.message)
    } else if (!silent) {
      showToast('云端保养记录已同步')
    }
  } catch (err: any) {
    if (!silent) showToast(err?.message ?? '云端保养记录查询失败，请稍后重试')
  } finally {
    syncing.value = false
  }
}

async function saveRecord() {
  if (saving.value) return
  const v = currentVehicle.value
  if (!v) return
  const dateKey = dateInput.value.trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    showToast('请选择保养日期')
    return
  }
  const raw = odometerInput.value.trim().replace(/,/g, '')
  const odo = Number(raw)
  if (!raw || !Number.isFinite(odo) || odo <= 0) {
    showToast('请输入有效的保养里程（km）')
    return
  }
  if (odo > 2000000) {
    showToast('里程数值过大，请检查是否输入正确')
    return
  }
  saving.value = true
  try {
    const res = await maintenance.addRecord(v, { dateKey, odometerKm: odo, source: 'manual' })
    if (!res.ok) {
      showToast(res.message)
      return
    }
    await hapticSuccess(settings.hapticEnabled)
    showToast(res.added ? '保养记录已保存，下次保养提醒已顺延' : res.message)
    if (res.added) resetForm()
  } finally {
    saving.value = false
  }
}

async function deleteRecord(rec: MaintenanceRecord) {
  const v = currentVehicle.value
  if (!v) return
  try {
    await showConfirmDialog({
      title: '删除保养记录',
      message: `确定删除 ${formatDateFullCN(rec.dateKey)}（${formatNumber(rec.odometerKm)} km）的保养记录吗？`,
      confirmButtonText: '删除',
    })
  } catch {
    return
  }
  const removed = await maintenance.removeRecord(v, rec.id)
  if (removed) showToast('保养记录已删除')
}

watch(
  () => currentVehicleId.value,
  async () => {
    cloudTotalKm.value = null
    await maintenance.migrateLegacy(currentVehicle.value)
    resetForm()
    await syncFromCloud(true)
  },
)

watch(effectiveOdometerKm, (km) => {
  if (km !== null && !odometerPrefilled) {
    odometerPrefilled = true
    odometerInput.value = String(Math.round(km))
  }
})

onMounted(async () => {
  await maintenance.hydrate()
  await settings.hydrate()
  await maintenance.migrateLegacy(currentVehicle.value)
  resetForm()
  if (!vehicle.status && !vehicle.loading) {
    vehicle.loadCurrent().catch(() => undefined)
  }
  await syncFromCloud(true)
})
</script>

<style scoped>
.page.maintenance-page {
  padding-bottom: calc(28px + var(--safe-bottom));
}

/* ---- 顶部 ---- */
.maintenance-header .header-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.maintenance-header .header-text {
  min-width: 0;
}

.maintenance-header h1 {
  font-size: 20px;
  line-height: 1.25;
}

.icon-btn.spinning .app-icon {
  animation: spin 0.9s linear infinite;
}

/* ---- 保养状态卡 ---- */
.status-card {
  position: relative;
  overflow: hidden;
}

.status-card.ok {
  border-color: rgba(var(--green-rgb), 0.34);
}

.status-card.due {
  border-color: rgba(var(--amber-rgb), 0.42);
  background:
    linear-gradient(150deg, rgba(var(--amber-rgb), 0.12), transparent 60%),
    var(--bg-card);
}

.status-card.danger {
  border-color: rgba(var(--red-rgb), 0.42);
  background:
    linear-gradient(150deg, rgba(var(--red-rgb), 0.12), transparent 60%),
    var(--bg-card);
}

.status-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.status-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  border-radius: 13px;
  flex-shrink: 0;
  background: var(--accent-soft);
  color: var(--accent);
}

.status-card.ok .status-icon {
  background: var(--green-soft);
  color: var(--green);
}

.status-card.due .status-icon {
  background: var(--amber-soft);
  color: var(--amber);
}

.status-card.danger .status-icon {
  background: var(--red-soft);
  color: var(--red);
}

.status-title-box {
  flex: 1;
  min-width: 0;
}

.status-title {
  font-size: 15px;
  font-weight: 700;
  line-height: 1.35;
}

.status-sub {
  margin-top: 2px;
  font-size: 11.5px;
  color: var(--text-3);
}

.status-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
  margin-top: 14px;
}

.status-cell {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 11px 12px;
  border-radius: 14px;
  border: 1px solid var(--line);
  background: rgba(var(--tint-rgb), 0.05);
  box-shadow: var(--neu-inset);
  min-width: 0;
}

.cell-label {
  font-size: 11px;
  color: var(--text-3);
}

.cell-value {
  font-size: 13px;
  font-weight: 700;
  line-height: 1.35;
  word-break: break-word;
}

.cell-extra {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--green);
  font-variant-numeric: tabular-nums;
}

.cell-extra.due {
  color: var(--amber);
}

.progress-block {
  margin-top: 14px;
}

.progress-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11.5px;
  color: var(--text-3);
}

.progress-row + .progress-row {
  margin-top: 10px;
}

.progress-row b {
  color: var(--text-2);
  font-variant-numeric: tabular-nums;
}

.progress-track {
  height: 7px;
  margin-top: 5px;
  border-radius: 999px;
  overflow: hidden;
  background: rgba(var(--tint-rgb), 0.14);
}

.progress-fill {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(90deg, rgba(var(--accent-rgb), 0.7), var(--accent));
  transition: width 0.3s ease;
}

.progress-fill.due {
  background: linear-gradient(90deg, rgba(var(--amber-rgb), 0.7), var(--amber));
}

.last-record {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px dashed var(--line);
}

.last-record-text {
  font-size: 12px;
  color: var(--text-2);
}

.status-empty {
  margin: 12px 0 0;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--text-2);
}

.reminder-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 14px;
  padding: 12px;
  border-radius: 14px;
  background: rgba(var(--tint-rgb), 0.05);
  border: 1px solid var(--line);
}

.reminder-text {
  flex: 1;
  min-width: 0;
}

.reminder-title {
  font-size: 13px;
  font-weight: 700;
}

.reminder-desc {
  margin-top: 2px;
  font-size: 11px;
  line-height: 1.5;
  color: var(--text-3);
}

/* ---- 记录表单 ---- */
.form-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.form-row + .form-row {
  margin-top: 12px;
}

.form-label {
  flex-shrink: 0;
  width: 74px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-2);
}

.form-input {
  flex: 1;
  min-width: 0;
  height: 42px;
  padding: 0 12px;
  border-radius: 12px;
  border: 1px solid var(--line-strong);
  background: var(--bg-input);
  box-shadow: var(--neu-inset);
  color: var(--text);
  font-size: 14.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  outline: none;
  transition: border-color 0.18s ease;
}

.form-input:focus {
  border-color: var(--accent);
}

.form-input::placeholder {
  color: var(--placeholder);
  font-weight: 400;
  font-size: 13px;
}

.odo-input-wrap {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.odo-unit {
  flex-shrink: 0;
  font-size: 13px;
  font-weight: 700;
  color: var(--text-2);
}

.form-actions {
  display: flex;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 14px;
}

.form-tip {
  margin: 12px 0 0;
  font-size: 11px;
  line-height: 1.6;
  color: var(--text-3);
}

/* ---- 保养政策 ---- */
.policy-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.policy-icon {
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

.policy-title-box {
  flex: 1;
  min-width: 0;
}

.policy-title {
  font-size: 14px;
  font-weight: 700;
  line-height: 1.4;
}

.policy-sub {
  margin-top: 1px;
  font-size: 11.5px;
  color: var(--text-3);
}

.policy-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
  margin-top: 12px;
}

.policy-item {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 10px 12px;
  border-radius: 13px;
  background: rgba(var(--tint-rgb), 0.05);
  border: 1px solid var(--line);
}

.policy-cap {
  font-size: 11px;
  color: var(--text-3);
}

.policy-item b {
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

.policy-items {
  margin-top: 12px;
}

.policy-items-title {
  font-size: 12px;
  font-weight: 700;
  color: var(--text-2);
}

.policy-items ul {
  margin: 6px 0 0;
  padding-left: 18px;
  font-size: 12.5px;
  line-height: 1.75;
  color: var(--text-2);
}

.policy-basis {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 12px 0 0;
  font-size: 11.5px;
  line-height: 1.65;
  color: var(--text-2);
}

.policy-basis .app-icon {
  margin-top: 2px;
  flex-shrink: 0;
  color: var(--accent);
}

.policy-note {
  margin: 8px 0 0;
  font-size: 11px;
  line-height: 1.6;
  color: var(--text-3);
}

/* ---- 保养记录 ---- */
.history-card {
  padding: 4px 14px;
}

.history-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 0;
}

.history-row + .history-row {
  border-top: 1px solid var(--line);
}

.history-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--green-soft);
  color: var(--green);
}

.history-main {
  flex: 1;
  min-width: 0;
}

.history-title {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.4;
  word-break: break-word;
}

.history-sub {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 4px;
}

.history-time {
  font-size: 11px;
  color: var(--text-3);
}

.history-del {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  flex-shrink: 0;
  border: 1px solid var(--line);
  background: rgba(var(--tint-rgb), 0.06);
  color: var(--text-3);
  cursor: pointer;
  transition: all 0.16s ease;
}

.history-del:active {
  transform: scale(0.92);
  color: var(--red);
  border-color: rgba(var(--red-rgb), 0.4);
}

/* ---- 空状态 ---- */
.empty-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 26px 16px 22px;
  text-align: center;
}

.empty-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 52px;
  height: 52px;
  border-radius: 17px;
  margin-bottom: 2px;
  background: rgba(var(--tint-rgb), 0.1);
  color: var(--text-3);
}

.empty-title {
  font-size: 15px;
  font-weight: 700;
}

.empty-desc {
  margin: 0;
  max-width: 300px;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--text-3);
}
</style>
