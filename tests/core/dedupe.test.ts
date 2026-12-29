import { describe, expect, it } from 'vitest';
import { addCompanyTitleContact, checkDedupe, isWithinContactWindow } from '@/core/dedupe';
import type { DedupeContext } from '@/core/dedupe';
import type { JobCard } from '@/core/types';

const now = 1_800_000_000_000;
const day = 24 * 60 * 60 * 1000;

function job(overrides: Partial<JobCard> = {}): JobCard {
  return {
    jobId: 'job-1',
    title: 'Java开发工程师',
    company: '甲公司',
    hrId: 'hr-1',
    hrName: '张三',
    url: 'https://www.zhipin.com/job_detail/job-1.html',
    source: 'search',
    tags: [],
    ...overrides,
  };
}

function context(overrides: Partial<DedupeContext> = {}): DedupeContext {
  return {
    appliedJobIds: new Set(),
    activeJobIds: new Set(),
    evaluatedJobIds: new Set(),
    filteredJobIds: new Set(),
    contactedHrKeys: new Set(),
    contactedCompanyTitles: [],
    companyTitleWindowDays: 90,
    ...overrides,
  };
}

describe('dedupe', () => {
  it('blocks an already applied job id', () => {
    const result = checkDedupe(job(), context({ appliedJobIds: new Set(['job-1']) }), now);
    expect(result.duplicate).toBe(true);
    expect(result.reason).toContain('岗位 ID');
  });

  it('blocks an active queued or evaluated job id', () => {
    expect(checkDedupe(job(), context({ activeJobIds: new Set(['job-1']) }), now).duplicate).toBe(true);
    expect(checkDedupe(job(), context({ evaluatedJobIds: new Set(['job-1']) }), now).duplicate).toBe(true);
    expect(checkDedupe(job(), context({ filteredJobIds: new Set(['job-1']) }), now).duplicate).toBe(true);
  });

  it('blocks a job that BOSS says is already contacted', () => {
    const result = checkDedupe(job({ bossContacted: true }), context(), now);
    expect(result.duplicate).toBe(true);
    expect(result.reason).toContain('已沟通');
  });

  it('marks a different job from a contacted HR as manual follow-up, not duplicate', () => {
    const result = checkDedupe(job({ jobId: 'job-2' }), context({ contactedHrKeys: new Set(['hr:hr-1']) }), now);
    expect(result.duplicate).toBe(false);
    expect(result.sameHrContacted).toBe(true);
  });

  it('blocks same company and normalized title inside the window', () => {
    const ctx = context({
      contactedCompanyTitles: [{ key: '甲公司::java开发工程师', contactedAt: now - 10 * day }],
    });
    const result = checkDedupe(job({ jobId: 'job-3', title: 'Java 开发工程师' }), ctx, now);
    expect(result.duplicate).toBe(true);
    expect(result.reason).toContain('同公司同岗位');
  });

  it('allows same company and title after the window expires', () => {
    const ctx = context({
      contactedCompanyTitles: [{ key: '甲公司::java开发工程师', contactedAt: now - 100 * day }],
    });
    expect(checkDedupe(job({ jobId: 'job-4' }), ctx, now).duplicate).toBe(false);
  });

  it('treats window 0 as permanent', () => {
    expect(isWithinContactWindow(now - 10000 * day, now, 0)).toBe(true);
  });

  it('adds company-title contacts idempotently', () => {
    const ctx = context();
    addCompanyTitleContact(ctx, '甲公司::java开发工程师', now - day);
    addCompanyTitleContact(ctx, '甲公司::java开发工程师', now);
    expect(ctx.contactedCompanyTitles).toEqual([{ key: '甲公司::java开发工程师', contactedAt: now }]);
  });
});
