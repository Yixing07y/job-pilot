import { describe, expect, it } from 'vitest';
import { jobTypeCode, normalizeJobType } from '@/core/job-types';

describe('job types', () => {
  it('maps supported BOSS job types and normalizes 校招 aliases to 全职', () => {
    expect(jobTypeCode('全职')).toBe('1901');
    expect(jobTypeCode('实习')).toBe('1902');
    expect(jobTypeCode('兼职')).toBe('1903');
    expect(normalizeJobType('校招')).toBe('全职');
    expect(normalizeJobType('校园招聘')).toBe('全职');
    expect(jobTypeCode('校招')).toBe('1901');
    expect(jobTypeCode('其它')).toBeNull();
  });
});
