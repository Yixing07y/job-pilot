<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { ActivityLog } from '@/core/types';
import { getRepos } from '@/ui/repos';
import {
  LOG_CATEGORY_LABELS,
  LOG_LEVEL_LABELS,
  formatDateTime,
  shortText,
} from '@/ui/format';

const logs = ref<ActivityLog[]>([]);
const levelFilter = ref('all');
const categoryFilter = ref('all');
const loading = ref(false);
const error = ref('');
const message = ref('');

const levelOptions = ['all', 'info', 'success', 'warn', 'error'];
const categoryOptions = ['all', ...Object.keys(LOG_CATEGORY_LABELS)];

const filtered = computed(() =>
  logs.value.filter(
    (log) =>
      (levelFilter.value === 'all' || log.level === levelFilter.value) &&
      (categoryFilter.value === 'all' || log.category === categoryFilter.value),
  ),
);

function errorMessage(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

function levelClass(level: string): string {
  if (level === 'success') return 'pill-ok';
  if (level === 'warn') return 'pill-warn';
  if (level === 'error') return 'pill-bad';
  return 'pill-info';
}

async function load(): Promise<void> {
  loading.value = true;
  error.value = '';
  try {
    const repos = await getRepos();
    logs.value = await repos.listLogs(500);
  } catch (reason) {
    error.value = errorMessage(reason);
  } finally {
    loading.value = false;
  }
}

async function clearLogs(): Promise<void> {
  if (!window.confirm('确定清空全部操作日志吗？运行历史、投递记录和队列数据不会被删除。')) return;
  error.value = '';
  message.value = '';
  try {
    const repos = await getRepos();
    await repos.clearLogs();
    message.value = '操作日志已清空';
    await load();
  } catch (reason) {
    error.value = errorMessage(reason);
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
        <h1 class="page-title">操作日志</h1>
        <p class="page-subtitle">记录筛选、入队、投递、设置变更等关键操作，最多保留最近 500 条。</p>
      </div>
      <div class="page-actions">
        <button class="btn" :disabled="loading" @click="load">刷新</button>
        <button class="btn btn-danger" :disabled="logs.length === 0" @click="clearLogs">
          清空日志
        </button>
      </div>
    </div>

    <p v-if="error" class="notice notice-error">{{ error }}</p>
    <p v-if="message" class="notice notice-success">{{ message }}</p>

    <div class="card">
      <div class="filter-tabs">
        <button
          v-for="level in levelOptions"
          :key="level"
          :class="['filter-tab', { active: levelFilter === level }]"
          @click="levelFilter = level"
        >
          {{ level === 'all' ? '全部级别' : LOG_LEVEL_LABELS[level] ?? level }}
          <span v-if="level !== 'all'" class="filter-count">
            {{ logs.filter((log) => log.level === level).length }}
          </span>
        </button>
      </div>
      <div class="row row-wrap mb-12">
        <label class="field mb-0" style="min-width: 180px">
          日志分类
          <select v-model="categoryFilter">
            <option v-for="category in categoryOptions" :key="category" :value="category">
              {{ category === 'all' ? '全部分类' : LOG_CATEGORY_LABELS[category] ?? category }}
            </option>
          </select>
        </label>
        <span class="muted" style="align-self: flex-end">
          当前显示 {{ filtered.length }} 条 / 共 {{ logs.length }} 条
        </span>
      </div>

      <p v-if="loading" class="loading-state">正在加载日志…</p>
      <div v-else-if="filtered.length === 0" class="empty-state">
        {{
          logs.length === 0
            ? '暂无操作日志。后续的筛选、入队、投递、设置修改等操作会自动记录在这里。'
            : '暂无符合筛选条件的操作日志。'
        }}
      </div>
      <div v-else class="log-list">
        <div v-for="log in filtered" :key="log.id" class="log-item">
          <span class="log-time">{{ formatDateTime(log.createdAt) }}</span>
          <span :class="['pill', levelClass(log.level)]">
            {{ LOG_LEVEL_LABELS[log.level] ?? log.level }}
          </span>
          <span class="muted">{{ LOG_CATEGORY_LABELS[log.category] ?? log.category }}</span>
          <div>
            <div class="log-message">{{ log.message }}</div>
            <div v-if="log.runId || log.jobId" class="log-meta">
              {{ log.runId ? `任务 ${shortText(log.runId, 18)}` : '' }}
              {{ log.runId && log.jobId ? ' · ' : '' }}
              {{ log.jobId ? `岗位 ${shortText(log.jobId, 20)}` : '' }}
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
