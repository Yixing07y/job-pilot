import { afterEach, describe, expect, it, vi } from 'vitest';
import { AiAbortedError, type AiClient } from '@/core/ai-client';
import { RiskControlError, type BossAdapter } from '@/boss/adapter';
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
  RunMode,
  RunSource,
  RunProgressEvent,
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

function passEval(): AiEvaluation {
  return {
    direction: '后端开发',
    score: 90,
    confidence: 'high',
    matched: ['Java'],
    gaps: [],
    evidence: [{ field: 'jd', quote: '负责 Java 后端开发' }],
    risk_flags: [],
    reason: '匹配',
    filter_reason: '',
  };
}

const card: JobCard = {
  jobId: 'job-1',
  title: 'Java 后端开发工程师',
  company: '甲公司',
  hrId: 'hr-1',
  hrName: '张三',
  salaryText: '15-25K',
  city: '杭州',
  experienceText: '1-3年',
  educationText: '本科',
  hrActiveDays: 0,
  tags: ['1-3年', '本科', '全职'],
  jobType: '全职',
  bossContacted: false,
  url: 'https://www.zhipin.com/job_detail/job-1.html',
  source: 'search',
};

const detail: JobDetail = {
  ...card,
  jd: '负责 Java 后端开发，1-3年经验，本科及以上学历。',
  jdHash: 'jd-1',
  fetchedAt: now,
};

class FakeAdapter implements BossAdapter {
  selfCheckOk = true;
  constructor(
    public cards: JobCard[] = [card],
    public detailMap: Record<string, JobDetail> = { 'job-1': detail },
    public risk = false,
    public greetResult: GreetOutcome = {
      result: { status: 'applied', evidence: '按钮状态：继续沟通' },
      risk: null,
    },
  ) {}
  greetCalls = 0;
  async selfCheck() {
    return {
      ok: this.selfCheckOk,
      issues: this.selfCheckOk ? [] : ['页面结构异常'],
      url: 'https://www.zhipin.com/',
    };
  }
  async search(): Promise<JobCard[]> {
    if (this.risk) throw new RiskControlError('captcha', '安全验证');
    return this.cards;
  }
  async scanRecommend(): Promise<JobCard[]> {
    if (this.risk) throw new RiskControlError('captcha', '安全验证');
    return this.cards;
  }
  async getDetail(job: JobCard): Promise<JobDetail> {
    const found = this.detailMap[job.jobId];
    if (!found) throw new Error('没有详情 fixture');
    return found;
  }
  async greet(): Promise<GreetOutcome> {
    this.greetCalls += 1;
    return this.greetResult;
  }
  async detectRisk() {
    return null;
  }
}

function makeAi(result: AiEvaluation = passEval()): AiClient {
  return {
    completeJson: vi.fn(async () => result) as unknown as AiClient['completeJson'],
    testConnection: vi.fn(async () => undefined),
  };
}

async function setup(options: { ready?: boolean; confirmed?: boolean; aiConfigured?: boolean } = {}) {
  const name = `run-test-${crypto.randomUUID()}`;
  dbNames.push(name);
  const db = await openAppDb(name);
  dbs.push(db);
  const repos = new Repositories(db, () => now);
  await repos.ensureDefaultProfile();
  if (options.ready !== false) {
    await repos.saveResume({
      profileId: DEFAULT_PROFILE_ID,
      fileName: 'cv.pdf',
      mime: 'application/pdf',
      blob: new Blob(['x']),
      text: 'Java 简历',
    });
    await repos.saveAbilityProfile(
      DEFAULT_PROFILE_ID,
      'resume-1',
      { ...EMPTY_ABILITY_PROFILE, skills: ['Java'] },
      'test-model',
    );
  }
  if (options.confirmed !== false) {
    await repos.saveCriteria(
      DEFAULT_PROFILE_ID,
      {
        ...EMPTY_CRITERIA,
        directions: { primary: ['后端开发'], acceptable: [], excluded: [] },
        searchKeywords: ['Java开发'],
      },
      true,
    );
  } else {
    await repos.saveCriteria(
      DEFAULT_PROFILE_ID,
      {
        ...EMPTY_CRITERIA,
        directions: { primary: ['后端开发'], acceptable: [], excluded: [] },
        searchKeywords: ['Java开发'],
      },
      false,
    );
  }
  const settingsStore = createMemoryStore();
  await saveSettings(settingsStore, {
    ...DEFAULT_SETTINGS,
    ai: {
      baseUrl: options.aiConfigured === false ? '' : 'https://api.example.com/v1',
      apiKey: options.aiConfigured === false ? '' : 'sk-test',
      model: options.aiConfigured === false ? '' : 'test-model',
      timeoutMs: 60000,
    },
  });
  return { repos, settingsStore };
}

function makeService(
  repos: Repositories,
  settingsStore: ReturnType<typeof createMemoryStore>,
  adapter: BossAdapter,
  ai = makeAi(),
  onProgress?: (event: RunProgressEvent) => void,
) {
  return new RunService({
    adapter,
    createAiClient: () => ai,
    repos,
    settingsStore,
    now: () => now,
    sleep: async () => undefined,
    random: () => 0.5,
    onProgress,
  });
}

async function start(service: RunService, mode: RunMode, source: RunSource) {
  return service.start({ mode, source });
}

describe('RunService', () => {
  it('runs screen-only flow, saves run and queues passed jobs', async () => {
    const { repos, settingsStore } = await setup();
    let createdId = '';
    const service = makeService(repos, settingsStore, new FakeAdapter());
    const run = await service.start({ mode: 'screen', source: 'search' }, { stopped: false }, (created) => {
      createdId = created.id;
    });
    expect(createdId).toBe(run.id);
    expect(run.status).toBe('completed');
    expect(run.counters.queued).toBe(1);
    expect((await repos.listRuns())[0]?.status).toBe('completed');
    expect((await repos.listQueueItems({ status: 'pending' })).map((item) => item.jobId)).toEqual(['job-1']);
    expect((await repos.getRun(run.id))?.counters.queued).toBe(1);
  });

  it('drains an existing queue in apply mode', async () => {
    const { repos, settingsStore } = await setup();
    const screenAdapter = new FakeAdapter();
    await start(makeService(repos, settingsStore, screenAdapter), 'screen', 'search');

    const applyAdapter = new FakeAdapter([]);
    const run = await start(makeService(repos, settingsStore, applyAdapter), 'apply', 'search');
    expect(applyAdapter.greetCalls).toBe(1);
    expect(run.status).toBe('completed');
    expect(run.counters.applied).toBe(1);
    expect((await repos.listQueueItems({ status: 'applied' })).length).toBe(1);
    expect((await repos.listAttempts())[0]?.result).toBe('applied');
  });

  it('delivers the existing queue without scanning when source is none', async () => {
    const { repos, settingsStore } = await setup();
    await start(makeService(repos, settingsStore, new FakeAdapter()), 'screen', 'search');

    const applyAdapter = new FakeAdapter([card]);
    const searchSpy = vi.spyOn(applyAdapter, 'search');
    const run = await start(
      makeService(repos, settingsStore, applyAdapter),
      'apply',
      'none',
    );
    expect(searchSpy).not.toHaveBeenCalled();
    expect(applyAdapter.greetCalls).toBe(1);
    expect(run.status).toBe('completed');
    expect(run.counters.collected).toBe(0);
    expect(run.counters.applied).toBe(1);
    expect(
      (await repos.listLogs()).some((log) => log.message.includes('仅投队列任务自动结束')),
    ).toBe(true);
  });

  it('completes a queue-only run immediately when nothing is pending', async () => {
    const { repos, settingsStore } = await setup();
    const adapter = new FakeAdapter([]);
    const run = await start(
      makeService(repos, settingsStore, adapter),
      'apply',
      'none',
    );
    expect(run.status).toBe('completed');
    expect(run.phase).toBe('done');
    expect(adapter.greetCalls).toBe(0);
    expect(run.counters.applied).toBe(0);
    expect(
      (await repos.listLogs()).some((log) => log.message.includes('待投队列已清空')),
    ).toBe(true);
  });

  it('ends as stopped when aborted while waiting for AI evaluation', async () => {
    const { repos, settingsStore } = await setup();
    const abort = new AbortController();
    const control = { stopped: false, signal: abort.signal };
    let markStarted: (() => void) | undefined;
    const aiStarted = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const ai: AiClient = {
      completeJson: vi.fn(
        () =>
          new Promise<AiEvaluation>((_resolve, reject) => {
            markStarted?.();
            abort.signal.addEventListener('abort', () => reject(new AiAbortedError()));
          }),
      ) as unknown as AiClient['completeJson'],
      testConnection: vi.fn(async () => undefined),
    };
    const runPromise = makeService(
      repos,
      settingsStore,
      new FakeAdapter(),
      ai,
    ).start({ mode: 'screen', source: 'search' }, control);
    await aiStarted;
    control.stopped = true;
    abort.abort();
    const run = await runPromise;
    expect(run.status).toBe('stopped');
    expect(run.phase).toBe('stopped');
    expect(run.error).toBeNull();
  });

  it('delivers a newly passed job immediately before screening the next card', async () => {
    const { repos, settingsStore } = await setup();
    const card2: JobCard = {
      ...card,
      jobId: 'job-2',
      title: 'Java 后端开发工程师 2',
      company: '乙公司',
      hrId: 'hr-2',
      hrName: '李四',
      url: 'https://www.zhipin.com/job_detail/job-2.html',
    };
    const detail2: JobDetail = {
      ...detail,
      ...card2,
      jd: '负责 Java 后端开发，接受应届生。',
      jdHash: 'jd-2',
    };
    const events: string[] = [];
    const adapter = new FakeAdapter([card, card2], {
      'job-1': detail,
      'job-2': detail2,
    });
    const originalDetail = adapter.getDetail.bind(adapter);
    adapter.getDetail = async (job) => {
      events.push(`detail:${job.jobId}`);
      return originalDetail(job);
    };
    const originalGreet = adapter.greet.bind(adapter);
    adapter.greet = async () => {
      events.push('greet');
      return originalGreet();
    };
    const ai: AiClient = {
      completeJson: vi.fn(async () => {
        events.push('ai');
        return passEval();
      }) as unknown as AiClient['completeJson'],
      testConnection: vi.fn(async () => undefined),
    };
    const progress: RunProgressEvent[] = [];
    const run = await makeService(
      repos,
      settingsStore,
      adapter,
      ai,
      (event) => progress.push(event),
    ).start({ mode: 'apply', source: 'search' });
    expect(run.status).toBe('completed');
    expect(run.counters.queued).toBe(2);
    expect(run.counters.applied).toBe(2);
    expect(events).toEqual([
      'detail:job-1',
      'ai',
      'greet',
      'detail:job-2',
      'ai',
      'greet',
    ]);
    expect(progress.some((event) => event.currentJob?.stage === 'screening')).toBe(true);
    expect(progress.some((event) => event.currentJob?.stage === 'delivering')).toBe(true);
    expect(run.currentJob).toBeNull();
  });

  it('pauses the run on a risk-control error and persists the state', async () => {
    const { repos, settingsStore } = await setup();
    const service = makeService(repos, settingsStore, new FakeAdapter([card], { 'job-1': detail }, true));
    const run = await start(service, 'screen', 'search');
    expect(run.status).toBe('paused');
    expect(run.phase).toBe('risk_paused');
    expect(run.error).toContain('安全验证');
    expect((await repos.getRun(run.id))?.status).toBe('paused');
  });

  it('rejects preflight when the BOSS page self-check fails', async () => {
    const { repos, settingsStore } = await setup();
    const adapter = new FakeAdapter();
    adapter.selfCheckOk = false;
    const service = makeService(repos, settingsStore, adapter);
    await expect(start(service, 'screen', 'search')).rejects.toThrow('BOSS 页面自检失败');
  });

  it('rejects preflight when resume, confirmed criteria or AI config is missing', async () => {
    const noResume = await setup({ ready: false });
    await expect(
      start(makeService(noResume.repos, noResume.settingsStore, new FakeAdapter()), 'screen', 'search'),
    ).rejects.toThrow('请先上传并解析简历');

    const unconfirmed = await setup({ confirmed: false });
    await expect(
      start(makeService(unconfirmed.repos, unconfirmed.settingsStore, new FakeAdapter()), 'screen', 'search'),
    ).rejects.toThrow('请先确认并保存筛选条件');

    const noAi = await setup({ aiConfigured: false });
    await expect(
      start(makeService(noAi.repos, noAi.settingsStore, new FakeAdapter()), 'screen', 'search'),
    ).rejects.toThrow('请先配置 AI 模型');
  });
});
