import { hashText } from '@/core/hash';
import { parseActiveDays } from '@/core/normalize';
import type { JobCard, JobDetail, JobSource, RiskSignal } from '@/core/types';
import { resolveCompanyMeta } from './filter-options';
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

function queryFirst(root: ParentNode, selectorList: string): Element | null {
  for (const selector of selectorList.split(',').map((item) => item.trim())) {
    const element = root.querySelector(selector);
    if (element) return element;
  }
  return null;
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

const ACTIVE_LABEL_SOURCE =
  '刚刚活跃|今日活跃|今天活跃|昨日活跃|昨天活跃|本周活跃|两周内活跃|\\d+\\s*(?:日|天)内活跃|\\d+\\s*周内活跃|本月活跃|近一个月活跃|1个月内活跃|近半年活跃|半年前活跃|较久未活跃|长期未活跃';
const ACTIVE_LABEL_RE = new RegExp(`(${ACTIVE_LABEL_SOURCE})`);
const TRAILING_ACTIVE_LABEL_RE = new RegExp(`(?:\\s*(?:(?:${ACTIVE_LABEL_SOURCE})|在线))+$`);

function activeTextFromText(text: string): string | undefined {
  const normalized = text.replace(/\s+/g, ' ').trim();
  const match = normalized.match(ACTIVE_LABEL_RE);
  if (match?.[1]) return match[1].replace(/\s+/g, '');
  if (/(?:^|\s)在线(?=$|\s)/.test(normalized)) return '在线';
  return undefined;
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
    const activeText =
      textOf(element.querySelector(SELECTORS.cardHrActive)) || activeTextFromText(textOf(element)) || '';
    const companyMeta = resolveCompanyMeta(
      textsOf(element.querySelectorAll(SELECTORS.cardCompanyTags)),
    );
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
      ...companyMeta,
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
  for (const selector of SELECTORS.detailCompany.split(',').map((item) => item.trim())) {
    const element = root.querySelector(selector);
    if (!element) continue;
    const firstLine = readableText(element).split('\n')[0] ?? '';
    const name = firstLine.split('·')[0]?.trim() ?? '';
    if (name) return name;
  }
  return fallback;
}

export function extractDetailHrName(root: ParentNode): string | undefined {
  const element = queryFirst(root, SELECTORS.detailHrName);
  if (!element) return undefined;
  const firstLine = readableText(element).split('\n')[0] ?? '';
  const name = firstLine.replace(TRAILING_ACTIVE_LABEL_RE, '').trim();
  return name || undefined;
}

export function extractJobDetail(root: ParentNode, card: JobCard, now: number): JobDetail | null {
  const container = root.querySelector(SELECTORS.detailRoot);
  if (!container) return null;
  const standalone = container.classList.contains('job-detail');
  const jd =
    readableText(container.querySelector(SELECTORS.detailJd)) ||
    readableText(root.querySelector(SELECTORS.detailJd));
  if (!jd) return null;
  const tags = standalone ? [] : textsOf(container.querySelectorAll(SELECTORS.detailTags));
  const activeElement =
    queryFirst(standalone ? root : container, SELECTORS.detailHrActive) ??
    queryFirst(root, SELECTORS.detailHrActive);
  const activeText =
    textOf(activeElement) ||
    activeTextFromText(textOf(root.querySelector(SELECTORS.detailBossInfo))) ||
    activeTextFromText(textOf(container)) ||
    card.activeText ||
    undefined;
  const companyMeta = resolveCompanyMeta(
    textsOf(root.querySelectorAll(SELECTORS.detailCompanyTags)),
  );
  const greetButton =
    queryFirst(standalone ? root : container, SELECTORS.greetButton) ??
    queryFirst(root, SELECTORS.greetButton);
  const greetText = textOf(greetButton);
  const detailSalary = standalone
    ? salaryTextOf(root.querySelector(SELECTORS.detailPageSalary))
    : salaryTextOf(container.querySelector(SELECTORS.detailSalary));
  const titleElement = standalone
    ? root.querySelector(SELECTORS.detailPageTitle) ?? root.querySelector(SELECTORS.detailTitle)
    : container.querySelector(SELECTORS.detailTitle) ??
      container.querySelector(SELECTORS.detailTitleFallback) ??
      root.querySelector(SELECTORS.detailPageTitle);
  const degreeText = standalone ? textOf(root.querySelector(SELECTORS.detailPageDegree)) : '';
  return {
    ...card,
    title: textOf(titleElement) || card.title,
    company: standalone
      ? extractDetailCompany(root, card.company)
      : extractDetailCompany(container, card.company) || extractDetailCompany(root, ''),
    salaryText: detailSalary ?? card.salaryText,
    city:
      (standalone
        ? textOf(root.querySelector(SELECTORS.detailPageCity))
        : textOf(container.querySelector(SELECTORS.detailCity))) || card.city,
    location:
      readableText(
        (standalone ? root : container).querySelector(SELECTORS.detailAddress) ??
          root.querySelector(SELECTORS.detailAddress),
      ) || card.city,
    experienceText: pickExperience(tags) ?? card.experienceText,
    educationText: pickEducation(tags) ?? (degreeText || undefined) ?? card.educationText,
    jobType: pickJobType(tags) ?? card.jobType ?? null,
    activeText: activeText || undefined,
    hrActiveDays: parseActiveDays(activeText) ?? card.hrActiveDays ?? null,
    companySize: companyMeta.companySize ?? card.companySize,
    financingStage: companyMeta.financingStage ?? card.financingStage,
    industry: companyMeta.industry ?? card.industry,
    hrName:
      extractDetailHrName(standalone ? root : container) ||
      extractDetailHrName(root) ||
      card.hrName,
    tags: tags.length > 0 ? tags : card.tags,
    bossContacted:
      card.bossContacted ||
      /继续沟通|已沟通/.test(greetText) ||
      greetButton?.getAttribute('data-isfriend') === 'true',
    jd,
    jdHash: hashText(jd),
    fetchedAt: now,
  };
}

export function findGreetButton(root: ParentNode): HTMLElement | null {
  return queryFirst(root, SELECTORS.greetButton) as HTMLElement | null;
}

export function detectGreetSuccess(
  root: ParentNode,
  _jobId: string,
): { success: boolean; evidence: string } {
  const button = findGreetButton(root);
  const text = textOf(button);
  if (
    text.includes('继续沟通') ||
    text.includes('已沟通') ||
    button?.getAttribute('data-isfriend') === 'true'
  ) {
    return { success: true, evidence: `按钮状态：${text || '已沟通'}` };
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
  if (
    /(今日|当天|每日)[^。！\n]{0,20}(沟通|打招呼|投递)[^。！\n]{0,12}(上限|用完|达到)|沟通次数已达上限|今日次数已用完|明日再试|明天再试/.test(
      text,
    )
  ) {
    return {
      code: 'daily_limit',
      message: 'BOSS 今日投递/沟通次数已达上限，任务已自动暂停，请明日再试',
    };
  }
  if (/操作过于频繁|访问过于频繁|请求过于频繁/.test(text)) {
    return { code: 'rate_limit', message: '检测到操作频繁提示，请暂停后人工确认' };
  }
  if (/请先登录|登录已失效|重新登录/.test(text) || (url && /\/web\/user|\/login/.test(url))) {
    return { code: 'login_required', message: 'BOSS 登录已失效，请重新登录' };
  }
  return null;
}
