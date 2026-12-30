<template>
  <div class="page settings-page">
    <header class="page-header">
      <div>
        <h1>我的</h1>
        <div class="sub">账号、安全与偏好设置</div>
      </div>
    </header>

    <!-- ============ 用户 / 车辆卡片 ============ -->
    <div class="card profile-card">
      <div class="profile-top">
        <span class="avatar">
          <AppIcon name="car" :size="26" :stroke-width="1.6" />
        </span>
        <div class="profile-info">
          <div class="profile-name">{{ displayName }}</div>
          <div class="profile-sub">
            {{ vehicleDisplayName }}
            <template v-if="currentVehicle?.plate"> · {{ currentVehicle.plate }}</template>
          </div>
        </div>
        <span class="pill accent">{{ settings.sourceMeta.badge }}</span>
      </div>

      <div class="profile-meta">
        <div class="meta-item">
          <span class="meta-label">数据源</span>
          <span class="meta-value">{{ settings.sourceMeta.name }}</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">动力类型</span>
          <span class="meta-value">{{ powertrainText }}</span>
        </div>
        <div class="meta-item">
          <span class="meta-label">VIN</span>
          <span class="meta-value mono">{{ maskedVin }}</span>
        </div>
      </div>
    </div>

    <!-- ============ 数据源与连接 ============ -->
    <SectionCard title="数据源与连接">
      <div class="card list-card">
        <div class="list-row">
          <span class="row-icon accent"><AppIcon name="wifi" :size="18" /></span>
          <div class="row-main">
            <div class="row-title">当前数据源</div>
            <div class="row-desc">{{ settings.sourceMeta.description }}</div>
          </div>
          <span class="row-value">{{ settings.sourceMeta.name }}</span>
        </div>

        <div v-if="settings.dataSource === 'openlinko'" class="list-row">
          <span class="row-icon"><AppIcon name="external" :size="18" /></span>
          <div class="row-main">
            <div class="row-title">OpenLinko 网关地址</div>
            <div class="row-desc ellipsis">{{ settings.baseUrl || '未填写' }}</div>
          </div>
        </div>

        <div v-else-if="settings.dataSource === 'carlinko'" class="list-row">
          <span class="row-icon"><AppIcon name="external" :size="18" /></span>
          <div class="row-main">
            <div class="row-title">CarLinko 账号</div>
            <div class="row-desc ellipsis">
              {{ settings.email || '手动 Token 登录' }} · 车辆 ID：{{ settings.vehicleId || '未填写' }}
            </div>
          </div>
          <span class="row-value">{{ regionLabel }}</span>
        </div>

        <div v-else-if="settings.dataSource === 'chery-cn'" class="list-row">
          <span class="row-icon"><AppIcon name="external" :size="18" /></span>
          <div class="row-main">
            <div class="row-title">奇瑞汽车账号（国内）</div>
            <div class="row-desc ellipsis">
              {{ settings.phone || '未填写手机号' }} · 车辆 VIN：{{ maskedVin }}
            </div>
          </div>
          <span class="row-value">{{ vehicleDisplayName }}</span>
        </div>

        <button type="button" class="list-row pressable as-button" @click="switchSource">
          <span class="row-icon amber"><AppIcon name="refresh" :size="18" /></span>
          <div class="row-main">
            <div class="row-title">切换数据源 / 重新登录</div>
            <div class="row-desc">返回登录页重新选择数据源并填写连接信息</div>
          </div>
          <AppIcon name="chevronRight" :size="16" class="dim" />
        </button>
      </div>
    </SectionCard>

    <!-- ============ 外观主题 ============ -->
    <SectionCard title="外观主题">
      <div class="card list-card">
        <div class="list-row column">
          <div class="row-head">
            <span class="row-icon accent"><AppIcon name="sun" :size="18" /></span>
            <div class="row-main">
              <div class="row-title">主题模式</div>
              <div class="row-desc">
                深色为深邃玻璃质感，浅色为苹果拟态风格；「跟随系统」会随系统深浅色自动切换
              </div>
            </div>
            <span class="pill accent">{{ themeLabel }}</span>
          </div>
          <div class="theme-grid">
            <button
              v-for="opt in THEME_OPTIONS"
              :key="opt.value"
              type="button"
              class="theme-option pressable"
              :class="[opt.value, { active: settings.theme === opt.value }]"
              :aria-pressed="settings.theme === opt.value"
              @click="setTheme(opt.value)"
            >
              <span class="theme-preview" :class="opt.value" aria-hidden="true">
                <span class="theme-preview-bar" />
                <span class="theme-preview-bar short" />
                <span class="theme-preview-tile" />
              </span>
              <span class="theme-option-label">
                <AppIcon :name="opt.icon" :size="13" />
                {{ opt.label }}
              </span>
              <span class="theme-option-desc">{{ opt.desc }}</span>
            </button>
          </div>
        </div>
      </div>
    </SectionCard>

    <!-- ============ 桌面小组件 ============ -->
    <SectionCard title="桌面小组件">
      <div class="card list-card">
        <div class="list-row column">
          <div class="row-head">
            <span class="row-icon accent"><AppIcon name="monitor" :size="18" /></span>
            <div class="row-main">
              <div class="row-title">车辆显示名称</div>
              <div class="row-desc">用于 App 首页与桌面小组件展示，留空则使用车辆原始名称</div>
            </div>
            <span class="pill accent">{{ currentVehicle ? vehicleDisplayName : '未选择车辆' }}</span>
          </div>
          <div class="widget-name-field">
            <input
              v-model="vehicleNameDraft"
              type="text"
              class="amap-input"
              maxlength="16"
              placeholder="例如：我的瑞虎 8"
              autocomplete="off"
              @keyup.enter="saveVehicleName"
            />
            <van-button
              size="small"
              round
              type="primary"
              :disabled="!vehicleNameDirty"
              @click="saveVehicleName"
            >
              保存
            </van-button>
          </div>
        </div>

        <button type="button" class="list-row pressable as-button" @click="openWidgetImageSheet">
          <span class="row-icon"><AppIcon name="image" :size="18" /></span>
          <div class="row-main">
            <div class="row-title">车辆模型图片</div>
            <div class="row-desc ellipsis">{{ widgetImageStatus }}</div>
          </div>
          <span v-if="widgetImagePreview" class="widget-image-thumb">
            <img :src="widgetImagePreview" alt="车辆模型预览" />
          </span>
          <AppIcon name="chevronRight" :size="16" class="dim" />
        </button>

        <div class="list-row column widget-pin-row">
          <div class="row-head">
            <span class="row-icon accent"><AppIcon name="plus" :size="18" /></span>
            <div class="row-main">
              <div class="row-title">添加到桌面</div>
              <div class="row-desc">选择尺寸一键添加，也可在桌面空白处长按手动添加</div>
            </div>
          </div>
          <div class="widget-pin-grid">
            <button
              v-for="item in WIDGET_PIN_OPTIONS"
              :key="item.type"
              type="button"
              class="widget-pin-option pressable"
              :class="{ busy: pinningType === item.type }"
              :title="item.desc"
              @click="pinWidgetToHome(item.type)"
            >
              <span class="widget-pin-size">{{ item.size }}</span>
              <span class="widget-pin-name">{{ item.name }}</span>
              <span class="widget-pin-action">
                <AppIcon :name="pinningType === item.type ? 'refresh' : 'plus'" :size="12" />
                {{ pinningType === item.type ? '添加中' : '添加' }}
              </span>
            </button>
          </div>
        </div>
      </div>
    </SectionCard>

    <!-- ============ 能源告警 ============ -->
    <SectionCard title="能源告警">
      <div class="card list-card">
        <div class="list-row column">
          <div class="row-head">
            <span
              class="row-icon"
              :class="{ amber: settings.energyAlertMode !== 'none' }"
            >
              <AppIcon name="bell" :size="18" />
            </span>
            <div class="row-main">
              <div class="row-title">能源低量告警</div>
              <div class="row-desc">
                首次打开 App 时检测：电量低于 10% 或油量低于 5% 触发告警
              </div>
            </div>
            <span
              class="pill"
              :class="settings.energyAlertMode === 'none' ? '' : 'amber'"
            >
              {{ energyAlertModeLabel }}
            </span>
          </div>
          <div class="segmented energy-seg">
            <button
              v-for="opt in ENERGY_ALERT_OPTIONS"
              :key="opt.value"
              type="button"
              class="seg-btn"
              :class="{ active: settings.energyAlertMode === opt.value }"
              :aria-pressed="settings.energyAlertMode === opt.value"
              @click="setEnergyAlertMode(opt.value)"
            >
              {{ opt.label }}
            </button>
          </div>
          <div class="energy-mode-desc">
            <AppIcon name="info" :size="13" />
            <span>{{ energyAlertModeDetail }}</span>
          </div>
        </div>
      </div>
    </SectionCard>

    <!-- ============ 汽车保养 ============ -->
    <SectionCard title="汽车保养">
      <div class="card list-card">
        <div class="list-row">
          <span
            class="row-icon"
            :class="{ amber: settings.maintenanceReminderEnabled }"
          >
            <AppIcon name="wrench" :size="18" />
          </span>
          <div class="row-main">
            <div class="row-title">保养到期提醒</div>
            <div class="row-desc">
              时间剩余 10 天或里程剩余 100 km 时主动提醒；关闭后不再提醒保养
            </div>
          </div>
          <van-switch
            :model-value="settings.maintenanceReminderEnabled"
            size="22"
            @update:model-value="onToggleMaintenanceReminder"
          />
        </div>

        <button
          type="button"
          class="list-row pressable as-button"
          @click="router.push('/maintenance')"
        >
          <span class="row-icon" :class="maintenanceRowIconClass">
            <AppIcon name="calendar" :size="18" />
          </span>
          <div class="row-main">
            <div class="row-title">保养记录与奇瑞保养规则</div>
            <div class="row-desc ellipsis">{{ maintenanceSummary }}</div>
          </div>
          <span class="pill" :class="maintenancePillClass">{{ maintenanceBadge }}</span>
          <AppIcon name="chevronRight" :size="16" class="dim" />
        </button>
      </div>
    </SectionCard>

    <!-- ============ 车辆控制安全 ============ -->
    <SectionCard title="车辆控制安全">
      <div class="card list-card">
        <div class="list-row">
          <span class="row-icon green"><AppIcon name="shield" :size="18" /></span>
          <div class="row-main">
            <div class="row-title">操作前验证 PIN</div>
            <div class="row-desc">开启后每次远程控制都需输入 4 位 PIN 码</div>
          </div>
          <van-switch
            :model-value="settings.requirePin"
            size="22"
            @update:model-value="onToggleRequirePin"
          />
        </div>

        <button type="button" class="list-row pressable as-button" @click="openPinEditor">
          <span class="row-icon"><AppIcon name="key" :size="18" /></span>
          <div class="row-main">
            <div class="row-title">车辆 PIN 码</div>
            <div class="row-desc">
              {{ settings.vehiclePin ? '已设置，点按修改或清除' : '尚未设置，设置后配合上方开关生效' }}
            </div>
          </div>
          <span class="row-value" :class="{ green: !!settings.vehiclePin }">
            {{ settings.vehiclePin ? '••••' : '未设置' }}
          </span>
        </button>

        <div class="list-row">
          <span
            class="row-icon"
            :class="{ green: settings.controlNotificationEnabled }"
          >
            <AppIcon name="bell" :size="18" />
          </span>
          <div class="row-main">
            <div class="row-title">控车通知推送</div>
            <div class="row-desc">
              解锁、开关车窗、后备箱等操作成功后推送系统通知，多条操作自动合并为一条
            </div>
          </div>
          <van-switch
            :model-value="settings.controlNotificationEnabled"
            size="22"
            @update:model-value="onToggleControlNotification"
          />
        </div>

        <div class="list-row">
          <span class="row-icon green"><AppIcon name="fingerprint" :size="18" /></span>
          <div class="row-main">
            <div class="row-title">解锁指纹验证</div>
            <div class="row-desc">解锁车辆前需通过系统指纹验证，该保护始终开启</div>
          </div>
          <span class="row-value green">已开启</span>
        </div>
      </div>
    </SectionCard>

    <!-- ============ 高德地图 ============ -->
    <SectionCard id="settings-amap" title="高德地图">
      <div class="card list-card">
        <div class="list-row column">
          <div class="row-head">
            <span class="row-icon accent"><AppIcon name="pin" :size="18" /></span>
            <div class="row-main">
              <div class="row-title">Web 端（JS API）Key 与安全密钥</div>
              <div class="row-desc">用于车辆定位地图、附近加油站 / 充电站查询与路线规划，仅保存在本机</div>
            </div>
            <span class="pill" :class="{ green: amapReady }">{{ amapStatusText }}</span>
          </div>
          <div class="amap-fields">
            <input
              v-model="amapKeyDraft"
              type="text"
              class="amap-input"
              placeholder="高德 Key（Web端 JS API）"
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
            />
            <input
              v-model="amapSecurityDraft"
              type="text"
              class="amap-input"
              placeholder="安全密钥（与 Key 配对）"
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
            />
          </div>
          <div class="amap-actions">
            <van-button size="small" round plain :disabled="!amapDirty" @click="clearAmapConfig">
              清空
            </van-button>
            <van-button size="small" round type="primary" :disabled="!amapDirty" @click="saveAmapConfig">
              保存
            </van-button>
          </div>
          <div class="row-desc">
            在高德开放平台创建应用并添加「Web 端（JS API）」Key，把配套的安全密钥一并填入；域名白名单可留空，或加入 localhost。未配置时定位页显示示意地图，仍可跳转高德地图 App。
          </div>
        </div>
      </div>
    </SectionCard>

    <!-- ============ 刷新与反馈 ============ -->
    <SectionCard title="刷新与反馈">
      <div class="card list-card">
        <div class="list-row column">
          <div class="row-head">
            <span class="row-icon accent"><AppIcon name="history" :size="18" /></span>
            <div class="row-main">
              <div class="row-title">自动刷新间隔</div>
              <div class="row-desc">前台运行且页面可见时定时同步车辆状态</div>
            </div>
          </div>
          <div class="segmented">
            <button
              v-for="opt in REFRESH_OPTIONS"
              :key="opt.value"
              type="button"
              class="seg-btn"
              :class="{ active: settings.autoRefreshSec === opt.value }"
              @click="setAutoRefresh(opt.value)"
            >
              {{ opt.label }}
            </button>
          </div>
        </div>

        <div class="list-row">
          <span class="row-icon"><AppIcon name="wave" :size="18" /></span>
          <div class="row-main">
            <div class="row-title">触觉反馈</div>
            <div class="row-desc">点按按钮与指令成功时轻微震动</div>
          </div>
          <van-switch
            :model-value="settings.hapticEnabled"
            size="22"
            @update:model-value="onToggleHaptic"
          />
        </div>
      </div>
    </SectionCard>

    <!-- ============ 关于与开源参考 ============ -->
    <SectionCard title="关于">
      <div class="card list-card">
        <div class="list-row">
          <span class="row-icon accent"><AppIcon name="info" :size="18" /></span>
          <div class="row-main">
            <div class="row-title">应用版本</div>
            <div class="row-desc">Vue3 + Vite + Capacitor 内嵌 Android WebView</div>
          </div>
          <span class="row-value">v{{ deviceInfo.appVersion }}</span>
        </div>
        <div class="list-row">
          <span class="row-icon"><AppIcon name="car" :size="18" /></span>
          <div class="row-main">
            <div class="row-title">设备信息</div>
            <div class="row-desc ellipsis">{{ deviceSummary }}</div>
          </div>
          <span class="pill">{{ native ? '原生 App' : 'Web 调试' }}</span>
        </div>

        <button
          type="button"
          class="list-row pressable as-button"
          @click="openModelNotice"
        >
          <span class="row-icon"><AppIcon name="image" :size="18" /></span>
          <div class="row-main">
            <div class="row-title">模型图片与免责声明</div>
            <div class="row-desc">默认图片模型为个人 Dream Car 展示图，可自行更换</div>
          </div>
          <AppIcon name="chevronRight" :size="16" class="dim" />
        </button>

        <button
          type="button"
          class="list-row pressable as-button"
          @click="openAboutMore"
        >
          <span class="row-icon"><AppIcon name="github" :size="18" /></span>
          <div class="row-main">
            <div class="row-title">查看更多</div>
            <div class="row-desc">查看应用信息与开源项目链接</div>
          </div>
          <AppIcon name="chevronRight" :size="16" class="dim" />
        </button>
      </div>
    </SectionCard>

    <div class="disclaimer">
      <AppIcon name="shield" :size="14" />
      <span>
        本项目为个人学习与技术研究用途，非奇瑞官方软件。请仅用于控制本人车辆，遵守当地法律法规与车厂服务条款，因使用产生的任何风险由使用者自行承担。通过「奇瑞汽车」国内账号直连使用「哨兵模式」时，该功能目前仍处于验证阶段，指令协议基于实测推导，可能出现指令无效、请求超时或车辆唤醒失败等情况，请谨慎使用。
      </span>
    </div>

    <van-button
      class="logout-btn"
      block
      round
      plain
      type="primary"
      @click="logout"
    >
      退出登录
    </van-button>

    <!-- ============ PIN 设置弹窗 ============ -->
    <van-popup
      v-model:show="pinEditorVisible"
      position="bottom"
      round
      teleport="body"
      class="pin-popup"
      @closed="pinDraft = ''"
    >
      <div class="pin-editor">
        <div class="pin-editor-title">设置车辆 PIN 码</div>
        <div class="pin-editor-sub">请输入 4 位数字，用于远程控制前的身份验证</div>

        <van-field
          v-model="pinDraft"
          type="digit"
          maxlength="4"
          placeholder="4 位数字 PIN"
          class="pin-field"
          clearable
          @update:model-value="onPinDraftInput"
        />

        <div class="pin-editor-actions">
          <van-button
            v-if="settings.vehiclePin"
            block
            round
            plain
            type="danger"
            @click="clearPin"
          >
            清除
          </van-button>
          <van-button block round plain @click="pinEditorVisible = false">取消</van-button>
          <van-button block round type="primary" :disabled="pinDraft.length !== 4" @click="savePin">
            保存
          </van-button>
        </div>
      </div>
    </van-popup>

    <!-- ============ 关于与开源参考弹窗 ============ -->
    <van-popup
      v-model:show="showAboutMore"
      position="bottom"
      round
      teleport="body"
      class="about-popup"
    >
      <div class="about-sheet">
        <div class="about-sheet-title">开源参考</div>
        <div class="about-sheet-sub">应用版本 v{{ deviceInfo.appVersion }} · {{ deviceSummary }}</div>
        <div class="about-list">
          <button
            v-for="repo in REPOS"
            :key="repo.url"
            type="button"
            class="list-row pressable as-button"
            @click="openExternal(repo.url)"
          >
            <span class="row-icon"><AppIcon name="github" :size="18" /></span>
            <div class="row-main">
              <div class="row-title">{{ repo.name }}</div>
              <div class="row-desc">{{ repo.desc }}</div>
            </div>
            <AppIcon name="external" :size="15" class="dim" />
          </button>
        </div>
        <van-button class="about-close" block round plain @click="showAboutMore = false">关闭</van-button>
      </div>
    </van-popup>

    <!-- ============ 模型图片与免责声明弹窗 ============ -->
    <van-popup
      v-model:show="showModelNotice"
      position="bottom"
      round
      teleport="body"
      class="about-popup"
    >
      <div class="about-sheet">
        <div class="about-sheet-title">模型图片与免责声明</div>
        <div class="about-sheet-sub">默认图片模型 · 个人 Dream Car 展示</div>
        <div class="model-notice-body">
          <p>
            默认车辆模型图片为个人喜爱的 Dream Car 展示图（轿车：小米 SU7 Ultra 大黄蜂赛道版，SUV：小米 YU7 GT 车厘子红），仅作个人欣赏与界面演示，不代表车辆真实外观。
          </p>
          <p>可在首页长按车模，自行更换为本人车辆照片。</p>
          <p>相关图片与车型商标归各自权利人所有，仅用于非商业个人用途，如有侵权请联系删除。</p>
          <p>
            关于哨兵模式：通过「奇瑞汽车」国内账号直连使用的哨兵模式开关目前处于验证阶段，指令协议基于实测推导，尚未经完整实车验证，可能出现指令无效、请求超时、车辆唤醒失败或与官方 App 行为不一致等情况，相关风险由使用者自行承担。
          </p>
        </div>
        <van-button class="about-close" block round type="primary" @click="showModelNotice = false">
          知道了
        </van-button>
      </div>
    </van-popup>

    <!-- ============ 小组件模型图片选择 ============ -->
    <van-action-sheet
      v-model:show="showWidgetImageSheet"
      :actions="widgetImageActions"
      :description="widgetImageSheetDesc"
      cancel-text="取消"
      close-on-click-action
      teleport="body"
      @select="onWidgetImageAction"
    />
    <input
      ref="widgetImageInput"
      class="widget-image-input"
      type="file"
      accept="image/*"
      @change="onWidgetImageChange"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { showConfirmDialog, showToast } from 'vant'
import AppIcon from '@/components/AppIcon.vue'
import SectionCard from '@/components/SectionCard.vue'
import { CARLINKO_REGIONS } from '@/services/adapters/carlinko-adapter'
import { getDeviceInfo, hapticTap, isNative, openHomeScreen, pinDesktopWidget } from '@/services/native'
import type { DesktopWidgetType } from '@/services/native'
import { ensureControlNotificationPermission } from '@/services/controlNotify'
import { THEME_OPTIONS, type ThemeMode } from '@/services/theme'
import { useEnergyAlertStore } from '@/stores/energyAlert'
import { useMaintenanceStore } from '@/stores/maintenance'
import { useNoticesStore } from '@/stores/notices'
import { useSessionStore } from '@/stores/session'
import { ENERGY_ALERT_OPTIONS, useSettingsStore, type EnergyAlertMode } from '@/stores/settings'
import { useVehicleStore } from '@/stores/vehicle'
import { formatDateFullCN, formatNumber } from '@/utils/dates'
import { compressImageToDataUrl } from '@/utils/image'
import { inferVehicleBodyType, VEHICLE_BODY_LABELS } from '@/utils/vehicleBody'

const router = useRouter()
const route = useRoute()
const session = useSessionStore()
const settings = useSettingsStore()
const vehicle = useVehicleStore()
const maintenance = useMaintenanceStore()
const notices = useNoticesStore()
const energyAlert = useEnergyAlertStore()

const REFRESH_OPTIONS = [
  { value: 0, label: '关闭' },
  { value: 15, label: '15 秒' },
  { value: 30, label: '30 秒' },
  { value: 60, label: '1 分钟' },
  { value: 120, label: '2 分钟' },
] as const

/** 桌面小组件快捷入口（与 Android 三个 Provider 一一对应） */
const WIDGET_PIN_OPTIONS: {
  type: DesktopWidgetType
  size: string
  name: string
  desc: string
}[] = [
  { type: 'standard', size: '4×3', name: '标准卡片', desc: '车模、综合续航、能源剩余量与四个车控按钮' },
  { type: 'compact', size: '4×2', name: '紧凑卡片', desc: '两行布局：车辆信息与四个车控按钮' },
  { type: 'mini', size: '2×2', name: '迷你卡片', desc: '仅展示车名、状态、综合续航与油电剩余量' },
]

const REPOS = [
  {
    name: 'q10283245/chery-cloud-sdk',
    desc: '国内「奇瑞汽车」App 云端协议与 NTSP / DTSP 签名 SDK（MIT）',
    url: 'https://github.com/q10283245/chery-cloud-sdk',
  },
  {
    name: 'zyl2135938034-ops/chery-linker',
    desc: '国内奇瑞远端控车真车验证（短信登录、车况、车控）',
    url: 'https://github.com/zyl2135938034-ops/chery-linker',
  },
  {
    name: 'cumtwjq/chery-arrizo8-ha',
    desc: '艾瑞泽 8 DTSP 平台车况 / 控制字段语义（Home Assistant）',
    url: 'https://github.com/cumtwjq/chery-arrizo8-ha',
  },
  {
    name: 'GodrezJr2/openlinko',
    desc: '奇瑞 CarLinko 逆向协议与自托管网关（推荐搭配使用）',
    url: 'https://github.com/GodrezJr2/openlinko',
  },
  {
    name: 'Przemko92/chery-ha-integration',
    desc: 'Home Assistant 奇瑞欧洲版车辆集成',
    url: 'https://github.com/Przemko92/chery-ha-integration',
  },
  {
    name: 'thititongumpun/ha-carlinko',
    desc: 'Home Assistant CarLinko 集成',
    url: 'https://github.com/thititongumpun/ha-carlinko',
  },
  {
    name: 'GodrezJr2/j5-ev-dashboard',
    desc: '基于 CarLinko 数据的电动车仪表盘',
    url: 'https://github.com/GodrezJr2/j5-ev-dashboard',
  },
]

interface DeviceInfo {
  platform: string
  model: string
  manufacturer: string
  osVersion: string
  appVersion: string
}

const deviceInfo = ref<DeviceInfo>({
  platform: 'web',
  model: '--',
  manufacturer: '--',
  osVersion: '--',
  appVersion: '1.0.0',
})

const pinEditorVisible = ref(false)
const pinDraft = ref('')
const showAboutMore = ref(false)
const showModelNotice = ref(false)
const native = isNative()

const amapKeyDraft = ref('')
const amapSecurityDraft = ref('')
const amapReady = computed(() => Boolean(settings.amapKey.trim()))
const amapStatusText = computed(() => {
  if (!settings.amapKey.trim()) return '未配置'
  return settings.amapSecurityCode.trim() ? '已配置' : '缺少安全密钥'
})
const amapDirty = computed(() => {
  return (
    amapKeyDraft.value.trim() !== settings.amapKey ||
    amapSecurityDraft.value.trim() !== settings.amapSecurityCode
  )
})

const themeLabel = computed(() => {
  return THEME_OPTIONS.find((opt) => opt.value === settings.theme)?.label ?? '深色'
})

const energyAlertModeLabel = computed(() => {
  return (
    ENERGY_ALERT_OPTIONS.find((opt) => opt.value === settings.energyAlertMode)?.label ??
    '弹窗提醒'
  )
})

const energyAlertModeDetail = computed(() => {
  switch (settings.energyAlertMode) {
    case 'popup':
      return '弹窗提醒：弹窗提示 + 首页信息框周围闪烁 3 次 + 小标注告警 + 消息中心消息'
    case 'message':
      return '消息提醒：仅在消息中心生成能源告警消息，可点开查看详情'
    default:
      return '不提醒：关闭能源低量告警，不弹窗、不生成消息'
  }
})

const currentVehicle = computed(() => session.currentVehicle)
const vehicleDisplayName = computed(() => settings.vehicleDisplayName(currentVehicle.value))

/* ---- 汽车保养 ---- */
const maintenanceEval = computed(() => {
  const current = currentVehicle.value
  if (!current) return null
  return maintenance.evaluate(current, vehicle.status?.odometerKm ?? null)
})
const maintenanceRowIconClass = computed(() => {
  const ev = maintenanceEval.value
  if (!ev || !ev.hasRecord || !settings.maintenanceReminderEnabled) return ''
  return ev.triggered ? 'amber' : 'green'
})
const maintenanceBadge = computed(() => {
  const ev = maintenanceEval.value
  if (!ev || !ev.hasRecord) return '未记录'
  if (!settings.maintenanceReminderEnabled) return '已关闭'
  if (ev.triggered) {
    if (ev.overdue) return '已超期'
    if (ev.daysLeft !== null && ev.daysLeft <= 10) return `剩 ${Math.max(ev.daysLeft, 0)} 天`
    return `剩 ${Math.max(0, Math.round(ev.kmLeft ?? 0))} km`
  }
  return '正常'
})
const maintenancePillClass = computed(() => {
  const ev = maintenanceEval.value
  if (!ev || !ev.hasRecord || !settings.maintenanceReminderEnabled) return ''
  if (ev.triggered) return ev.overdue ? 'red' : 'amber'
  return 'green'
})
const maintenanceSummary = computed(() => {
  const ev = maintenanceEval.value
  if (!ev) return '未选择车辆'
  if (!ev.hasRecord) return '手动记录保养时间与里程，或联动云端查询保养记录'
  const last = ev.lastRecord
  const lastText = last
    ? `上次保养 ${formatDateFullCN(last.dateKey)} · ${formatNumber(last.odometerKm)} km`
    : ''
  if (!settings.maintenanceReminderEnabled) return `${lastText} · 保养提醒已关闭`
  const nextText = `下次保养约 ${ev.nextDateKey ?? '--'} / ${
    ev.nextOdometerKm !== null ? `${formatNumber(ev.nextOdometerKm)} km` : '--'
  }`
  return `${lastText} · ${nextText}`
})

function onToggleMaintenanceReminder(value: boolean) {
  hapticTap(settings.hapticEnabled)
  void settings.update({ maintenanceReminderEnabled: value })
  showToast(value ? '已开启保养到期提醒' : '已关闭保养到期提醒')
}

/* ---- 桌面小组件自定义配置 ---- */
const vehicleNameDraft = ref('')
const pinningType = ref<DesktopWidgetType | ''>('')
const showWidgetImageSheet = ref(false)
const widgetImageInput = ref<HTMLInputElement | null>(null)
const MAX_WIDGET_IMAGE_EDGE = 900
const MAX_WIDGET_IMAGE_CHARS = 420000

const currentVehicleId = computed(() => currentVehicle.value?.id ?? '')
const vehicleSavedName = computed(() =>
  currentVehicleId.value ? (settings.vehicleNames[currentVehicleId.value] ?? '') : '',
)
const vehicleNameDirty = computed(
  () => vehicleNameDraft.value.trim().slice(0, 16) !== vehicleSavedName.value,
)
/** 车辆模型图片：App 首页与桌面小组件共用同一张图片 */
const homeCarPhoto = computed(() =>
  currentVehicleId.value ? (settings.carPhotos[currentVehicleId.value] ?? '') : '',
)
const widgetImagePreview = computed(() => homeCarPhoto.value)
const widgetBodyLabel = computed(
  () => VEHICLE_BODY_LABELS[inferVehicleBodyType(currentVehicle.value)],
)
const widgetImageStatus = computed(() => {
  if (homeCarPhoto.value) return '已设置 · 首页与小组件同步'
  return `自动（${widgetBodyLabel.value} 内置模型）`
})
const widgetImageSheetDesc = computed(
  () =>
    `当前车辆：${currentVehicle.value ? vehicleDisplayName.value : '未选择'} · ${widgetImageStatus.value}`,
)
const widgetImageActions = computed(() => {
  const actions: { key: string; name: string; subname: string }[] = [
    { key: 'auto', name: '自动车型模型', subname: '按车型展示内置拟态模型' },
  ]
  actions.push({
    key: 'pick',
    name: '从相册选择图片',
    subname: '同时同步到 App 首页与桌面小组件',
  })
  return actions
})

watch(currentVehicleId, () => {
  vehicleNameDraft.value = vehicleSavedName.value
})

const displayName = computed(() => {
  if (settings.nickname) return settings.nickname
  if (settings.dataSource === 'mock') return '车主'
  return settings.sourceMeta.name
})

const powertrainText = computed(() => {
  switch (currentVehicle.value?.powertrain) {
    case 'BEV':
      return '纯电 BEV'
    case 'PHEV':
      return '插电混动 PHEV'
    case 'ICE':
      return '燃油 ICE'
    default:
      return '--'
  }
})

const maskedVin = computed(() => {
  const vin = currentVehicle.value?.vin
  if (!vin) return '--'
  if (vin.length <= 8) return vin
  return `${vin.slice(0, 4)}••••••${vin.slice(-4)}`
})

const regionLabel = computed(
  () => CARLINKO_REGIONS.find((r) => r.code === settings.region)?.label ?? settings.region,
)

const deviceSummary = computed(() => {
  const d = deviceInfo.value
  if (d.platform !== 'android') return `${d.model || 'Web 浏览器'} · ${d.platform}`
  const model = [d.manufacturer, d.model].filter((x) => x && x !== '--').join(' ')
  return `${model || 'Android'} · Android ${d.osVersion}`
})

onMounted(async () => {
  await settings.hydrate()
  await maintenance.hydrate()
  await maintenance.migrateLegacy(currentVehicle.value)
  amapKeyDraft.value = settings.amapKey
  amapSecurityDraft.value = settings.amapSecurityCode
  vehicleNameDraft.value = vehicleSavedName.value
  try {
    deviceInfo.value = await getDeviceInfo()
  } catch {
    /* 使用默认值 */
  }
  // 从定位页「去设置高德 Key」等入口跳转而来时，滚动到高德地图配置区
  if (route.query.section === 'amap') {
    await nextTick()
    document.getElementById('settings-amap')?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    })
  }
})

async function switchSource() {
  try {
    await showConfirmDialog({
      title: '切换数据源',
      message: '切换数据源将退出当前登录并返回登录页，确定继续吗？',
      confirmButtonText: '继续',
    })
  } catch {
    return
  }
  await logout(false)
}

async function logout(confirm = true) {
  if (confirm) {
    try {
      await showConfirmDialog({
        title: '退出登录',
        message: '退出后需重新选择数据源并填写连接信息，确定退出吗？',
        confirmButtonText: '退出',
      })
    } catch {
      return
    }
  }
  await hapticTap(settings.hapticEnabled)
  await session.logout()
  vehicle.reset()
  // 切换数据源 / 退出登录：旧数据源产生的告警消息与评估缓存一并清除
  await notices.reset()
  energyAlert.reset()
  showToast('已退出登录')
  router.replace('/login')
}

function onToggleRequirePin(value: boolean) {
  hapticTap(settings.hapticEnabled)
  if (value && !settings.vehiclePin) {
    showToast('请先设置 4 位车辆 PIN 码')
    pinDraft.value = ''
    pinEditorVisible.value = true
    return
  }
  settings.update({ requirePin: value })
}

function onToggleControlNotification(value: boolean) {
  hapticTap(settings.hapticEnabled)
  void settings.update({ controlNotificationEnabled: value })
  if (!value) {
    showToast('已关闭控车通知推送')
    return
  }
  if (!isNative()) {
    showToast('已开启控车通知推送（Android 端生效）')
    return
  }
  void ensureControlNotificationPermission().then((granted) => {
    showToast(
      granted ? '已开启控车通知推送' : '已开启，请在系统设置中允许通知权限',
    )
  })
}

function openPinEditor() {
  pinDraft.value = ''
  pinEditorVisible.value = true
}

function onPinDraftInput(value: string) {
  pinDraft.value = value.replace(/\D/g, '').slice(0, 4)
}

async function savePin() {
  if (!/^\d{4}$/.test(pinDraft.value)) {
    showToast('请输入 4 位数字 PIN')
    return
  }
  await settings.update({ vehiclePin: pinDraft.value })
  pinEditorVisible.value = false
  hapticTap(settings.hapticEnabled)
  showToast('车辆 PIN 已保存')
}

async function clearPin() {
  await settings.update({ vehiclePin: '', requirePin: false })
  pinEditorVisible.value = false
  showToast('车辆 PIN 已清除')
}

function setAutoRefresh(sec: number) {
  hapticTap(settings.hapticEnabled)
  settings.update({ autoRefreshSec: sec })
  showToast(sec === 0 ? '已关闭自动刷新' : `自动刷新间隔 ${sec} 秒`)
}

function onToggleHaptic(value: boolean) {
  settings.update({ hapticEnabled: value })
  if (value) hapticTap(true)
}

function setTheme(mode: ThemeMode) {
  if (settings.theme === mode) return
  hapticTap(settings.hapticEnabled)
  settings.update({ theme: mode })
  const label = THEME_OPTIONS.find((opt) => opt.value === mode)?.label ?? '主题'
  showToast(mode === 'system' ? '已跟随系统外观' : `已切换为${label}主题`)
}

function setEnergyAlertMode(mode: EnergyAlertMode) {
  if (settings.energyAlertMode === mode) return
  hapticTap(settings.hapticEnabled)
  settings.update({ energyAlertMode: mode })
  if (mode === 'popup') showToast('已开启弹窗提醒')
  else if (mode === 'message') showToast('已切换为仅消息提醒')
  else showToast('已关闭能源告警')
}

async function saveVehicleName() {
  const id = currentVehicleId.value
  if (!id) {
    showToast('请先选择车辆')
    return
  }
  if (!vehicleNameDirty.value) return
  await settings.setVehicleName(id, vehicleNameDraft.value)
  vehicleNameDraft.value = vehicleSavedName.value
  hapticTap(settings.hapticEnabled)
  showToast(vehicleSavedName.value ? '车辆名称已保存' : '已恢复原始车辆名称')
}

function openWidgetImageSheet() {
  if (!currentVehicleId.value) {
    showToast('请先选择车辆')
    return
  }
  if (showWidgetImageSheet.value) return
  hapticTap(settings.hapticEnabled)
  showWidgetImageSheet.value = true
}

/** 当前桌面不支持/未响应一键添加时，给出手动添加步骤并可直接回到桌面 */
async function showManualWidgetGuide() {
  try {
    await showConfirmDialog({
      title: '请手动添加小组件',
      message:
        '当前桌面未弹出确认框，请回到桌面，长按空白处 → 小组件 / 卡片 → 找到「小瑞车控」→ 选择样式添加。\n\n小米 / 红米手机请先在「应用信息 → 权限」中允许「桌面快捷方式」；vivo / iQOO 需从桌面组件库手动添加。',
      confirmButtonText: '去桌面',
      cancelButtonText: '取消',
    })
    const opened = await openHomeScreen()
    if (!opened) showToast('请按 Home 键回到桌面后长按空白处添加')
  } catch {
    // 用户取消引导
  }
}

/** 一键请求把指定尺寸的小组件添加到桌面（原生走 requestPinAppWidget 确认框） */
async function pinWidgetToHome(type: DesktopWidgetType) {
  if (pinningType.value) return
  hapticTap(settings.hapticEnabled)
  if (!native) {
    showToast('请在安卓 App 内添加到桌面')
    return
  }
  pinningType.value = type
  try {
    const res = await pinDesktopWidget(type)
    if (res.status === 'added') {
      showToast('小组件已添加到桌面')
    } else if (res.status === 'dialog') {
      showToast('已发送添加请求，请在弹窗中确认')
    } else {
      await showManualWidgetGuide()
    }
  } catch (error) {
    showToast(error instanceof Error && error.message ? error.message : '添加失败，请稍后重试')
  } finally {
    pinningType.value = ''
  }
}

function onWidgetImageAction(action: unknown) {
  const key = (action as { key?: string } | null)?.key
  if (key === 'auto') {
    void setWidgetImage('')
  } else if (key === 'pick') {
    const input = widgetImageInput.value
    if (!input) return
    input.value = ''
    input.click()
  }
}

async function setWidgetImage(value: string) {
  const id = currentVehicleId.value
  if (!id) return
  if (value.startsWith('data:image/')) await settings.setCarPhoto(id, value)
  else await settings.clearCarPhoto(id)
  hapticTap(settings.hapticEnabled)
  if (value) showToast('已更换车辆模型图片，首页与小组件已同步')
  else showToast('已恢复自动车型模型')
}

async function onWidgetImageChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  const id = currentVehicleId.value
  if (!file || !id) return
  try {
    const image = await compressImageToDataUrl(file, {
      maxEdge: MAX_WIDGET_IMAGE_EDGE,
      maxChars: MAX_WIDGET_IMAGE_CHARS,
      fill: '#ffffff',
      maxFileMb: 20,
    })
    await settings.setCarPhoto(id, image)
    hapticTap(settings.hapticEnabled)
    showToast('已更换车辆模型图片，首页与小组件已同步')
  } catch (error) {
    showToast(error instanceof Error ? error.message : '图片处理失败，请重试')
  }
}

async function saveAmapConfig() {
  const key = amapKeyDraft.value.trim()
  const securityCode = amapSecurityDraft.value.trim()
  await settings.update({ amapKey: key, amapSecurityCode: securityCode })
  amapKeyDraft.value = key
  amapSecurityDraft.value = securityCode
  hapticTap(settings.hapticEnabled)
  showToast(key ? '高德地图配置已保存' : '已清除高德地图配置')
}

async function clearAmapConfig() {
  amapKeyDraft.value = ''
  amapSecurityDraft.value = ''
  await saveAmapConfig()
}

function openAboutMore() {
  hapticTap(settings.hapticEnabled)
  showAboutMore.value = true
}

function openModelNotice() {
  hapticTap(settings.hapticEnabled)
  showModelNotice.value = true
}

function openExternal(url: string) {
  hapticTap(settings.hapticEnabled)
  if (native) {
    window.open(url, '_system')
  } else {
    window.open(url, '_blank', 'noopener')
  }
}
</script>

<style scoped>
/* ---- 用户卡片 ---- */
.profile-card {
  padding: 18px 16px 14px;
  background:
    radial-gradient(320px 180px at 90% 0%, rgba(var(--accent-rgb), 0.12), transparent 70%),
    var(--bg-card);
}

.profile-top {
  display: flex;
  align-items: center;
  gap: 12px;
}

.avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 54px;
  height: 54px;
  border-radius: 18px;
  color: var(--accent-ink);
  background: var(--accent-grad);
  box-shadow: var(--accent-glow);
  flex-shrink: 0;
}

.profile-info {
  flex: 1;
  min-width: 0;
}

.profile-name {
  font-size: 18px;
  font-weight: 800;
  letter-spacing: 0.3px;
}

.profile-sub {
  margin-top: 2px;
  font-size: 12px;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.profile-meta {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin-top: 16px;
  padding-top: 13px;
  border-top: 1px solid var(--line);
}

.meta-item {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.meta-label {
  font-size: 10.5px;
  color: var(--text-3);
}

.meta-value {
  font-size: 12.5px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mono {
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.3px;
}

/* ---- 通用列表卡片 ---- */
.list-card {
  padding: 2px 14px;
}

.list-row {
  display: flex;
  align-items: center;
  gap: 11px;
  width: 100%;
  padding: 13px 0;
  font-size: 13.5px;
}
.list-row + .list-row {
  border-top: 1px solid var(--line);
}
.list-row.column {
  flex-direction: column;
  align-items: stretch;
  gap: 11px;
}

.as-button {
  border: none;
  background: none;
  color: var(--text);
  text-align: left;
  font-family: inherit;
  cursor: pointer;
}

.row-head {
  display: flex;
  align-items: center;
  gap: 11px;
}

.row-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 11px;
  background: rgba(var(--tint-rgb), 0.1);
  color: var(--text-2);
  flex-shrink: 0;
}
.row-icon.accent {
  background: var(--accent-soft);
  color: var(--accent);
}
.row-icon.amber {
  background: var(--amber-soft);
  color: var(--amber);
}
.row-icon.green {
  background: var(--green-soft);
  color: var(--green);
}

.row-main {
  flex: 1;
  min-width: 0;
}

.row-title {
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.4;
}

.row-desc {
  margin-top: 2px;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--text-3);
  word-break: break-all;
}

.row-value {
  flex-shrink: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-2);
  max-width: 42%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ---- 外观主题选择 ---- */
.theme-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}

.theme-option {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 6px;
  padding: 9px 9px 10px;
  border-radius: 16px;
  border: 1px solid var(--line);
  background: rgba(var(--tint-rgb), 0.05);
  box-shadow: var(--neu-shadow-sm);
  color: var(--text);
  text-align: left;
  cursor: pointer;
  transition: all 0.18s ease;
}

.theme-option.active {
  border-color: var(--accent);
  background: rgba(var(--accent-rgb), 0.08);
  box-shadow: var(--seg-active-shadow), 0 0 0 1px rgba(var(--accent-rgb), 0.25);
}

.theme-preview {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 4px;
  height: 46px;
  padding: 8px 8px 0;
  border-radius: 11px;
  overflow: hidden;
}

.theme-preview.dark {
  background: linear-gradient(160deg, #0d1a33, #070b16);
  border: 1px solid rgba(120, 160, 255, 0.18);
}
.theme-preview.dark .theme-preview-bar {
  background: rgba(120, 160, 255, 0.35);
}
.theme-preview.dark .theme-preview-tile {
  background: linear-gradient(140deg, #22d3ee, #34d399);
}

.theme-preview.light {
  background: linear-gradient(160deg, #f1f4f9, #e3e9f2);
  border: 1px solid rgba(255, 255, 255, 0.7);
}
.theme-preview.light .theme-preview-bar {
  background: #c3cddc;
}
.theme-preview.light .theme-preview-tile {
  background: linear-gradient(145deg, #ffffff, #dfe5ef);
  box-shadow: 2px 2px 4px rgba(158, 173, 196, 0.5), -1px -1px 3px rgba(255, 255, 255, 0.9);
}

.theme-preview.system {
  background: linear-gradient(135deg, #0d1a33 0%, #16223c 48%, #e8edf5 52%, #eef1f6 100%);
  border: 1px solid rgba(120, 160, 255, 0.18);
}
.theme-preview.system .theme-preview-bar {
  background: linear-gradient(90deg, rgba(120, 160, 255, 0.4), #c3cddc);
}
.theme-preview.system .theme-preview-tile {
  background: linear-gradient(90deg, #22d3ee, #007aff);
}

.theme-preview-bar {
  height: 5px;
  border-radius: 99px;
}
.theme-preview-bar.short {
  width: 55%;
}
.theme-preview-tile {
  width: 58%;
  height: 15px;
  margin-top: 2px;
  border-radius: 5px 5px 0 0;
}

.theme-option-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.3;
}

.theme-option-desc {
  font-size: 10.5px;
  line-height: 1.3;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.theme-option.active .theme-option-label {
  color: var(--accent);
}

/* ---- 能源告警 ---- */
.segmented.energy-seg {
  grid-template-columns: repeat(3, 1fr);
}

.energy-mode-desc {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 9px 11px;
  border-radius: 12px;
  background: rgba(var(--tint-rgb), 0.06);
  box-shadow: var(--neu-inset);
  font-size: 11.5px;
  line-height: 1.55;
  color: var(--text-2);
}

.energy-mode-desc .app-icon {
  margin-top: 2px;
  flex-shrink: 0;
  color: var(--amber);
}

/* ---- 桌面小组件自定义 ---- */
.widget-name-field {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
}

.widget-name-field .amap-input {
  flex: 1;
  min-width: 0;
}

.widget-image-thumb {
  width: 46px;
  height: 32px;
  margin-right: 6px;
  border-radius: 8px;
  overflow: hidden;
  background: rgba(var(--tint-rgb), 0.08);
  box-shadow: var(--neu-inset);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.widget-image-thumb img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.widget-image-input {
  display: none;
}

/* ---- 桌面小组件快捷添加 ---- */
.widget-pin-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}

.widget-pin-option {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  padding: 10px 10px 9px;
  border-radius: 14px;
  border: 1px solid var(--line);
  background: rgba(var(--tint-rgb), 0.05);
  box-shadow: var(--neu-shadow-sm);
  color: var(--text);
  text-align: left;
  font-family: inherit;
  cursor: pointer;
  transition: all 0.18s ease;
}

.widget-pin-option.busy {
  opacity: 0.6;
}

.widget-pin-size {
  font-size: 15px;
  font-weight: 800;
  letter-spacing: 0.2px;
  color: var(--accent);
}

.widget-pin-name {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-2);
}

.widget-pin-action {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin-top: 2px;
  padding: 2px 8px;
  border-radius: 99px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 10.5px;
  font-weight: 600;
}

/* ---- 高德地图配置 ---- */
.amap-fields {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.amap-input {
  width: 100%;
  height: 38px;
  padding: 0 12px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--bg-input);
  box-shadow: var(--neu-inset);
  color: var(--text);
  font-size: 12.5px;
  font-family: inherit;
  outline: none;
}

.amap-input::placeholder {
  color: var(--placeholder);
}

.amap-input:focus {
  border-color: rgba(var(--accent-rgb), 0.5);
}

.amap-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

/* ---- 分段选择 ---- */
.segmented {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 6px;
  padding: 4px;
  border-radius: 14px;
  background: var(--seg-track-bg);
  box-shadow: var(--seg-track-shadow);
  border: 1px solid var(--line);
}

.seg-btn {
  height: 32px;
  border: none;
  border-radius: 10px;
  background: transparent;
  color: var(--text-2);
  font-size: 12px;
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

/* ---- 免责声明 / 退出 ---- */
.disclaimer {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  margin: 18px 4px 0;
  font-size: 11.5px;
  line-height: 1.65;
  color: var(--text-3);
}

.disclaimer .app-icon {
  margin-top: 2px;
  flex-shrink: 0;
}

.logout-btn {
  margin-top: 18px;
}

/* ---- PIN 弹窗 ---- */
.pin-popup {
  background: var(--bg-popup) !important;
}

.pin-editor {
  padding: 22px 20px calc(20px + var(--safe-bottom));
}

.pin-editor-title {
  font-size: 17px;
  font-weight: 700;
  text-align: center;
}

.pin-editor-sub {
  margin-top: 5px;
  font-size: 12px;
  color: var(--text-3);
  text-align: center;
}

.pin-field {
  margin-top: 18px;
  padding: 12px 14px;
  border-radius: 14px;
  background: var(--bg-input);
  box-shadow: var(--neu-inset);
  border: 1px solid var(--line);
}

.pin-editor-actions {
  display: flex;
  gap: 10px;
  margin-top: 20px;
}

/* ---- 关于弹窗 ---- */
.about-popup {
  background: var(--bg-popup) !important;
}

.about-sheet {
  display: flex;
  flex-direction: column;
  max-height: 82vh;
  padding: 22px 18px calc(18px + var(--safe-bottom));
}

.about-sheet-title {
  font-size: 17px;
  font-weight: 700;
  text-align: center;
}

.about-sheet-sub {
  margin-top: 5px;
  font-size: 12px;
  color: var(--text-3);
  text-align: center;
}

.about-list {
  flex: 1;
  min-height: 0;
  margin-top: 16px;
  padding: 2px 14px;
  overflow-y: auto;
  border-radius: 16px;
  border: 1px solid var(--line);
  background: rgba(var(--tint-rgb), 0.05);
}

.about-close {
  margin-top: 16px;
}

.model-notice-body {
  margin-top: 16px;
  padding: 14px 15px;
  border-radius: 16px;
  border: 1px solid var(--line);
  background: rgba(var(--tint-rgb), 0.05);
  font-size: 12.5px;
  line-height: 1.8;
  color: var(--text-2);
}

.model-notice-body p {
  margin: 0;
}

.model-notice-body p + p {
  margin-top: 8px;
}
</style>
