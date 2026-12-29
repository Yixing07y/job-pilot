import { describe, expect, it, vi } from 'vitest';
import { BossTabAdapter, type TabApi } from '@/boss/background-adapter';
import { RiskControlError } from '@/boss/adapter';
import type { ContentRequest, RpcResult } from '@/messaging/protocol';
import type { JobCard, JobDetail } from '@/core/types';

const card: JobCard = {
  jobId: 'job-1',
  title: 'Java 后端开发工程师',
  company: '甲公司',
  hrId: 'hr-1',
  hrName: '张三',
  city: '杭州',
  url: 'https://www.zhipin.com/job_detail/job-1.html',
  source: 'search',
  tags: ['1-3年', '本科'],
};

const detail: JobDetail = {
  ...card,
  jd: '负责 Java 后端开发',
  jdHash: 'hash',
  fetchedAt: 1,
};

function tabsWith(responses: Partial<Record<ContentRequest['command'], RpcResult<unknown>>>) {
  const navigate = vi.fn(async (_tabId: number, _url: string) => undefined);
  const send = vi.fn(async (_tabId: number, request: ContentRequest): Promise<RpcResult<unknown>> => {
    return responses[request.command] ?? { ok: false, error: `no response for ${request.command}` };
  });
  const api: TabApi = {
    ensureTab: vi.fn(async () => 7),
    navigate,
    send,
  };
  return { api, navigate, send };
}

describe('BossTabAdapter', () => {
  it('navigates to search URL and returns scanned jobs', async () => {
    const { api, navigate, send } = tabsWith({
      scanList: { ok: true, data: { jobs: [card], reachedEnd: false, risk: null } },
    });
    const adapter = new BossTabAdapter(api);
    const jobs = await adapter.search({ keyword: 'Java 后端', city: '杭州', jobType: '全职' }, 10);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      ...card,
      source: 'search',
      sourceKeyword: 'Java 后端',
      sourceCondition: '杭州 · 全职',
    });
    expect(navigate).toHaveBeenCalledWith(7, expect.stringContaining('query=Java'));
    expect(navigate.mock.calls[0]?.[1]).toContain('city=101210100');
    expect(send).toHaveBeenCalledWith(7, { command: 'scanList', source: 'search', maxCandidates: 10 });
  });

  it('navigates to recommend page and scans recommendations', async () => {
    const { api, navigate, send } = tabsWith({
      scanList: { ok: true, data: { jobs: [card], reachedEnd: true, risk: null } },
    });
    const adapter = new BossTabAdapter(api);
    await adapter.scanRecommend(5);
    expect(navigate).toHaveBeenCalledWith(7, 'https://www.zhipin.com/web/geek/jobs');
    expect(send).toHaveBeenCalledWith(7, { command: 'scanList', source: 'recommend', maxCandidates: 5 });
  });

  it('reads recommend categories with specific tabs before the default feed', async () => {
    const { api, navigate, send } = tabsWith({
      recommendCategories: {
        ok: true,
        data: {
          categories: [
            { index: 0, label: '推荐', isDefault: true },
            { index: 1, label: '后端开发(深圳)', isDefault: false },
            { index: 2, label: 'Java(深圳)', isDefault: false },
          ],
        },
      },
    });
    const adapter = new BossTabAdapter(api);
    await expect(adapter.getRecommendCategories?.()).resolves.toEqual([
      { index: 1, label: '后端开发(深圳)', isDefault: false },
      { index: 2, label: 'Java(深圳)', isDefault: false },
      { index: 0, label: '推荐', isDefault: true },
    ]);
    expect(navigate).toHaveBeenCalledWith(7, 'https://www.zhipin.com/web/geek/jobs');
    expect(send).toHaveBeenCalledWith(7, { command: 'recommendCategories' });
  });

  it('selects a recommend category and annotates its cards with the category source', async () => {
    const { api, send } = tabsWith({
      scanList: { ok: true, data: { jobs: [card], reachedEnd: false, risk: null } },
    });
    const adapter = new BossTabAdapter(api);
    const jobs = await adapter.scanRecommend(5, {
      category: { index: 1, label: '后端开发(深圳)', isDefault: false },
    });
    expect(send).toHaveBeenCalledWith(7, {
      command: 'scanList',
      source: 'recommend',
      maxCandidates: 5,
      categoryIndex: 1,
    });
    expect(jobs[0]).toMatchObject({
      source: 'recommend',
      sourceCondition: '后端开发(深圳)',
    });
  });

  it('navigates to a natively filtered recommend URL when a recommend query is provided', async () => {
    const { api, navigate, send } = tabsWith({
      scanList: { ok: true, data: { jobs: [card], reachedEnd: false, risk: null } },
    });
    const adapter = new BossTabAdapter(api);
    const jobs = await adapter.scanRecommend(5, {
      query: {
        city: '杭州',
        jobType: '全职',
        experienceLabels: ['应届', '1-3年'],
        salaryRange: '10-20K',
        companySizes: ['100-499人'],
        industries: ['互联网'],
      },
    });
    const target = new URL(navigate.mock.calls[0]?.[1] as string);
    expect(target.searchParams.get('query')).toBeNull();
    expect(target.searchParams.get('city')).toBe('101210100');
    expect(target.searchParams.get('jobType')).toBe('1901');
    expect(target.searchParams.get('experience')).toBe('102,104');
    expect(target.searchParams.get('salary')).toBe('405');
    expect(target.searchParams.get('scale')).toBe('303');
    expect(target.searchParams.get('industry')).toBe('100020');
    expect(send).toHaveBeenCalledWith(7, {
      command: 'scanList',
      source: 'recommend',
      maxCandidates: 5,
    });
    expect(jobs[0]).toMatchObject({ source: 'recommend' });
  });

  it('passes excluded job ids to the list scanner', async () => {
    const { api, send } = tabsWith({
      scanList: { ok: true, data: { jobs: [card], reachedEnd: false, risk: null } },
    });
    const adapter = new BossTabAdapter(api);
    await adapter.search({ keyword: 'Java', city: '杭州', jobType: '全职' }, 10, {
      excludeJobIds: ['job-old'],
    });
    expect(send).toHaveBeenCalledWith(7, {
      command: 'scanList',
      source: 'search',
      maxCandidates: 10,
      excludeJobIds: ['job-old'],
    });
  });

  it('converts risk signals into RiskControlError', async () => {
    const { api } = tabsWith({
      scanList: { ok: true, data: { jobs: [], reachedEnd: false, risk: { code: 'captcha', message: '验证码' } } },
    });
    const adapter = new BossTabAdapter(api);
    await expect(
      adapter.search({ keyword: 'Java', city: '杭州', jobType: null }, 5),
    ).rejects.toBeInstanceOf(RiskControlError);
  });

  it('returns detail or throws with the adapter reason', async () => {
    const ok = tabsWith({
      extractDetail: { ok: true, data: { detail, risk: null } },
    });
    await expect(new BossTabAdapter(ok.api).getDetail(card)).resolves.toEqual(detail);

    const missing = tabsWith({
      extractDetail: { ok: true, data: { detail: null, reason: '获取岗位详情超时', risk: null } },
    });
    await expect(new BossTabAdapter(missing.api).getDetail(card)).rejects.toThrow('获取岗位详情超时');
  });

  it('navigates to the job detail page before extracting detail for streaming apply', async () => {
    const { api, navigate, send } = tabsWith({
      extractDetail: { ok: true, data: { detail, risk: null } },
    });
    const adapter = new BossTabAdapter(api);
    await expect(adapter.getDetailOnJobPage(card)).resolves.toEqual(detail);
    expect(navigate).toHaveBeenCalledWith(7, card.url);
    expect(send).toHaveBeenCalledWith(7, { command: 'extractDetail', card });
  });

  it('navigates to the stored job URL before greeting', async () => {
    const { api, navigate, send } = tabsWith({
      greet: {
        ok: true,
        data: {
          result: { status: 'applied', evidence: '按钮状态：继续沟通' },
          risk: null,
        },
      },
    });
    const adapter = new BossTabAdapter(api);
    const outcome = await adapter.greet(detail);
    expect(navigate).toHaveBeenCalledWith(7, detail.url);
    expect(send).toHaveBeenCalledWith(7, { command: 'greet', job: detail });
    expect(outcome.result.status).toBe('applied');
  });

  it('delegates selfCheck and detectRisk', async () => {
    const { api } = tabsWith({
      selfCheck: { ok: true, data: { ok: true, issues: [], url: 'https://www.zhipin.com/' } },
      detectRisk: { ok: true, data: { risk: null } },
    });
    const adapter = new BossTabAdapter(api);
    await expect(adapter.selfCheck()).resolves.toEqual({ ok: true, issues: [], url: 'https://www.zhipin.com/' });
    await expect(adapter.detectRisk()).resolves.toBeNull();
  });
});
