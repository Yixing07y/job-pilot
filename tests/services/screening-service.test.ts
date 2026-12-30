import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AiClient } from '@/core/ai-client';
import { RiskControlError, type BossAdapter } from '@/boss/adapter';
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
  GreetOutcome,
  JobCard,
  JobDetail,
  JobSource,
  RunRecord,
  SearchQuery,
} from '@/core/types';
import { deleteAppDb, openAppDb } from '@/storage/db';
import { Repositories } from '@/storage/repositories';
import { EvaluationService } from '@/services/evaluation-service';
import { ScreeningService } from '@/services/screening-service';

const now = 1_800_000_000_000;
const dbs: Array<{ close(): void }> = [];
const dbNames: string[] = [];

afterEach(async () => {
  for (const db of dbs.splice(0)) db.close();
  for (const name of dbNames.splice(0)) await deleteAppDb(name);
});

async function setupRepos() {
  const name = `screen-test-${crypto.randomUUID()}`;
  dbNames.push(name);
  const db = await openAppDb(name);
  dbs.push(db);
  const repos = new Repositories(db, () => now);
  await repos.ensureDefaultProfile();
  const ability = await repos.saveAbilityProfile(
    DEFAULT_PROFILE_ID,
    'resume-1',
    { ...EMPTY_ABILITY_PROFILE, skills: ['Java', 'Spring Boot'], projects: ['订单系统'] },
    'test-model',
  );
  const criteria = await repos.saveCriteria(
    DEFAULT_PROFILE_ID,
    {
      ...EMPTY_CRITERIA,
      directions: { primary: ['后端开发'], acceptable: ['全栈开发'], excluded: [] },
      cities: ['杭州'],
      jobTypes: ['全职'],
      excludeKeywords: ['教师'],
      searchKeywords: ['Java开发'],
    },
    true,
  );
  return { repos, ability, criteria };
}

function makeCard(jobId: string, overrides: Partial<JobCard> = {}): JobCard {
  return {
    jobId,
    title: 'Java 后端开发工程师',
    company: '甲公司',
    hrId: `hr-${jobId}`,
    hrName: '张三',
    salaryText: '15-25K',
    city: '杭州·西湖区',
    experienceText: '1-3年',
    educationText: '本科',
    activeText: '今日活跃',
    hrActiveDays: 0,
    tags: ['1-3年', '本科', '全职'],
    jobType: '全职',
    bossContacted: false,
    url: `https://www.zhipin.com/job_detail/${jobId}.html`,
    source: 'search',
    ...overrides,
  };
}

function makeDetail(card: JobCard, overrides: Partial<JobDetail> = {}): JobDetail {
  return {
    ...card,
    jd: '岗位职责：负责 Java 后端服务开发。任职要求：1-3年经验，本科及以上学历。',
    jdHash: `hash-${card.jobId}`,
    fetchedAt: now,
    ...overrides,
  };
}

function makeRun(ability: AbilityProfileRecord, criteria: CriteriaRecord): RunRecord {
  return {
    id: 'run-test',
    profileId: DEFAULT_PROFILE_ID,
    mode: 'screen',
    source: 'search',
    status: 'running',
    phase: 'screening',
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

function passEval(score = 90): AiEvaluation {
  return {
    direction: '后端开发',
    score,
    confidence: 'high',
    matched: ['Java'],
    gaps: [],
    evidence: [{ field: 'jd', quote: '负责 Java 后端服务开发' }],
    risk_flags: [],
    reason: '匹配',
    filter_reason: '',
  };
}

function makeAi(responses: Array<AiEvaluation | Error>) {
  const completeJson = vi.fn(async () => {
    const next = responses.shift();
    if (!next) throw new Error('测试没有准备足够的 AI 响应');
    if (next instanceof Error) throw next;
    return next;
  });
  const ai: AiClient = {
    completeJson: completeJson as unknown as AiClient['completeJson'],
    testConnection: vi.fn(async () => undefined),
  };
  return { ai, completeJson };
}

class FakeAdapter implements BossAdapter {
  detailCalls = 0;
  searchCalls = 0;
  searchExcludeJobIds: string[][] = [];
  constructor(
    private readonly cards: JobCard[],
    private readonly details: Record<string, JobDetail>,
    private readonly riskOnSearch = false,
  ) {}
  async selfCheck() {
    return { ok: true, issues: [], url: 'https://www.zhipin.com/' };
  }
  async search(
    _query: SearchQuery,
    _maxCandidates: number,
    options?: { excludeJobIds?: string[] },
  ): Promise<JobCard[]> {
    this.searchCalls += 1;
    this.searchExcludeJobIds.push(options?.excludeJobIds ?? []);
    if (this.riskOnSearch) throw new RiskControlError('captcha', '检测到安全验证');
    return this.cards;
  }
  async scanRecommend(): Promise<JobCard[]> {
    return [];
  }
  async getDetail(card: JobCard): Promise<JobDetail> {
    this.detailCalls += 1;
    const detail = this.details[card.jobId];
    if (!detail) throw new Error(`没有 ${card.jobId} 的详情 fixture`);
    return detail;
  }
  async greet(): Promise<GreetOutcome> {
    return { result: { status: 'applied', evidence: 'ok' }, risk: null };
  }
  async detectRisk() {
    return null;
  }
}

describe('ScreeningService', () => {
  it('runs coarse filter, hard gates, AI scoring and stores queue/manual/error results', async () => {
    const { repos, ability, criteria } = await setupRepos();
    await repos.recordContactedHr({
      hrKey: 'hr:hr-1',
      company: '丙公司',
      jobId: 'old-job',
      companyTitleKey: '丙公司::产品经理',
      source: 'plugin',
      contactedAt: 1,
    });
    const cards = [
      makeCard('job-match', { hrId: 'hr-match' }),
      makeCard('job-teacher', { title: '教师', hrId: 'hr-teacher' }),
      makeCard('job-senior', { hrId: 'hr-senior', experienceText: '3-5年', tags: ['3-5年', '本科', '全职'] }),
      makeCard('job-samehr', {
        hrId: 'hr-1',
        company: '乙公司',
        title: '后端开发工程师（支付方向）',
        experienceText: '经验不限',
        tags: ['经验不限', '本科', '全职'],
      }),
      makeCard('job-low', { company: '丙公司', title: '服务端开发工程师' }),
      makeCard('job-ai-error', { company: '丁公司', title: 'Java 服务端工程师' }),
    ];
    const details: Record<string, JobDetail> = {
      'job-match': makeDetail(cards[0]!),
      'job-senior': makeDetail(cards[2]!, {
        experienceText: '3-5年',
        tags: ['3-5年', '本科', '全职'],
        jd: '任职要求：3-5年 Java 开发经验。',
      }),
      'job-samehr': makeDetail(cards[3]!, { experienceText: '经验不限', tags: ['经验不限', '本科', '全职'] }),
      'job-low': makeDetail(cards[4]!),
      'job-ai-error': makeDetail(cards[5]!),
    };
    const { ai, completeJson } = makeAi([
      passEval(90),
      passEval(88),
      passEval(50),
      new Error('AI timeout'),
    ]);
    const adapter = new FakeAdapter(cards, details);
    const run = makeRun(ability, criteria);
    const service = new ScreeningService({
      adapter,
      evaluation: new EvaluationService({ ai, store: repos, now: () => now }),
      repos,
      now: () => now,
      sleep: async () => undefined,
    });

    await service.run(run, ability, criteria, DEFAULT_SETTINGS);

    expect(run.counters).toMatchObject({
      collected: 6,
      coarseRejected: 1,
      hardGateRejected: 1,
      aiRejected: 1,
      aiErrors: 1,
      queued: 1,
      manualFollowup: 1,
      detailErrors: 0,
    });
    expect(adapter.detailCalls).toBe(5);
    expect(completeJson).toHaveBeenCalledTimes(4);

    const queue = await repos.listQueueItems({ status: 'pending' });
    expect(queue.map((item) => item.jobId)).toEqual(['job-match']);
    const manual = await repos.listManualFollowups(DEFAULT_PROFILE_ID);
    expect(manual.map((item) => item.jobId)).toEqual(['job-samehr']);
    expect((await repos.getJob('job-match'))?.detail?.jd).toContain('Java');

    const items = await repos.listRunItems(run.id);
    expect(items).toHaveLength(6);
    expect(items.find((item) => item.jobId === 'job-teacher')).toMatchObject({
      stage: 'coarse',
      outcome: 'rejected',
    });
    expect(items.find((item) => item.jobId === 'job-senior')).toMatchObject({
      stage: 'hard_gate',
      outcome: 'rejected',
    });
    expect(items.find((item) => item.jobId === 'job-ai-error')).toMatchObject({
      stage: 'ai',
      outcome: 'error',
    });
    expect((await repos.getRun(run.id))?.counters.queued).toBe(1);
  });

  it('skips already applied jobs without fetching detail or calling AI', async () => {
    const { repos, ability, criteria } = await setupRepos();
    await repos.saveAttempt({
      id: 'attempt-old',
      jobId: 'job-applied',
      queueItemId: 'q-old',
      runId: 'old-run',
      startedAt: now - 1000,
      finishedAt: now - 900,
      result: 'applied',
      evidence: 'ok',
      errorCode: null,
      durationMs: 100,
      companyTitleKey: '甲公司::java后端开发工程师',
    });
    const card = makeCard('job-applied');
    const adapter = new FakeAdapter([card], { 'job-applied': makeDetail(card) });
    const { ai, completeJson } = makeAi([]);
    const run = makeRun(ability, criteria);
    const service = new ScreeningService({
      adapter,
      evaluation: new EvaluationService({ ai, store: repos, now: () => now }),
      repos,
      now: () => now,
      sleep: async () => undefined,
    });

    await service.run(run, ability, criteria, DEFAULT_SETTINGS);

    expect(run.counters.collected).toBe(0);
    expect(run.counters.coarseRejected).toBe(0);
    expect(adapter.searchExcludeJobIds[0]).toContain('job-applied');
    expect(adapter.detailCalls).toBe(0);
    expect(completeJson).not.toHaveBeenCalled();
    expect(await repos.listQueueItems()).toEqual([]);
    expect(await repos.listRunItems(run.id)).toEqual([]);
  });

  it('persists coarse-filtered jobs and silently skips them on later runs with the same criteria', async () => {
    const { repos, ability, criteria } = await setupRepos();
    const card = makeCard('job-teacher', { title: '教师' });
    const adapter = new FakeAdapter([card], {});
    const { ai } = makeAi([]);
    const service = new ScreeningService({
      adapter,
      evaluation: new EvaluationService({ ai, store: repos, now: () => now }),
      repos,
      now: () => now,
      sleep: async () => undefined,
    });
    const firstRun = makeRun(ability, criteria);
    await service.run(firstRun, ability, criteria, DEFAULT_SETTINGS);
    expect(firstRun.counters.collected).toBe(1);
    expect(firstRun.counters.coarseRejected).toBe(1);
    expect((await repos.listRunItems(firstRun.id)).map((item) => item.reason)[0]).toContain(
      '排除词',
    );
    expect((await repos.listFilteredJobs(DEFAULT_PROFILE_ID)).map((item) => item.jobId)).toEqual([
      'job-teacher',
    ]);

    const secondRun = { ...makeRun(ability, criteria), id: 'run-test-2' };
    await service.run(secondRun, ability, criteria, DEFAULT_SETTINGS);
    expect(adapter.searchExcludeJobIds.at(-1)).toContain('job-teacher');
    expect(secondRun.counters.collected).toBe(0);
    expect(secondRun.counters.coarseRejected).toBe(0);
    expect(await repos.listRunItems(secondRun.id)).toEqual([]);

    const nextCriteria = await repos.saveCriteria(DEFAULT_PROFILE_ID, criteria.data, true);
    const thirdRun = { ...makeRun(ability, nextCriteria), id: 'run-test-3' };
    await service.run(thirdRun, ability, nextCriteria, DEFAULT_SETTINGS);
    expect(adapter.searchExcludeJobIds.at(-1)).not.toContain('job-teacher');
    expect(thirdRun.counters.coarseRejected).toBe(1);
  });

  it('detects contacted HR from detail-only HR info and routes to manual follow-up', async () => {
    const { repos, ability, criteria } = await setupRepos();
    await repos.recordContactedHr({
      hrKey: 'hr:乙公司:李四',
      company: '乙公司',
      hrName: '李四',
      jobId: 'old-job',
      companyTitleKey: '乙公司::产品经理',
      source: 'plugin',
      contactedAt: 1,
    });
    const card = makeCard('job-realhr', {
      title: 'Java 后端工程师',
      company: '乙公司',
      hrId: undefined,
      hrName: undefined,
    });
    const detail = makeDetail(card, {
      title: 'Java 后端工程师',
      company: '乙公司',
      hrId: undefined,
      hrName: '李四',
    });
    const adapter = new FakeAdapter([card], { 'job-realhr': detail });
    const { ai } = makeAi([passEval(90)]);
    const run = makeRun(ability, criteria);
    const service = new ScreeningService({
      adapter,
      evaluation: new EvaluationService({ ai, store: repos, now: () => now }),
      repos,
      now: () => now,
      sleep: async () => undefined,
    });
    await service.run(run, ability, criteria, DEFAULT_SETTINGS);
    expect((await repos.listQueueItems()).map((item) => item.jobId)).not.toContain('job-realhr');
    expect((await repos.listManualFollowups(DEFAULT_PROFILE_ID)).map((item) => item.jobId)).toContain(
      'job-realhr',
    );
  });

  it('distributes the candidate cap across all search queries so job types are not starved', async () => {
    const { repos, ability } = await setupRepos();
    const criteria = await repos.saveCriteria(
      DEFAULT_PROFILE_ID,
      {
        ...EMPTY_CRITERIA,
        directions: { primary: ['后端开发'], acceptable: [], excluded: [] },
        cities: ['杭州'],
        jobTypes: ['实习', '全职'],
        searchKeywords: ['Java开发', '后端开发'],
      },
      true,
    );
    const calls: Array<{ query: SearchQuery; maxCandidates: number }> = [];
    const cards = ['q1', 'q2', 'q3', 'q4'].map((id) =>
      makeCard(id, { company: `${id}公司`, hrId: `hr-${id}` }),
    );
    const details = Object.fromEntries(cards.map((card) => [card.jobId, makeDetail(card)]));
    const adapter: BossAdapter = {
      selfCheck: async () => ({ ok: true, issues: [], url: 'https://www.zhipin.com/' }),
      search: async (query, maxCandidates) => {
        calls.push({ query, maxCandidates });
        const start = (calls.length - 1) * 2;
        return cards.slice(start, start + maxCandidates);
      },
      scanRecommend: async () => [],
      getDetail: async (card) => details[card.jobId]!,
      getDetailOnJobPage: async (card) => details[card.jobId]!,
      greet: async () => ({ result: { status: 'applied', evidence: 'ok' }, risk: null }),
      detectRisk: async () => null,
    };
    const { ai } = makeAi([passEval(), passEval(), passEval(), passEval()]);
    const settings = {
      ...DEFAULT_SETTINGS,
      safety: { ...DEFAULT_SETTINGS.safety, candidateCapPerRun: 4 },
    };
    const run = makeRun(ability, criteria);
    const service = new ScreeningService({
      adapter,
      evaluation: new EvaluationService({ ai, store: repos, now: () => now }),
      repos,
      now: () => now,
      sleep: async () => undefined,
      random: () => 0,
    });

    await service.run(run, ability, criteria, settings);

    expect(calls.map((call) => call.query.keyword)).toEqual(['Java开发', 'Java开发']);
    expect(calls.map((call) => call.query.jobType)).toEqual(['实习', '全职']);
    expect(calls.map((call) => call.maxCandidates)).toEqual([2, 2]);
    expect(run.counters.queued).toBe(4);
  });

  it('uses the standalone job page in screen mode when company filters need detail verification', async () => {
    const { repos, ability } = await setupRepos();
    const criteria = await repos.saveCriteria(
      DEFAULT_PROFILE_ID,
      {
        ...EMPTY_CRITERIA,
        directions: { primary: ['后端开发'], acceptable: [], excluded: [] },
        cities: ['杭州'],
        jobTypes: ['全职'],
        searchKeywords: ['Java开发'],
        companySizes: ['100-499人'],
      },
      true,
    );
    const card = makeCard('job-company-meta');
    const detail = makeDetail(card, { companySize: '100-499人' });
    const getDetailOnJobPage = vi.fn(async () => detail);
    const getDetail = vi.fn(async () => detail);
    const adapter: BossAdapter = {
      selfCheck: async () => ({ ok: true, issues: [], url: 'https://www.zhipin.com/' }),
      search: async () => [card],
      scanRecommend: async () => [],
      getDetail,
      getDetailOnJobPage,
      greet: async () => ({ result: { status: 'applied', evidence: 'ok' }, risk: null }),
      detectRisk: async () => null,
    };
    const { ai } = makeAi([passEval()]);
    const run = makeRun(ability, criteria);
    const service = new ScreeningService({
      adapter,
      evaluation: new EvaluationService({ ai, store: repos, now: () => now }),
      repos,
      now: () => now,
      sleep: async () => undefined,
    });

    await service.run(run, ability, criteria, DEFAULT_SETTINGS);

    expect(getDetailOnJobPage).toHaveBeenCalledTimes(1);
    expect(getDetail).not.toHaveBeenCalled();
    expect(run.counters.queued).toBe(1);
  });

  it('alternates search and recommend batches with the configured batch size when source is both', async () => {
    const { repos, ability, criteria } = await setupRepos();
    const searchCards = Array.from({ length: 9 }, (_, index) =>
      makeCard(`s${index + 1}`, { company: `搜索公司${index + 1}`, hrId: `hr-s${index + 1}` }),
    );
    const recommendCards = Array.from({ length: 9 }, (_, index) =>
      makeCard(`r${index + 1}`, { company: `推荐公司${index + 1}`, hrId: `hr-r${index + 1}` }),
    );
    const allCards = [...searchCards, ...recommendCards];
    const details = Object.fromEntries(allCards.map((card) => [card.jobId, makeDetail(card)]));
    const calls: Array<{ source: JobSource; maxCandidates: number }> = [];
    const searchCursor = { index: 0 };
    const recommendCursor = { index: 0 };
    const take = (
      cards: JobCard[],
      cursor: { index: number },
      maxCandidates: number,
      excluded?: string[],
    ): JobCard[] => {
      const excludedSet = new Set(excluded ?? []);
      const result: JobCard[] = [];
      while (cursor.index < cards.length && result.length < maxCandidates) {
        const next = cards[cursor.index]!;
        cursor.index += 1;
        if (!excludedSet.has(next.jobId)) result.push(next);
      }
      return result;
    };
    const adapter: BossAdapter = {
      selfCheck: async () => ({ ok: true, issues: [], url: 'https://www.zhipin.com/' }),
      search: async (_query, maxCandidates, options) => {
        calls.push({ source: 'search', maxCandidates });
        return take(searchCards, searchCursor, maxCandidates, options?.excludeJobIds);
      },
      scanRecommend: async (maxCandidates, options) => {
        calls.push({ source: 'recommend', maxCandidates });
        return take(recommendCards, recommendCursor, maxCandidates, options?.excludeJobIds);
      },
      getDetail: async (card) => details[card.jobId]!,
      getDetailOnJobPage: async (card) => details[card.jobId]!,
      greet: async () => ({ result: { status: 'applied', evidence: 'ok' }, risk: null }),
      detectRisk: async () => null,
    };
    const { ai } = makeAi(Array.from({ length: 12 }, () => passEval()));
    const run = { ...makeRun(ability, criteria), id: 'run-both', source: 'both' as const };
    const settings = {
      ...DEFAULT_SETTINGS,
      safety: {
        ...DEFAULT_SETTINGS.safety,
        candidateCapPerRun: 12,
        sourceBatchSize: 3,
      },
    };
    const service = new ScreeningService({
      adapter,
      evaluation: new EvaluationService({ ai, store: repos, now: () => now }),
      repos,
      now: () => now,
      sleep: async () => undefined,
      random: () => 0,
    });

    await service.run(run, ability, criteria, settings);

    expect(calls.map((call) => call.source)).toEqual([
      'search',
      'recommend',
      'search',
      'recommend',
    ]);
    expect(calls.map((call) => call.maxCandidates)).toEqual([3, 3, 3, 3]);
    expect(run.counters.queued).toBe(12);
    expect((await repos.listQueueItems()).map((item) => item.jobId)).toEqual([
      's1',
      's2',
      's3',
      'r1',
      'r2',
      'r3',
      's4',
      's5',
      's6',
      'r4',
      'r5',
      'r6',
    ]);
  });

  it('picks a random keyword for every search batch when source is both', async () => {
    const { repos, ability } = await setupRepos();
    const criteria = await repos.saveCriteria(
      DEFAULT_PROFILE_ID,
      {
        ...EMPTY_CRITERIA,
        directions: { primary: ['后端开发'], acceptable: [], excluded: [] },
        cities: ['杭州'],
        jobTypes: ['全职'],
        searchKeywords: ['Java开发', '后端开发'],
      },
      true,
    );
    const searchCards = ['s1', 's2'].map((id) =>
      makeCard(id, { company: `${id}公司`, hrId: `hr-${id}` }),
    );
    const recommendCards = ['r1', 'r2'].map((id) =>
      makeCard(id, { company: `${id}公司`, hrId: `hr-${id}` }),
    );
    const allCards = [...searchCards, ...recommendCards];
    const details = Object.fromEntries(allCards.map((card) => [card.jobId, makeDetail(card)]));
    const searchKeywords: string[] = [];
    const searchCursor = { index: 0 };
    const recommendCursor = { index: 0 };
    const adapter: BossAdapter = {
      selfCheck: async () => ({ ok: true, issues: [], url: 'https://www.zhipin.com/' }),
      search: async (query, maxCandidates) => {
        searchKeywords.push(query.keyword);
        return searchCards.slice(searchCursor.index, (searchCursor.index += maxCandidates));
      },
      scanRecommend: async (maxCandidates) => {
        return recommendCards.slice(
          recommendCursor.index,
          (recommendCursor.index += maxCandidates),
        );
      },
      getDetail: async (card) => details[card.jobId]!,
      getDetailOnJobPage: async (card) => details[card.jobId]!,
      greet: async () => ({ result: { status: 'applied', evidence: 'ok' }, risk: null }),
      detectRisk: async () => null,
    };
    const { ai } = makeAi([passEval(), passEval(), passEval(), passEval()]);
    const randomValues = [0, 0.99];
    const run = { ...makeRun(ability, criteria), id: 'run-both-random', source: 'both' as const };
    const settings = {
      ...DEFAULT_SETTINGS,
      safety: { ...DEFAULT_SETTINGS.safety, candidateCapPerRun: 4, sourceBatchSize: 1 },
    };
    const service = new ScreeningService({
      adapter,
      evaluation: new EvaluationService({ ai, store: repos, now: () => now }),
      repos,
      now: () => now,
      sleep: async () => undefined,
      random: () => randomValues.shift() ?? 0,
    });

    await service.run(run, ability, criteria, settings);

    expect(searchKeywords).toEqual(['Java开发', '后端开发']);
    expect(run.counters.queued).toBe(4);
  });

  it('rotates recommend categories with specific tabs before the default feed', async () => {
    const { repos, ability, criteria } = await setupRepos();
    const categories = [
      { index: 0, label: '推荐', isDefault: true },
      { index: 1, label: '后端开发(深圳)', isDefault: false },
      { index: 2, label: 'Java(深圳)', isDefault: false },
    ];
    const categoryCalls: string[] = [];
    const pool = Array.from({ length: 6 }, (_, index) =>
      makeCard(`cat-${index + 1}`, {
        company: `分类公司${index + 1}`,
        hrId: `hr-cat-${index + 1}`,
      }),
    );
    const byCategory = new Map<string, JobCard[]>([
      [
        '后端开发(深圳)',
        pool.slice(0, 2).map((card) => ({
          ...card,
          source: 'recommend' as const,
          sourceCondition: '后端开发(深圳)',
        })),
      ],
      [
        'Java(深圳)',
        pool.slice(2, 4).map((card) => ({
          ...card,
          source: 'recommend' as const,
          sourceCondition: 'Java(深圳)',
        })),
      ],
      [
        '推荐',
        pool.slice(4, 6).map((card) => ({
          ...card,
          source: 'recommend' as const,
        })),
      ],
    ]);
    const details = Object.fromEntries(pool.map((card) => [card.jobId, makeDetail(card)]));
    const adapter: BossAdapter = {
      selfCheck: async () => ({ ok: true, issues: [], url: 'https://www.zhipin.com/' }),
      search: async () => [],
      scanRecommend: async (maxCandidates, options) => {
        const label = options?.category?.label ?? 'none';
        categoryCalls.push(label);
        const list = byCategory.get(label) ?? [];
        return list.splice(0, maxCandidates);
      },
      getRecommendCategories: async () => categories,
      getDetail: async (card) => details[card.jobId]!,
      getDetailOnJobPage: async (card) => details[card.jobId]!,
      greet: async () => ({ result: { status: 'applied', evidence: 'ok' }, risk: null }),
      detectRisk: async () => null,
    };
    const { ai } = makeAi(Array.from({ length: 6 }, () => passEval()));
    const run = { ...makeRun(ability, criteria), id: 'run-recommend-categories', source: 'recommend' as const };
    const settings = {
      ...DEFAULT_SETTINGS,
      safety: {
        ...DEFAULT_SETTINGS.safety,
        candidateCapPerRun: 6,
        sourceBatchSize: 2,
      },
    };
    const service = new ScreeningService({
      adapter,
      evaluation: new EvaluationService({ ai, store: repos, now: () => now }),
      repos,
      now: () => now,
      sleep: async () => undefined,
    });

    await service.run(run, ability, criteria, settings);

    expect(categoryCalls).toEqual(['none', '后端开发(深圳)', 'Java(深圳)', '推荐']);
    expect(run.counters.queued).toBe(6);
    expect((await repos.getJob('cat-1'))?.sourceCondition).toBe('后端开发(深圳)');
    expect(
      (await repos.listRunItems(run.id)).find((item) => item.jobId === 'cat-1'),
    ).toMatchObject({
      source: 'recommend',
      sourceCondition: '后端开发(深圳)',
    });
  });

  it('rotates natively filtered recommend queries instead of only the default recommend feed', async () => {
    const { repos, ability } = await setupRepos();
    const criteria = await repos.saveCriteria(
      DEFAULT_PROFILE_ID,
      {
        ...EMPTY_CRITERIA,
        directions: { primary: ['后端开发'], acceptable: [], excluded: [] },
        cities: ['杭州', '上海'],
        jobTypes: ['全职', '实习'],
        searchKeywords: ['Java开发'],
        companySizes: ['100-499人'],
        industries: ['互联网'],
        salaryRange: '10-20K',
      },
      true,
    );
    const cards = ['n1', 'n2', 'n3', 'n4'].map((id) =>
      makeCard(id, {
        company: `${id}公司`,
        hrId: `hr-${id}`,
        companySize: '100-499人',
        industry: '互联网',
      }),
    );
    const details = Object.fromEntries(cards.map((card) => [card.jobId, makeDetail(card)]));
    const queries: Array<{ city: string; jobType: string | null; salaryRange?: string; maxCandidates: number }> = [];
    let cursor = 0;
    const adapter: BossAdapter = {
      selfCheck: async () => ({ ok: true, issues: [], url: 'https://www.zhipin.com/' }),
      search: async () => [],
      scanRecommend: async (maxCandidates, options) => {
        const query = options?.query;
        if (!query) return [];
        queries.push({
          city: query.city,
          jobType: query.jobType,
          salaryRange: query.salaryRange,
          maxCandidates,
        });
        return cards.slice(cursor, (cursor += maxCandidates));
      },
      getRecommendCategories: async () => [
        { index: 0, label: '推荐', isDefault: true },
      ],
      getDetail: async (card) => details[card.jobId]!,
      getDetailOnJobPage: async (card) => details[card.jobId]!,
      greet: async () => ({ result: { status: 'applied', evidence: 'ok' }, risk: null }),
      detectRisk: async () => null,
    };
    const { ai } = makeAi(Array.from({ length: 4 }, () => passEval()));
    const run = {
      ...makeRun(ability, criteria),
      id: 'run-native-recommend',
      source: 'recommend' as const,
    };
    const settings = {
      ...DEFAULT_SETTINGS,
      safety: {
        ...DEFAULT_SETTINGS.safety,
        candidateCapPerRun: 4,
        sourceBatchSize: 1,
      },
    };
    const service = new ScreeningService({
      adapter,
      evaluation: new EvaluationService({ ai, store: repos, now: () => now }),
      repos,
      now: () => now,
      sleep: async () => undefined,
    });

    await service.run(run, ability, criteria, settings);

    expect(queries).toEqual([
      { city: '杭州', jobType: '全职', salaryRange: '10-20K', maxCandidates: 1 },
      { city: '杭州', jobType: '实习', salaryRange: '10-20K', maxCandidates: 1 },
      { city: '上海', jobType: '全职', salaryRange: '10-20K', maxCandidates: 1 },
      { city: '上海', jobType: '实习', salaryRange: '10-20K', maxCandidates: 1 },
    ]);
    expect(run.counters.queued).toBe(4);
  });

  it('stores search keyword and condition snapshot on run items and job records', async () => {
    const { repos, ability, criteria } = await setupRepos();
    const card = makeCard('job-with-source', {
      source: 'search',
      sourceKeyword: 'Java开发',
      sourceCondition: '杭州 · 全职',
    });
    const adapter = new FakeAdapter([card], { 'job-with-source': makeDetail(card) });
    const { ai } = makeAi([passEval()]);
    const run = makeRun(ability, criteria);
    const service = new ScreeningService({
      adapter,
      evaluation: new EvaluationService({ ai, store: repos, now: () => now }),
      repos,
      now: () => now,
      sleep: async () => undefined,
    });

    await service.run(run, ability, criteria, DEFAULT_SETTINGS);

    expect((await repos.getJob('job-with-source'))?.sourceKeyword).toBe('Java开发');
    expect((await repos.listRunItems(run.id))[0]).toMatchObject({
      source: 'search',
      sourceKeyword: 'Java开发',
      sourceCondition: '杭州 · 全职',
      url: 'https://www.zhipin.com/job_detail/job-with-source.html',
    });
  });

  it('rejects a job when the detail panel shows it is already contacted and records the HR', async () => {
    const { repos, ability, criteria } = await setupRepos();
    const card = makeCard('job-detail-contacted', {
      title: 'Java 后端工程师',
      company: '乙公司',
      hrId: undefined,
      hrName: undefined,
    });
    const detail = makeDetail(card, {
      title: 'Java 后端工程师',
      company: '乙公司',
      hrId: undefined,
      hrName: '李四',
      bossContacted: true,
    });
    const adapter = new FakeAdapter([card], { 'job-detail-contacted': detail });
    const { ai, completeJson } = makeAi([]);
    const run = makeRun(ability, criteria);
    const service = new ScreeningService({
      adapter,
      evaluation: new EvaluationService({ ai, store: repos, now: () => now }),
      repos,
      now: () => now,
      sleep: async () => undefined,
    });
    await service.run(run, ability, criteria, DEFAULT_SETTINGS);
    expect(completeJson).not.toHaveBeenCalled();
    expect(await repos.listQueueItems()).toEqual([]);
    expect(run.counters.coarseRejected).toBe(1);
    expect(await repos.hasContactedHr('hr:乙公司:李四')).toBe(true);
  });

  it('propagates risk-control errors from the adapter', async () => {
    const { repos, ability, criteria } = await setupRepos();
    const adapter = new FakeAdapter([], {}, true);
    const { ai } = makeAi([]);
    const run = makeRun(ability, criteria);
    const service = new ScreeningService({
      adapter,
      evaluation: new EvaluationService({ ai, store: repos, now: () => now }),
      repos,
      now: () => now,
      sleep: async () => undefined,
    });
    await expect(service.run(run, ability, criteria, DEFAULT_SETTINGS)).rejects.toBeInstanceOf(RiskControlError);
  });
});
