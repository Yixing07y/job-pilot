import type { EducationLevel, JobCard } from './types';

export function normalizeText(input: string | undefined | null): string {
  return (input ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function normalizeKeyText(input: string | undefined | null): string {
  return normalizeText(input).replace(/[\s·•\-_\/\\,，。.()（）\[\]【】、:：;；]/g, '');
}

export function normalizeDirection(input: string): string {
  return normalizeKeyText(input);
}

export function normalizeExpLabel(input: string | undefined | null): string {
  const text = (input ?? '')
    .trim()
    .replace(/\s+/g, '')
    .replace(/经验/g, '')
    .replace(/[—–~～至到]/g, '-');
  if (text === '应届生' || text === '应届') return '应届';
  if (text === '在校生' || text === '在校' || text === '在校/应届') return '在校';
  if (text === '不限' || text === '经验不限') return '经验不限';
  return text;
}

export function parseActiveDays(text: string | undefined | null): number | null {
  const value = text ?? '';
  if (/在线|今日|今天|刚刚/.test(value)) return 0;
  if (/昨日|昨天/.test(value)) return 1;
  if (/本周|3日内|三日内/.test(value)) return 3;
  if (/本月|近期/.test(value)) return 15;
  if (/较久|半年前/.test(value)) return 60;
  return null;
}

export function parseSalaryMinK(text: string | undefined | null): number | null {
  const value = text ?? '';
  const range = value.match(/(\d+(?:\.\d+)?)\s*[-–—~至到]\s*(\d+(?:\.\d+)?)\s*K/i);
  if (range?.[1]) return Number(range[1]);
  const single = value.match(/(\d+(?:\.\d+)?)\s*K/i);
  return single?.[1] ? Number(single[1]) : null;
}

export const EDUCATION_RANK: Record<EducationLevel | string, number> = {
  不限: -1,
  中专: 0,
  高中: 0,
  大专: 1,
  本科: 2,
  硕士: 3,
  博士: 4,
};

export function educationRank(level: EducationLevel): number {
  return EDUCATION_RANK[level] ?? -1;
}

export function parseEducationRequired(
  text: string | undefined | null,
): { label: string; rank: number } | null {
  const raw = (text ?? '').trim();
  if (!raw) return null;
  if (/学历不限|不限学历|不限/.test(raw) && raw.length <= 20 && !/本科|硕士|博士|大专/.test(raw)) {
    return null;
  }
  const normalized = raw.replace(/\s/g, '');
  for (const label of ['博士', '硕士', '本科', '大专']) {
    if (raw.length <= 20 && normalized.includes(label)) {
      return { label, rank: EDUCATION_RANK[label] ?? -1 };
    }
    if (new RegExp(`${label}(?:及以上|以上)`).test(normalized)) {
      return { label, rank: EDUCATION_RANK[label] ?? -1 };
    }
  }
  return null;
}

export function extractGraduationYears(text: string | undefined | null): string[] {
  const years = new Set<string>();
  for (const match of (text ?? '').matchAll(/(20\d{2})\s*届/g)) {
    if (match[1]) years.add(match[1]);
  }
  return [...years].sort();
}

export function extractMinYearsFromJd(text: string | undefined | null): number | null {
  const value = text ?? '';
  const found: number[] = [];
  for (const match of value.matchAll(/(\d+)\s*[-–—~至到]\s*(\d+)\s*年/g)) {
    if (match[1]) found.push(Number(match[1]));
  }
  for (const match of value.matchAll(/(\d+)\s*年(?:以上|及以上|起)/g)) {
    if (match[1]) found.push(Number(match[1]));
  }
  for (const match of value.matchAll(/(?:至少|不少于)\s*(\d+)\s*年/g)) {
    if (match[1]) found.push(Number(match[1]));
  }
  for (const match of value.matchAll(/(?<![-–—~至到\d])(\d+)\s*年(?:相关)?(?:工作)?经验/g)) {
    if (match[1]) found.push(Number(match[1]));
  }
  if (found.length === 0) return null;
  return Math.max(...found);
}

export function hrKeyFor(job: Pick<JobCard, 'hrId' | 'hrName' | 'company'>): string | null {
  if (job.hrId?.trim()) return `hr:${job.hrId.trim()}`;
  if (job.hrName?.trim() && job.company.trim()) {
    return `hr:${normalizeKeyText(job.company)}:${normalizeKeyText(job.hrName)}`;
  }
  return null;
}

export function companyTitleKeyFor(company: string, title: string): string {
  return `${normalizeKeyText(company)}::${normalizeKeyText(title)}`;
}
