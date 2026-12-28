import { describe, expect, it, vi } from 'vitest';
import { PROMPT_VERSION } from '@/core/constants';
import { EMPTY_ABILITY_PROFILE, EMPTY_CRITERIA } from '@/core/defaults';
import type { AiClient } from '@/core/ai-client';
import type {
  AbilityProfileRecord,
  AiEvaluation,
  CriteriaRecord,
  EvaluationRecord,
  JobDetail,
} from '@/core/types';
import { EvaluationService, type EvaluationStore } from '@/services/evaluation-service';

const ability: AbilityProfileRecord = {
  id: 'ability-1',
  profileId: 'default',
  resumeId: 'resume-1',
  version: 1,
  ...EMPTY_ABILITY_PROFILE,
  skills: ['Java', 'Spring Boot'],
  projects: ['订单系统'],
  model: 'm',
  promptVersion: PROMPT_VERSION,
  createdAt: 1,
  updatedAt: 1,
};

const criteria: CriteriaRecord = {
  id: 'criteria-1',
  profileId: 'default',
  version: 1,
  data: {
    ...EMPTY_CRITERIA,
    directions: { primary: ['后端开发'], acceptable: ['全栈开发'], excluded: ['销售'] },
    searchKeywords: ['Java开发'],
  },
  confirmed: true,
  createdAt: 1,
  updatedAt: 1,
};

const detail: JobDetail = {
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
  url: 'https://www.zhipin.com/job_detail/job-1.html',
  source: 'search',
  jd: '负责 Java 后端服务开发，要求 1-3年经验，本科及以上学历。',
  jdHash: 'jd-hash-1',
  fetchedAt: 1,
};

const aiPass: AiEvaluation = {
  direction: '后端开发',
  score: 90,
  confidence: 'high',
  matched: ['Java', 'Spring Boot'],
  gaps: [],
  evidence: [{ field: 'jd', quote: '负责 Java 后端服务开发' }],
  risk_flags: [],
  reason: '技能与岗位要求匹配',
  filter_reason: '',
};

function fakeStore(cached: EvaluationRecord | null = null) {
  const saved: EvaluationRecord[] = [];
  const store: EvaluationStore = {
    findEvaluationByCacheKey: vi.fn(async () => cached),
    saveEvaluation: vi.fn(async (record: EvaluationRecord) => {
      saved.push(record);
    }),
  };
  return { store, saved };
}

function fakeAi(result: AiEvaluation | Error) {
  const completeJson = vi.fn(async () => {
    if (result instanceof Error) throw result;
    return result;
  });
  const ai: AiClient = {
    completeJson: completeJson as unknown as AiClient['completeJson'],
    testConnection: vi.fn(async () => undefined),
  };
  return { ai, completeJson };
}

describe('EvaluationService', () => {
  it('rejects at hard gate without calling AI', async () => {
    const { store, saved } = fakeStore();
    const { ai, completeJson } = fakeAi(aiPass);
    const service = new EvaluationService({ ai, store, now: () => 1000 });
    const outcome = await service.evaluate({
      profileId: 'default',
      jobId: detail.jobId,
      detail: { ...detail, experienceText: '3-5年', jd: '要求3-5年经验。' },
      ability,
      criteria,
      sameHrContacted: false,
    });
    expect(outcome.status).toBe('hard_gate_rejected');
    expect(completeJson).not.toHaveBeenCalled();
    expect(saved).toHaveLength(1);
    expect(saved[0]?.ai).toBeNull();
    expect(saved[0]?.hardGate?.passed).toBe(false);
    expect(outcome.reason).toContain('经验要求不在白名单');
    expect(saved[0]?.decision.reasons.every((reason) => reason.trim().length > 0)).toBe(true);
  });

  it('passes a matching job into the auto queue', async () => {
    const { store, saved } = fakeStore();
    const { ai, completeJson } = fakeAi(aiPass);
    const service = new EvaluationService({ ai, store, now: () => 1000 });
    const outcome = await service.evaluate({
      profileId: 'default',
      jobId: detail.jobId,
      detail,
      ability,
      criteria,
      sameHrContacted: false,
    });
    expect(completeJson).toHaveBeenCalledTimes(1);
    expect(outcome.status).toBe('pass');
    expect(outcome.decision.queueTarget).toBe('auto');
    expect(saved[0]?.ai).toEqual(aiPass);
    expect(saved[0]?.cacheKey).toBe(
      ['default', 1, 1, PROMPT_VERSION, 'job-1', 'jd-hash-1'].join(':'),
    );
  });

  it('routes matching jobs from contacted HRs to manual follow-up', async () => {
    const { store } = fakeStore();
    const { ai } = fakeAi(aiPass);
    const service = new EvaluationService({ ai, store, now: () => 1000 });
    const outcome = await service.evaluate({
      profileId: 'default',
      jobId: detail.jobId,
      detail,
      ability,
      criteria,
      sameHrContacted: true,
    });
    expect(outcome.status).toBe('pass');
    expect(outcome.decision.queueTarget).toBe('manual');
  });

  it('records AI errors without treating them as pass or reject', async () => {
    const { store, saved } = fakeStore();
    const { ai } = fakeAi(new Error('network down'));
    const service = new EvaluationService({ ai, store, now: () => 1000 });
    const outcome = await service.evaluate({
      profileId: 'default',
      jobId: detail.jobId,
      detail,
      ability,
      criteria,
      sameHrContacted: false,
    });
    expect(outcome.status).toBe('ai_error');
    expect(outcome.reason).toContain('network down');
    expect(saved[0]?.error).toBe('network down');
    expect(saved[0]?.ai).toBeNull();
  });

  it('uses cached AI result without calling AI and recomputes decision', async () => {
    const cacheKey = ['default', 1, 1, PROMPT_VERSION, 'job-1', 'jd-hash-1'].join(':');
    const cached: EvaluationRecord = {
      id: 'eval-cached',
      jobId: 'job-1',
      profileId: 'default',
      abilityVersion: 1,
      criteriaVersion: 1,
      promptVersion: PROMPT_VERSION,
      jdHash: 'jd-hash-1',
      cacheKey,
      hardGate: { passed: true, failures: [] },
      ai: aiPass,
      decision: { outcome: 'pass', queueTarget: 'auto', reasons: ['cached'] },
      error: null,
      createdAt: 500,
    };
    const { store, saved } = fakeStore(cached);
    const { ai, completeJson } = fakeAi(aiPass);
    const service = new EvaluationService({ ai, store, now: () => 1000 });
    const outcome = await service.evaluate({
      profileId: 'default',
      jobId: detail.jobId,
      detail,
      ability,
      criteria,
      sameHrContacted: true,
    });
    expect(completeJson).not.toHaveBeenCalled();
    expect(saved).toHaveLength(0);
    expect(outcome.status).toBe('pass');
    expect(outcome.decision.queueTarget).toBe('manual');
  });

  it('rejects low score results', async () => {
    const { store } = fakeStore();
    const { ai } = fakeAi({ ...aiPass, score: 60 });
    const service = new EvaluationService({ ai, store, now: () => 1000 });
    const outcome = await service.evaluate({
      profileId: 'default',
      jobId: detail.jobId,
      detail,
      ability,
      criteria,
      sameHrContacted: false,
    });
    expect(outcome.status).toBe('rejected');
    expect(outcome.decision.outcome).toBe('reject');
  });

  it('propagates the AI filter reason when confidence is below requirement', async () => {
    const { store, saved } = fakeStore();
    const { ai } = fakeAi({
      ...aiPass,
      confidence: 'medium',
      filter_reason: 'JD 描述笼统，无法确认是否为核心后端开发',
    });
    const service = new EvaluationService({ ai, store, now: () => 1000 });
    const outcome = await service.evaluate({
      profileId: 'default',
      jobId: detail.jobId,
      detail,
      ability,
      criteria,
      sameHrContacted: false,
    });
    expect(outcome.status).toBe('rejected');
    expect(outcome.reason).toContain('置信度 medium 低于要求 high');
    expect(outcome.reason).toContain('AI 过滤原因：JD 描述笼统，无法确认是否为核心后端开发');
    expect(saved[0]?.decision.reasons).toContain(
      'AI 过滤原因：JD 描述笼统，无法确认是否为核心后端开发',
    );
  });
});
