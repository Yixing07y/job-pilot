import type { CriteriaData, SearchQuery } from './types';

function unique(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

export function buildSearchQueries(criteria: CriteriaData): SearchQuery[] {
  const keywords = unique(
    criteria.searchKeywords.length > 0
      ? criteria.searchKeywords
      : [...criteria.directions.primary, ...criteria.directions.acceptable],
  );
  const cities = criteria.cities.length > 0 ? unique(criteria.cities) : [''];
  const jobTypes = criteria.jobTypes.length > 0 ? unique(criteria.jobTypes) : [null];
  const nativeFilters: Partial<SearchQuery> = {};
  const companySizes = unique(criteria.companySizes ?? []);
  const financingStages = unique(criteria.financingStages ?? []);
  const industries = unique(criteria.industries ?? []);
  const salaryRanges = unique(criteria.salaryRanges ?? []);
  if (companySizes.length > 0) nativeFilters.companySizes = companySizes;
  if (financingStages.length > 0) nativeFilters.financingStages = financingStages;
  if (industries.length > 0) nativeFilters.industries = industries;
  if (salaryRanges.length > 0) nativeFilters.salaryRanges = salaryRanges;
  const queries: SearchQuery[] = [];
  const seen = new Set<string>();
  for (const keyword of keywords) {
    for (const city of cities) {
      for (const jobType of jobTypes) {
        const key = `${keyword}|${city}|${jobType ?? ''}`;
        if (seen.has(key)) continue;
        seen.add(key);
        queries.push({ keyword, city, jobType, ...nativeFilters });
      }
    }
  }
  return queries;
}
