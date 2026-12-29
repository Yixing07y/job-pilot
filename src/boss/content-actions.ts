import type {
  GreetOutcome,
  JobCard,
  JobDetail,
  JobSource,
  RecommendCategory,
  RiskSignal,
} from '@/core/types';
import {
  detectGreetSuccess,
  detectRiskSignal,
  extractDetailCompany,
  extractJobCards,
  extractJobDetail,
  findGreetButton,
} from './dom-extract';
import { SELECTORS } from './selectors';

function documentUrl(doc: Document): string | undefined {
  return doc.defaultView?.location?.href;
}

function pageJobId(doc: Document): string | null {
  const href = documentUrl(doc) ?? '';
  return href.match(/\/job_detail\/([^/?#]+)\.html/)?.[1] ?? null;
}

function normalize(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export interface ScanListOptions {
  maxCandidates: number;
  excludeJobIds?: string[];
  categoryIndex?: number;
  scrollToTop?: () => void;
  wait: (ms: number) => Promise<void>;
  scrollToBottom: () => void;
  maxNoNewRounds?: number;
  scrollDelayMs?: number;
}

export interface ScanListResult {
  jobs: JobCard[];
  reachedEnd: boolean;
  risk: RiskSignal | null;
}

function recommendCategoryElements(doc: Document): HTMLElement[] {
  return Array.from(
    doc.querySelectorAll<HTMLElement>(SELECTORS.recommendCategoryTab),
  ).filter((element) => (element.textContent ?? '').replace(/\s+/g, ' ').trim().length > 0);
}

export function listRecommendCategories(doc: Document): RecommendCategory[] {
  return recommendCategoryElements(doc).map((element, index) => ({
    index,
    label: (element.textContent ?? '').replace(/\s+/g, ' ').trim(),
    isDefault: element.classList.contains('synthesis'),
  }));
}

function jobListSignature(doc: Document): string {
  return Array.from(doc.querySelectorAll(SELECTORS.jobCard))
    .map((element) => {
      const link = element.matches(SELECTORS.cardLink)
        ? element
        : element.querySelector(SELECTORS.cardLink);
      return link?.getAttribute('href') ?? element.textContent?.slice(0, 40) ?? '';
    })
    .join('|');
}

async function selectRecommendCategory(
  doc: Document,
  categoryIndex: number,
  wait: (ms: number) => Promise<void>,
  timeoutMs = 6000,
): Promise<void> {
  const target = recommendCategoryElements(doc)[categoryIndex];
  if (!target || target.classList.contains('active')) return;
  const before = jobListSignature(doc);
  target.click();
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (target.classList.contains('active') && jobListSignature(doc) !== before) return;
    await wait(200);
  }
}

export async function scanCurrentList(
  doc: Document,
  source: JobSource,
  options: ScanListOptions,
): Promise<ScanListResult> {
  const seen = new Map<string, JobCard>();
  const limit = Math.max(1, options.maxCandidates);
  const excluded = new Set(options.excludeJobIds ?? []);
  const maxNoNewRounds = options.maxNoNewRounds ?? 2;
  let noNewRounds = 0;

  if (source === 'recommend' && options.categoryIndex != null) {
    options.scrollToTop?.();
    await selectRecommendCategory(doc, options.categoryIndex, options.wait);
    options.scrollToTop?.();
  }

  for (let round = 0; round < 200; round += 1) {
    const risk = detectRiskSignal(doc, documentUrl(doc));
    if (risk) {
      return { jobs: [...seen.values()], reachedEnd: false, risk };
    }
    const cards = extractJobCards(doc, source);
    let added = 0;
    for (const card of cards) {
      if (!excluded.has(card.jobId) && !seen.has(card.jobId)) {
        seen.set(card.jobId, card);
        added += 1;
      }
    }
    if (seen.size >= limit) {
      return { jobs: [...seen.values()].slice(0, limit), reachedEnd: false, risk: null };
    }
    if (added === 0) noNewRounds += 1;
    else noNewRounds = 0;
    if (noNewRounds >= maxNoNewRounds) {
      return { jobs: [...seen.values()], reachedEnd: true, risk: null };
    }
    options.scrollToBottom();
    await options.wait(options.scrollDelayMs ?? 500);
  }
  return { jobs: [...seen.values()], reachedEnd: false, risk: null };
}

export interface DetailOptions {
  now: () => number;
  wait: (ms: number) => Promise<void>;
  timeoutMs?: number;
  pollMs?: number;
}

export interface DetailActionResult {
  detail: JobDetail | null;
  reason?: string;
  risk: RiskSignal | null;
}

function findCardElement(doc: Document, jobId: string): HTMLElement | null {
  for (const link of Array.from(doc.querySelectorAll<HTMLAnchorElement>(SELECTORS.cardLink))) {
    if ((link.getAttribute('href') ?? '').includes(jobId)) {
      return link.closest<HTMLElement>(SELECTORS.jobCard) ?? link;
    }
  }
  return null;
}

function detailPanelMatchesCard(doc: Document, card: JobCard): boolean {
  const container = doc.querySelector(SELECTORS.detailRoot);
  if (!container) return false;
  if (container.classList.contains('job-detail')) {
    const currentJobId = pageJobId(doc);
    if (currentJobId) return currentJobId === card.jobId;
    const title = normalize(
      doc.querySelector(SELECTORS.detailPageTitle)?.textContent ?? '',
    ).toLowerCase();
    return !title || title === normalize(card.title).toLowerCase();
  }
  const title = normalize(container.querySelector(SELECTORS.detailTitle)?.textContent ?? '').toLowerCase();
  const company = normalize(extractDetailCompany(container)).toLowerCase();
  if (!title || title !== normalize(card.title).toLowerCase()) return false;
  if (card.company && company && company !== normalize(card.company).toLowerCase()) return false;
  return true;
}

export async function openDetailInPage(
  doc: Document,
  card: JobCard,
  options: DetailOptions,
): Promise<DetailActionResult> {
  const initialRisk = detectRiskSignal(doc, documentUrl(doc));
  if (initialRisk) {
    return { detail: null, reason: initialRisk.message, risk: initialRisk };
  }

  if (detailPanelMatchesCard(doc, card)) {
    const existing = extractJobDetail(doc, card, options.now());
    if (existing) return { detail: existing, risk: null };
  }

  const target = findCardElement(doc, card.jobId);
  if (!target) {
    return { detail: null, reason: '未找到岗位卡片', risk: null };
  }
  target.click();

  const timeoutMs = options.timeoutMs ?? 10000;
  const pollMs = options.pollMs ?? 250;
  const deadline = options.now() + timeoutMs;
  while (options.now() <= deadline) {
    const risk = detectRiskSignal(doc, documentUrl(doc));
    if (risk) return { detail: null, reason: risk.message, risk };
    if (detailPanelMatchesCard(doc, card)) {
      const detail = extractJobDetail(doc, card, options.now());
      if (detail) return { detail, risk: null };
    }
    await options.wait(pollMs);
  }
  return { detail: null, reason: '获取岗位详情超时', risk: detectRiskSignal(doc, documentUrl(doc)) };
}

export interface GreetOptions {
  now: () => number;
  wait: (ms: number) => Promise<void>;
  timeoutMs?: number;
  pollMs?: number;
}

export async function greetJobInPage(
  doc: Document,
  job: JobDetail,
  options: GreetOptions,
): Promise<GreetOutcome> {
  const beforeRisk = detectRiskSignal(doc, documentUrl(doc));
  if (beforeRisk) {
    return {
      result: { status: 'failed', evidence: beforeRisk.message, errorCode: beforeRisk.code },
      risk: beforeRisk,
    };
  }
  const href = documentUrl(doc);
  if (href) {
    const pageJobId = href.match(/\/job_detail\/([^/?#]+)\.html/)?.[1];
    if (!pageJobId || pageJobId !== job.jobId) {
      return {
        result: {
          status: 'failed',
          evidence: '当前页面不是目标岗位详情页，未点击打招呼',
          errorCode: 'PAGE_MISMATCH',
        },
        risk: null,
      };
    }
  }
  const button = findGreetButton(doc);
  if (!button) {
    return {
      result: { status: 'failed', evidence: '未找到打招呼按钮', errorCode: 'BUTTON_NOT_FOUND' },
      risk: null,
    };
  }
  const beforeText = normalize(button.textContent ?? '');
  if (/继续沟通|已沟通/.test(beforeText) || button.getAttribute('data-isfriend') === 'true') {
    return {
      result: { status: 'failed', evidence: `岗位状态：${beforeText}`, errorCode: 'ALREADY_CONTACTED' },
      risk: null,
    };
  }

  button.click();
  const timeoutMs = options.timeoutMs ?? 8000;
  const pollMs = options.pollMs ?? 300;
  const deadline = options.now() + timeoutMs;
  while (options.now() <= deadline) {
    const risk = detectRiskSignal(doc, documentUrl(doc));
    if (risk) {
      return {
        result: { status: 'unknown', evidence: `点击后出现风控提示：${risk.message}`, errorCode: risk.code },
        risk,
      };
    }
    const success = detectGreetSuccess(doc, job.jobId);
    if (success.success) {
      return { result: { status: 'applied', evidence: success.evidence }, risk: null };
    }
    await options.wait(pollMs);
  }

  return {
    result: {
      status: 'unknown',
      evidence: '点击后未能确认招呼语是否发出，需人工核对',
      errorCode: 'UNCERTAIN',
    },
    risk: null,
  };
}
