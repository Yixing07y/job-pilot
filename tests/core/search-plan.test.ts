import { describe, expect, it } from 'vitest';
import { EMPTY_CRITERIA } from '@/core/defaults';
import { buildSearchQueries } from '@/core/search-plan';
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
    expect(queries[0]).toEqual({ keyword: 'Java开发', city: '杭州', jobType: '全职' });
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
      { keyword: '后端开发', city: '', jobType: null },
      { keyword: '全栈开发', city: '', jobType: null },
    ]);
  });

  it('attaches BOSS native filters to every generated query', () => {
    const criteria: CriteriaData = {
      ...EMPTY_CRITERIA,
      searchKeywords: ['Java开发'],
      companySizes: ['20-99人'],
      financingStages: ['已上市'],
      industries: ['互联网'],
      salaryRanges: ['10-20K'],
    };
    expect(buildSearchQueries(criteria)).toEqual([
      {
        keyword: 'Java开发',
        city: '',
        jobType: null,
        companySizes: ['20-99人'],
        financingStages: ['已上市'],
        industries: ['互联网'],
        salaryRanges: ['10-20K'],
      },
    ]);
  });
});
