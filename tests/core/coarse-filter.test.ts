import { describe, expect, it } from 'vitest';
import { EMPTY_CRITERIA } from '@/core/defaults';
import { coarseRejectReason } from '@/core/coarse-filter';
import type { CriteriaData, JobCard } from '@/core/types';

const card: JobCard = {
  jobId: 'job-1',
  title: 'Java 后端开发工程师',
  company: '甲公司',
  salaryText: '15-25K',
  city: '杭州·西湖区',
  experienceText: '1-3年',
  educationText: '本科',
  activeText: '今日活跃',
  hrActiveDays: 0,
  tags: ['1-3年', '本科', '全职'],
  jobType: '全职',
  bossContacted: false,
  url: 'https://www.zhipin.com/job_detail/job-1.html',
  source: 'search',
};

function criteria(overrides: Partial<CriteriaData> = {}): CriteriaData {
  return {
    ...EMPTY_CRITERIA,
    cities: ['杭州'],
    jobTypes: ['全职'],
    excludeKeywords: ['教师', '销售'],
    activeWithinDays: 7,
    ...overrides,
  };
}

describe('coarseRejectReason', () => {
  it('rejects excluded keywords in title or company', () => {
    expect(coarseRejectReason({ ...card, title: '教师（双休）' }, criteria())).toContain('排除词');
    expect(coarseRejectReason({ ...card, company: '销售培训中心' }, criteria())).toContain('排除词');
  });

  it('rejects known city, job type and inactive HR mismatches', () => {
    expect(coarseRejectReason({ ...card, city: '北京·朝阳区' }, criteria())).toContain('城市');
    expect(coarseRejectReason({ ...card, jobType: '实习' }, criteria())).toContain('求职类型');
    expect(coarseRejectReason({ ...card, hrActiveDays: 30 }, criteria())).toContain('活跃');
  });

  it('does not reject unknown fields that need detail verification', () => {
    expect(coarseRejectReason({ ...card, city: undefined, jobType: undefined, hrActiveDays: null }, criteria())).toBeNull();
  });

  it('passes when everything matches', () => {
    expect(coarseRejectReason(card, criteria())).toBeNull();
  });
});
