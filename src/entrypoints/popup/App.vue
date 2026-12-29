<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { browser } from 'wxt/browser';
import { BOSS_DAILY_LIMIT, DEFAULT_PROFILE_ID } from '@/core/constants';
import type { RunItem } from '@/core/types';
import type { RunStatusView } from '@/messaging/protocol';
import { formatJobSource } from '@/core/job-source';
import { backgroundApi } from '@/ui/background-client';
import {
  applyConfirmationText,
  collapseRunItemsByJob,
  deliverQueueConfirmationText,
  formatTime,
  RUN_MODE_LABELS,
  RUN_PHASE_LABELS,
  RUN_SOURCE_LABELS,
  RUN_STATUS_LABELS,
  rejectedCount,
  runItemOutcomeLabel,
  shortText,
} from '@/ui/format';
import { getRepos } from '@/ui/repos';
import {
  readSavedSource,
  resolveDisplaySource,
  writeSavedSource,
  type SelectableRunSource,
} from '@/ui/popup-source';

const source = ref<SelectableRunSource>(readSavedSource(window.localStorage));
const status = ref<RunStatusView | null>(null);
const error = ref('');
const pendingCount = ref(0);
const perRunCap = ref(0);
const dailyCap = ref(0);
const deliveredToday = ref(0);
const recentItems = ref<RunItem[]>([]);
const recentTotal = ref(0);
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
const rejected = computed(() => rejectedCount(currentRun.value?.counters));

function runStatusClass(statusValue: string | undefined): string {
  if (statusValue === 'completed') return 'pill-ok';
  if (statusValue === 'running') return 'pill-info';
  if (statusValue === 'paused') return 'pill-warn';
  return 'pill-bad';
}

function outcomePill(item: RunItem): string {
  if (item.outcome === 'error' || item.outcome === 'failed') return 'pill-bad';
  if (item.outcome === 'unknown' || item.outcome === 'manual_followup') return 'pill-warn';
  if (item.outcome === 'rejected') return 'pill-muted';
  return 'pill-ok';
}

async function refresh(): Promise<void> {
  try {
    const [runStatus, settings, repos] = await Promise.all([
      backgroundApi.getRunStatus(),
      backgroundApi.getSettings(),
      getRepos(),
    ]);
    status.value = runStatus;
    source.value = resolveDisplaySource(source.value, runStatus.activeRun);
    const current = runStatus.activeRun ?? runStatus.latestRun;
    if (current) {
      const items = await repos.listRunItems(current.id);
      const collapsed = collapseRunItemsByJob(items);
      recentTotal.value = collapsed.length;
      recentItems.value = collapsed.slice(0, 8);
    } else {
      recentTotal.value = 0;
      recentItems.value = [];
    }
    const [ability, criteria, pending] = await Promise.all([
      repos.getCurrentAbilityProfile(DEFAULT_PROFILE_ID),
      repos.getCurrentCriteria(DEFAULT_PROFILE_ID),
      repos.listQueueItems({ profileId: DEFAULT_PROFILE_ID, status: 'pending' }),
    ]);
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    deliveredToday.value = await repos.countDeliveredSince(startOfDay.getTime());
    perRunCap.value = settings.safety.perRunCap;
    dailyCap.value = Math.min(settings.safety.dailyCap, BOSS_DAILY_LIMIT);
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
  watch(source, (value) => writeSavedSource(window.localStorage, value));
  void refresh();
  timer = window.setInterval(() => void refresh(), 1000);
});

onUnmounted(() => {
  if (timer) window.clearInterval(timer);
});
</script>

<template>
  <main class="popup">
    <header class="popup-header">
      <div class="row" style="justify-content: flex-start; gap: 9px">
        <span class="brand-mark" style="width: 32px; height: 32px; font-size: 14px">求</span>
        <div>
          <h1 class="popup-title">JobPilot 求职助手</h1>
          <div class="popup-subtitle">BOSS 直聘 · 智能筛选与受控投递</div>
        </div>
      </div>
      <button class="btn btn-small" @click="openDashboard">打开面板</button>
    </header>

    <section class="status-bar">
      <span :class="['pill', ready.profile ? 'pill-ok' : 'pill-bad']">
        简历 {{ ready.profile ? '就绪' : '未完成' }}
      </span>
      <span :class="['pill', ready.criteria ? 'pill-ok' : 'pill-bad']">
        条件 {{ ready.criteria ? '已确认' : '未确认' }}
      </span>
      <span :class="['pill', ready.model ? 'pill-ok' : 'pill-bad']">
        AI {{ ready.model ? '已配置' : '未配置' }}
      </span>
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

    <div class="popup-actions">
      <button class="btn btn-soft" :disabled="running" @click="start('screen')">开始筛选</button>
      <button class="btn btn-primary" :disabled="running" @click="start('apply')">
        开始筛选并投递
      </button>
      <button class="btn" :disabled="running || pendingCount === 0" @click="deliverQueueOnly">
        投递待投队列
      </button>
      <button v-if="running" class="btn btn-danger" @click="stop">停止</button>
    </div>

    <p v-if="shownError" class="notice notice-error">{{ shownError }}</p>

    <section v-if="currentRun" class="card">
      <div class="row">
        <strong>最近任务</strong>
        <span class="muted">{{ formatTime(currentRun.startedAt) }}</span>
      </div>
      <div class="item-meta" style="margin-top: 4px">
        <span :class="['pill', runStatusClass(currentRun.status)]">
          {{ RUN_STATUS_LABELS[currentRun.status] ?? currentRun.status }}
        </span>
        <span>{{ RUN_MODE_LABELS[currentRun.mode] ?? currentRun.mode }}</span>
        <span>{{ RUN_SOURCE_LABELS[currentRun.source] ?? currentRun.source }}</span>
        <span>{{ RUN_PHASE_LABELS[currentRun.phase] ?? currentRun.phase }}</span>
      </div>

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

      <p v-if="currentRun.error" class="notice notice-error" style="margin: 8px 0 0">
        {{ currentRun.error }}
      </p>

      <div class="counters">
        <div class="counter">
          <strong>{{ currentRun.counters.collected }}</strong>
          <span>采集</span>
        </div>
        <div class="counter">
          <strong>{{ rejected }}</strong>
          <span>不匹配</span>
        </div>
        <div class="counter">
          <strong>{{ currentRun.counters.queued }}</strong>
          <span>入队</span>
        </div>
        <div class="counter">
          <strong>{{ currentRun.counters.applied }}</strong>
          <span>已投</span>
        </div>
        <div class="counter">
          <strong>{{ currentRun.counters.unknown }}</strong>
          <span>未知</span>
        </div>
        <div class="counter">
          <strong>{{ currentRun.counters.failed }}</strong>
          <span>失败</span>
        </div>
      </div>

      <div v-if="recentItems.length > 0" class="recent-ops">
        <div class="row">
          <span class="muted">最近岗位操作</span>
          <span class="muted">{{ recentItems.length }} / {{ recentTotal }}</span>
        </div>
        <div v-for="item in recentItems" :key="item.id" class="recent-op">
          <span :class="['pill', outcomePill(item)]">{{ runItemOutcomeLabel(item) }}</span>
          <div class="recent-op-main">
            <div class="recent-op-title">{{ item.title }}</div>
            <div class="muted">
              {{ item.company }}
              <template v-if="item.source">
                · <span :title="formatJobSource(item)">{{ shortText(formatJobSource(item), 42) }}</span>
              </template>
              <template v-if="item.reason"> · {{ shortText(item.reason, 46) }}</template>
            </div>
          </div>
        </div>
      </div>
    </section>
  </main>
</template>
