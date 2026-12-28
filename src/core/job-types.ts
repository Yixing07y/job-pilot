export const JOB_TYPE_CODES: Record<string, string> = {
  全职: '1901',
  实习: '1902',
  兼职: '1903',
};

export function jobTypeCode(jobType: string | null | undefined): string | null {
  if (!jobType) return null;
  return JOB_TYPE_CODES[jobType.trim()] ?? null;
}
