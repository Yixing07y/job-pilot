import type { BossAdapter } from './adapter';
import { RiskControlError } from './adapter';
import type {
  AdapterSelfCheck,
  GreetOutcome,
  JobCard,
  JobDetail,
  RecommendCategory,
  RiskSignal,
  SearchQuery,
} from '@/core/types';
import { recommendSourceMeta, searchSourceMeta } from '@/core/job-source';
import type { RecommendScanOptions, SearchScanOptions } from './adapter';
import type {
  ContentDataMap,
  ContentRequest,
  RpcResult,
} from '@/messaging/protocol';
import { buildRecommendUrl, buildSearchUrl } from './search-urls';

export interface TabApi {
  ensureTab(): Promise<number>;
  navigate(tabId: number, url: string): Promise<void>;
  send(tabId: number, request: ContentRequest): Promise<RpcResult<unknown>>;
}

export class BossTabAdapter implements BossAdapter {
  private tabId: number | null = null;

  constructor(private readonly tabs: TabApi) {}

  private async getTabId(): Promise<number> {
    if (this.tabId == null) {
      this.tabId = await this.tabs.ensureTab();
    }
    return this.tabId;
  }

  private async call<T>(request: ContentRequest): Promise<T> {
    const tabId = await this.getTabId();
    const result = await this.tabs.send(tabId, request);
    if (!result.ok) throw new Error(result.error);
    return result.data as T;
  }

  private throwIfRisk(risk: RiskSignal | null): void {
    if (risk) throw new RiskControlError(risk.code, risk.message);
  }

  async selfCheck(): Promise<AdapterSelfCheck> {
    return this.call<ContentDataMap['selfCheck']>({ command: 'selfCheck' });
  }

  async search(
    query: SearchQuery,
    maxCandidates: number,
    options?: SearchScanOptions,
  ): Promise<JobCard[]> {
    const tabId = await this.getTabId();
    await this.tabs.navigate(tabId, buildSearchUrl(query));
    const request = {
      command: 'scanList' as const,
      source: 'search' as const,
      maxCandidates,
      ...(options?.excludeJobIds?.length ? { excludeJobIds: options.excludeJobIds } : {}),
    };
    const data = await this.call<ContentDataMap['scanList']>(request);
    this.throwIfRisk(data.risk);
    const meta = searchSourceMeta(query);
    return data.jobs.map((job) => ({ ...job, ...meta }));
  }

  async scanRecommend(maxCandidates: number, options?: RecommendScanOptions): Promise<JobCard[]> {
    const tabId = await this.getTabId();
    await this.tabs.navigate(tabId, buildRecommendUrl(options?.query));
    const request = {
      command: 'scanList' as const,
      source: 'recommend' as const,
      maxCandidates,
      ...(options?.excludeJobIds?.length ? { excludeJobIds: options.excludeJobIds } : {}),
      ...(options?.category ? { categoryIndex: options.category.index } : {}),
    };
    const data = await this.call<ContentDataMap['scanList']>(request);
    this.throwIfRisk(data.risk);
    const meta = recommendSourceMeta(options?.category);
    return data.jobs.map((job) => ({ ...job, ...meta }));
  }

  async getRecommendCategories(): Promise<RecommendCategory[]> {
    const tabId = await this.getTabId();
    await this.tabs.navigate(tabId, buildRecommendUrl());
    const data = await this.call<ContentDataMap['recommendCategories']>({
      command: 'recommendCategories',
    });
    return [
      ...data.categories.filter((category) => !category.isDefault),
      ...data.categories.filter((category) => category.isDefault),
    ];
  }

  async getDetail(card: JobCard): Promise<JobDetail> {
    const data = await this.call<ContentDataMap['extractDetail']>({ command: 'extractDetail', card });
    this.throwIfRisk(data.risk);
    if (!data.detail) {
      throw new Error(data.reason ?? '未能获取岗位详情');
    }
    return data.detail;
  }

  async getDetailOnJobPage(card: JobCard): Promise<JobDetail> {
    const tabId = await this.getTabId();
    await this.tabs.navigate(tabId, card.url);
    const data = await this.call<ContentDataMap['extractDetail']>({ command: 'extractDetail', card });
    this.throwIfRisk(data.risk);
    if (!data.detail) {
      throw new Error(data.reason ?? '未能获取岗位详情');
    }
    return data.detail;
  }

  async greet(job: JobDetail): Promise<GreetOutcome> {
    const tabId = await this.getTabId();
    await this.tabs.navigate(tabId, job.url);
    const data = await this.call<ContentDataMap['greet']>({ command: 'greet', job });
    return data;
  }

  async detectRisk(): Promise<RiskSignal | null> {
    const data = await this.call<ContentDataMap['detectRisk']>({ command: 'detectRisk' });
    return data.risk;
  }
}
