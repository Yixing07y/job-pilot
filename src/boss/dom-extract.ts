import { hashText } from '@/core/hash';
import { parseActiveDays } from '@/core/normalize';
import type { JobCard, JobDetail, JobSource, RiskSignal } from '@/core/types';
import { SELECTORS } from './selectors';

function textOf(element: Element | null | undefined): string {
  return readableText(element).replace(/\s+/g, ' ').trim();
}

function normalizeLines(text: string): string {
  return text
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function readableText(element: Element | null | undefined): string {
  if (!element) return '';
  const htmlElement = element as HTMLElement;
  if (typeof htmlElement.innerText === 'string' && htmlElement.innerText.trim()) {
    return normalizeLines(htmlElement.innerText);
  }
  const clone = element.cloneNode(true) as Element;
  clone.querySelectorAll('style, script, [hidden], [aria-hidden="true"]').forEach((node) => node.remove());
  clone.querySelectorAll<HTMLElement>('[style]').forEach((node) => {
    const style = (node.getAttribute('style') ?? '').toLowerCase();
    if (/display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0/.test(style)) node.remove();
  });
  return normalizeLines(clone.textContent ?? '');
}

function salaryTextOf(element: Element | null | undefined): string | undefined {
  const text = textOf(element);
  if (!text) return undefined;
  if (/[\uE000-\uF8FF]/.test(text)) return undefined;
  return text;
}

function textsOf(elements: NodeListOf<Element>): string[] {
  return Array.from(elements)
    .map((element) => textOf(element))
    .filter(Boolean);
}

function rootText(root: ParentNode): string {
  const documentElement = (root as Document).documentElement;
  return documentElement?.textContent ?? root.textContent ?? '';
}

function pickExperience(tags: string[]): string | undefined {
  return tags.find((tag) =>
    /(经验不限|应届|在校|\d+\s*年以内|\d+\s*[-–—~至到]\s*\d+\s*年|\d+\s*年以上)/.test(tag),
  );
}

function pickEducation(tags: string[]): string | undefined {
  return tags.find((tag) => /(学历不限|本科|硕士|博士|大专|高中|中专)/.test(tag));
}

function pickJobType(tags: string[]): string | null {
  return tags.find((tag) => /^(全职|实习|兼职)$/.test(tag.trim())) ?? null;
}

export function extractJobCards(root: ParentNode, source: JobSource): JobCard[] {
  const cards: JobCard[] = [];
  const seen = new Set<string>();
  for (const element of Array.from(root.querySelectorAll<HTMLElement>(SELECTORS.jobCard))) {
    const link = element.matches(SELECTORS.cardLink)
      ? element
      : element.querySelector<HTMLAnchorElement>(SELECTORS.cardLink);
    if (!link) continue;
    const href = link.getAttribute('href') ?? '';
    const match = href.match(/job_detail\/([^/?#]+)\.html/);
    const jobId = match?.[1];
    if (!jobId || seen.has(jobId)) continue;
    const title =
      textOf(
        element.querySelector(SELECTORS.cardTitle) ??
          element.querySelector(SELECTORS.cardTitleFallback),
      ) || textOf(link);
    if (!title) continue;
    const tags = textsOf(element.querySelectorAll(SELECTORS.cardTags));
    const activeText = textOf(element.querySelector(SELECTORS.cardHrActive));
    const fullText = element.textContent ?? '';
    const bossContacted =
      element.getAttribute('data-contact') === '1' || /已沟通|继续沟通/.test(fullText);

    cards.push({
      jobId,
      title,
      company: textOf(element.querySelector(SELECTORS.cardCompany)),
      hrName: textOf(element.querySelector(SELECTORS.cardHrName)) || undefined,
      salaryText: salaryTextOf(element.querySelector(SELECTORS.cardSalary)),
      city: textOf(element.querySelector(SELECTORS.cardArea)) || undefined,
      experienceText: pickExperience(tags),
      educationText: pickEducation(tags),
      activeText: activeText || undefined,
      hrActiveDays: parseActiveDays(activeText),
      tags,
      jobType: pickJobType(tags),
      bossContacted,
      url: new URL(href, 'https://www.zhipin.com').toString(),
      source,
    });
    seen.add(jobId);
  }
  return cards;
}

export function extractDetailCompany(root: ParentNode, fallback = ''): string {
  const element = root.querySelector(SELECTORS.detailCompany);
  if (!element) return fallback;
  const firstLine = readableText(element).split('\n')[0] ?? '';
  const name = firstLine.split('·')[0]?.trim() ?? '';
  return name || fallback;
}

export function extractDetailHrName(root: ParentNode): string | undefined {
  const element = root.querySelector(SELECTORS.detailHrName);
  if (!element) return undefined;
  const firstLine = readableText(element).split('\n')[0] ?? '';
  const name = firstLine.replace(/\s*在线\s*$/, '').trim();
  return name || undefined;
}

export function extractJobDetail(root: ParentNode, card: JobCard, now: number): JobDetail | null {
  const container = root.querySelector(SELECTORS.detailRoot);
  if (!container) return null;
  const jd =
    readableText(container.querySelector(SELECTORS.detailJd)) ||
    readableText(root.querySelector(SELECTORS.detailJd));
  if (!jd) return null;
  const tags = textsOf(container.querySelectorAll(SELECTORS.detailTags));
  const activeText = textOf(container.querySelector(SELECTORS.detailHrActive)) || card.activeText;
  const greetButton = container.querySelector(SELECTORS.greetButton);
  const greetText = textOf(greetButton);
  const detailSalary = salaryTextOf(container.querySelector(SELECTORS.detailSalary));
  return {
    ...card,
    title:
      textOf(
        container.querySelector(SELECTORS.detailTitle) ??
          container.querySelector(SELECTORS.detailTitleFallback),
      ) || card.title,
    company: extractDetailCompany(container, card.company),
    salaryText: detailSalary ?? card.salaryText,
    city: textOf(container.querySelector(SELECTORS.detailCity)) || card.city,
    location: readableText(container.querySelector(SELECTORS.detailAddress)) || card.city,
    experienceText: pickExperience(tags) ?? card.experienceText,
    educationText: pickEducation(tags) ?? card.educationText,
    jobType: pickJobType(tags) ?? card.jobType ?? null,
    activeText: activeText || undefined,
    hrActiveDays: parseActiveDays(activeText) ?? card.hrActiveDays ?? null,
    hrName: extractDetailHrName(container) || card.hrName,
    tags: tags.length > 0 ? tags : card.tags,
    bossContacted: card.bossContacted || /继续沟通|已沟通/.test(greetText),
    jd,
    jdHash: hashText(jd),
    fetchedAt: now,
  };
}

export function findGreetButton(root: ParentNode): HTMLElement | null {
  return root.querySelector<HTMLElement>(SELECTORS.greetButton);
}

export function detectGreetSuccess(
  root: ParentNode,
  _jobId: string,
): { success: boolean; evidence: string } {
  const button = findGreetButton(root);
  const text = textOf(button);
  if (text.includes('继续沟通') || text.includes('已沟通')) {
    return { success: true, evidence: `按钮状态：${text}` };
  }
  return { success: false, evidence: text ? `按钮状态：${text}` : '未找到打招呼按钮' };
}

export function detectRiskSignal(root: ParentNode, url?: string): RiskSignal | null {
  if (url && /\/web\/passport\/.*verify/i.test(url)) {
    return {
      code: 'captcha',
      message: '检测到 BOSS 安全验证，请人工完成验证后再继续',
    };
  }
  const isVisible = (element: Element): boolean => {
    const view = element.ownerDocument?.defaultView;
    let current: Element | null = element;
    while (current) {
      if (current.hasAttribute('hidden') || current.getAttribute('aria-hidden') === 'true') {
        return false;
      }
      if (/display\s*:\s*none|visibility\s*:\s*hidden/i.test(current.getAttribute('style') ?? '')) {
        return false;
      }
      const style = view?.getComputedStyle(current);
      if (style && (style.display === 'none' || style.visibility === 'hidden')) {
        return false;
      }
      current = current.parentElement;
    }
    return true;
  };
  const findVisible = (selector: string): Element | null => {
    for (const element of Array.from(root.querySelectorAll(selector))) {
      if (isVisible(element)) return element;
    }
    return null;
  };

  const captchaElement = findVisible(SELECTORS.captchaRisk);
  if (captchaElement) {
    return {
      code: 'captcha',
      message: `检测到安全验证页面：${textOf(captchaElement) || '验证页面'}`,
    };
  }
  if (findVisible(SELECTORS.loginRisk)) {
    return { code: 'login_required', message: 'BOSS 登录已失效，请重新登录' };
  }
  const body = (root as Document).body;
  const container = body ?? (root as unknown as Element);
  const text = readableText(container);
  if (/操作过于频繁|访问过于频繁|请求过于频繁/.test(text)) {
    return { code: 'rate_limit', message: '检测到操作频繁提示，请暂停后人工确认' };
  }
  if (/请先登录|登录已失效|重新登录/.test(text) || (url && /\/web\/user|\/login/.test(url))) {
    return { code: 'login_required', message: 'BOSS 登录已失效，请重新登录' };
  }
  return null;
}
