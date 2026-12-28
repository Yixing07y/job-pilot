export const JOB_TYPE_CODES: Record<string, string> = {
  全职: '1901',
  实习: '1902',
  兼职: '1903',
};

export const SUPPORTED_JOB_TYPES = ['全职', '实习', '兼职'] as const;

const JOB_TYPE_ALIASES: Record<string, string> = {
  全职: '全职',
  社招: '全职',
  校招: '全职',
  校园招聘: '全职',
  实习: '实习',
  实习生: '实习',
  兼职: '兼职',
};

export function normalizeJobType(jobType: string | null | undefined): string {
  if (!jobType) return '';
  const trimmed = jobType.trim();
  return JOB_TYPE_ALIASES[trimmed] ?? trimmed;
}

export function jobTypeCode(jobType: string | null | undefined): string | null {
  const normalized = normalizeJobType(jobType);
  if (!normalized) return null;
  return JOB_TYPE_CODES[normalized] ?? null;
}
