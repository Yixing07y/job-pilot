// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  greetJobInPage,
  listRecommendCategories,
  openDetailInPage,
  scanCurrentList,
} from '@/boss/content-actions';
import type { JobCard, JobDetail } from '@/core/types';

function fixture(name: string): Document {
  const path = join(process.cwd(), 'tests/fixtures/boss', name);
  return new DOMParser().parseFromString(readFileSync(path, 'utf8'), 'text/html');
}

function card(): JobCard {
  return {
    jobId: 'job-1',
    title: 'Java 后端开发工程师',
    company: '甲公司',
    hrName: '张三',
    url: 'https://www.zhipin.com/job_detail/job-1.html',
    source: 'search',
    tags: ['1-3年', '本科', '全职'],
  };
}

function detail(): JobDetail {
  return {
    ...card(),
    jd: '负责 Java 后端开发',
    jdHash: 'hash',
    fetchedAt: 1,
    url: 'https://www.zhipin.com/job_detail/job-1.html',
  };
}

describe('content actions', () => {
  it('scans list cards with scrolling until no new cards appear', async () => {
    const doc = fixture('search.html');
    const result = await scanCurrentList(doc, 'search', {
      maxCandidates: 10,
      wait: async () => undefined,
      scrollToBottom: () => undefined,
      maxNoNewRounds: 2,
    });
    expect(result.jobs.map((job) => job.jobId)).toEqual(['job-1', 'job-2']);
    expect(result.reachedEnd).toBe(true);
    expect(result.risk).toBeNull();
  });

  it('stops at maxCandidates', async () => {
    const doc = fixture('search.html');
    const result = await scanCurrentList(doc, 'search', {
      maxCandidates: 1,
      wait: async () => undefined,
      scrollToBottom: () => undefined,
    });
    expect(result.jobs).toHaveLength(1);
    expect(result.reachedEnd).toBe(false);
  });

  it('skips excluded job ids and keeps scanning until it collects enough new cards', async () => {
    const doc = fixture('search.html');
    const result = await scanCurrentList(doc, 'search', {
      maxCandidates: 1,
      excludeJobIds: ['job-1'],
      wait: async () => undefined,
      scrollToBottom: () => undefined,
    });
    expect(result.jobs.map((job) => job.jobId)).toEqual(['job-2']);
    expect(result.reachedEnd).toBe(false);

    const noneLeft = await scanCurrentList(doc, 'search', {
      maxCandidates: 10,
      excludeJobIds: ['job-1', 'job-2'],
      wait: async () => undefined,
      scrollToBottom: () => undefined,
      maxNoNewRounds: 2,
    });
    expect(noneLeft.jobs).toEqual([]);
    expect(noneLeft.reachedEnd).toBe(true);
  });

  it('returns risk signal and partial results immediately', async () => {
    const doc = fixture('risk.html');
    const result = await scanCurrentList(doc, 'search', {
      maxCandidates: 10,
      wait: async () => undefined,
      scrollToBottom: () => undefined,
    });
    expect(result.risk?.code).toBe('captcha');
    expect(result.jobs).toEqual([]);
  });

  it('lists recommend category tabs with the default tab and specific categories', () => {
    const doc = fixture('recommend-categories.html');
    expect(listRecommendCategories(doc)).toEqual([
      { index: 0, label: '推荐', isDefault: true },
      { index: 1, label: '后端开发(深圳)', isDefault: false },
      { index: 2, label: 'Java(深圳)', isDefault: false },
    ]);
  });

  it('clicks the selected recommend category and scans its refreshed cards', async () => {
    const doc = fixture('recommend-categories.html');
    const tabs = Array.from(doc.querySelectorAll<HTMLElement>('.synthesis, .expect-item'));
    tabs[1]?.addEventListener('click', () => {
      tabs.forEach((tab) => tab.classList.remove('active'));
      tabs[1]?.classList.add('active');
      const list = doc.querySelector('.job-list-box');
      if (list) {
        list.innerHTML = `
          <li class="job-card-box">
            <a href="/job_detail/rec-backend-1.html" class="job-name">后端分类岗位一</a>
            <div class="job-info"><ul class="tag-list"><li>1-3年</li><li>本科</li><li>全职</li></ul></div>
            <div class="job-area">深圳·南山区</div>
            <div class="company-name">丙公司</div>
          </li>`;
      }
    });
    const result = await scanCurrentList(doc, 'recommend', {
      maxCandidates: 5,
      categoryIndex: 1,
      wait: async () => undefined,
      scrollToBottom: () => undefined,
    });
    expect(result.jobs.map((job) => job.jobId)).toEqual(['rec-backend-1']);
    expect(tabs[1]?.classList.contains('active')).toBe(true);
  });

  it('returns already-open matching detail without clicking', async () => {
    const doc = fixture('detail.html');
    const result = await openDetailInPage(doc, card(), {
      now: () => 100,
      wait: async () => undefined,
    });
    expect(result.detail?.jd).toContain('Spring Boot');
    expect(result.risk).toBeNull();
  });

  it('extracts detail directly from a standalone job detail page', async () => {
    const doc = fixture('real-detail.html');
    const result = await openDetailInPage(
      doc,
      {
        ...card(),
        jobId: 'real-job-1',
        title: 'Java 后端开发工程师',
        company: '示例公司',
        city: '北京',
        url: 'https://www.zhipin.com/job_detail/real-job-1.html',
      },
      {
        now: () => 1,
        wait: async () => undefined,
      },
    );
    expect(result.detail?.jd).toContain('负责 Java 后端服务开发');
    expect(result.detail?.company).toBe('示例公司');
    expect(result.risk).toBeNull();
  });

  it('extracts a standalone job detail page by matching the URL job id', async () => {
    const doc = fixture('real-detail-page.html');
    Object.defineProperty(doc, 'defaultView', {
      configurable: true,
      value: {
        location: {
          href: 'https://www.zhipin.com/job_detail/real-page-1.html?ka=breadcrumb',
        },
      },
    });
    const result = await openDetailInPage(
      doc,
      {
        ...card(),
        jobId: 'real-page-1',
        title: 'Java 后端开发工程师',
        company: '示例公司',
        city: '北京',
        url: 'https://www.zhipin.com/job_detail/real-page-1.html',
      },
      {
        now: () => 1,
        wait: async () => undefined,
      },
    );
    expect(result.detail?.jd).toContain('Java 后端服务开发');
    expect(result.detail?.company).toBe('示例公司');
    expect(result.detail?.salaryText).toBe('250-300元/天');
    expect(result.risk).toBeNull();
  });

  it('clicks a job card and waits for detail content', async () => {
    const doc = new DOMParser().parseFromString(
      `<div id="wrap">
        <a class="job-card-wrapper" href="/job_detail/job-1.html"><span class="job-name">Java 后端开发工程师</span></a>
        <div class="detail-slot"></div>
      </div>`,
      'text/html',
    );
    const link = doc.querySelector('.job-card-wrapper');
    link?.addEventListener('click', () => {
      const slot = doc.querySelector('.detail-slot');
      if (slot) {
        slot.innerHTML = `<div class="job-detail-box">
          <span class="job-name">Java 后端开发工程师</span>
          <div class="job-sec-text">负责 Java 后端服务开发。</div>
        </div>`;
      }
    });
    let clock = 0;
    const result = await openDetailInPage(doc, card(), {
      now: () => clock,
      wait: async () => {
        clock += 1;
      },
      timeoutMs: 5,
      pollMs: 1,
    });
    expect(result.detail?.jd).toBe('负责 Java 后端服务开发。');
  });

  it('does not reuse a detail panel from a different job with the same title', async () => {
    const doc = new DOMParser().parseFromString(
      `<div id="wrap">
        <a class="job-card-wrapper" href="/job_detail/job-a.html">
          <span class="job-name">Java开发工程师</span><span class="company-name">A公司</span>
        </a>
        <a class="job-card-wrapper" href="/job_detail/job-b.html">
          <span class="job-name">Java开发工程师</span><span class="company-name">B公司</span>
        </a>
        <div class="job-detail-box">
          <span class="job-name">Java开发工程师</span>
          <span class="company-name">B公司</span>
          <div class="job-sec-text">B 公司的 JD</div>
        </div>
      </div>`,
      'text/html',
    );
    const linkA = doc.querySelector('a[href="/job_detail/job-a.html"]');
    linkA?.addEventListener('click', () => {
      const box = doc.querySelector('.job-detail-box');
      if (box) {
        box.innerHTML =
          '<span class="job-name">Java开发工程师</span><span class="company-name">A公司</span><div class="job-sec-text">A 公司的 JD</div>';
      }
    });
    let clock = 0;
    const cardA: JobCard = {
      ...card(),
      jobId: 'job-a',
      title: 'Java开发工程师',
      company: 'A公司',
      url: 'https://www.zhipin.com/job_detail/job-a.html',
    };
    const result = await openDetailInPage(doc, cardA, {
      now: () => clock,
      wait: async () => {
        clock += 1;
      },
      timeoutMs: 5,
      pollMs: 1,
    });
    expect(result.detail?.company).toBe('A公司');
    expect(result.detail?.jd).toBe('A 公司的 JD');
  });

  it('greets successfully when button changes to 继续沟通', async () => {
    const doc = fixture('detail.html');
    const button = doc.querySelector('.op-btn-chat');
    button?.addEventListener('click', () => {
      if (button) button.textContent = '继续沟通';
    });
    let clock = 0;
    const outcome = await greetJobInPage(doc, detail(), {
      now: () => clock,
      wait: async () => {
        clock += 1;
      },
      timeoutMs: 5,
      pollMs: 1,
    });
    expect(outcome.result.status).toBe('applied');
    expect(outcome.risk).toBeNull();
  });

  it('returns failed for already contacted or missing button, and unknown when unconfirmed', async () => {
    const already = fixture('detail.html');
    const button = already.querySelector('.op-btn-chat');
    if (button) button.textContent = '继续沟通';
    const alreadyOutcome = await greetJobInPage(already, detail(), {
      now: () => 0,
      wait: async () => undefined,
    });
    expect(alreadyOutcome.result).toMatchObject({ status: 'failed', errorCode: 'ALREADY_CONTACTED' });

    const missing = new DOMParser().parseFromString('<div id="wrap"></div>', 'text/html');
    const missingOutcome = await greetJobInPage(missing, detail(), {
      now: () => 0,
      wait: async () => undefined,
    });
    expect(missingOutcome.result).toMatchObject({ status: 'failed', errorCode: 'BUTTON_NOT_FOUND' });

    const uncertain = fixture('detail.html');
    let clock = 0;
    const uncertainOutcome = await greetJobInPage(uncertain, detail(), {
      now: () => clock,
      wait: async () => {
        clock += 1;
      },
      timeoutMs: 3,
      pollMs: 1,
    });
    expect(uncertainOutcome.result).toMatchObject({ status: 'unknown', errorCode: 'UNCERTAIN' });
  });

  it('refuses to click greet when the current URL is not the target job detail', async () => {
    const doc = fixture('detail.html');
    Object.defineProperty(doc, 'defaultView', {
      configurable: true,
      value: { location: { href: 'https://www.zhipin.com/web/geek/jobs' } },
    });
    const outcome = await greetJobInPage(doc, detail(), {
      now: () => 0,
      wait: async () => undefined,
    });
    expect(outcome.result).toMatchObject({ status: 'failed', errorCode: 'PAGE_MISMATCH' });
  });
});
