import { normalizeJobType } from './job-types';
import { normalizeExpLabel } from './normalize';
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
  const jobTypes =
    criteria.jobTypes.length > 0
      ? unique(criteria.jobTypes.map(normalizeJobType))
      : [null];
  const nativeFilters: Partial<SearchQuery> = {};
  const experienceLabels = unique(
    criteria.experience.acceptedLabels.map((label) => normalizeExpLabel(label)),
  );
  if (experienceLabels.length > 0) nativeFilters.experienceLabels = experienceLabels;
  const companySizes = unique(criteria.companySizes ?? []);
  const financingStages = unique(criteria.financingStages ?? []);
  const industries = unique(criteria.industries ?? []);
  const salaryRange = criteria.salaryRange ?? null;
  if (companySizes.length > 0) nativeFilters.companySizes = companySizes;
  if (financingStages.length > 0) nativeFilters.financingStages = financingStages;
  if (industries.length > 0) nativeFilters.industries = industries;
  if (salaryRange) nativeFilters.salaryRange = salaryRange;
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
