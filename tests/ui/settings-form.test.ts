import { describe, expect, it } from 'vitest';
import type { SettingsView } from '@/messaging/protocol';
import {
  emptySettingsForm,
  formToSavePayload,
  settingsToForm,
} from '@/ui/settings-form';

const view: SettingsView = {
  ai: {
    baseUrl: 'https://api.example.com/v1',
    model: 'model-a',
    timeoutMs: 60000,
    hasApiKey: true,
  },
  safety: {
    dailyCap: 40,
    perRunCap: 20,
    minIntervalMs: 12000,
    maxIntervalMs: 30000,
    batchSize: 10,
    batchRestMinMs: 180000,
    batchRestMaxMs: 300000,
    candidateCapPerRun: 100,
    aiConcurrency: 2,
    sourceBatchSize: 5,
  },
  dedupe: { companyTitleWindowDays: 90 },
  cleanup: { autoCleanupEnabled: true, retentionDays: 7, intervalDays: 7 },
};

describe('settings form', () => {
  it('converts view to form and back without changing limits', () => {
    const form = settingsToForm(view);
    expect(form.minIntervalSec).toBe('12');
    expect(form.batchRestMaxSec).toBe('300');
    expect(form.sourceBatchSize).toBe('5');
    expect(form.autoCleanupEnabled).toBe(true);
    expect(form.cleanupRetentionDays).toBe('7');
    expect(form.cleanupIntervalDays).toBe('7');
    const payload = formToSavePayload(form);
    expect(payload.ai).toEqual({
      baseUrl: 'https://api.example.com/v1',
      model: 'model-a',
      timeoutMs: 60000,
    });
    expect(payload.safety).toEqual(view.safety);
    expect(payload.dedupe).toEqual(view.dedupe);
    expect(payload.cleanup).toEqual(view.cleanup);
  });

  it('includes a new API key only when entered', () => {
    const form = { ...emptySettingsForm(), baseUrl: 'https://api.example.com/v1', model: 'm', apiKey: 'sk-new' };
    expect(formToSavePayload(form).ai.apiKey).toBe('sk-new');
    expect(formToSavePayload({ ...form, apiKey: '  ' }).ai.apiKey).toBeUndefined();
  });

  it('validates numeric fields and interval ordering', () => {
    const form = emptySettingsForm();
    expect(() => formToSavePayload({ ...form, dailyCap: 'x' })).toThrow('每日上限');
    expect(() => formToSavePayload({ ...form, minIntervalSec: '5', maxIntervalSec: '2' })).toThrow(
      '最大间隔',
    );
    expect(() =>
      formToSavePayload({ ...form, batchRestMinSec: '10', batchRestMaxSec: '5' }),
    ).toThrow('批次最大休息');
    expect(() => formToSavePayload({ ...form, dailyCap: '151' })).toThrow('每日上限');
    expect(() => formToSavePayload({ ...form, sourceBatchSize: '0' })).toThrow('两源交替批量');
    expect(() => formToSavePayload({ ...form, cleanupRetentionDays: '0' })).toThrow(
      '自动清理保留天数',
    );
    expect(() => formToSavePayload({ ...form, cleanupIntervalDays: '0' })).toThrow(
      '自动清理间隔',
    );
  });
});
