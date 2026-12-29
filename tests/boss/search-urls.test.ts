import { describe, expect, it } from 'vitest';
import { buildRecommendUrl, buildSearchUrl } from '@/boss/search-urls';
import { resolveCityCode } from '@/boss/city-codes';

describe('BOSS search URLs', () => {
  it('resolves common city codes', () => {
    expect(resolveCityCode('杭州')).toBe('101210100');
    expect(resolveCityCode('北京')).toBe('101010100');
    expect(resolveCityCode('不存在的城市')).toBeNull();
  });

  it('builds search url with keyword, city code and job type code', () => {
    const url = new URL(
      buildSearchUrl({ keyword: 'Java 后端', city: '杭州', jobType: '全职' }),
    );
    expect(url.origin + url.pathname).toBe('https://www.zhipin.com/web/geek/jobs');
    expect(url.searchParams.get('query')).toBe('Java 后端');
    expect(url.searchParams.get('city')).toBe('101210100');
    expect(url.searchParams.get('jobType')).toBe('1901');
  });

  it('falls back to nationwide search for an unknown city and omits unknown job type', () => {
    const url = new URL(buildSearchUrl({ keyword: '前端', city: '未知城市', jobType: '合同工' }));
    expect(url.searchParams.get('city')).toBe('100010000');
    expect(url.searchParams.get('jobType')).toBeNull();
  });

  it('builds the recommend page url', () => {
    expect(buildRecommendUrl()).toBe('https://www.zhipin.com/web/geek/jobs');
  });

  it('encodes native recommend filters without a search keyword', () => {
    const url = new URL(
      buildRecommendUrl({
        city: '杭州',
        jobType: '全职',
        experienceLabels: ['应届', '在校', '1-3年'],
        salaryRange: '10-20K',
        companySizes: ['100-499人'],
        industries: ['互联网'],
      }),
    );
    expect(url.origin + url.pathname).toBe('https://www.zhipin.com/web/geek/jobs');
    expect(url.searchParams.get('query')).toBeNull();
    expect(url.searchParams.get('city')).toBe('101210100');
    expect(url.searchParams.get('jobType')).toBe('1901');
    expect(url.searchParams.get('experience')).toBe('102,108,104');
    expect(url.searchParams.get('salary')).toBe('405');
    expect(url.searchParams.get('scale')).toBe('303');
    expect(url.searchParams.get('industry')).toBe('100020');
  });

  it('encodes BOSS native filters into query parameters', () => {
    const url = new URL(
      buildSearchUrl({
        keyword: '后端',
        city: '深圳',
        jobType: '实习',
        companySizes: ['100-499人', '1000-9999人'],
        financingStages: ['A轮'],
        industries: ['互联网', '人工智能'],
        salaryRange: '10-20K',
        experienceLabels: ['应届', '在校', '1-3年', '经验不限'],
      }),
    );
    expect(url.searchParams.get('scale')).toBe('303,305');
    expect(url.searchParams.get('stage')).toBe('803');
    expect(url.searchParams.get('industry')).toBe('100020,100028');
    expect(url.searchParams.get('salary')).toBe('405');
    expect(url.searchParams.get('experience')).toBe('102,108,104,101');
  });

  it('maps 校招 job type to full-time code', () => {
    const url = new URL(buildSearchUrl({ keyword: '后端', city: '杭州', jobType: '校招' }));
    expect(url.searchParams.get('jobType')).toBe('1901');
  });
});
