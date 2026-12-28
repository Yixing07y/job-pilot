import { describe, expect, it } from 'vitest';
import { EMPTY_CRITERIA } from '@/core/defaults';
import { evaluateHardGates } from '@/core/hard-gates';
import type { CriteriaData, JobDetail } from '@/core/types';

function detail(overrides: Partial<JobDetail> = {}): JobDetail {
  return {
    jobId: 'job-1',
    title: 'Java后端开发工程师',
    company: '甲公司',
    hrId: 'hr-1',
    hrName: '张三',
    salaryText: '15-25K',
    city: '杭州·西湖区',
    experienceText: '1-3年',
    educationText: '本科',
    activeText: '今日活跃',
    hrActiveDays: 0,
    tags: ['1-3年', '本科'],
    jobType: '全职',
    bossContacted: false,
    url: 'https://www.zhipin.com/job_detail/job-1.html',
    source: 'search',
    jd: '岗位职责：负责 Java 后端开发。任职要求：1-3年相关经验，本科及以上学历，2026届毕业生优先。',
    jdHash: 'hash',
    fetchedAt: 1,
    ...overrides,
  };
}

function criteria(overrides: Partial<CriteriaData> = {}): CriteriaData {
  return { ...EMPTY_CRITERIA, ...overrides };
}

describe('evaluateHardGates', () => {
  it('accepts 经验不限 and 1-3年 for a fresh-grad profile while rejecting 3-5年', () => {
    expect(evaluateHardGates(detail({ experienceText: '经验不限' }), criteria()).passed).toBe(true);
    expect(evaluateHardGates(detail({ experienceText: '1-3年' }), criteria()).passed).toBe(true);
    const rejected = evaluateHardGates(detail({ experienceText: '3-5年' }), criteria());
    expect(rejected.passed).toBe(false);
    expect(rejected.failures[0]?.code).toBe('experience_label');
  });

  it('rejects when JD requires 3 years even if label says 1-3年', () => {
    const rejected = evaluateHardGates(
      detail({ experienceText: '1-3年', jd: '任职要求：3年以上 Java 开发经验。' }),
      criteria(),
    );
    expect(rejected.passed).toBe(false);
    expect(rejected.failures.some((f) => f.code === 'experience_jd')).toBe(true);
  });

  it('rejects excluded keywords anywhere in title, company or JD', () => {
    const rejected = evaluateHardGates(detail({ title: '课程顾问（教师）' }), criteria({ excludeKeywords: ['教师'] }));
    expect(rejected.passed).toBe(false);
    expect(rejected.failures[0]?.code).toBe('exclude_keyword');
  });

  it('rejects jobs requiring higher education than the user', () => {
    const rejected = evaluateHardGates(detail({ educationText: '硕士' }), criteria({ educationLevel: '本科' }));
    expect(rejected.passed).toBe(false);
    expect(rejected.failures[0]?.code).toBe('education');
  });

  it('rejects graduation years outside the configured list only when the JD mentions years', () => {
    expect(evaluateHardGates(detail(), criteria({ graduationYears: ['2026'] })).passed).toBe(true);
    expect(evaluateHardGates(detail(), criteria({ graduationYears: ['2027'] })).passed).toBe(false);
    expect(
      evaluateHardGates(detail({ jd: '负责 Java 后端开发，不要求届别。' }), criteria({ graduationYears: ['2027'] })).passed,
    ).toBe(true);
  });

  it('rejects explicit city, job type, salary and active mismatches', () => {
    expect(evaluateHardGates(detail(), criteria({ cities: ['北京'] })).passed).toBe(false);
    expect(evaluateHardGates(detail(), criteria({ jobTypes: ['实习'] })).passed).toBe(false);
    expect(evaluateHardGates(detail(), criteria({ salaryMinK: 20 })).passed).toBe(false);
    expect(evaluateHardGates(detail({ hrActiveDays: 30 }), criteria({ activeWithinDays: 7 })).passed).toBe(false);
    expect(evaluateHardGates(detail({ hrActiveDays: null }), criteria({ activeWithinDays: 7 })).passed).toBe(false);
  });

  it('passes a fully matching job', () => {
    const result = evaluateHardGates(
      detail(),
      criteria({
        cities: ['杭州'],
        jobTypes: ['全职'],
        educationLevel: '本科',
        graduationYears: ['2026'],
        salaryMinK: 12,
        activeWithinDays: 7,
        excludeKeywords: ['销售'],
      }),
    );
    expect(result).toEqual({ passed: true, failures: [] });
  });

  it('treats 0 activeWithinDays as unlimited and null as the default 3-day threshold', () => {
    expect(
      evaluateHardGates(detail({ hrActiveDays: 60 }), criteria({ activeWithinDays: 0 })).passed,
    ).toBe(true);
    const rejected = evaluateHardGates(
      detail({ hrActiveDays: 15 }),
      criteria({ activeWithinDays: null }),
    );
    expect(rejected.passed).toBe(false);
    expect(rejected.failures.some((failure) => failure.code === 'inactive')).toBe(true);
  });

  it('rejects configured company filters when mismatched or unverifiable', () => {
    const configured = criteria({
      companySizes: ['100-499人'],
      financingStages: ['A轮'],
      industries: ['互联网'],
    });
    expect(
      evaluateHardGates(
        detail({ companySize: '100-499人', financingStage: 'A轮', industry: '互联网' }),
        configured,
      ).passed,
    ).toBe(true);
    const mismatched = evaluateHardGates(
      detail({ companySize: '20-99人', financingStage: 'B轮', industry: '电子商务' }),
      configured,
    );
    expect(mismatched.failures.map((failure) => failure.code)).toEqual(
      expect.arrayContaining(['company_size', 'financing_stage', 'industry']),
    );
    expect(mismatched.failures.find((failure) => failure.code === 'company_size')?.message).toContain(
      '20-99人',
    );
    const unknown = evaluateHardGates(detail(), configured);
    expect(unknown.passed).toBe(false);
    expect(unknown.failures.every((failure) => failure.message.trim().length > 0)).toBe(true);
  });

  it('attaches a non-empty reason to every hard gate failure', () => {
    const rejected = evaluateHardGates(
      detail({
        title: '课程顾问（教师）',
        city: '北京',
        jobType: '实习',
        salaryText: '5-6K',
        hrActiveDays: 30,
        experienceText: '3-5年',
        educationText: '硕士',
        jd: '任职要求：3年以上 Java 开发经验，硕士学历，2028届毕业生。',
      }),
      criteria({
        excludeKeywords: ['教师'],
        cities: ['杭州'],
        jobTypes: ['全职'],
        salaryMinK: 20,
        activeWithinDays: 7,
        educationLevel: '本科',
        graduationYears: ['2026'],
      }),
    );
    expect(rejected.passed).toBe(false);
    expect(rejected.failures.length).toBeGreaterThan(1);
    expect(rejected.failures.every((failure) => failure.message.trim().length > 0)).toBe(true);
  });
});
