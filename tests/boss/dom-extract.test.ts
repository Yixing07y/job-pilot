// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  detectGreetSuccess,
  detectRiskSignal,
  extractJobCards,
  extractJobDetail,
  findGreetButton,
} from '@/boss/dom-extract';

function fixture(name: string): Document {
  const path = join(process.cwd(), 'tests/fixtures/boss', name);
  return new DOMParser().parseFromString(readFileSync(path, 'utf8'), 'text/html');
}

describe('BOSS DOM extraction', () => {
  it('extracts job cards with normalized fields', () => {
    const doc = fixture('search.html');
    const cards = extractJobCards(doc, 'search');
    expect(cards).toHaveLength(2);
    expect(cards[0]).toMatchObject({
      jobId: 'job-1',
      title: 'Java 后端开发工程师',
      company: '甲公司',
      salaryText: '15-25K·14薪',
      city: '杭州·西湖区',
      experienceText: '1-3年',
      educationText: '本科',
      jobType: '全职',
      hrName: '张三',
      hrActiveDays: 0,
      bossContacted: false,
      source: 'search',
      url: 'https://www.zhipin.com/job_detail/job-1.html',
    });
    expect(cards[1]).toMatchObject({
      jobId: 'job-2',
      bossContacted: true,
      hrActiveDays: 3,
      jobType: '全职',
    });
  });

  it('extracts full job details with JD hash', () => {
    const doc = fixture('detail.html');
    const card = extractJobCards(fixture('search.html'), 'search')[0]!;
    const detail = extractJobDetail(doc, card, 1234);
    expect(detail).not.toBeNull();
    expect(detail?.title).toBe('Java 后端开发工程师');
    expect(detail?.jd).toContain('Spring Boot');
    expect(detail?.experienceText).toBe('1-3年');
    expect(detail?.educationText).toBe('本科');
    expect(detail?.jobType).toBe('全职');
    expect(detail?.hrActiveDays).toBe(0);
    expect(detail?.jdHash).toHaveLength(16);
    expect(detail?.fetchedAt).toBe(1234);
  });

  it('returns null when detail DOM is absent or JD is empty', () => {
    const card = extractJobCards(fixture('search.html'), 'search')[0]!;
    expect(extractJobDetail(fixture('search.html'), card, 1234)).toBeNull();
  });

  it('detects captcha, rate limit and login signals', () => {
    expect(detectRiskSignal(fixture('risk.html'))?.code).toBe('captcha');
    const rate = new DOMParser().parseFromString('<p>操作过于频繁，请稍后再试</p>', 'text/html');
    expect(detectRiskSignal(rate)?.code).toBe('rate_limit');
    const login = new DOMParser().parseFromString('<p>请先登录</p>', 'text/html');
    expect(detectRiskSignal(login)?.code).toBe('login_required');
    expect(detectRiskSignal(fixture('detail.html'))).toBeNull();
  });

  it('finds greet button and detects success state', () => {
    const doc = fixture('detail.html');
    const button = findGreetButton(doc);
    expect(button?.textContent?.trim()).toBe('立即沟通');
    expect(detectGreetSuccess(doc, 'job-1').success).toBe(false);
    if (button) button.textContent = '继续沟通';
    expect(detectGreetSuccess(doc, 'job-1')).toMatchObject({ success: true });
  });
});
