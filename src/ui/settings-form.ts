import type { CleanupSettings, DedupeSettings, SafetySettings } from '@/core/types';
import { BOSS_DAILY_LIMIT } from '@/core/constants';
import type { SettingsView } from '@/messaging/protocol';

export interface SettingsForm {
  baseUrl: string;
  model: string;
  timeoutMs: string;
  apiKey: string;
  dailyCap: string;
  perRunCap: string;
  minIntervalSec: string;
  maxIntervalSec: string;
  batchSize: string;
  batchRestMinSec: string;
  batchRestMaxSec: string;
  candidateCapPerRun: string;
  aiConcurrency: string;
  sourceBatchSize: string;
  companyTitleWindowDays: string;
  autoCleanupEnabled: boolean;
  cleanupRetentionDays: string;
  cleanupIntervalDays: string;
}

export function emptySettingsForm(): SettingsForm {
  return {
    baseUrl: '',
    model: '',
    timeoutMs: '60000',
    apiKey: '',
    dailyCap: '40',
    perRunCap: '20',
    minIntervalSec: '12',
    maxIntervalSec: '30',
    batchSize: '10',
    batchRestMinSec: '180',
    batchRestMaxSec: '300',
    candidateCapPerRun: '100',
    aiConcurrency: '2',
    sourceBatchSize: '5',
    companyTitleWindowDays: '90',
    autoCleanupEnabled: true,
    cleanupRetentionDays: '7',
    cleanupIntervalDays: '7',
  };
}

export function settingsToForm(view: SettingsView): SettingsForm {
  return {
    baseUrl: view.ai.baseUrl,
    model: view.ai.model,
    timeoutMs: String(view.ai.timeoutMs),
    apiKey: '',
    dailyCap: String(view.safety.dailyCap),
    perRunCap: String(view.safety.perRunCap),
    minIntervalSec: String(view.safety.minIntervalMs / 1000),
    maxIntervalSec: String(view.safety.maxIntervalMs / 1000),
    batchSize: String(view.safety.batchSize),
    batchRestMinSec: String(view.safety.batchRestMinMs / 1000),
    batchRestMaxSec: String(view.safety.batchRestMaxMs / 1000),
    candidateCapPerRun: String(view.safety.candidateCapPerRun),
    aiConcurrency: String(view.safety.aiConcurrency),
    sourceBatchSize: String(view.safety.sourceBatchSize),
    companyTitleWindowDays: String(view.dedupe.companyTitleWindowDays),
    autoCleanupEnabled: view.cleanup.autoCleanupEnabled,
    cleanupRetentionDays: String(view.cleanup.retentionDays),
    cleanupIntervalDays: String(view.cleanup.intervalDays),
  };
}

function parseInteger(value: string, label: string, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  if (value.trim() === '') throw new Error(`${label}不能为空`);
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new Error(`${label}必须是 ${min}-${max} 之间的整数`);
  }
  return number;
}

function parseSecondsToMs(value: string, label: string): number {
  if (value.trim() === '') throw new Error(`${label}不能为空`);
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) {
    throw new Error(`${label}必须是非负数字`);
  }
  return Math.round(number * 1000);
}

export function formToSavePayload(form: SettingsForm): {
  ai: { baseUrl: string; model: string; timeoutMs: number; apiKey?: string };
  safety: SafetySettings;
  dedupe: DedupeSettings;
  cleanup: CleanupSettings;
} {
  const timeoutMs = parseInteger(form.timeoutMs, '请求超时（ms）', 1000);
  const dailyCap = parseInteger(form.dailyCap, '每日上限', 0, BOSS_DAILY_LIMIT);
  const perRunCap = parseInteger(form.perRunCap, '单轮上限');
  const minIntervalMs = parseSecondsToMs(form.minIntervalSec, '最小间隔');
  const maxIntervalMs = parseSecondsToMs(form.maxIntervalSec, '最大间隔');
  if (maxIntervalMs < minIntervalMs) throw new Error('最大间隔不能小于最小间隔');
  const batchSize = parseInteger(form.batchSize, '批次大小', 1);
  const batchRestMinMs = parseSecondsToMs(form.batchRestMinSec, '批次最小休息');
  const batchRestMaxMs = parseSecondsToMs(form.batchRestMaxSec, '批次最大休息');
  if (batchRestMaxMs < batchRestMinMs) throw new Error('批次最大休息不能小于最小休息');
  const candidateCapPerRun = parseInteger(form.candidateCapPerRun, '单轮候选上限', 1);
  const aiConcurrency = parseInteger(form.aiConcurrency, 'AI 并发数', 1, 8);
  const sourceBatchSize = parseInteger(form.sourceBatchSize, '两源交替批量', 1);
  const companyTitleWindowDays = parseInteger(form.companyTitleWindowDays, '同公司同岗位窗口');
  const cleanupRetentionDays = parseInteger(
    form.cleanupRetentionDays,
    '自动清理保留天数',
    1,
  );
  const cleanupIntervalDays = parseInteger(
    form.cleanupIntervalDays,
    '自动清理间隔（天）',
    1,
  );

  const apiKey = form.apiKey.trim();
  const ai: { baseUrl: string; model: string; timeoutMs: number; apiKey?: string } = {
    baseUrl: form.baseUrl.trim(),
    model: form.model.trim(),
    timeoutMs,
  };
  if (apiKey) ai.apiKey = apiKey;

  return {
    ai,
    safety: {
      dailyCap,
      perRunCap,
      minIntervalMs,
      maxIntervalMs,
      batchSize,
      batchRestMinMs,
      batchRestMaxMs,
      candidateCapPerRun,
      aiConcurrency,
      sourceBatchSize,
    },
    dedupe: { companyTitleWindowDays },
    cleanup: {
      autoCleanupEnabled: form.autoCleanupEnabled,
      retentionDays: cleanupRetentionDays,
      intervalDays: cleanupIntervalDays,
    },
  };
}
