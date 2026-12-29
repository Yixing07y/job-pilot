import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AiClient } from '@/core/ai-client';
import type { BossAdapter } from '@/boss/adapter';
import { DEFAULT_PROFILE_ID } from '@/core/constants';
import {
  DEFAULT_SETTINGS,
  EMPTY_ABILITY_PROFILE,
  EMPTY_CRITERIA,
} from '@/core/defaults';
import type {
  AiEvaluation,
  GreetOutcome,
  JobCard,
  JobDetail,
  JobRecord,
  RunRecord,
} from '@/core/types';
import { deleteAppDb, openAppDb } from '@/storage/db';
import { Repositories } from '@/storage/repositories';
import { createMemoryStore, saveSettings } from '@/storage/settings';
import { RunService } from '@/services/run-service';

const now = 1_800_000_000_000;
const dbs: Array<{ close(): void }> = [];
const dbNames: string[] = [];

afterEach(async () => {
  for (const db of dbs.splice(0)) db.close();
  for (const name of dbNames.splice(0)) await deleteAppDb(name);
});

function passEval(score = 90): AiEvaluation {
  return {
    direction: '后端开发',
    score,
    confidence: 'high',
    matched: ['Java', 'Spring Boot'],
    gaps: [],
    evidence: [{ field: 'jd', quote: '负责 Java 后端服务开发' }],
    risk_flags: [],
    reason: '匹配',
    filter_reason: '',
  };
}

function makeCard(jobId: string, overrides: Partial<JobCard> = {}): JobCard {
  return {
    jobId,
    title: 'Java 后端开发工程师',
    company: '甲公司',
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
    ...overrides,
  };
}

function makeDetail(card: JobCard, overrides: Partial<JobDetail> = {}): JobDetail {
  return {
    ...card,
    jd: '负责 Java 后端服务开发，1-3年经验，本科及以上学历。',
    jdHash: `hash-${card.jobId}`,
    fetchedAt: now,
    ...overrides,
  };
}

class FakeAdapter implements BossAdapter {
  cards: JobCard[] = [];
  details: Record<string, JobDetail> = {};
  greetResults: Record<string, GreetOutcome> = {};
  detailCalls = 0;
  async selfCheck() {
    return { ok: true, issues: [], url: 'https://www.zhipin.com/' };
  }
  async search(): Promise<JobCard[]> {
    return this.cards;
  }
  async scanRecommend(): Promise<JobCard[]> {
    return this.cards;
  }
  async getDetail(card: JobCard): Promise<JobDetail> {
    this.detailCalls += 1;
    const found = this.details[card.jobId];
    if (!found) throw new Error(`missing detail ${card.jobId}`);
    return found;
  }
  async greet(job: JobDetail): Promise<GreetOutcome> {
    return (
      this.greetResults[job.jobId] ?? {
        result: { status: 'applied', evidence: '按钮状态：继续沟通' },
        risk: null,
      }
    );
  }
  async detectRisk() {
    return null;
  }
}

function makeAi(responses: Array<AiEvaluation | Error>) {
  const completeJson = vi.fn(async () => {
    const next = responses.shift();
    if (!next) throw new Error('没有准备 AI 响应');
    if (next instanceof Error) throw next;
    return next;
  });
  const ai: AiClient = {
    completeJson: completeJson as unknown as AiClient['completeJson'],
    testConnection: vi.fn(async () => undefined),
  };
  return { ai, completeJson };
}

async function setup() {
  const name = `flow-test-${crypto.randomUUID()}`;
  dbNames.push(name);
  const db = await openAppDb(name);
  dbs.push(db);
  const repos = new Repositories(db, () => now);
  await repos.ensureDefaultProfile();
  await repos.saveResume({
    profileId: DEFAULT_PROFILE_ID,
    fileName: 'cv.pdf',
    mime: 'application/pdf',
    blob: new Blob(['x']),
    text: 'Java 后端简历',
  });
  await repos.saveAbilityProfile(
    DEFAULT_PROFILE_ID,
    'resume-1',
    { ...EMPTY_ABILITY_PROFILE, skills: ['Java', 'Spring Boot'], projects: ['订单系统'] },
    'test-model',
  );
  await repos.saveCriteria(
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
  const settingsStore = createMemoryStore();
  await saveSettings(settingsStore, {
    ...DEFAULT_SETTINGS,
    ai: {
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-test',
      model: 'test-model',
      timeoutMs: 60000,
    },
  });
  return { repos, settingsStore };
}

function serviceWith(repos: Repositories, settingsStore: ReturnType<typeof createMemoryStore>, adapter: FakeAdapter, ai: AiClient) {
  return new RunService({
    adapter,
    createAiClient: () => ai,
    repos,
    settingsStore,
    now: () => now,
    sleep: async () => undefined,
    random: () => 0.5,
  });
}

describe('integration: screen -> apply -> rescan', () => {
  it('accumulates queue in screen mode, drains it in apply mode, then dedupes future scans', async () => {
    const { repos, settingsStore } = await setup();
    await repos.recordContactedHr({
      hrKey: 'hr:hr-shared',
      company: '丙公司',
      jobId: 'old-job',
      companyTitleKey: '丙公司::产品经理',
      source: 'plugin',
      contactedAt: 1,
    });

    const match = makeCard('job-match', { hrId: 'hr-match' });
    const teacher = makeCard('job-teacher', { title: '教师', hrId: 'hr-teacher' });
    const senior = makeCard('job-senior', {
      title: '高级 Java 后端',
      company: '乙公司',
      hrId: 'hr-senior',
      experienceText: '3-5年',
      tags: ['3-5年', '本科', '全职'],
    });
    const sameHr = makeCard('job-samehr', {
      title: '后端开发工程师（支付）',
      company: '丁公司',
      hrId: 'hr-shared',
      experienceText: '经验不限',
      tags: ['经验不限', '本科', '全职'],
    });
    const low = makeCard('job-low', {
      title: '服务端开发工程师',
      company: '戊公司',
      hrId: 'hr-low',
    });
    const aiError = makeCard('job-ai-error', {
      title: 'Java 服务端工程师',
      company: '己公司',
      hrId: 'hr-ai-error',
    });
    const allCards = [match, teacher, senior, sameHr, low, aiError];
    const details: Record<string, JobDetail> = {
      'job-match': makeDetail(match),
      'job-senior': makeDetail(senior, {
        experienceText: '3-5年',
        tags: ['3-5年', '本科', '全职'],
        jd: '要求 3-5年 Java 开发经验。',
      }),
      'job-samehr': makeDetail(sameHr, {
        experienceText: '经验不限',
        tags: ['经验不限', '本科', '全职'],
      }),
      'job-low': makeDetail(low),
      'job-ai-error': makeDetail(aiError),
    };

    const adapter = new FakeAdapter();
    adapter.cards = allCards;
    adapter.details = details;
    const { ai, completeJson } = makeAi([
      passEval(90),
      passEval(88),
      passEval(50),
      new Error('AI timeout'),
    ]);
    const screenRun = await serviceWith(repos, settingsStore, adapter, ai).start({
      mode: 'screen',
      source: 'search',
    });
    expect(screenRun.status).toBe('completed');
    expect(screenRun.counters).toMatchObject({
      collected: 6,
      coarseRejected: 1,
      hardGateRejected: 1,
      aiRejected: 1,
      aiErrors: 1,
      queued: 1,
      manualFollowup: 1,
    });
    expect(completeJson).toHaveBeenCalledTimes(4);
    expect((await repos.listQueueItems({ status: 'pending' })).map((item) => item.jobId)).toEqual([
      'job-match',
    ]);
    expect((await repos.listManualFollowups(DEFAULT_PROFILE_ID)).map((item) => item.jobId)).toEqual([
      'job-samehr',
    ]);

    const applyAdapter = new FakeAdapter();
    applyAdapter.greetResults['job-match'] = {
      result: { status: 'applied', evidence: '按钮状态：继续沟通' },
      risk: null,
    };
    const applyRun = await serviceWith(repos, settingsStore, applyAdapter, ai).start({
      mode: 'apply',
      source: 'search',
    });
    expect(applyRun.status).toBe('completed');
    expect(applyRun.counters.applied).toBe(1);
    expect((await repos.listQueueItems({ status: 'applied' })).map((item) => item.jobId)).toEqual([
      'job-match',
    ]);
    expect((await repos.listAttempts())[0]).toMatchObject({ jobId: 'job-match', result: 'applied' });
    expect(await repos.hasContactedHr('hr:hr-match')).toBe(true);

    const rescanAdapter = new FakeAdapter();
    rescanAdapter.cards = [match, sameHr];
    rescanAdapter.details = details;
    const rescanAi = makeAi([]);
    const rescanRun = await serviceWith(repos, settingsStore, rescanAdapter, rescanAi.ai).start({
      mode: 'screen',
      source: 'search',
    });
    expect(rescanRun.counters.collected).toBe(0);
    expect(rescanRun.counters.queued).toBe(0);
    expect(rescanRun.counters.coarseRejected).toBe(0);
    expect(rescanAdapter.detailCalls).toBe(0);
    expect(rescanAi.completeJson).not.toHaveBeenCalled();
  });

  it('pauses apply run on risk and leaves queue item as unknown without retry', async () => {
    const { repos, settingsStore } = await setup();
    const card = makeCard('job-risk', { hrId: 'hr-risk' });
    const detail = makeDetail(card);
    const adapter = new FakeAdapter();
    adapter.cards = [card];
    adapter.details = { 'job-risk': detail };
    const { ai } = makeAi([passEval(92)]);
    await serviceWith(repos, settingsStore, adapter, ai).start({ mode: 'screen', source: 'search' });

    const applyAdapter = new FakeAdapter();
    applyAdapter.greetResults['job-risk'] = {
      result: { status: 'unknown', evidence: '点击后出现风控提示', errorCode: 'rate_limit' },
      risk: { code: 'rate_limit', message: '操作过于频繁' },
    };
    const applyRun = await serviceWith(repos, settingsStore, applyAdapter, ai).start({
      mode: 'apply',
      source: 'search',
    });
    expect(applyRun.status).toBe('paused');
    expect(applyRun.phase).toBe('risk_paused');
    expect(applyRun.error).toContain('操作过于频繁');
    expect((await repos.listQueueItems())[0]?.status).toBe('unknown');
    expect((await repos.listAttempts())[0]?.result).toBe('unknown');
  });
});
