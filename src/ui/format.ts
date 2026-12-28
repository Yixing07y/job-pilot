import type { RunCounters, RunItem } from '@/core/types';

export const RUN_STATUS_LABELS: Record<string, string> = {
  running: '运行中',
  paused: '已暂停',
  completed: '已完成',
  failed: '失败',
  stopped: '已停止',
};

export const QUEUE_STATUS_LABELS: Record<string, string> = {
  pending: '待投',
  delivering: '投递中',
  applied: '已投递',
  unknown: '结果未知',
  failed: '失败',
};

export const STAGE_LABELS: Record<string, string> = {
  coarse: '卡片粗筛',
  detail: '详情获取',
  hard_gate: '硬门槛',
  ai: 'AI 复筛',
  queue: '队列',
  manual: '手动跟进',
  delivery: '投递',
};

export const RUN_MODE_LABELS: Record<string, string> = {
  screen: '仅筛选',
  apply: '筛选且投递',
};

export const RUN_PHASE_LABELS: Record<string, string> = {
  screening: '筛选中',
  delivery: '投递中',
  done: '已完成',
  stopped: '已停止',
  error: '异常暂停',
  risk_paused: '风控暂停',
  boss_limit_reached: '达到 BOSS 每日上限',
  limit_reached: '达到限额',
  interrupted: '被中断',
};

export const OUTCOME_LABELS: Record<string, string> = {
  rejected: '拒绝',
  queued: '入队',
  manual_followup: '需手动跟进',
  applied: '已投递',
  unknown: '结果未知',
  failed: '失败',
  error: '错误',
};

export function runItemOutcomeLabel(item: { stage: string; outcome: string }): string {
  if (item.outcome === 'rejected') {
    if (item.stage === 'coarse') return '粗筛过滤';
    if (item.stage === 'detail') return '详情过滤';
    if (item.stage === 'hard_gate') return '硬门槛过滤';
    if (item.stage === 'ai') return 'AI 复筛过滤';
    return '过滤';
  }
  if (item.outcome === 'error') return '处理异常';
  if (item.outcome === 'manual_followup') return '需手动跟进';
  return OUTCOME_LABELS[item.outcome] ?? item.outcome;
}

const STAGE_PROGRESS: Record<RunItem['stage'], number> = {
  coarse: 0,
  detail: 1,
  hard_gate: 2,
  ai: 3,
  queue: 4,
  manual: 5,
  delivery: 6,
};

function isMoreFinal(item: RunItem, current: RunItem): boolean {
  if (item.createdAt !== current.createdAt) return item.createdAt > current.createdAt;
  const itemQueued = item.outcome === 'queued';
  const currentQueued = current.outcome === 'queued';
  if (itemQueued !== currentQueued) return !itemQueued;
  return STAGE_PROGRESS[item.stage] >= STAGE_PROGRESS[current.stage];
}

/**
 * 同一岗位在一轮任务里可能先入队再投递，这里按 jobId 合并为最新最终状态，
 * 并按最新记录的创建时间倒序返回。
 */
export function collapseRunItemsByJob(items: RunItem[]): RunItem[] {
  const latestByJob = new Map<string, RunItem>();
  for (const item of items) {
    const current = latestByJob.get(item.jobId);
    if (!current || isMoreFinal(item, current)) {
      latestByJob.set(item.jobId, item);
    }
  }
  return [...latestByJob.values()].sort((a, b) => {
    if (b.createdAt !== a.createdAt) return b.createdAt - a.createdAt;
    return STAGE_PROGRESS[b.stage] - STAGE_PROGRESS[a.stage];
  });
}

export const LOG_LEVEL_LABELS: Record<string, string> = {
  info: '信息',
  success: '成功',
  warn: '警告',
  error: '错误',
};

export const LOG_CATEGORY_LABELS: Record<string, string> = {
  system: '系统',
  profile: '档案',
  criteria: '条件',
  settings: '设置',
  queue: '队列',
  run: '任务',
  delivery: '投递',
  risk: '风控',
};

export const RUN_SOURCE_LABELS: Record<string, string> = {
  search: '条件搜索',
  recommend: '首页推荐',
  both: '两者都跑',
  none: '仅投待投队列',
};

export function formatTime(timestamp: number | null | undefined): string {
  if (!timestamp) return '—';
  const date = new Date(timestamp);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatDateTime(timestamp: number | null | undefined): string {
  if (!timestamp) return '—';
  const date = new Date(timestamp);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function formatDuration(
  start: number | null | undefined,
  end: number | null | undefined,
): string {
  if (!start || !end || end < start) return '—';
  const seconds = Math.max(0, Math.round((end - start) / 1000));
  if (seconds < 60) return `${seconds} 秒`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes < 60) return `${minutes} 分 ${rest} 秒`;
  const hours = Math.floor(minutes / 60);
  return `${hours} 小时 ${minutes % 60} 分`;
}

export function shortText(text: string, max = 80): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

export function rejectedCount(
  counters: Pick<RunCounters, 'coarseRejected' | 'hardGateRejected' | 'aiRejected'> | null | undefined,
): number {
  if (!counters) return 0;
  return counters.coarseRejected + counters.hardGateRejected + counters.aiRejected;
}

export function applyConfirmationText(input: {
  pendingCount: number;
  perRunCap: number;
  dailyCap: number;
  deliveredToday: number;
}): string {
  const remaining = Math.max(0, input.dailyCap - input.deliveredToday);
  return `将处理 ${input.pendingCount} 个待投岗位，并自动投递本轮通过岗位。\n单轮上限：${input.perRunCap}；今日已投：${input.deliveredToday}/${input.dailyCap}，剩余额度：${remaining}。\n是否继续？`;
}

export function deliverQueueConfirmationText(input: {
  pendingCount: number;
  perRunCap: number;
  dailyCap: number;
  deliveredToday: number;
}): string {
  const remaining = Math.max(0, input.dailyCap - input.deliveredToday);
  return `将只投递待投队列中的 ${input.pendingCount} 个岗位，不重新扫描岗位；如条件版本已变更，投递前会重新评估。\n单轮上限：${input.perRunCap}；今日已投：${input.deliveredToday}/${input.dailyCap}，剩余额度：${remaining}。\n是否继续？`;
}
