import { RECOMMEND_PAGE, SEARCH_PAGE } from '@/core/constants';
import { jobTypeCode } from '@/core/job-types';
import type { SearchQuery } from '@/core/types';
import { resolveCityCode } from './city-codes';

export function buildSearchUrl(query: SearchQuery): string {
  const url = new URL(SEARCH_PAGE);
  url.searchParams.set('query', query.keyword);
  if (query.city) {
    url.searchParams.set('city', resolveCityCode(query.city) ?? '100010000');
  }
  const typeCode = jobTypeCode(query.jobType);
  if (typeCode) url.searchParams.set('jobType', typeCode);
  return url.toString();
}

export function buildRecommendUrl(): string {
  return RECOMMEND_PAGE;
}
