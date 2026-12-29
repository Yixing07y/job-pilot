import type {
  AdapterSelfCheck,
  GreetOutcome,
  JobCard,
  JobDetail,
  RecommendCategory,
  RecommendQuery,
  RiskSignal,
  SearchQuery,
} from '@/core/types';

export class RiskControlError extends Error {
  constructor(
    readonly code: RiskSignal['code'],
    message: string,
  ) {
    super(message);
    this.name = 'RiskControlError';
  }
}

export class AdapterSelfCheckError extends Error {
  constructor(readonly issues: string[]) {
    super(`BOSS 页面自检失败：${issues.join('；')}`);
    this.name = 'AdapterSelfCheckError';
  }
}

export interface SearchScanOptions {
  excludeJobIds?: string[];
}

export interface RecommendScanOptions extends SearchScanOptions {
  category?: RecommendCategory;
  query?: RecommendQuery;
}

export interface BossAdapter {
  selfCheck(): Promise<AdapterSelfCheck>;
  search(query: SearchQuery, maxCandidates: number, options?: SearchScanOptions): Promise<JobCard[]>;
  scanRecommend(maxCandidates: number, options?: RecommendScanOptions): Promise<JobCard[]>;
  getRecommendCategories?(): Promise<RecommendCategory[]>;
  getDetail(card: JobCard): Promise<JobDetail>;
  getDetailOnJobPage?(card: JobCard): Promise<JobDetail>;
  greet(job: JobDetail): Promise<GreetOutcome>;
  detectRisk(): Promise<RiskSignal | null>;
}
