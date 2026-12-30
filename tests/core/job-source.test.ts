import { describe, expect, it } from 'vitest';
import {
  formatJobSource,
  formatSearchCondition,
  recommendSourceMeta,
  resolveJobUrl,
  searchSourceMeta,
} from '@/core/job-source';

describe('job source metadata', () => {
  it('formats search conditions from city, job type and native filters', () => {
    expect(
      formatSearchCondition({
        keyword: '后端开发',
        city: '杭州',
        jobType: '全职',
        experienceLabels: ['应届', '1-3年'],
        salaryRange: '10-20K',
        companySizes: ['100-499人'],
        financingStages: ['A轮'],
        industries: ['互联网'],
      }),
    ).toBe('杭州 · 全职 · 经验：应届/1-3年 · 薪资：10-20K · 规模：100-499人 · 融资：A轮 · 行业：互联网');
    expect(
      formatSearchCondition({ keyword: 'Java', city: '', jobType: null }),
    ).toBe('');
  });

  it('builds search and recommend source snapshots', () => {
    expect(
      searchSourceMeta({ keyword: ' 后端开发 ', city: '杭州', jobType: '全职' }),
    ).toEqual({
      source: 'search',
      sourceKeyword: '后端开发',
      sourceCondition: '杭州 · 全职',
    });
    expect(recommendSourceMeta({ index: 1, label: '后端开发(深圳)', isDefault: false })).toEqual({
      source: 'recommend',
      sourceCondition: '后端开发(深圳)',
    });
    expect(recommendSourceMeta({ index: 0, label: '推荐', isDefault: true })).toEqual({
      source: 'recommend',
    });
  });

  it('formats display labels for all source shapes', () => {
    expect(formatJobSource({ source: 'recommend' })).toBe('首页推荐');
    expect(
      formatJobSource({
        source: 'recommend',
        sourceCondition: '后端开发(深圳)',
      }),
    ).toBe('首页推荐 · 后端开发(深圳)');
    expect(
      formatJobSource({
        source: 'search',
        sourceKeyword: '后端开发',
        sourceCondition: '杭州 · 全职',
      }),
    ).toBe('搜索 · 后端开发（杭州 · 全职）');
    expect(formatJobSource({ source: 'search', sourceKeyword: 'Java' })).toBe('搜索 · Java');
    expect(formatJobSource({ source: 'search' })).toBe('搜索');
    expect(formatJobSource({})).toBe('—');
  });

  it('resolves job URLs with a BOSS fallback from the job id', () => {
    expect(resolveJobUrl('job-1')).toBe('https://www.zhipin.com/job_detail/job-1.html');
    expect(resolveJobUrl('job-1', 'https://www.zhipin.com/job_detail/custom.html')).toBe(
      'https://www.zhipin.com/job_detail/custom.html',
    );
  });
});
