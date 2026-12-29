<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { BOSS_DAILY_LIMIT, DEFAULT_PROFILE_ID } from '@/core/constants';
import type {
  EvaluationRecord,
  JobRecord,
  ManualFollowup,
  QueueItem,
  QueueStatus,
} from '@/core/types';
import { formatJobSource } from '@/core/job-source';
import { backgroundApi } from '@/ui/background-client';
import type { RunStatusView } from '@/messaging/protocol';
import {
  QUEUE_STATUS_LABELS,
  deliverQueueConfirmationText,
  formatDateTime,
  shortText,
} from '@/ui/format';
import { getRepos } from '@/ui/repos';

interface QueueRow {
  item: QueueItem;
  job: JobRecord | null;
  evaluation: EvaluationRecord | null;
}

interface ManualRow {
  item: ManualFollowup;
  job: JobRecord | null;
}

interface FailedRow {
  evaluation: EvaluationRecord;
  job: JobRecord | null;
}

type QueueFilter = 'all' | 'pending' | 'applied' | 'unknown' | 'failed';

const rows = ref<QueueRow[]>([]);
const manualRows = ref<ManualRow[]>([]);
const failedRows = ref<FailedRow[]>([]);
const activeFilter = ref<QueueFilter>('all');
const loading = ref(false);
const error = ref('');
const message = ref('');
const runStatus = ref<RunStatusView | null>(null);
const startingQueue = ref(false);
let pollTimer: number | undefined;

const counts = computed(() => ({
  all: rows.value.length,
  pending: rows.value.filter((row) => row.item.status === 'pending').length,
  applied: rows.value.filter((row) => row.item.status === 'applied').length,
  unknown: rows.value.filter((row) => row.item.status === 'unknown').length,
  failed: rows.value.filter((row) => row.item.status === 'failed').length,
}));

const filters = computed<Array<{ key: QueueFilter; label: string; count: number }>>(() => [
  { key: 'all', label: '全部', count: counts.value.all },
  { key: 'pending', label: '待投', count: counts.value.pending },
  { key: 'applied', label: '已投递', count: counts.value.applied },
  { key: 'unknown', label: '结果未知', count: counts.value.unknown },
  { key: 'failed', label: '失败', count: counts.value.failed },
]);

const visibleRows = computed(() =>
  activeFilter.value === 'all'
    ? rows.value
    : rows.value.filter((row) => row.item.status === activeFilter.value),
);

const runActive = computed(() =>
  Boolean(runStatus.value?.starting || runStatus.value?.activeRun?.status === 'running'),
);

function errorMessage(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

function statusClass(status: QueueStatus): string {
  if (status === 'applied') return 'pill-ok';
  if (status === 'unknown') return 'pill-warn';
  if (status === 'failed') return 'pill-bad';
  return 'pill-info';
}

async function load(): Promise<void> {
  loading.value = true;
  try {
    const repos = await getRepos();
    const [items, manual, failed] = await Promise.all([
      repos.listQueueItems({ profileId: DEFAULT_PROFILE_ID }),
      repos.listManualFollowups(DEFAULT_PROFILE_ID),
      repos.listFailedEvaluations(DEFAULT_PROFILE_ID),
    ]);
    const jobIds = new Set([
      ...items.map((item) => item.jobId),
      ...manual.map((item) => item.jobId),
      ...failed.map((item) => item.jobId),
    ]);
    const jobs = new Map<string, JobRecord | null>();
    await Promise.all([...jobIds].map(async (jobId) => jobs.set(jobId, await repos.getJob(jobId))));
    const evaluations = new Map<string, EvaluationRecord | null>();
    await Promise.all(
      items.map(async (item) =>
        evaluations.set(item.evaluationId, await repos.getEvaluation(item.evaluationId)),
      ),
    );
    rows.value = items.map((item) => ({
      item,
      job: jobs.get(item.jobId) ?? null,
      evaluation: evaluations.get(item.evaluationId) ?? null,
    }));
    manualRows.value = manual.map((item) => ({ item, job: jobs.get(item.jobId) ?? null }));
    failedRows.value = failed.map((evaluation) => ({
      evaluation,
      job: jobs.get(evaluation.jobId) ?? null,
    }));
  } catch (reason) {
    error.value = errorMessage(reason);
  } finally {
    loading.value = false;
  }
}

async function refreshRunStatus(): Promise<void> {
  try {
    const wasRunning = runActive.value;
    runStatus.value = await backgroundApi.getRunStatus();
    if (wasRunning && !runActive.value) {
      await load();
    }
  } catch {
    // Keep the current queue view if status refresh fails.
  }
}

async function deliverQueueOnly(): Promise<void> {
  if (runActive.value || counts.value.pending === 0) return;
  const repos = await getRepos();
  const settings = await backgroundApi.getSettings();
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const deliveredToday = await repos.countDeliveredSince(startOfDay.getTime());
  const confirmed = window.confirm(
    deliverQueueConfirmationText({
      pendingCount: counts.value.pending,
      perRunCap: settings.safety.perRunCap,
      dailyCap: Math.min(settings.safety.dailyCap, BOSS_DAILY_LIMIT),
      deliveredToday,
    }),
  );
  if (!confirmed) return;
  error.value = '';
  message.value = '';
  startingQueue.value = true;
  try {
    await backgroundApi.startRun('apply', 'none');
    message.value = '已开始投递待投队列，队列清空后会自动停止';
    await refreshRunStatus();
  } catch (reason) {
    error.value = errorMessage(reason);
  } finally {
    startingQueue.value = false;
  }
}

async function removeQueueItem(row: QueueRow): Promise<void> {
  if (!window.confirm(`确定将“${row.job?.title ?? row.item.jobId}”移出投递队列吗？`)) return;
  error.value = '';
  message.value = '';
  try {
    const repos = await getRepos();
    await repos.removeQueueItem(row.item.id);
    await repos.addLog({
      level: 'info',
      category: 'queue',
      message: `移出队列：${row.job?.title ?? row.item.jobId} · ${row.job?.company ?? '未知公司'}`,
      jobId: row.item.jobId,
    });
    message.value = '已移出队列';
    await load();
  } catch (reason) {
    error.value = errorMessage(reason);
  }
}

async function markDone(row: ManualRow): Promise<void> {
  error.value = '';
  message.value = '';
  try {
    const repos = await getRepos();
    await repos.markManualFollowupDone(row.item.id);
    await repos.addLog({
      level: 'success',
      category: 'queue',
      message: `标记手动跟进已处理：${row.job?.title ?? row.item.jobId} · ${row.job?.company ?? '未知公司'}`,
      jobId: row.item.jobId,
    });
    message.value = '已标记为已处理';
    await load();
  } catch (reason) {
    error.value = errorMessage(reason);
  }
}

async function reevaluate(row: FailedRow): Promise<void> {
  error.value = '';
  message.value = '';
  try {
    const result = await backgroundApi.reevaluateJob(row.evaluation.jobId);
    const repos = await getRepos();
    await repos.addLog({
      level: 'info',
      category: 'queue',
      message: `重新评估：${row.job?.title ?? row.evaluation.jobId} → ${result.status}`,
      jobId: row.evaluation.jobId,
    });
    message.value = `重新评估完成：${result.status}（${result.reason}）`;
    await load();
  } catch (reason) {
    error.value = errorMessage(reason);
  }
}

async function resolveUnknown(
  row: QueueRow,
  resolution: 'applied' | 'not_delivered',
): Promise<void> {
  error.value = '';
  message.value = '';
  try {
    const repos = await getRepos();
    await backgroundApi.resolveUnknown(row.item.id, resolution);
    await repos.addLog({
      level: resolution === 'applied' ? 'success' : 'warn',
      category: 'queue',
      message: `人工确认投递结果：${row.job?.title ?? row.item.jobId} 标记为${
        resolution === 'applied' ? '已投递' : '未投递'
      }`,
      jobId: row.item.jobId,
    });
    message.value = resolution === 'applied' ? '已标记为已投递' : '已标记为未投递，并修正去重记录';
    await load();
  } catch (reason) {
    error.value = errorMessage(reason);
  }
}

function openJob(job: JobRecord | null): void {
  if (job) window.open(job.url, '_blank');
}

onMounted(() => {
  void load();
  void refreshRunStatus();
  pollTimer = window.setInterval(() => void refreshRunStatus(), 2000);
});

onUnmounted(() => {
  if (pollTimer) window.clearInterval(pollTimer);
});
</script>

<template>
  <div>
    <div class="page-header">
      <div>
        <h1 class="page-title">队列与投递</h1>
        <p class="page-subtitle">查看待投、已投递、结果未知与失败的岗位，并处理手动跟进。</p>
      </div>
      <div class="page-actions">
        <button
          class="btn btn-primary"
          :disabled="runActive || startingQueue || counts.pending === 0"
          @click="deliverQueueOnly"
        >
          {{ startingQueue ? '启动中…' : '一键投递待投队列' }}
        </button>
        <button class="btn" :disabled="loading" @click="load">刷新</button>
      </div>
    </div>

    <p v-if="error" class="notice notice-error">{{ error }}</p>
    <p v-if="message" class="notice notice-success">{{ message }}</p>

    <div class="stat-grid">
      <div class="stat-card">
        <div class="stat-label">待投</div>
        <div class="stat-value info">{{ counts.pending }}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">已投递</div>
        <div class="stat-value success">{{ counts.applied }}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">结果未知</div>
        <div class="stat-value warn">{{ counts.unknown }}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">失败</div>
        <div class="stat-value danger">{{ counts.failed }}</div>
      </div>
    </div>

    <section class="card">
      <div class="card-header">
        <div>
          <h2>投递队列（{{ rows.length }}）</h2>
          <p class="muted">按状态筛选并可查看每个岗位的评分、加入时间和处理记录。</p>
        </div>
      </div>

      <div class="filter-tabs">
        <button
          v-for="filter in filters"
          :key="filter.key"
          :class="['filter-tab', { active: activeFilter === filter.key }]"
          @click="activeFilter = filter.key"
        >
          {{ filter.label }}
          <span class="filter-count">{{ filter.count }}</span>
        </button>
      </div>

      <p v-if="loading" class="loading-state">正在加载队列…</p>
      <div v-else-if="visibleRows.length === 0" class="empty-state">
        {{
          rows.length === 0
            ? '暂无岗位。先在“档案与条件”确认条件，再从 Popup 运行筛选。'
            : '当前状态下暂无岗位。'
        }}
      </div>
      <div v-else class="list">
        <article v-for="row in visibleRows" :key="row.item.id" class="list-item">
          <div class="item-head">
            <div class="flex-1">
              <div class="item-title">{{ row.job?.title ?? row.item.jobId }}</div>
              <div class="item-sub">
                {{ row.job?.company ?? '未知公司' }}
                <template v-if="row.job?.city"> · {{ row.job.city }}</template>
                <template v-if="row.job?.salaryText"> · {{ row.job.salaryText }}</template>
              </div>
            </div>
            <span :class="['pill', statusClass(row.item.status)]">
              {{ QUEUE_STATUS_LABELS[row.item.status] ?? row.item.status }}
            </span>
          </div>

          <div class="item-meta">
            <span v-if="row.evaluation?.ai">
              匹配分 <strong>{{ row.evaluation.ai.score }}</strong>
            </span>
            <span v-if="row.evaluation?.ai">置信度 {{ row.evaluation.ai.confidence }}</span>
            <span v-if="row.evaluation?.ai">方向 {{ row.evaluation.ai.direction }}</span>
            <span v-if="row.job">来源：{{ formatJobSource(row.job) }}</span>
            <span>加入时间 {{ formatDateTime(row.item.createdAt) }}</span>
            <span>更新于 {{ formatDateTime(row.item.updatedAt) }}</span>
          </div>

          <p v-if="row.evaluation?.decision.reasons.length" class="item-reason">
            理由：{{ row.evaluation.decision.reasons.join('；') }}
          </p>
          <div v-if="row.evaluation?.ai?.evidence[0]" class="evidence-box">
            JD 证据：{{ shortText(row.evaluation.ai.evidence[0]?.quote ?? '', 180) }}
          </div>

          <div class="actions">
            <button class="btn btn-small" :disabled="!row.job" @click="openJob(row.job)">打开岗位</button>
            <template v-if="row.item.status === 'unknown'">
              <button class="btn btn-small btn-soft" @click="resolveUnknown(row, 'applied')">
                标记已投递
              </button>
              <button class="btn btn-small" @click="resolveUnknown(row, 'not_delivered')">
                标记未投递
              </button>
            </template>
            <button
              v-if="row.item.status === 'pending' || row.item.status === 'failed'"
              class="btn btn-small btn-danger"
              @click="removeQueueItem(row)"
            >
              移出队列
            </button>
          </div>
        </article>
      </div>
    </section>

    <section class="card">
      <div class="card-header">
        <div>
          <h2>需手动跟进（{{ manualRows.length }}）</h2>
          <p class="muted">同 HR 的新岗位通过筛选后会出现在这里。</p>
        </div>
      </div>
      <div v-if="manualRows.length === 0" class="empty-state">暂无需要手动跟进的岗位。</div>
      <div v-else class="list">
        <article v-for="row in manualRows" :key="row.item.id" class="list-item">
          <div class="item-head">
            <div class="flex-1">
              <div class="item-title">{{ row.job?.title ?? row.item.jobId }}</div>
              <div class="item-sub">
                {{ row.job?.company ?? '未知公司' }} · {{ row.item.reason }}
              </div>
            </div>
            <span :class="['pill', row.item.status === 'done' ? 'pill-ok' : 'pill-warn']">
              {{ row.item.status === 'done' ? '已处理' : '待处理' }}
            </span>
          </div>
          <div class="item-meta">
            <span v-if="row.job">来源：{{ formatJobSource(row.job) }}</span>
            <span>创建时间 {{ formatDateTime(row.item.createdAt) }}</span>
            <span v-if="row.item.updatedAt">更新于 {{ formatDateTime(row.item.updatedAt) }}</span>
          </div>
          <div class="actions">
            <button class="btn btn-small" :disabled="!row.job" @click="openJob(row.job)">
              打开 BOSS 岗位
            </button>
            <button
              v-if="row.item.status === 'open'"
              class="btn btn-small btn-soft"
              @click="markDone(row)"
            >
              标记已处理
            </button>
          </div>
        </article>
      </div>
    </section>

    <section class="card">
      <div class="card-header">
        <div>
          <h2>评估失败（{{ failedRows.length }}）</h2>
          <p class="muted">AI 复筛或岗位评估出现异常的记录。</p>
        </div>
      </div>
      <div v-if="failedRows.length === 0" class="empty-state">暂无评估失败记录。</div>
      <div v-else class="list">
        <article v-for="row in failedRows" :key="row.evaluation.id" class="list-item">
          <div class="item-head">
            <div class="flex-1">
              <div class="item-title">{{ row.job?.title ?? row.evaluation.jobId }}</div>
              <div class="item-sub">
                {{ row.job?.company ?? '未知公司' }} · {{ formatJobSource(row.job ?? {}) }}
              </div>
            </div>
            <span class="pill pill-bad">评估失败</span>
          </div>
          <p class="item-reason">{{ row.evaluation.error }}</p>
          <div class="actions">
            <button class="btn btn-small btn-soft" @click="reevaluate(row)">重新评估</button>
          </div>
        </article>
      </div>
    </section>
  </div>
</template>
