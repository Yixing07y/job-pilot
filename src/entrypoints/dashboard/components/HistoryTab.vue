<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import type { ApplicationAttempt, JobRecord, RunItem, RunRecord } from '@/core/types';
import { formatJobSource, resolveJobUrl } from '@/core/job-source';
import {
  QUEUE_STATUS_LABELS,
  RUN_MODE_LABELS,
  RUN_PHASE_LABELS,
  RUN_SOURCE_LABELS,
  RUN_STATUS_LABELS,
  STAGE_LABELS,
  formatDateTime,
  formatDuration,
  rejectedCount,
  runItemOutcomeLabel,
} from '@/ui/format';
import { getRepos } from '@/ui/repos';

const runs = ref<RunRecord[]>([]);
const attempts = ref<ApplicationAttempt[]>([]);
const jobs = ref<Record<string, JobRecord>>({});
const runItems = ref<RunItem[]>([]);
const selectedRunId = ref('');
const loading = ref(false);
const error = ref('');

const selectedRun = computed(
  () => runs.value.find((run) => run.id === selectedRunId.value) ?? null,
);

const summary = computed(() => {
  const applied = attempts.value.filter((attempt) => attempt.result === 'applied').length;
  const unknown = attempts.value.filter((attempt) => attempt.result === 'unknown').length;
  const failed = attempts.value.filter((attempt) => attempt.result === 'failed').length;
  const rejected = runs.value.reduce((sum, run) => sum + rejectedCount(run.counters), 0);
  return {
    runs: runs.value.length,
    attempts: attempts.value.length,
    applied,
    unknown,
    failed,
    rejected,
  };
});

function errorMessage(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

function runStatusClass(status: string): string {
  if (status === 'completed') return 'pill-ok';
  if (status === 'running') return 'pill-info';
  if (status === 'paused') return 'pill-warn';
  return 'pill-bad';
}

function outcomeClass(outcome: string): string {
  if (outcome === 'applied' || outcome === 'queued' || outcome === 'manual_followup') return 'pill-ok';
  if (outcome === 'rejected') return 'pill-muted';
  if (outcome === 'unknown' || outcome === 'failed') return 'pill-warn';
  if (outcome === 'error') return 'pill-bad';
  return 'pill-info';
}

function attemptClass(result: string): string {
  if (result === 'applied') return 'pill-ok';
  if (result === 'unknown') return 'pill-warn';
  if (result === 'failed') return 'pill-bad';
  return 'pill-info';
}

function formatMs(ms: number | null | undefined): string {
  if (ms == null) return '—';
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} 秒`;
}

function attemptTitle(jobId: string): string {
  return jobs.value[jobId]?.title ?? jobId;
}

function attemptCompany(jobId: string): string {
  return jobs.value[jobId]?.company ?? '未知公司';
}

function attemptSource(attempt: ApplicationAttempt): string {
  const job = jobs.value[attempt.jobId];
  return formatJobSource({
    source: attempt.source ?? job?.source,
    sourceKeyword: attempt.sourceKeyword ?? job?.sourceKeyword,
    sourceCondition: attempt.sourceCondition ?? job?.sourceCondition,
  });
}

function openJob(jobId: string, url?: string | null): void {
  window.open(resolveJobUrl(jobId, url), '_blank');
}

function openRunItem(item: RunItem): void {
  openJob(item.jobId, item.url);
}

function openAttempt(attempt: ApplicationAttempt): void {
  openJob(attempt.jobId, jobs.value[attempt.jobId]?.url);
}

async function loadItems(): Promise<void> {
  if (!selectedRunId.value) {
    runItems.value = [];
    return;
  }
  const repos = await getRepos();
  runItems.value = await repos.listRunItems(selectedRunId.value);
}

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const repos = await getRepos();
    const [runList, attemptList] = await Promise.all([repos.listRuns(), repos.listAttempts()]);
    runs.value = runList;
    attempts.value = attemptList;
    const jobIds = [...new Set(attemptList.map((attempt) => attempt.jobId))];
    const jobMap: Record<string, JobRecord> = {};
    await Promise.all(
      jobIds.map(async (jobId) => {
        const job = await repos.getJob(jobId);
        if (job) jobMap[jobId] = job;
      }),
    );
    jobs.value = jobMap;
    if (!runList.some((run) => run.id === selectedRunId.value)) {
      selectedRunId.value = runList[0]?.id ?? '';
    }
    await loadItems();
  } catch (reason) {
    error.value = errorMessage(reason);
  } finally {
    loading.value = false;
  }
}

watch(selectedRunId, () => {
  void loadItems();
});

onMounted(() => {
  void load();
});
</script>

<template>
  <div>
    <div class="page-header">
      <div>
        <h1 class="page-title">运行历史</h1>
        <p class="page-subtitle">查看每次任务的时间、状态、筛选明细与投递结果。</p>
      </div>
      <div class="page-actions">
        <button class="btn" :disabled="loading" @click="load">刷新</button>
      </div>
    </div>

    <p v-if="error" class="notice notice-error">{{ error }}</p>
    <p v-if="loading" class="loading-state">正在加载记录…</p>

    <div class="stat-grid">
      <div class="stat-card">
        <div class="stat-label">运行次数</div>
        <div class="stat-value">{{ summary.runs }}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">投递尝试</div>
        <div class="stat-value info">{{ summary.attempts }}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">投递成功</div>
        <div class="stat-value success">{{ summary.applied }}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">未知 / 失败</div>
        <div class="stat-value warn">{{ summary.unknown }} / {{ summary.failed }}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">筛选拒绝</div>
        <div class="stat-value">{{ summary.rejected }}</div>
      </div>
    </div>

    <div class="history-grid">
      <section class="card">
        <div class="card-header">
          <div>
            <h2>任务列表</h2>
            <p class="muted">按开始时间倒序展示。</p>
          </div>
        </div>
        <div v-if="runs.length === 0" class="empty-state">暂无运行记录。</div>
        <div v-else class="run-list">
          <button
            v-for="run in runs"
            :key="run.id"
            :class="['run-card', { active: selectedRunId === run.id }]"
            @click="selectedRunId = run.id"
          >
            <div class="run-card-top">
              <span class="run-card-time">{{ formatDateTime(run.startedAt) }}</span>
              <span :class="['pill', runStatusClass(run.status)]">
                {{ RUN_STATUS_LABELS[run.status] ?? run.status }}
              </span>
            </div>
            <div class="run-card-meta">
              {{ RUN_MODE_LABELS[run.mode] ?? run.mode }} · 来源
              {{ RUN_SOURCE_LABELS[run.source] ?? run.source }} · 耗时
              {{ formatDuration(run.startedAt, run.endedAt) }}
            </div>
            <div class="run-card-counters">
              <span>采集 {{ run.counters.collected }}</span>
              <span>拒绝 {{ rejectedCount(run.counters) }}</span>
              <span>入队 {{ run.counters.queued }}</span>
              <span>已投 {{ run.counters.applied }}</span>
              <span>未知 {{ run.counters.unknown }}</span>
              <span>失败 {{ run.counters.failed }}</span>
            </div>
            <div v-if="run.error" class="run-card-error">{{ run.error }}</div>
          </button>
        </div>
      </section>

      <section class="card">
        <div class="card-header">
          <div>
            <h2>本轮岗位明细</h2>
            <p class="muted">展示每个岗位的处理阶段、结果与原因。</p>
          </div>
          <span v-if="selectedRun" :class="['pill', runStatusClass(selectedRun.status)]">
            {{ RUN_STATUS_LABELS[selectedRun.status] ?? selectedRun.status }}
          </span>
        </div>

        <div v-if="!selectedRun" class="empty-state">请选择左侧一次运行查看详情。</div>
        <template v-else>
          <div class="detail-summary">
            <span>开始：<strong>{{ formatDateTime(selectedRun.startedAt) }}</strong></span>
            <span>结束：<strong>{{ formatDateTime(selectedRun.endedAt) }}</strong></span>
            <span>
              耗时：<strong>{{ formatDuration(selectedRun.startedAt, selectedRun.endedAt) }}</strong>
            </span>
            <span>
              阶段：<strong>{{ RUN_PHASE_LABELS[selectedRun.phase] ?? selectedRun.phase }}</strong>
            </span>
            <span>
              来源：
              <strong>{{ RUN_SOURCE_LABELS[selectedRun.source] ?? selectedRun.source }}</strong>
            </span>
            <span>
              模式：<strong>{{ RUN_MODE_LABELS[selectedRun.mode] ?? selectedRun.mode }}</strong>
            </span>
            <span>
              筛选拒绝：<strong>{{ rejectedCount(selectedRun.counters) }}</strong>
              （粗筛 {{ selectedRun.counters.coarseRejected }} / 硬门槛
              {{ selectedRun.counters.hardGateRejected }} / AI
              {{ selectedRun.counters.aiRejected }}）
            </span>
          </div>

          <p v-if="selectedRun.error" class="notice notice-error">{{ selectedRun.error }}</p>

          <div v-if="runItems.length === 0" class="empty-state">该次运行暂无岗位处理明细。</div>
          <div v-else class="table-wrap">
            <table class="table">
              <thead>
                <tr>
                  <th>时间</th>
                  <th>岗位</th>
                  <th>来源</th>
                  <th>阶段</th>
                  <th>结果</th>
                  <th>原因</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="item in runItems" :key="item.id">
                  <td style="white-space: nowrap">{{ formatDateTime(item.createdAt) }}</td>
                  <td>
                    <strong>{{ item.title }}</strong>
                    <div class="muted">{{ item.company }}</div>
                  </td>
                  <td>{{ formatJobSource(item) }}</td>
                  <td>{{ STAGE_LABELS[item.stage] ?? item.stage }}</td>
                  <td>
                    <span :class="['pill', outcomeClass(item.outcome)]">
                      {{ runItemOutcomeLabel(item) }}
                    </span>
                  </td>
                  <td>{{ item.reason }}</td>
                  <td>
                    <button class="btn btn-small" @click="openRunItem(item)">打开岗位</button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </section>
    </div>

    <section class="card mt-12">
      <div class="card-header">
        <div>
          <h2>投递记录（{{ attempts.length }}）</h2>
          <p class="muted">展示每次自动打招呼的时间、岗位、结果与证据。</p>
        </div>
      </div>
      <div v-if="attempts.length === 0" class="empty-state">暂无投递记录。</div>
      <div v-else class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>时间</th>
              <th>岗位</th>
              <th>来源</th>
              <th>结果</th>
              <th>证据 / 原因</th>
              <th>耗时</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="attempt in attempts" :key="attempt.id">
              <td style="white-space: nowrap">{{ formatDateTime(attempt.startedAt) }}</td>
              <td>
                <strong>{{ attemptTitle(attempt.jobId) }}</strong>
                <div class="muted">{{ attemptCompany(attempt.jobId) }}</div>
              </td>
              <td>{{ attemptSource(attempt) }}</td>
              <td>
                <span :class="['pill', attemptClass(attempt.result)]">
                  {{ QUEUE_STATUS_LABELS[attempt.result] ?? attempt.result }}
                </span>
              </td>
              <td>
                {{ attempt.evidence ?? '' }}
                <div v-if="attempt.errorCode" class="muted">{{ attempt.errorCode }}</div>
              </td>
              <td style="white-space: nowrap">{{ formatMs(attempt.durationMs) }}</td>
              <td>
                <button class="btn btn-small" @click="openAttempt(attempt)">打开岗位</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
