import { resolveActiveWithinDays } from './defaults';
import { normalizeJobType } from './job-types';
import type { CriteriaData, JobCard } from './types';
import { bossFilterLabelMatches, normalizeText } from './normalize';

function cityMatches(jobCity: string, allowedCities: string[]): boolean {
  const jobCityText = normalizeText(jobCity);
  const firstSegment = normalizeText(jobCity.split(/[·\-\s]/)[0] ?? '');
  return allowedCities.some((city) => {
    const expected = normalizeText(city);
    return expected.length > 0 && (jobCityText.includes(expected) || firstSegment.includes(expected));
  });
}

export function coarseRejectReason(card: JobCard, criteria: CriteriaData): string | null {
  const searchable = normalizeText([card.title, card.company].join('\n'));
  for (const keyword of criteria.excludeKeywords) {
    const trimmed = keyword.trim();
    if (trimmed && searchable.includes(normalizeText(trimmed))) {
      return `命中排除词：${trimmed}`;
    }
  }
  if (criteria.cities.length > 0 && card.city && !cityMatches(card.city, criteria.cities)) {
    return `城市不符合：${card.city}`;
  }
  if (criteria.jobTypes.length > 0 && card.jobType) {
    const actual = normalizeJobType(card.jobType);
    const allowed = criteria.jobTypes.map((type) => normalizeJobType(type));
    if (!allowed.includes(actual)) return `求职类型不符合：${card.jobType}`;
  }
  const companySizes = criteria.companySizes ?? [];
  const financingStages = criteria.financingStages ?? [];
  const industries = criteria.industries ?? [];
  if (
    companySizes.length > 0 &&
    card.companySize &&
    !bossFilterLabelMatches(card.companySize, companySizes)
  ) {
    return `公司规模不符合：${card.companySize}`;
  }
  if (
    financingStages.length > 0 &&
    card.financingStage &&
    !bossFilterLabelMatches(card.financingStage, financingStages)
  ) {
    return `融资阶段不符合：${card.financingStage}`;
  }
  if (
    industries.length > 0 &&
    card.industry &&
    !bossFilterLabelMatches(card.industry, industries)
  ) {
    return `公司行业不符合：${card.industry}`;
  }
  const activeLimit = resolveActiveWithinDays(criteria.activeWithinDays);
  if (
    activeLimit > 0 &&
    card.hrActiveDays != null &&
    card.hrActiveDays > activeLimit
  ) {
    return `HR 活跃度不符合：${card.hrActiveDays} 天前活跃`;
  }
  return null;
}
