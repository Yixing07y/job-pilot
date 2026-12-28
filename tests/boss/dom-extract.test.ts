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

  it('detects the BOSS daily greeting limit message as daily_limit', () => {
    const dailyLimit = new DOMParser().parseFromString(
      '<p>今日沟通次数已达上限，请明日再试</p>',
      'text/html',
    );
    expect(detectRiskSignal(dailyLimit)?.code).toBe('daily_limit');
  });

  it('detects the BOSS security verification URL as a captcha risk', () => {
    const doc = fixture('detail.html');
    expect(
      detectRiskSignal(
        doc,
        'https://www.zhipin.com/web/passport/zp/verify.html?callbackUrl=https%3A%2F%2Fwww.zhipin.com%2Fweb%2Fgeek%2Fjobs',
      ),
    ).toMatchObject({ code: 'captcha' });
  });

  it('ignores hidden login prompts and script text on a logged-in page', () => {
    const doc = new DOMParser().parseFromString(
      `<body>
        <div class="user-nav">李逸星</div>
        <script>var msg = '请先登录';</script>
        <div style="display:none">请先登录</div>
        <div class="login-dialog" style="display:none">登录</div>
      </body>`,
      'text/html',
    );
    expect(detectRiskSignal(doc, 'https://www.zhipin.com/web/geek/jobs')).toBeNull();
  });

  it('classifies a visible login dialog as login_required', () => {
    const doc = new DOMParser().parseFromString(
      '<div class="login-dialog">请先登录</div>',
      'text/html',
    );
    expect(detectRiskSignal(doc, 'https://www.zhipin.com/web/geek/jobs')?.code).toBe(
      'login_required',
    );
  });

  it('finds greet button and detects success state', () => {
    const doc = fixture('detail.html');
    const button = findGreetButton(doc);
    expect(button?.textContent?.trim()).toBe('立即沟通');
    expect(detectGreetSuccess(doc, 'job-1').success).toBe(false);
    if (button) button.textContent = '继续沟通';
    expect(detectGreetSuccess(doc, 'job-1')).toMatchObject({ success: true });
  });

  it('extracts the real BOSS list structure with company/location and sanitized salary', () => {
    const doc = fixture('real-search.html');
    const cards = extractJobCards(doc, 'search');
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      jobId: 'real-job-1',
      title: 'Java 后端开发工程师',
      company: '示例公司',
      city: '北京·朝阳区·望京',
      experienceText: '3-5年',
      educationText: '本科',
      salaryText: undefined,
      hrName: undefined,
      hrActiveDays: null,
    });
  });

  it('extracts the real BOSS detail structure including clean JD, company, HR and online status', () => {
    const doc = fixture('real-detail.html');
    const card = extractJobCards(fixture('real-search.html'), 'search')[0]!;
    const detail = extractJobDetail(doc, card, 1);
    expect(detail).not.toBeNull();
    expect(detail?.company).toBe('示例公司');
    expect(detail?.hrName).toBe('王女士');
    expect(detail?.hrActiveDays).toBe(0);
    expect(detail?.city).toBe('北京');
    expect(detail?.jd).toContain('负责 Java 后端服务开发');
    expect(detail?.jd).toContain('3-5年经验');
    expect(detail?.jd).not.toContain('BOSS直聘');
    expect(detail?.jd).not.toContain('.noise');
  });

  it('extracts the standalone BOSS job detail page without reading similar-job companies', () => {
    const doc = fixture('real-detail-page.html');
    const card = extractJobCards(fixture('real-search.html'), 'search')[0]!;
    const detail = extractJobDetail(
      doc,
      {
        ...card,
        jobId: 'real-page-1',
        title: 'Java 后端开发工程师',
        company: '示例公司',
        experienceText: undefined,
        city: '北京',
        url: 'https://www.zhipin.com/job_detail/real-page-1.html',
      },
      1,
    );
    expect(detail).not.toBeNull();
    expect(detail).toMatchObject({
      title: 'Java 后端开发工程师',
      company: '示例公司',
      salaryText: '250-300元/天',
      city: '北京',
      educationText: '本科',
      hrName: '王女士',
      hrActiveDays: 0,
      experienceText: undefined,
      location: '北京朝阳区示例大厦',
    });
    expect(detail?.jd).toContain('Java 后端服务开发');
    expect(detail?.jd).not.toContain('公司介绍');
    expect(detail?.jd).not.toContain('BOSS直聘');
  });

  it('extracts company size, financing stage, industry and active labels from cards', () => {
    const cards = extractJobCards(fixture('search-meta.html'), 'search');
    expect(cards).toHaveLength(2);
    expect(cards[0]).toMatchObject({
      jobId: 'job-meta-1',
      companySize: '20-99人',
      financingStage: 'A轮',
      industry: '互联网',
      activeText: '近半年活跃',
      hrActiveDays: 180,
    });
    expect(cards[1]).toMatchObject({
      jobId: 'job-meta-2',
      companySize: '1000-9999人',
      financingStage: '已上市',
      industry: '人工智能',
      activeText: '3日内活跃',
      hrActiveDays: 3,
    });
  });

  it('prefers detailed active time over online tag and extracts detail company tags', () => {
    const doc = fixture('detail-meta.html');
    const card = extractJobCards(fixture('search-meta.html'), 'search')[0]!;
    const detail = extractJobDetail(doc, card, 1);
    expect(detail).not.toBeNull();
    expect(detail).toMatchObject({
      activeText: '近半年活跃',
      hrActiveDays: 180,
      companySize: '20-99人',
      financingStage: 'A轮',
      industry: '互联网',
      hrName: '王女士',
    });
  });
});
