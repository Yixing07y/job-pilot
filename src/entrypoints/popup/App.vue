<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { browser } from 'wxt/browser';
import { DEFAULT_PROFILE_ID } from '@/core/constants';
import type { RunSource } from '@/core/types';
import type { RunStatusView } from '@/messaging/protocol';
import { backgroundApi } from '@/ui/background-client';
import {
  applyConfirmationText,
  deliverQueueConfirmationText,
  formatTime,
  RUN_STATUS_LABELS,
} from '@/ui/format';
import { getRepos } from '@/ui/repos';

const source = ref<RunSource>('search');
const status = ref<RunStatusView | null>(null);
const error = ref('');
const pendingCount = ref(0);
const perRunCap = ref(0);
const dailyCap = ref(0);
const deliveredToday = ref(0);
const ready = ref({ profile: false, criteria: false, model: false });
let timer: number | undefined;

const currentRun = computed(() => status.value?.activeRun ?? status.value?.latestRun ?? null);
const running = computed(
  () => Boolean(status.value?.starting || status.value?.activeRun?.status === 'running'),
);
const currentJobMeta = computed(() => {
  const job = currentRun.value?.currentJob;
  if (!job) return '';
  return [job.company, job.city, job.salaryText].filter(Boolean).join(' · ');
});
const shownError = computed(() => error.value || status.value?.error || '');

async function refresh(): Promise<void> {
  try {
    const [runStatus, settings, repos] = await Promise.all([
      backgroundApi.getRunStatus(),
      backgroundApi.getSettings(),
      getRepos(),
    ]);
    status.value = runStatus;
    const [ability, criteria, pending] = await Promise.all([
      repos.getCurrentAbilityProfile(DEFAULT_PROFILE_ID),
      repos.getCurrentCriteria(DEFAULT_PROFILE_ID),
      repos.listQueueItems({ profileId: DEFAULT_PROFILE_ID, status: 'pending' }),
    ]);
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    deliveredToday.value = await repos.countDeliveredSince(startOfDay.getTime());
    perRunCap.value = settings.safety.perRunCap;
    dailyCap.value = settings.safety.dailyCap;
    ready.value = {
      profile: Boolean(ability),
      criteria: Boolean(criteria?.confirmed),
      model: Boolean(settings.ai.baseUrl && settings.ai.model && settings.ai.hasApiKey),
    };
    pendingCount.value = pending.length;
    error.value = '';
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : String(reason);
  }
}

async function start(mode: 'screen' | 'apply'): Promise<void> {
  error.value = '';
  if (mode === 'apply') {
    const confirmed = window.confirm(
      applyConfirmationText({
        pendingCount: pendingCount.value,
        perRunCap: perRunCap.value,
        dailyCap: dailyCap.value,
        deliveredToday: deliveredToday.value,
      }),
    );
    if (!confirmed) return;
  }
  try {
    await backgroundApi.startRun(mode, source.value);
    await refresh();
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : String(reason);
  }
}

async function deliverQueueOnly(): Promise<void> {
  error.value = '';
  const confirmed = window.confirm(
    deliverQueueConfirmationText({
      pendingCount: pendingCount.value,
      perRunCap: perRunCap.value,
      dailyCap: dailyCap.value,
      deliveredToday: deliveredToday.value,
    }),
  );
  if (!confirmed) return;
  try {
    await backgroundApi.startRun('apply', 'none');
    await refresh();
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : String(reason);
  }
}

async function stop(): Promise<void> {
  error.value = '';
  try {
    await backgroundApi.stopRun();
    await refresh();
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : String(reason);
  }
}

function openDashboard(): void {
  void browser.tabs.create({ url: browser.runtime.getURL('/dashboard.html') });
}

onMounted(() => {
  void refresh();
  timer = window.setInterval(() => void refresh(), 1000);
});

onUnmounted(() => {
  if (timer) window.clearInterval(timer);
});
</script>

<template>
  <main class="popup">
    <header class="row">
      <h1>求职筛选助手</h1>
      <button class="btn btn-small" @click="openDashboard">打开面板</button>
    </header>

    <section class="status-bar">
      <span :class="['pill', ready.profile ? 'pill-ok' : 'pill-bad']">简历档案</span>
      <span :class="['pill', ready.criteria ? 'pill-ok' : 'pill-bad']">条件确认</span>
      <span :class="['pill', ready.model ? 'pill-ok' : 'pill-bad']">AI 配置</span>
      <span class="pill pill-info">待投 {{ pendingCount }}</span>
      <span class="pill pill-info">今日已投 {{ deliveredToday }}/{{ dailyCap }}</span>
    </section>

    <label class="field">
      岗位来源
      <select v-model="source" :disabled="running">
        <option value="search">条件搜索</option>
        <option value="recommend">首页推荐</option>
        <option value="both">两者都跑</option>
      </select>
    </label>

    <div class="actions">
      <button class="btn btn-primary" :disabled="running" @click="start('screen')">开始筛选</button>
      <button class="btn btn-primary" :disabled="running" @click="start('apply')">
        开始筛选并投递
      </button>
      <button
        class="btn"
        :disabled="running || pendingCount === 0"
        @click="deliverQueueOnly"
      >
        投递待投队列
      </button>
      <button v-if="running" class="btn btn-danger" @click="stop">停止</button>
    </div>

    <p v-if="shownError" class="error">{{ shownError }}</p>

    <section v-if="currentRun" class="card">
      <div class="row">
        <strong>最近任务</strong>
        <span class="muted">{{ formatTime(currentRun.startedAt) }}</span>
      </div>
      <p>
        {{ RUN_STATUS_LABELS[currentRun.status] ?? currentRun.status }} / {{ currentRun.phase }}
      </p>
      <div v-if="running && currentRun.currentJob" class="current-job">
        <span
          :class="[
            'pill',
            currentRun.currentJob.stage === 'delivering' ? 'pill-warn' : 'pill-info',
          ]"
        >
          {{ currentRun.currentJob.stage === 'delivering' ? '正在投递' : '正在筛选' }}
        </span>
        <div class="current-job-main">
          <div class="current-job-title">{{ currentRun.currentJob.title }}</div>
          <div class="muted">{{ currentJobMeta }}</div>
        </div>
      </div>
      <p v-if="currentRun.error" class="error">{{ currentRun.error }}</p>
      <div class="counters">
        <span>采集 {{ currentRun.counters.collected }}</span>
        <span>入队 {{ currentRun.counters.queued }}</span>
        <span>已投 {{ currentRun.counters.applied }}</span>
        <span>未知 {{ currentRun.counters.unknown }}</span>
        <span>失败 {{ currentRun.counters.failed }}</span>
      </div>
    </section>
  </main>
</template>
