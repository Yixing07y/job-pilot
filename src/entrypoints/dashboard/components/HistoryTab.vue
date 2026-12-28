<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import type { ApplicationAttempt, RunItem, RunRecord } from '@/core/types';
import {
  QUEUE_STATUS_LABELS,
  RUN_SOURCE_LABELS,
  RUN_STATUS_LABELS,
  STAGE_LABELS,
  formatTime,
} from '@/ui/format';
import { getRepos } from '@/ui/repos';

const runs = ref<RunRecord[]>([]);
const attempts = ref<ApplicationAttempt[]>([]);
const runItems = ref<RunItem[]>([]);
const selectedRunId = ref('');
const loading = ref(false);
const error = ref('');

function errorMessage(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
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
  try {
    const repos = await getRepos();
    const [runList, attemptList] = await Promise.all([repos.listRuns(), repos.listAttempts()]);
    runs.value = runList;
    attempts.value = attemptList;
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
    <p v-if="error" class="error">{{ error }}</p>
    <p v-if="loading" class="muted">正在加载记录…</p>

    <section class="card">
      <div class="row">
        <h2>运行历史</h2>
        <select v-model="selectedRunId">
          <option value="">选择一次运行</option>
          <option v-for="run in runs" :key="run.id" :value="run.id">
            {{ formatTime(run.startedAt) }} · {{ RUN_STATUS_LABELS[run.status] ?? run.status }}
          </option>
        </select>
      </div>
      <p v-if="runs.length === 0" class="muted">暂无运行记录。</p>
      <div class="list">
        <article v-for="run in runs" :key="run.id" class="list-item">
          <div class="row">
            <strong>{{ formatTime(run.startedAt) }} · {{ run.phase }}</strong>
            <span :class="['pill', run.status === 'completed' ? 'pill-ok' : run.status === 'running' ? 'pill-info' : 'pill-warn']">
              {{ RUN_STATUS_LABELS[run.status] ?? run.status }}
            </span>
          </div>
          <p class="muted">
            来源 {{ RUN_SOURCE_LABELS[run.source] ?? run.source }} · 模式 {{ run.mode }} · 采集 {{ run.counters.collected }} · 入队
            {{ run.counters.queued }} · 已投 {{ run.counters.applied }} · 未知 {{ run.counters.unknown }} ·
            失败 {{ run.counters.failed }} · AI 错误 {{ run.counters.aiErrors }}
          </p>
          <p v-if="run.error" class="error">{{ run.error }}</p>
        </article>
      </div>
    </section>

    <section class="card">
      <h2>本轮岗位明细</h2>
      <p v-if="runItems.length === 0" class="muted">选择一次运行后查看。</p>
      <table v-else class="table">
        <thead>
          <tr><th>岗位</th><th>阶段</th><th>结果</th><th>原因</th></tr>
        </thead>
        <tbody>
          <tr v-for="item in runItems" :key="item.id">
            <td>{{ item.title }}<br /><span class="muted">{{ item.company }}</span></td>
            <td>{{ STAGE_LABELS[item.stage] ?? item.stage }}</td>
            <td>{{ item.outcome }}</td>
            <td>{{ item.reason }}</td>
          </tr>
        </tbody>
      </table>
    </section>

    <section class="card">
      <h2>投递记录（{{ attempts.length }}）</h2>
      <p v-if="attempts.length === 0" class="muted">暂无投递记录。</p>
      <table v-else class="table">
        <thead>
          <tr><th>时间</th><th>岗位</th><th>结果</th><th>证据/原因</th><th>耗时</th></tr>
        </thead>
        <tbody>
          <tr v-for="attempt in attempts" :key="attempt.id">
            <td>{{ formatTime(attempt.startedAt) }}</td>
            <td>{{ attempt.jobId }}</td>
            <td>{{ QUEUE_STATUS_LABELS[attempt.result] ?? attempt.result }}</td>
            <td>{{ attempt.evidence ?? '' }}</td>
            <td>{{ attempt.durationMs ?? '—' }} ms</td>
          </tr>
        </tbody>
      </table>
    </section>
  </div>
</template>
