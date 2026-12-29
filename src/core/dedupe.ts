import type { JobCard } from './types';
import { companyTitleKeyFor, hrKeyFor } from './normalize';

export interface CompanyTitleContact {
  key: string;
  contactedAt: number;
}

export interface DedupeContext {
  appliedJobIds: Set<string>;
  activeJobIds: Set<string>;
  evaluatedJobIds: Set<string>;
  filteredJobIds: Set<string>;
  contactedHrKeys: Set<string>;
  contactedCompanyTitles: CompanyTitleContact[];
  companyTitleWindowDays: number;
}

export interface DedupeResult {
  duplicate: boolean;
  reason: string | null;
  sameHrContacted: boolean;
  hrKey: string | null;
}

export function isWithinContactWindow(contactedAt: number, now: number, windowDays: number): boolean {
  if (windowDays <= 0) return true;
  return now - contactedAt < windowDays * 24 * 60 * 60 * 1000;
}

export function addCompanyTitleContact(ctx: DedupeContext, key: string, contactedAt: number): void {
  const existing = ctx.contactedCompanyTitles.find((item) => item.key === key);
  if (existing) {
    existing.contactedAt = Math.max(existing.contactedAt, contactedAt);
    return;
  }
  ctx.contactedCompanyTitles.push({ key, contactedAt });
}

export function checkDedupe(job: JobCard, ctx: DedupeContext, now: number): DedupeResult {
  const hrKey = hrKeyFor(job);
  const sameHrContacted = hrKey ? ctx.contactedHrKeys.has(hrKey) : false;

  if (ctx.appliedJobIds.has(job.jobId)) {
    return { duplicate: true, reason: `岗位 ID 已投递或结果未知：${job.jobId}`, sameHrContacted, hrKey };
  }
  if (ctx.activeJobIds.has(job.jobId)) {
    return { duplicate: true, reason: `岗位 ID 已在队列或需手动跟进：${job.jobId}`, sameHrContacted, hrKey };
  }
  if (ctx.evaluatedJobIds.has(job.jobId)) {
    return { duplicate: true, reason: `岗位 ID 在当前条件下已评估：${job.jobId}`, sameHrContacted, hrKey };
  }
  if (ctx.filteredJobIds.has(job.jobId)) {
    return { duplicate: true, reason: `岗位 ID 在历史条件下已过滤：${job.jobId}`, sameHrContacted, hrKey };
  }
  if (job.bossContacted) {
    return { duplicate: true, reason: `BOSS 显示已沟通：${job.title}`, sameHrContacted, hrKey };
  }

  const key = companyTitleKeyFor(job.company, job.title);
  const contacted = ctx.contactedCompanyTitles.find(
    (item) => item.key === key && isWithinContactWindow(item.contactedAt, now, ctx.companyTitleWindowDays),
  );
  if (contacted) {
    return { duplicate: true, reason: `同公司同岗位在去重窗口内：${job.company} / ${job.title}`, sameHrContacted, hrKey };
  }

  return { duplicate: false, reason: null, sameHrContacted, hrKey };
}
