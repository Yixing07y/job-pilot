<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { DEFAULT_PROFILE_ID } from '@/core/constants';
import type {
  EvaluationRecord,
  JobRecord,
  ManualFollowup,
  QueueItem,
} from '@/core/types';
import { backgroundApi } from '@/ui/background-client';
import { QUEUE_STATUS_LABELS, formatTime, shortText } from '@/ui/format';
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

const rows = ref<QueueRow[]>([]);
const manualRows = ref<ManualRow[]>([]);
const failedRows = ref<FailedRow[]>([]);
const loading = ref(false);
const error = ref('');
const message = ref('');

function errorMessage(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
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

async function removeQueueItem(id: string): Promise<void> {
  try {
    const repos = await getRepos();
    await repos.removeQueueItem(id);
    message.value = '已移出队列';
    await load();
  } catch (reason) {
    error.value = errorMessage(reason);
  }
}

async function markDone(id: string): Promise<void> {
  try {
    const repos = await getRepos();
    await repos.markManualFollowupDone(id);
    await load();
  } catch (reason) {
    error.value = errorMessage(reason);
  }
}

async function reevaluate(jobId: string): Promise<void> {
  error.value = '';
  message.value = '';
  try {
    const result = await backgroundApi.reevaluateJob(jobId);
    message.value = `重新评估完成：${result.status}（${result.reason}）`;
    await load();
  } catch (reason) {
    error.value = errorMessage(reason);
  }
}

async function resolveUnknown(
  queueItemId: string,
  resolution: 'applied' | 'not_delivered',
): Promise<void> {
  error.value = '';
  message.value = '';
  try {
    await backgroundApi.resolveUnknown(queueItemId, resolution);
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
});
</script>

<template>
  <div>
    <p v-if="error" class="error">{{ error }}</p>
    <p v-if="message" class="success">{{ message }}</p>
    <p v-if="loading" class="muted">正在加载队列…</p>

    <section class="card">
      <h2>投递队列（{{ rows.length }}）</h2>
      <p v-if="rows.length === 0" class="muted">暂无岗位。先在“档案与条件”确认条件，再从 Popup 运行筛选。</p>
      <div class="list">
        <article v-for="row in rows" :key="row.item.id" class="list-item">
          <div class="row">
            <strong>{{ row.job?.title ?? row.item.jobId }}</strong>
            <span :class="['pill', row.item.status === 'pending' ? 'pill-info' : row.item.status === 'applied' ? 'pill-ok' : 'pill-warn']">
              {{ QUEUE_STATUS_LABELS[row.item.status] ?? row.item.status }}
            </span>
          </div>
          <p class="muted">
            {{ row.job?.company ?? '未知公司' }} · {{ row.job?.city ?? '未知城市' }} · 加入于
            {{ formatTime(row.item.createdAt) }}
          </p>
          <p v-if="row.evaluation?.ai">
            匹配分 {{ row.evaluation.ai.score }} · 置信度 {{ row.evaluation.ai.confidence }} · 方向
            {{ row.evaluation.ai.direction }}
          </p>
          <p v-if="row.evaluation?.decision.reasons.length">
            理由：{{ row.evaluation.decision.reasons.join('；') }}
          </p>
          <p v-if="row.evaluation?.ai?.evidence[0]" class="pre">
            JD 证据：{{ shortText(row.evaluation.ai.evidence[0]?.quote ?? '', 160) }}
          </p>
          <div class="actions">
            <button class="btn btn-small" :disabled="!row.job" @click="openJob(row.job)">打开岗位</button>
            <template v-if="row.item.status === 'unknown'">
              <button class="btn btn-small" @click="resolveUnknown(row.item.id, 'applied')">
                标记已投递
              </button>
              <button class="btn btn-small" @click="resolveUnknown(row.item.id, 'not_delivered')">
                标记未投递
              </button>
            </template>
            <button
              v-if="row.item.status === 'pending' || row.item.status === 'failed'"
              class="btn btn-small btn-danger"
              @click="removeQueueItem(row.item.id)"
            >
              移出队列
            </button>
          </div>
        </article>
      </div>
    </section>

    <section class="card">
      <h2>需手动跟进（{{ manualRows.length }}）</h2>
      <p v-if="manualRows.length === 0" class="muted">暂无。同 HR 的新岗位通过筛选后会出现在这里。</p>
      <div class="list">
        <article v-for="row in manualRows" :key="row.item.id" class="list-item">
          <div class="row">
            <strong>{{ row.job?.title ?? row.item.jobId }}</strong>
            <span :class="['pill', row.item.status === 'done' ? 'pill-ok' : 'pill-warn']">
              {{ row.item.status === 'done' ? '已处理' : '待处理' }}
            </span>
          </div>
          <p class="muted">{{ row.job?.company ?? '未知公司' }} · {{ row.item.reason }}</p>
          <div class="actions">
            <button class="btn btn-small" :disabled="!row.job" @click="openJob(row.job)">打开 BOSS 岗位</button>
            <button v-if="row.item.status === 'open'" class="btn btn-small" @click="markDone(row.item.id)">
              标记已处理
            </button>
          </div>
        </article>
      </div>
    </section>

    <section class="card">
      <h2>评估失败（{{ failedRows.length }}）</h2>
      <p v-if="failedRows.length === 0" class="muted">暂无评估失败记录。</p>
      <div class="list">
        <article v-for="row in failedRows" :key="row.evaluation.id" class="list-item">
          <strong>{{ row.job?.title ?? row.evaluation.jobId }}</strong>
          <p class="muted">{{ row.job?.company ?? '未知公司' }} · {{ row.evaluation.error }}</p>
          <div class="actions">
            <button class="btn btn-small" @click="reevaluate(row.evaluation.jobId)">重新评估</button>
          </div>
        </article>
      </div>
    </section>
  </div>
</template>
