import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackgroundController, type RunStarter } from '@/background/controller';
import { DEFAULT_PROFILE_ID } from '@/core/constants';
import { DEFAULT_SETTINGS, createEmptyCounters } from '@/core/defaults';
import type { RunRecord } from '@/core/types';
import { deleteAppDb, openAppDb } from '@/storage/db';
import { Repositories } from '@/storage/repositories';

const now = 1_800_000_000_000;
const dbs: Array<{ close(): void }> = [];
const dbNames: string[] = [];

afterEach(async () => {
  for (const db of dbs.splice(0)) db.close();
  for (const name of dbNames.splice(0)) await deleteAppDb(name);
});

async function setupRepos() {
  const name = `controller-test-${crypto.randomUUID()}`;
  dbNames.push(name);
  const db = await openAppDb(name);
  dbs.push(db);
  const repos = new Repositories(db, () => now);
  await repos.ensureDefaultProfile();
  return repos;
}

function makeRun(id: string, status: RunRecord['status']): RunRecord {
  return {
    id,
    profileId: DEFAULT_PROFILE_ID,
    mode: 'screen',
    source: 'search',
    status,
    phase: 'screening',
    startedAt: now,
    endedAt: null,
    error: null,
    snapshot: {
      abilityVersion: 1,
      criteriaVersion: 1,
      scoreThreshold: 80,
      minConfidence: 'high',
      safety: DEFAULT_SETTINGS.safety,
      dedupe: DEFAULT_SETTINGS.dedupe,
      ai: { baseUrl: 'https://api.example.com/v1', model: 'm' },
    },
    checkpoint: null,
    counters: createEmptyCounters(),
  };
}

describe('BackgroundController', () => {
  it('reconciles items stuck in delivering to unknown on startup', async () => {
    const repos = await setupRepos();
    const item = await repos.addQueueItem({
      jobId: 'job-stuck',
      profileId: DEFAULT_PROFILE_ID,
      fromRunId: 'run-old',
      evaluationId: 'eval-old',
    });
    await repos.updateQueueItemStatus(item!.id, 'delivering');
    const controller = new BackgroundController({
      repos,
      runService: { start: vi.fn() },
      now: () => now,
    });
    await controller.init();
    expect((await repos.listQueueItems())[0]?.status).toBe('unknown');
  });

  it('marks interrupted running runs as paused on init', async () => {
    const repos = await setupRepos();
    await repos.saveRun(makeRun('run-old', 'running'));
    const runService: RunStarter = { start: vi.fn() };
    const controller = new BackgroundController({ repos, runService, now: () => now });
    await controller.init();
    const saved = await repos.getRun('run-old');
    expect(saved).toMatchObject({ status: 'paused', phase: 'interrupted' });
    expect(saved?.error).toContain('重启');
  });

  it('starts, reports status, stops through control and finishes', async () => {
    const repos = await setupRepos();
    const run = makeRun('run-1', 'running');
    let controlRef: { stopped: boolean; signal?: AbortSignal } | undefined;
    let resolveRun: (value: RunRecord) => void = () => undefined;
    const runService: RunStarter = {
      start: vi.fn((_input, control, onCreated) => {
        controlRef = control;
        onCreated?.(run);
        return new Promise<RunRecord>((resolve) => {
          resolveRun = resolve;
        });
      }),
    };
    const controller = new BackgroundController({ repos, runService, now: () => now });
    await controller.init();
    await controller.startRun('screen', 'search');
    let status = await controller.getRunStatus();
    expect(status.starting).toBe(true);
    expect(status.activeRun?.id).toBe('run-1');
    await expect(controller.startRun('screen', 'search')).rejects.toThrow('已有任务正在运行');
    expect(controller.stopRun()).toEqual({ stopping: true });
    expect(controlRef?.stopped).toBe(true);
    expect(controlRef?.signal?.aborted).toBe(true);

    resolveRun({ ...run, status: 'completed' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    status = await controller.getRunStatus();
    expect(status.starting).toBe(false);
    expect(status.latestRun?.status).toBe('completed');
  });

  it('captures preflight errors without leaving starting stuck', async () => {
    const repos = await setupRepos();
    const runService: RunStarter = {
      start: vi.fn(async () => {
        throw new Error('请先配置 AI 模型');
      }),
    };
    const controller = new BackgroundController({ repos, runService, now: () => now });
    await controller.init();
    await controller.startRun('screen', 'search');
    await new Promise((resolve) => setTimeout(resolve, 10));
    const status = await controller.getRunStatus();
    expect(status.starting).toBe(false);
    expect(status.error).toBe('请先配置 AI 模型');
    expect((await repos.listLogs())[0]?.message).toContain('任务启动失败');
  });
});
