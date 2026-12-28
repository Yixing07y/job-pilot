import type { CriteriaData, JobCard } from './types';
import { normalizeText } from './normalize';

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
    const actual = normalizeText(card.jobType);
    const allowed = criteria.jobTypes.map((type) => normalizeText(type));
    if (!allowed.includes(actual)) return `求职类型不符合：${card.jobType}`;
  }
  if (
    criteria.activeWithinDays != null &&
    card.hrActiveDays != null &&
    card.hrActiveDays > criteria.activeWithinDays
  ) {
    return `HR 活跃度不符合：${card.hrActiveDays} 天前活跃`;
  }
  return null;
}
