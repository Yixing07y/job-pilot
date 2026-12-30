<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { backgroundApi } from '@/ui/background-client';
import { ensureAiPermission } from '@/ui/permissions';
import { getRepos } from '@/ui/repos';
import {
  emptySettingsForm,
  formToSavePayload,
  settingsToForm,
  type SettingsForm,
} from '@/ui/settings-form';

const form = reactive<SettingsForm>(emptySettingsForm());
const loading = ref(false);
const loaded = ref(false);
const busy = ref(false);
const testing = ref(false);
const clearing = ref(false);
const error = ref('');
const message = ref('');
const diagnostics = ref('');
let hasApiKey = false;

function errorMessage(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

async function load(): Promise<void> {
  loading.value = true;
  try {
    const view = await backgroundApi.getSettings();
    Object.assign(form, settingsToForm(view));
    hasApiKey = view.ai.hasApiKey;
    loaded.value = true;
  } catch (reason) {
    loaded.value = false;
    error.value = errorMessage(reason);
  } finally {
    loading.value = false;
  }
}

async function guardPermission(): Promise<void> {
  if (!form.baseUrl.trim()) return;
  const granted = await ensureAiPermission(form.baseUrl.trim());
  if (!granted) throw new Error('未授予 AI 接口域名访问权限');
}

async function save(): Promise<void> {
  error.value = '';
  message.value = '';
  busy.value = true;
  try {
    await guardPermission();
    await backgroundApi.saveSettings(formToSavePayload(form));
    form.apiKey = '';
    message.value = '设置已保存';
    const repos = await getRepos();
    await repos.addLog({
      level: 'success',
      category: 'settings',
      message: 'AI 配置与安全限额设置已保存',
    });
    await load();
  } catch (reason) {
    error.value = errorMessage(reason);
  } finally {
    busy.value = false;
  }
}

async function testAi(): Promise<void> {
  error.value = '';
  message.value = '';
  testing.value = true;
  try {
    await guardPermission();
    await backgroundApi.testAi({
      baseUrl: form.baseUrl.trim(),
      model: form.model.trim(),
      apiKey: form.apiKey.trim() || undefined,
    });
    message.value = 'AI 连接测试成功';
    const repos = await getRepos();
    await repos.addLog({
      level: 'success',
      category: 'settings',
      message: 'AI 模型连接测试成功',
    });
  } catch (reason) {
    error.value = errorMessage(reason);
  } finally {
    testing.value = false;
  }
}

async function runSelfCheck(): Promise<void> {
  error.value = '';
  diagnostics.value = '';
  try {
    const result = await backgroundApi.selfCheck();
    diagnostics.value = result.ok
      ? `自检通过：${result.url}`
      : `自检失败：\n${result.issues.join('\n')}`;
  } catch (reason) {
    error.value = errorMessage(reason);
  }
}

async function clearData(): Promise<void> {
  if (!window.confirm('确定清空所有本地数据（简历、档案、条件、队列、记录、AI Key）吗？')) return;
  error.value = '';
  message.value = '';
  clearing.value = true;
  try {
    await backgroundApi.clearData();
    message.value = '本地数据已清空';
    const repos = await getRepos();
    await repos.addLog({
      level: 'warn',
      category: 'system',
      message: '已清空全部本地数据并恢复默认设置',
    });
    await load();
  } catch (reason) {
    error.value = errorMessage(reason);
  } finally {
    clearing.value = false;
  }
}

onMounted(() => {
  void load();
});
</script>

<template>
  <div>
    <div class="page-header">
      <div>
        <h1 class="page-title">设置</h1>
        <p class="page-subtitle">配置 AI 模型、投递安全限额、去重规则与本地数据。</p>
      </div>
    </div>

    <p v-if="error" class="notice notice-error">{{ error }}</p>
    <p v-if="message" class="notice notice-success">{{ message }}</p>
    <p v-if="loading" class="loading-state">正在加载设置…</p>

    <section class="card">
      <div class="card-header">
        <div>
          <h2>AI 配置</h2>
          <p class="muted">支持 OpenAI 兼容接口，用于简历解析与岗位复筛。</p>
        </div>
        <span :class="['pill', loaded ? 'pill-ok' : 'pill-warn']">
          {{ loaded ? '已加载' : '未加载' }}
        </span>
      </div>
      <div class="grid-2">
        <label class="field">Base URL<input v-model="form.baseUrl" placeholder="https://api.deepseek.com/v1" /></label>
        <label class="field">Model<input v-model="form.model" placeholder="deepseek-chat" /></label>
        <label class="field">
          API Key
          <input
            v-model="form.apiKey"
            type="password"
            :placeholder="hasApiKey ? '已保存，留空则不修改' : '请输入 API Key'"
          />
        </label>
        <label class="field">请求超时（毫秒）<input v-model="form.timeoutMs" /></label>
      </div>
      <div class="actions">
        <button class="btn" :disabled="!loaded || testing || busy" @click="testAi">
          {{ testing ? '测试中…' : '测试连接' }}
        </button>
        <button class="btn btn-primary" :disabled="!loaded || busy" @click="save">保存设置</button>
      </div>
      <p v-if="!loaded && !loading" class="notice notice-error mt-12">
        设置尚未加载成功，请刷新或重试，避免覆盖已保存配置。
      </p>
    </section>

    <section class="card">
      <div class="card-header">
        <div>
          <h2>安全与限额</h2>
          <p class="muted">控制自动投递的节奏与上限，降低风控风险。</p>
        </div>
      </div>
      <div class="grid-3">
        <label class="field">
          每日投递上限（最高 150）
          <input v-model="form.dailyCap" />
        </label>
        <label class="field">单轮投递上限<input v-model="form.perRunCap" /></label>
        <label class="field">单轮候选上限<input v-model="form.candidateCapPerRun" /></label>
        <label class="field">最小间隔（秒）<input v-model="form.minIntervalSec" /></label>
        <label class="field">最大间隔（秒）<input v-model="form.maxIntervalSec" /></label>
        <label class="field">批次大小<input v-model="form.batchSize" /></label>
        <label class="field">批次最小休息（秒）<input v-model="form.batchRestMinSec" /></label>
        <label class="field">批次最大休息（秒）<input v-model="form.batchRestMaxSec" /></label>
        <label class="field">AI 并发数（1-8）<input v-model="form.aiConcurrency" /></label>
        <label class="field">两源交替批量（岗位数）<input v-model="form.sourceBatchSize" /></label>
      </div>
      <p class="muted">
        岗位来源选“两者都跑”时，条件搜索与首页推荐会按该数量交替执行。
      </p>
      <div class="divider"></div>
      <h3 class="section-title">去重规则</h3>
      <div class="grid-2">
        <label class="field">
          同公司同岗位窗口（天，0 表示永久）
          <input v-model="form.companyTitleWindowDays" />
        </label>
      </div>
      <p class="muted">
        同岗位已投递/结果未知永久跳过；同 HR 已触达永久跳过自动投递；这些规则固定启用。
      </p>
      <div class="actions">
        <button class="btn btn-primary" :disabled="!loaded || busy" @click="save">
          {{ busy ? '保存中…' : '保存设置' }}
        </button>
        <span class="muted">保存 AI 配置、安全限额与去重规则</span>
      </div>
    </section>

    <section class="card">
      <div class="card-header">
        <div>
          <h2>诊断与数据管理</h2>
          <p class="muted">检查 BOSS 页面连接情况，或清空全部本地数据。</p>
        </div>
      </div>
      <div class="actions">
        <button class="btn" @click="runSelfCheck">BOSS 页面自检</button>
        <button class="btn btn-danger" :disabled="clearing" @click="clearData">
          {{ clearing ? '清空中…' : '清空全部本地数据' }}
        </button>
      </div>
      <pre v-if="diagnostics" class="pre mt-12">{{ diagnostics }}</pre>
      <div class="divider"></div>
      <h3 class="section-title">自动清理</h3>
      <div class="field">
        <label class="chip">
          <input v-model="form.autoCleanupEnabled" type="checkbox" />
          自动清理历史数据（默认开启）
        </label>
      </div>
      <div class="grid-2">
        <label class="field">
          保留天数
          <input v-model="form.cleanupRetentionDays" :disabled="!form.autoCleanupEnabled" />
        </label>
        <label class="field">
          清理间隔（天）
          <input v-model="form.cleanupIntervalDays" :disabled="!form.autoCleanupEnabled" />
        </label>
      </div>
      <p class="muted">
        每 {{ form.cleanupIntervalDays || '7' }} 天自动清理
        {{ form.cleanupRetentionDays || '7' }} 天前的运行历史、日志、投递记录、队列历史和岗位缓存；
        已投递/已触达 HR 的去重记录会保留。
      </p>
      <div class="actions">
        <button class="btn btn-primary" :disabled="!loaded || busy" @click="save">
          {{ busy ? '保存中…' : '保存自动清理设置' }}
        </button>
      </div>
    </section>
  </div>
</template>
