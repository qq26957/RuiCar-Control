<template>
  <div class="login-page">
    <div class="bg-glow" />

    <header class="brand">
      <div class="brand-logo">
        <AppIcon name="car" :size="34" :stroke-width="1.6" />
      </div>
      <h1>小瑞车控</h1>
      <p>RuiCar Control · 远程车控与车况助手</p>
    </header>

    <section class="source-list">
      <button
        v-for="src in DATA_SOURCES"
        :key="src.type"
        type="button"
        class="source-item pressable"
        :class="{ selected: settings.dataSource === src.type }"
        @click="selectSource(src.type)"
      >
        <span class="source-radio"><span class="dot" /></span>
        <span class="source-info">
          <span class="source-name">
            {{ src.name }}
            <em class="badge">{{ src.badge }}</em>
          </span>
          <span class="source-desc">{{ src.description }}</span>
        </span>
      </button>
    </section>

    <section class="form card">
      <!-- 演示模式 -->
      <template v-if="settings.dataSource === 'mock'">
        <van-field
          v-model="settings.nickname"
          label="昵称"
          placeholder="给自己起个称呼（可选）"
          maxlength="16"
          clearable
        />
        <p class="hint">
          演示模式内置三辆模拟车：<b>瑞虎 8 PLUS 鲲鹏 e+</b>（SUV · PHEV）、
          <b>风云A9</b>（轿车 · 纯电）与 <b>艾瑞泽 8</b>（轿车 · 纯油）。所有远程指令均在本地模拟执行，可完整体验车控交互与状态反馈。
        </p>
      </template>

      <!-- OpenLinko 网关 -->
      <template v-else-if="settings.dataSource === 'openlinko'">
        <van-field
          v-model="settings.baseUrl"
          label="网关地址"
          placeholder="http://192.168.1.10:8088"
          clearable
          type="url"
        />
        <van-field
          v-model="settings.dashboardPassword"
          label="面板密码"
          placeholder="未开启访问密码可留空"
          type="password"
          autocomplete="off"
        />
        <p class="hint">
          在自己的电脑 / 服务器 / NAS 上部署
          <a href="https://github.com/GodrezJr2/openlinko" target="_blank" rel="noopener">OpenLinko</a>
          后，把它的访问地址填在这里即可控制真实车辆。
          OpenLinko 负责登录、请求签名、遥测解码与指令下发，手机端与其在同一局域网或通过
          Tailscale 连接均可。部署步骤见项目 README。
        </p>
      </template>

      <!-- 国内「奇瑞汽车」App 直连（云端 API 逆向） -->
      <template v-else-if="settings.dataSource === 'chery-cn'">
        <van-field
          v-model="settings.phone"
          label="手机号"
          placeholder="国内「奇瑞汽车」App 绑定手机号"
          type="tel"
          maxlength="11"
          clearable
          autocomplete="tel"
        />
        <van-field
          v-if="!smsMode"
          v-model="settings.cnPassword"
          label="密码"
          :type="showCnPassword ? 'text' : 'password'"
          placeholder="奇瑞汽车账号登录密码"
          autocomplete="current-password"
        >
          <template #right-icon>
            <button
              type="button"
              class="eye-btn"
              :aria-label="showCnPassword ? '隐藏密码' : '显示密码'"
              :aria-pressed="showCnPassword"
              @click="showCnPassword = !showCnPassword"
            >
              <AppIcon :name="showCnPassword ? 'eyeOff' : 'eye'" :size="18" />
            </button>
          </template>
        </van-field>
        <van-field
          v-else
          v-model="settings.smsCode"
          label="验证码"
          placeholder="短信验证码"
          maxlength="8"
          clearable
          autocomplete="one-time-code"
        >
          <template #button>
            <button
              type="button"
              class="code-btn"
              :disabled="codeCooldown > 0 || sendingCode"
              @click="sendCode"
            >
              {{ sendingCode ? '发送中…' : codeCooldown > 0 ? `${codeCooldown}s 后重发` : '获取验证码' }}
            </button>
          </template>
        </van-field>
        <button
          type="button"
          class="advanced-toggle"
          @click="toggleSmsMode"
        >
          {{ smsMode ? '改用账号密码登录（推荐）' : '改用短信验证码登录（可能需滑块校验）' }}
        </button>
        <p class="hint">
          使用国内「奇瑞汽车」App 的手机号 + 登录密码直连云端（AES 加密传输 + UAA 登录 + NTSP /
          DTSP 签名控车）。登录凭证仅保存在本机并自动续期，冷启动无需重复登录；指令下发后车辆通常有
          10~30 秒执行延迟。
        </p>
        <p class="hint warn">
          短信验证码接口近期要求滑块人机校验（slide.verify.failed），请优先使用账号密码登录；忘记密码可在官方
          「奇瑞汽车」App 内找回或设置。登录可能与官方 App 互挤登录态；仅支持本人绑定车辆；STSP
          平台暂不支持，部分指令未在所有车型实车验证；车辆深度休眠或离线时可能失败。
        </p>
      </template>

      <!-- CarLinko 直连（云端 API 逆向，海外账号） -->
      <template v-else-if="settings.dataSource === 'carlinko'">
        <div class="field-block">
          <div class="field-label">区域（创建 CarLinko 账号时所在区域）</div>
          <div class="region-pills">
            <button
              v-for="r in CARLINKO_REGIONS"
              :key="r.code"
              type="button"
              class="region-pill"
              :class="{ active: settings.region === r.code }"
              @click="settings.region = r.code"
            >
              {{ r.label }}
            </button>
          </div>
        </div>
        <van-field
          v-model="settings.email"
          label="账号"
          placeholder="CarLinko 注册邮箱"
          clearable
          autocomplete="username"
        />
        <van-field
          v-model="settings.password"
          label="密码"
          placeholder="CarLinko 登录密码"
          type="password"
          autocomplete="current-password"
        />

        <button
          type="button"
          class="advanced-toggle"
          @click="advancedToken = !advancedToken"
        >
          {{ advancedToken ? '收起高级选项' : '使用 Token 手动登录（高级）' }}
        </button>

        <template v-if="advancedToken">
          <van-field
            v-model="settings.token"
            label="Token"
            placeholder="可选：手动填写访问令牌"
            clearable
          />
          <van-field
            v-model="settings.vehicleId"
            label="车辆 ID"
            placeholder="可选：手动指定 vehicleId"
            clearable
          />
          <van-field
            v-model="settings.deviceSn"
            label="设备 SN"
            placeholder="可选：手动指定 deviceSn"
            clearable
          />
        </template>

        <p class="hint">
          直连模式已内置逆向得到的 CarLinko 签名算法（HMAC-SHA256）与控制帧加密（AES-128-ECB）：
          输入官方 CarLinko App 的账号密码即可登录并真实控车。账号密码仅保存在本机，用于 Token
          过期时自动续期；车辆深度休眠时指令会提示稍后重试。
        </p>
        <p class="hint warn">
          适用于绑定 CarLinko / Jaecoo / Omoda / Exeed 海外账号的车辆；若车辆绑定在「奇瑞汽车」国内
          App，请改选上方的「奇瑞汽车直连（国内）」。
        </p>
      </template>
    </section>

    <transition name="fade">
      <div v-if="error" class="error-box">
        <AppIcon name="info" :size="15" />
        <span>{{ error }}</span>
      </div>
    </transition>

    <van-button
      class="submit"
      block
      round
      type="primary"
      size="large"
      :loading="session.loading"
      loading-text="正在连接..."
      @click="submit"
    >
      {{ submitText }}
    </van-button>

    <footer class="login-foot">
      <p>本项目为学习与个人使用，非奇瑞官方软件，请仅控制本人车辆。</p>
      <p class="refs">
        开源参考：
        <a href="https://github.com/GodrezJr2/openlinko" target="_blank" rel="noopener">openlinko</a>
        ·
        <a
          href="https://github.com/Przemko92/chery-ha-integration"
          target="_blank"
          rel="noopener"
        >
          chery-ha-integration
        </a>
        ·
        <a href="https://github.com/thititongumpun/ha-carlinko" target="_blank" rel="noopener">
          ha-carlinko
        </a>
        ·
        <a href="https://github.com/q10283245/chery-cloud-sdk" target="_blank" rel="noopener">
          chery-cloud-sdk
        </a>
        ·
        <a
          href="https://github.com/zyl2135938034-ops/chery-linker"
          target="_blank"
          rel="noopener"
        >
          chery-linker
        </a>
      </p>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { showToast } from 'vant'
import AppIcon from '@/components/AppIcon.vue'
import { DATA_SOURCES } from '@/services/adapters'
import { CARLINKO_REGIONS } from '@/services/adapters/carlinko-adapter'
import { sendCheryCnLoginCode } from '@/services/adapters/chery-cn-adapter'
import { useSessionStore } from '@/stores/session'
import { useSettingsStore } from '@/stores/settings'
import { hapticTap } from '@/services/native'
import type { DataSourceType } from '@/types/adapter'

const router = useRouter()
const settings = useSettingsStore()
const session = useSessionStore()
const error = ref('')
const advancedToken = ref(false)
const smsMode = ref(false)
const showCnPassword = ref(false)
const sendingCode = ref(false)
const codeCooldown = ref(0)
let codeTimer: number | undefined

const submitText = computed(() => {
  if (settings.dataSource === 'mock') return '进入演示模式'
  if (settings.dataSource === 'chery-cn') return '连接奇瑞汽车（国内）'
  if (settings.dataSource === 'openlinko') return '连接 OpenLinko 网关'
  return '连接 CarLinko'
})

onMounted(async () => {
  await settings.hydrate()
})

onUnmounted(() => {
  if (codeTimer) {
    clearInterval(codeTimer)
    codeTimer = undefined
  }
})

function startCooldown(sec = 60) {
  codeCooldown.value = sec
  if (codeTimer) clearInterval(codeTimer)
  codeTimer = window.setInterval(() => {
    codeCooldown.value -= 1
    if (codeCooldown.value <= 0) {
      codeCooldown.value = 0
      if (codeTimer) {
        clearInterval(codeTimer)
        codeTimer = undefined
      }
    }
  }, 1000)
}

async function sendCode() {
  if (sendingCode.value || codeCooldown.value > 0) return
  const phone = settings.phone.replace(/\D/g, '')
  if (!/^1\d{10}$/.test(phone)) {
    error.value = '请填写正确的 11 位手机号'
    return
  }
  error.value = ''
  sendingCode.value = true
  try {
    await hapticTap(settings.hapticEnabled)
    const result = await sendCheryCnLoginCode(phone)
    if (!result.ok) {
      error.value = result.message
      showToast({ message: result.message, icon: 'warning' })
      return
    }
    settings.phone = phone
    await settings.persist()
    startCooldown(60)
    showToast(result.message || '验证码已发送，请查收短信')
  } finally {
    sendingCode.value = false
  }
}

function selectSource(type: DataSourceType) {
  settings.dataSource = type
  error.value = ''
  showCnPassword.value = false
  hapticTap(settings.hapticEnabled)
}

function toggleSmsMode() {
  smsMode.value = !smsMode.value
  showCnPassword.value = false
}

async function submit() {
  error.value = ''
  const src = settings.dataSource

  if (src === 'openlinko') {
    if (!/^https?:\/\//i.test(settings.baseUrl.trim())) {
      error.value = '请填写以 http:// 或 https:// 开头的网关地址'
      return
    }
  }
  if (src === 'chery-cn') {
    const phone = settings.phone.replace(/\D/g, '')
    if (!/^1\d{10}$/.test(phone)) {
      error.value = '请填写正确的 11 位手机号'
      return
    }
    if (smsMode.value) {
      if (settings.smsCode.trim().length < 4) {
        error.value = '请填写短信验证码（先点击「获取验证码」）'
        return
      }
    } else if (!settings.cnPassword) {
      error.value = '请填写奇瑞汽车账号登录密码（忘记密码可在官方 App 找回或设置）'
      return
    }
  }
  if (src === 'carlinko') {
    const hasAccount = Boolean(settings.email.trim() && settings.password)
    const hasToken = Boolean(
      settings.token.trim() &&
        settings.vehicleId.trim() &&
        settings.deviceSn.trim(),
    )
    if (!hasAccount && !hasToken) {
      error.value =
        advancedToken.value || settings.token.trim()
          ? '请填写账号和密码，或填写完整的 Token / 车辆 ID / 设备 SN'
          : '请填写 CarLinko 账号和密码'
      return
    }
  }

  settings.baseUrl = settings.baseUrl.trim()
  settings.email = settings.email.trim()
  settings.token = settings.token.trim()
  settings.vehicleId = settings.vehicleId.trim()
  settings.deviceSn = settings.deviceSn.trim()
  if (src === 'chery-cn') {
    settings.phone = settings.phone.replace(/\D/g, '')
    settings.smsCode = smsMode.value ? settings.smsCode.trim() : ''
  }
  await settings.persist()

  const result = await session.login()
  if (result.ok) {
    showToast(result.message)
    router.replace('/home')
  } else {
    error.value = result.message
  }
}
</script>

<style scoped>
.login-page {
  position: relative;
  min-height: 100vh;
  padding: calc(44px + var(--safe-top)) 22px calc(28px + var(--safe-bottom));
  max-width: 520px;
  margin: 0 auto;
  overflow: hidden;
}

.bg-glow {
  position: absolute;
  top: -140px;
  left: 50%;
  transform: translateX(-50%);
  width: 460px;
  height: 460px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(var(--accent-rgb), 0.22), transparent 65%);
  pointer-events: none;
}

.brand {
  position: relative;
  text-align: center;
  margin-bottom: 26px;
}

.brand-logo {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 76px;
  height: 76px;
  border-radius: 24px;
  color: var(--accent-ink);
  background: var(--accent-grad);
  box-shadow: var(--accent-glow);
  margin-bottom: 14px;
}

.brand h1 {
  margin: 0;
  font-size: 26px;
  font-weight: 800;
  letter-spacing: 2px;
}

.brand p {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--text-3);
}

.source-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.source-item {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 13px 14px;
  border-radius: var(--radius-md);
  border: 1px solid var(--line);
  background: rgba(var(--tint-rgb), 0.05);
  box-shadow: var(--neu-shadow-sm);
  color: var(--text);
  text-align: left;
  cursor: pointer;
}

.source-item.selected {
  border-color: rgba(var(--accent-rgb), 0.55);
  background: linear-gradient(140deg, rgba(var(--accent-rgb), 0.14), rgba(var(--accent-rgb), 0.04));
  box-shadow: var(--seg-active-shadow), 0 0 0 1px rgba(var(--accent-rgb), 0.16);
}

.source-radio {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 2px solid rgba(var(--tint-rgb), 0.4);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.source-item.selected .source-radio {
  border-color: var(--accent);
}

.source-radio .dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--accent);
  transform: scale(0);
  transition: transform 0.18s ease;
}

.source-item.selected .source-radio .dot {
  transform: scale(1);
}

.source-info {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.source-name {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 15px;
  font-weight: 700;
}

.source-info .badge {
  font-style: normal;
  font-size: 10px;
  font-weight: 600;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent);
}

.source-desc {
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.45;
}

.form {
  margin-top: 16px;
  padding: 6px 4px 8px;
}

.form :deep(.van-cell) {
  padding: 11px 12px;
}

.form :deep(.van-field__label) {
  width: 74px;
  color: var(--text-2);
  font-size: 13px;
}

.form :deep(.van-field__control) {
  font-size: 14px;
}

.eye-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  margin: -6px -8px -6px 0;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--text-3);
  cursor: pointer;
  transition: color 0.18s ease;
}

.eye-btn[aria-pressed='true'] {
  color: var(--accent);
}

.eye-btn:active {
  color: var(--accent);
}

.hint {
  margin: 10px 14px 8px;
  font-size: 12px;
  line-height: 1.65;
  color: var(--text-3);
}

.hint b {
  color: var(--text-2);
  font-weight: 600;
}

.hint.warn {
  color: var(--amber);
}

.code-btn {
  padding: 5px 12px;
  border-radius: 999px;
  border: 1px solid rgba(var(--accent-rgb), 0.45);
  background: rgba(var(--accent-rgb), 0.12);
  color: var(--accent);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
}

.code-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.hint a,
.login-foot a {
  color: var(--accent);
  text-decoration: none;
}

.field-block {
  padding: 12px 16px 6px;
}

.field-label {
  font-size: 12px;
  color: var(--text-3);
  margin-bottom: 8px;
}

.region-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.region-pill {
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: rgba(var(--tint-rgb), 0.06);
  box-shadow: var(--neu-shadow-sm);
  color: var(--text-2);
  font-size: 12px;
  cursor: pointer;
}

.region-pill.active {
  border-color: var(--accent);
  color: var(--accent);
  background: var(--accent-soft);
  box-shadow: var(--neu-inset);
}

.advanced-toggle {
  display: block;
  margin: 4px 16px 8px auto;
  padding: 4px 2px;
  background: transparent;
  border: none;
  color: var(--accent);
  font-size: 12px;
  cursor: pointer;
}

.error-box {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: 14px;
  padding: 11px 13px;
  border-radius: var(--radius-sm);
  border: 1px solid rgba(var(--red-rgb), 0.35);
  background: rgba(var(--red-rgb), 0.1);
  color: var(--red-ink);
  font-size: 12.5px;
  line-height: 1.5;
}

.error-box .app-icon {
  margin-top: 1px;
}

.submit {
  margin-top: 22px;
  font-weight: 700;
  letter-spacing: 1px;
  --van-button-large-height: 50px;
  box-shadow: var(--primary-shadow);
}

.login-foot {
  margin-top: 26px;
  text-align: center;
}

.login-foot p {
  margin: 4px 0;
  font-size: 11px;
  color: var(--text-3);
  line-height: 1.6;
}

.login-foot .refs {
  font-size: 11px;
}
</style>
