import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackgroundController } from '@/background/controller';
import type { BossAdapter } from '@/boss/adapter';
import type { AiClient } from '@/core/ai-client';
import { DEFAULT_PROFILE_ID } from '@/core/constants';
import { DEFAULT_SETTINGS } from '@/core/defaults';
import type { AiConfig, ResumeAiResult, RunRecord } from '@/core/types';
import { createBackgroundHandler, type BackgroundControllerPort } from '@/messaging/background-handler';
import { deleteAppDb, openAppDb } from '@/storage/db';
import { Repositories } from '@/storage/repositories';
import { createMemoryStore, loadSettings, saveSettings } from '@/storage/settings';

const now = 1_800_000_000_000;
const dbs: Array<{ close(): void }> = [];
const dbNames: string[] = [];

afterEach(async () => {
  for (const db of dbs.splice(0)) db.close();
  for (const name of dbNames.splice(0)) await deleteAppDb(name);
});

const resumeResult: ResumeAiResult = {
  abilityProfile: {
    skills: ['Java'],
    projects: [],
    domains: [],
    education: '本科',
    graduationYear: '2026',
    strengths: [],
  },
  criteriaDraft: {
    directions: { primary: ['后端开发'], acceptable: [], excluded: [] },
    cities: ['杭州'],
    jobTypes: ['全职'],
    experience: { acceptedLabels: ['应届', '经验不限', '1-3年'], maxJdMinYears: 1 },
    educationLevel: '本科',
    graduationYears: ['2026'],
    salaryMinK: null,
    excludeKeywords: [],
    searchKeywords: ['Java开发'],
  },
};

function createControllerPort(): BackgroundControllerPort {
  return {
    startRun: vi.fn(async () => ({ started: true as const })),
    stopRun: vi.fn(() => ({ stopping: true as const })),
    getRunStatus: vi.fn(async () => ({
      starting: false,
      activeRun: null,
      latestRun: null,
      error: null,
    })),
  };
}

async function setupDeps() {
  const name = `handler-test-${crypto.randomUUID()}`;
  dbNames.push(name);
  const db = await openAppDb(name);
  dbs.push(db);
  const repos = new Repositories(db, () => now);
  await repos.ensureDefaultProfile();
  const settingsStore = createMemoryStore();
  await saveSettings(settingsStore, {
    ...DEFAULT_SETTINGS,
    ai: {
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-saved',
      model: 'saved-model',
      timeoutMs: 60000,
    },
  });
  const completeJson = vi.fn(async () => resumeResult);
  const fakeAi: AiClient = {
    completeJson: completeJson as unknown as AiClient['completeJson'],
    testConnection: vi.fn(async () => undefined),
  };
  const createAiClient = vi.fn((_config: AiConfig) => fakeAi);
  const controller = createControllerPort();
  const handler = createBackgroundHandler({
    controller,
    repos,
    settingsStore,
    adapter: {} as BossAdapter,
    createAiClient,
    now: () => now,
  });
  return { repos, settingsStore, handler, controller, createAiClient, completeJson, fakeAi };
}

describe('createBackgroundHandler', () => {
  it('returns non-secret settings and preserves the saved API key when omitted', async () => {
    const { handler, settingsStore } = await setupDeps();
    const before = await handler({ type: 'GET_SETTINGS' });
    expect(before).toMatchObject({
      ok: true,
      data: { ai: { baseUrl: 'https://api.example.com/v1', model: 'saved-model', hasApiKey: true } },
    });
    expect(JSON.stringify(before)).not.toContain('sk-saved');

    const saved = await handler({
      type: 'SAVE_SETTINGS',
      settings: {
        ai: { baseUrl: 'https://api2.example.com/v1', model: 'new-model', timeoutMs: 30000 },
        safety: DEFAULT_SETTINGS.safety,
        dedupe: DEFAULT_SETTINGS.dedupe,
        cleanup: DEFAULT_SETTINGS.cleanup,
      },
    });
    expect(saved).toMatchObject({ ok: true, data: { ai: { model: 'new-model', hasApiKey: true } } });
    expect((await loadSettings(settingsStore)).ai.apiKey).toBe('sk-saved');
  });

  it('tests AI with the saved key when the form omits a new key', async () => {
    const { handler, createAiClient } = await setupDeps();
    const result = await handler({
      type: 'TEST_AI',
      ai: { baseUrl: 'https://api.example.com/v1', model: 'saved-model' },
    });
    expect(result).toEqual({ ok: true, data: { ok: true } });
    expect(createAiClient).toHaveBeenCalledWith(
      expect.objectContaining({ apiKey: 'sk-saved', model: 'saved-model' }),
    );
  });

  it('returns an error response instead of throwing', async () => {
    const { handler, settingsStore } = await setupDeps();
    await saveSettings(settingsStore, {
      ...DEFAULT_SETTINGS,
      ai: { baseUrl: '', apiKey: '', model: '', timeoutMs: 60000 },
    });
    const result = await handler({
      type: 'TEST_AI',
      ai: { baseUrl: 'https://api.example.com/v1', model: 'm' },
    });
    expect(result).toMatchObject({ ok: false });
    if (!result.ok) expect(result.error).toContain('请先配置 AI 模型');
  });

  it('parses resumes through the AI factory', async () => {
    const { handler, completeJson } = await setupDeps();
    const result = await handler({ type: 'PARSE_RESUME', resumeText: 'Java 后端简历' });
    expect(result).toEqual({ ok: true, data: resumeResult });
    expect(completeJson).toHaveBeenCalledTimes(1);
  });

  it('delegates run commands to the controller', async () => {
    const { handler, controller } = await setupDeps();
    await handler({ type: 'START_RUN', mode: 'screen', source: 'search' });
    expect(controller.startRun).toHaveBeenCalledWith('screen', 'search');
    await handler({ type: 'STOP_RUN' });
    expect(controller.stopRun).toHaveBeenCalled();
    await handler({ type: 'GET_RUN_STATUS' });
    expect(controller.getRunStatus).toHaveBeenCalled();
  });

  it('resolves an unknown queue item through the repository', async () => {
    const { handler, repos } = await setupDeps();
    const item = await repos.addQueueItem({
      jobId: 'job-unknown',
      profileId: DEFAULT_PROFILE_ID,
      fromRunId: 'run-unknown',
      evaluationId: 'eval-unknown',
    });
    await repos.updateQueueItemStatus(item!.id, 'unknown');
    const result = await handler({
      type: 'RESOLVE_UNKNOWN',
      queueItemId: item!.id,
      resolution: 'applied',
    });
    expect(result).toEqual({ ok: true, data: { resolved: true } });
    expect((await repos.listQueueItems())[0]?.status).toBe('applied');
  });
});
