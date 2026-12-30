import type { JobSource, RecommendCategory, SearchQuery } from './types';

export interface JobSourceMeta {
  source: JobSource;
  sourceKeyword?: string;
  sourceCondition?: string;
}

export interface JobSourceFields {
  source?: JobSource | null;
  sourceKeyword?: string;
  sourceCondition?: string;
}

export function formatSearchCondition(query: SearchQuery): string {
  const parts: string[] = [];
  if (query.city?.trim()) parts.push(query.city.trim());
  if (query.jobType?.trim()) parts.push(query.jobType.trim());
  if (query.experienceLabels?.length) parts.push(`经验：${query.experienceLabels.join('/')}`);
  if (query.salaryRange?.trim()) parts.push(`薪资：${query.salaryRange.trim()}`);
  if (query.companySizes?.length) parts.push(`规模：${query.companySizes.join('/')}`);
  if (query.financingStages?.length) parts.push(`融资：${query.financingStages.join('/')}`);
  if (query.industries?.length) parts.push(`行业：${query.industries.join('/')}`);
  return parts.join(' · ');
}

export function searchSourceMeta(query: SearchQuery): JobSourceMeta {
  const condition = formatSearchCondition(query);
  const keyword = query.keyword.trim();
  return {
    source: 'search',
    ...(keyword ? { sourceKeyword: keyword } : {}),
    ...(condition ? { sourceCondition: condition } : {}),
  };
}

export function recommendSourceMeta(
  category?: RecommendCategory | null,
): JobSourceMeta {
  if (category && !category.isDefault && category.label.trim()) {
    return { source: 'recommend', sourceCondition: category.label.trim() };
  }
  return { source: 'recommend' };
}

export function formatJobSource(input: JobSourceFields): string {
  if (input.source === 'recommend') {
    const condition = input.sourceCondition?.trim();
    return condition ? `首页推荐 · ${condition}` : '首页推荐';
  }
  if (input.source === 'search') {
    const keyword = input.sourceKeyword?.trim();
    const condition = input.sourceCondition?.trim();
    if (keyword && condition) return `搜索 · ${keyword}（${condition}）`;
    if (keyword) return `搜索 · ${keyword}`;
    if (condition) return `搜索（${condition}）`;
    return '搜索';
  }
  return '—';
}

export function resolveJobUrl(jobId: string, url?: string | null): string {
  if (url?.trim()) return url.trim();
  return `https://www.zhipin.com/job_detail/${encodeURIComponent(jobId)}.html`;
}
