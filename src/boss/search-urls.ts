import { RECOMMEND_PAGE, SEARCH_PAGE } from '@/core/constants';
import { jobTypeCode } from '@/core/job-types';
import type { SearchQuery } from '@/core/types';
import { resolveCityCode } from './city-codes';
import {
  BOSS_COMPANY_SIZE_OPTIONS,
  BOSS_FINANCING_STAGE_OPTIONS,
  BOSS_INDUSTRY_OPTIONS,
  BOSS_SALARY_OPTIONS,
  resolveBossFilterCodes,
} from './filter-options';

function setFilterCodes(
  url: URL,
  param: string,
  codes: string[],
): void {
  if (codes.length > 0) url.searchParams.set(param, codes.join(','));
}

export function buildSearchUrl(query: SearchQuery): string {
  const url = new URL(SEARCH_PAGE);
  url.searchParams.set('query', query.keyword);
  if (query.city) {
    url.searchParams.set('city', resolveCityCode(query.city) ?? '100010000');
  }
  const typeCode = jobTypeCode(query.jobType);
  if (typeCode) url.searchParams.set('jobType', typeCode);
  setFilterCodes(url, 'salary', resolveBossFilterCodes(BOSS_SALARY_OPTIONS, query.salaryRanges));
  setFilterCodes(
    url,
    'scale',
    resolveBossFilterCodes(BOSS_COMPANY_SIZE_OPTIONS, query.companySizes),
  );
  setFilterCodes(
    url,
    'stage',
    resolveBossFilterCodes(BOSS_FINANCING_STAGE_OPTIONS, query.financingStages),
  );
  setFilterCodes(
    url,
    'industry',
    resolveBossFilterCodes(BOSS_INDUSTRY_OPTIONS, query.industries),
  );
  return url.toString();
}

export function buildRecommendUrl(): string {
  return RECOMMEND_PAGE;
}
