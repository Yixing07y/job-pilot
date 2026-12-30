import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PROFILE_ID, PROMPT_VERSION } from '@/core/constants';
import {
  DEFAULT_SETTINGS,
  EMPTY_ABILITY_PROFILE,
  EMPTY_CRITERIA,
  createEmptyCounters,
} from '@/core/defaults';
import type {
  AbilityProfileRecord,
  AiEvaluation,
  CriteriaRecord,
  EvaluationRecord,
  JobDetail,
  JobRecord,
  RunRecord,
} from '@/core/types';
import { deleteAppDb, openAppDb } from '@/storage/db';
import { Repositories } from '@/storage/repositories';
import { DeliveryService, type DeliveryEvaluator } from '@/services/delivery-service';

const now = 1_800_000_000_000;
const dbs: Array<{ close(): void }> = [];
const dbNames: string[] = [];

afterEach(async () => {
  for (const db of dbs.splice(0)) db.close();
  for (const name of dbNames.splice(0)) await deleteAppDb(name);
});

async function setupRepos() {
  const name = `delivery-test-${crypto.randomUUID()}`;
  dbNames.push(name);
  const db = await openAppDb(name);
  dbs.push(db);
  const repos = new Repositories(db, () => now);
  await repos.ensureDefaultProfile();
  const ability = await repos.saveAbilityProfile(
    DEFAULT_PROFILE_ID,
    'resume-1',
    { ...EMPTY_ABILITY_PROFILE, skills: ['Java'] },
    'test-model',
  );
  const criteria = await repos.saveCriteria(
    DEFAULT_PROFILE_ID,
    {
      ...EMPTY_CRITERIA,
      directions: { primary: ['后端开发'], acceptable: [], excluded: [] },
      searchKeywords: ['Java开发'],
    },
    true,
  );
  return { repos, ability, criteria };
}

function passEval(): AiEvaluation {
  return {
    direction: '后端开发',
    score: 90,
    confidence: 'high',
    matched: ['Java'],
    gaps: [],
    evidence: [{ field: 'jd', quote: '负责 Java 开发' }],
    risk_flags: [],
    reason: '匹配',
    filter_reason: '',
  };
}

function makeDetail(jobId: string, index = 1): JobDetail {
  return {
    jobId,
    title: `Java 后端开发工程师 ${index}`,
    company: `甲公司${index}`,
    hrId: `hr-${jobId}`,
    hrName: '张三',
    salaryText: '15-25K',
    city: '杭州',
    experienceText: '1-3年',
    educationText: '本科',
    hrActiveDays: 0,
    tags: ['1-3年', '本科', '全职'],
    jobType: '全职',
    bossContacted: false,
    url: `https://www.zhipin.com/job_detail/${jobId}.html`,
    source: 'search',
    jd: '负责 Java 后端开发，1-3年经验，本科及以上。',
    jdHash: `jd-${jobId}`,
    fetchedAt: now,
  };
}

function makeRun(ability: AbilityProfileRecord, criteria: CriteriaRecord): RunRecord {
  return {
    id: 'run-apply',
    profileId: DEFAULT_PROFILE_ID,
    mode: 'apply',
    source: 'search',
    status: 'running',
    phase: 'delivery',
    startedAt: now,
    endedAt: null,
    error: null,
    snapshot: {
      abilityVersion: ability.version,
      criteriaVersion: criteria.version,
      scoreThreshold: criteria.data.scoreThreshold,
      minConfidence: criteria.data.minConfidence,
      safety: DEFAULT_SETTINGS.safety,
      dedupe: DEFAULT_SETTINGS.dedupe,
      ai: { baseUrl: 'https://api.example.com/v1', model: 'm' },
    },
    checkpoint: null,
    counters: createEmptyCounters(),
  };
}

async function seedQueuedJob(
  repos: Repositories,
  ability: AbilityProfileRecord,
  criteria: CriteriaRecord,
  jobId: string,
  options: { criteriaVersion?: number; abilityVersion?: number; evaluationId?: string } = {},
) {
  const detail = makeDetail(jobId);
  const jobRecord: JobRecord = { ...detail, detail, discoveredAt: now };
  await repos.upsertJob(jobRecord);
  const evaluation: EvaluationRecord = {
    id: options.evaluationId ?? `eval-${jobId}`,
    jobId,
    profileId: DEFAULT_PROFILE_ID,
    abilityVersion: options.abilityVersion ?? ability.version,
    criteriaVersion: options.criteriaVersion ?? criteria.version,
    promptVersion: PROMPT_VERSION,
    jdHash: detail.jdHash,
    cacheKey: `cache-${jobId}`,
    hardGate: { passed: true, failures: [] },
    ai: passEval(),
    decision: { outcome: 'pass', queueTarget: 'auto', reasons: ['匹配'] },
    error: null,
    createdAt: now,
  };
  await repos.saveEvaluation(evaluation);
  const item = await repos.addQueueItem({
    jobId,
    profileId: DEFAULT_PROFILE_ID,
    fromRunId: 'old-run',
    evaluationId: evaluation.id,
  });
  if (!item) throw new Error('无法加入测试队列');
  return { detail, jobRecord, evaluation, item };
}

const unusedEvaluator: DeliveryEvaluator = {
  evaluate: vi.fn(async () => {
    throw new Error('不应该触发重新评估');
  }),
};

describe('DeliveryService', () => {
  it('delivers a pending queue item, records success and contacted HR', async () => {
    const { repos, ability, criteria } = await setupRepos();
    const { item, detail } = await seedQueuedJob(repos, ability, criteria, 'job-1');
    const greet = vi.fn(async () => ({
      result: { status: 'applied' as const, evidence: '按钮状态：继续沟通' },
      risk: null,
    }));
    const run = makeRun(ability, criteria);
    const service = new DeliveryService({
      adapter: { greet },
      repos,
      evaluation: unusedEvaluator,
      now: () => now,
      sleep: vi.fn(async () => undefined),
      random: () => 0.5,
    });
    await service.deliverQueue(run, ability, criteria, DEFAULT_SETTINGS);
    expect(greet).toHaveBeenCalledWith(detail);
    expect(run.counters.applied).toBe(1);
    const queue = await repos.listQueueItems();
    expect(queue[0]).toMatchObject({ id: item.id, status: 'applied' });
    const attempts = await repos.listAttempts();
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({ jobId: 'job-1', result: 'applied' });
    expect(await repos.hasContactedHr('hr:hr-job-1')).toBe(true);
  });

  it('keeps a single final run item per job when screening already recorded the queue step', async () => {
    const { repos, ability, criteria } = await setupRepos();
    await seedQueuedJob(repos, ability, criteria, 'job-1');
    const run = makeRun(ability, criteria);
    await repos.saveRunItem({
      id: `${run.id}:job-1`,
      runId: run.id,
      jobId: 'job-1',
      title: 'Java 后端开发工程师 1',
      company: '甲公司1',
      stage: 'queue',
      outcome: 'queued',
      reason: '匹配分 90',
      createdAt: now - 1000,
    });
    const greet = vi.fn(async () => ({
      result: { status: 'applied' as const, evidence: '按钮状态：继续沟通' },
      risk: null,
    }));
    const service = new DeliveryService({
      adapter: { greet },
      repos,
      evaluation: unusedEvaluator,
      now: () => now,
      sleep: vi.fn(async () => undefined),
      random: () => 0.5,
    });
    await service.deliverQueue(run, ability, criteria, DEFAULT_SETTINGS);
    const items = await repos.listRunItems(run.id);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: `${run.id}:job-1`,
      jobId: 'job-1',
      stage: 'delivery',
      outcome: 'applied',
    });
  });

  it('stores job source snapshot on delivery attempts and delivery run items', async () => {
    const { repos, ability, criteria } = await setupRepos();
    const { detail } = await seedQueuedJob(repos, ability, criteria, 'job-source');
    await repos.upsertJob({
      ...detail,
      detail: { ...detail, sourceKeyword: 'Java开发', sourceCondition: '杭州 · 全职' },
      sourceKeyword: 'Java开发',
      sourceCondition: '杭州 · 全职',
      discoveredAt: now,
    });
    const greet = vi.fn(async () => ({
      result: { status: 'applied' as const, evidence: '按钮状态：继续沟通' },
      risk: null,
    }));
    const run = makeRun(ability, criteria);
    const service = new DeliveryService({
      adapter: { greet },
      repos,
      evaluation: unusedEvaluator,
      now: () => now,
      sleep: vi.fn(async () => undefined),
      random: () => 0.5,
    });

    await service.deliverQueue(run, ability, criteria, DEFAULT_SETTINGS);

    expect((await repos.listAttempts())[0]).toMatchObject({
      jobId: 'job-source',
      source: 'search',
      sourceKeyword: 'Java开发',
      sourceCondition: '杭州 · 全职',
    });
    expect(await repos.listRunItems(run.id)).toMatchObject([
      {
        jobId: 'job-source',
        stage: 'delivery',
        outcome: 'applied',
        source: 'search',
        sourceKeyword: 'Java开发',
        sourceCondition: '杭州 · 全职',
        url: `https://www.zhipin.com/job_detail/job-source.html`,
      },
    ]);
  });

  it('marks unknown and pauses the run when a risk signal is returned', async () => {
    const { repos, ability, criteria } = await setupRepos();
    await seedQueuedJob(repos, ability, criteria, 'job-2');
    const greet = vi.fn(async () => ({
      result: { status: 'unknown' as const, evidence: '点击后出现风控提示', errorCode: 'captcha' },
      risk: { code: 'captcha' as const, message: '验证码' },
    }));
    const run = makeRun(ability, criteria);
    const service = new DeliveryService({
      adapter: { greet },
      repos,
      evaluation: unusedEvaluator,
      now: () => now,
      sleep: vi.fn(async () => undefined),
      random: () => 0.5,
    });
    await service.deliverQueue(run, ability, criteria, DEFAULT_SETTINGS);
    expect(run.status).toBe('paused');
    expect(run.phase).toBe('risk_paused');
    expect(run.error).toBe('验证码');
    expect(run.counters.unknown).toBe(1);
    const queue = await repos.listQueueItems();
    expect(queue[0]?.status).toBe('unknown');
    expect((await repos.listAttempts())[0]?.result).toBe('unknown');
  });

  it('re-checks company/title dedupe before each greet', async () => {
    const { repos, ability, criteria } = await setupRepos();
    await seedQueuedJob(repos, ability, criteria, 'job-a');
    await seedQueuedJob(repos, ability, criteria, 'job-b');
    const greet = vi.fn(async () => ({
      result: { status: 'applied' as const, evidence: '按钮状态：继续沟通' },
      risk: null,
    }));
    const run = makeRun(ability, criteria);
    const service = new DeliveryService({
      adapter: { greet },
      repos,
      evaluation: unusedEvaluator,
      now: () => now,
      sleep: vi.fn(async () => undefined),
      random: () => 0.5,
    });
    await service.deliverQueue(run, ability, criteria, DEFAULT_SETTINGS);
    expect(greet).toHaveBeenCalledTimes(1);
    expect(run.counters.applied).toBe(1);
    expect(run.counters.failed).toBe(1);
    expect((await repos.listQueueItems()).map((item) => item.status)).toEqual([
      'applied',
      'failed',
    ]);
  });

  it('auto-pauses before the 151st delivery when today already reached 150', async () => {
    const { repos, ability, criteria } = await setupRepos();
    await seedQueuedJob(repos, ability, criteria, 'job-daily-limit');
    for (let index = 0; index < 150; index += 1) {
      await repos.saveAttempt({
        id: `attempt-${index}`,
        jobId: `old-${index}`,
        queueItemId: `queue-${index}`,
        runId: 'old-run',
        startedAt: now,
        finishedAt: now,
        result: 'applied',
        evidence: '按钮状态：继续沟通',
        errorCode: null,
        durationMs: 1,
        companyTitleKey: `old-${index}::岗位`,
      });
    }
    const greet = vi.fn();
    const run = makeRun(ability, criteria);
    const service = new DeliveryService({
      adapter: { greet },
      repos,
      evaluation: unusedEvaluator,
      now: () => now,
      sleep: vi.fn(async () => undefined),
      random: () => 0.5,
    });
    await service.deliverQueue(run, ability, criteria, {
      ...DEFAULT_SETTINGS,
      safety: { ...DEFAULT_SETTINGS.safety, dailyCap: 150 },
    });
    expect(greet).not.toHaveBeenCalled();
    expect(run.status).toBe('paused');
    expect(run.phase).toBe('boss_limit_reached');
    expect(run.error).toContain('150');
    expect((await repos.listLogs()).some((log) => log.message.includes('150'))).toBe(true);
  });

  it('re-evaluates stale queue items and does not greet when no longer passing', async () => {
    const { repos, ability, criteria } = await setupRepos();
    const { item, evaluation } = await seedQueuedJob(repos, ability, criteria, 'job-3', {
      criteriaVersion: 0,
    });
    const evaluate = vi.fn(async () => ({
      status: 'rejected' as const,
      record: evaluation,
      decision: { outcome: 'reject' as const, queueTarget: 'none' as const, reasons: ['匹配分不足'] },
      reason: '匹配分不足',
    }));
    const greet = vi.fn();
    const run = makeRun(ability, criteria);
    const service = new DeliveryService({
      adapter: { greet },
      repos,
      evaluation: { evaluate } as unknown as DeliveryEvaluator,
      now: () => now,
      sleep: vi.fn(async () => undefined),
      random: () => 0.5,
    });
    await service.deliverQueue(run, ability, criteria, DEFAULT_SETTINGS);
    expect(evaluate).toHaveBeenCalledTimes(1);
    expect(greet).not.toHaveBeenCalled();
    expect(run.counters.failed).toBe(1);
    expect((await repos.listQueueItems())[0]).toMatchObject({ id: item.id, status: 'failed' });
  });

  it('keeps the queue pending when the daily cap is already reached', async () => {
    const { repos, ability, criteria } = await setupRepos();
    await seedQueuedJob(repos, ability, criteria, 'job-4');
    await repos.saveAttempt({
      id: 'attempt-today',
      jobId: 'old-job',
      queueItemId: 'old-q',
      runId: 'old-run',
      startedAt: now,
      finishedAt: now,
      result: 'applied',
      evidence: 'ok',
      errorCode: null,
      durationMs: 0,
      companyTitleKey: '旧公司::旧岗位',
    });
    const greet = vi.fn();
    const settings = {
      ...DEFAULT_SETTINGS,
      safety: { ...DEFAULT_SETTINGS.safety, dailyCap: 1 },
    };
    const run = makeRun(ability, criteria);
    const service = new DeliveryService({
      adapter: { greet },
      repos,
      evaluation: unusedEvaluator,
      now: () => now,
      sleep: vi.fn(async () => undefined),
      random: () => 0.5,
    });
    await service.deliverQueue(run, ability, criteria, settings);
    expect(greet).not.toHaveBeenCalled();
    expect(run.phase).toBe('limit_reached');
    expect(run.error).toContain('每日');
    expect((await repos.listQueueItems())[0]?.status).toBe('pending');
  });
});
