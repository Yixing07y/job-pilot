import { describe, expect, it } from 'vitest';
import { EMPTY_CRITERIA } from '@/core/defaults';
import {
  buildRecommendQueries,
  buildSearchQueries,
  pickSearchKeyword,
} from '@/core/search-plan';
import type { CriteriaData } from '@/core/types';

describe('buildSearchQueries', () => {
  it('expands keywords, cities and job types without duplicates', () => {
    const criteria: CriteriaData = {
      ...EMPTY_CRITERIA,
      searchKeywords: ['Java开发', '后端开发', 'Java开发'],
      cities: ['杭州', '上海'],
      jobTypes: ['全职', '实习'],
    };
    const queries = buildSearchQueries(criteria);
    expect(queries).toHaveLength(8);
    expect(queries[0]).toEqual({
      keyword: 'Java开发',
      city: '杭州',
      jobType: '全职',
      experienceLabels: ['应届', '在校', '经验不限', '1年以内', '1-3年'],
    });
  });

  it('falls back to directions and a single empty city/job type', () => {
    const criteria: CriteriaData = {
      ...EMPTY_CRITERIA,
      directions: { primary: ['后端开发'], acceptable: ['全栈开发'], excluded: [] },
      searchKeywords: [],
      cities: [],
      jobTypes: [],
    };
    expect(buildSearchQueries(criteria)).toEqual([
      {
        keyword: '后端开发',
        city: '',
        jobType: null,
        experienceLabels: ['应届', '在校', '经验不限', '1年以内', '1-3年'],
      },
      {
        keyword: '全栈开发',
        city: '',
        jobType: null,
        experienceLabels: ['应届', '在校', '经验不限', '1年以内', '1-3年'],
      },
    ]);
  });

  it('attaches BOSS native filters to every generated query', () => {
    const criteria: CriteriaData = {
      ...EMPTY_CRITERIA,
      searchKeywords: ['Java开发'],
      companySizes: ['20-99人'],
      financingStages: ['已上市'],
      industries: ['互联网'],
      salaryRange: '10-20K',
    };
    expect(buildSearchQueries(criteria)).toEqual([
      {
        keyword: 'Java开发',
        city: '',
        jobType: null,
        experienceLabels: ['应届', '在校', '经验不限', '1年以内', '1-3年'],
        companySizes: ['20-99人'],
        financingStages: ['已上市'],
        industries: ['互联网'],
        salaryRange: '10-20K',
      },
    ]);
  });

  it('normalizes 校招 to 全职 and omits empty experience labels', () => {
    const criteria: CriteriaData = {
      ...EMPTY_CRITERIA,
      searchKeywords: ['Java开发'],
      jobTypes: ['校招', '全职', '实习'],
      experience: { acceptedLabels: [], maxJdMinYears: 1 },
    };
    const queries = buildSearchQueries(criteria);
    expect(queries.map((query) => query.jobType)).toEqual(['全职', '实习']);
    expect(queries[0]?.experienceLabels).toBeUndefined();
  });

  it('picks a single random keyword per run', () => {
    const criteria: CriteriaData = {
      ...EMPTY_CRITERIA,
      searchKeywords: ['Java开发', '后端开发', 'Java'],
    };
    expect(pickSearchKeyword(criteria, () => 0)).toBe('Java开发');
    expect(pickSearchKeyword(criteria, () => 0.5)).toBe('后端开发');
    expect(pickSearchKeyword(criteria, () => 0.999)).toBe('Java');
    expect(
      pickSearchKeyword(
        { ...EMPTY_CRITERIA, searchKeywords: [], directions: { primary: ['后端开发'], acceptable: [], excluded: [] } },
        () => 0,
      ),
    ).toBe('后端开发');
    expect(pickSearchKeyword(EMPTY_CRITERIA, () => 0)).toBeNull();
  });

  it('builds queries for the selected keyword only, keeping city and job type as filters', () => {
    const criteria: CriteriaData = {
      ...EMPTY_CRITERIA,
      searchKeywords: ['Java开发', '后端开发'],
      cities: ['杭州', '上海'],
      jobTypes: ['全职', '实习'],
    };
    const queries = buildSearchQueries(criteria, { keyword: '后端开发' });
    expect(queries).toHaveLength(4);
    expect(queries.every((query) => query.keyword === '后端开发')).toBe(true);
    expect(queries.map((query) => `${query.city}|${query.jobType}`)).toEqual([
      '杭州|全职',
      '杭州|实习',
      '上海|全职',
      '上海|实习',
    ]);
  });

  it('builds native recommend filter queries from criteria without search keywords', () => {
    const criteria: CriteriaData = {
      ...EMPTY_CRITERIA,
      searchKeywords: ['Java开发'],
      cities: ['杭州', '上海'],
      jobTypes: ['校招', '实习'],
      companySizes: ['100-499人'],
      financingStages: ['A轮'],
      industries: ['互联网'],
      salaryRange: '10-20K',
    };
    expect(buildRecommendQueries(criteria)).toEqual([
      {
        city: '杭州',
        jobType: '全职',
        experienceLabels: ['应届', '在校', '经验不限', '1年以内', '1-3年'],
        companySizes: ['100-499人'],
        industries: ['互联网'],
        salaryRange: '10-20K',
      },
      {
        city: '杭州',
        jobType: '实习',
        experienceLabels: ['应届', '在校', '经验不限', '1年以内', '1-3年'],
        companySizes: ['100-499人'],
        industries: ['互联网'],
        salaryRange: '10-20K',
      },
      {
        city: '上海',
        jobType: '全职',
        experienceLabels: ['应届', '在校', '经验不限', '1年以内', '1-3年'],
        companySizes: ['100-499人'],
        industries: ['互联网'],
        salaryRange: '10-20K',
      },
      {
        city: '上海',
        jobType: '实习',
        experienceLabels: ['应届', '在校', '经验不限', '1年以内', '1-3年'],
        companySizes: ['100-499人'],
        industries: ['互联网'],
        salaryRange: '10-20K',
      },
    ]);
  });
});
