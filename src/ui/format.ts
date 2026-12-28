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

export function shortText(text: string, max = 80): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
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
