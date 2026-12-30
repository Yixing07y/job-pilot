import { PROMPT_VERSION } from '@/core/constants';
import { DEFAULT_SETTINGS } from '@/core/defaults';
import { addCompanyTitleContact, checkDedupe, type DedupeContext } from '@/core/dedupe';
import { coarseRejectReason } from '@/core/coarse-filter';
import { hashText } from '@/core/hash';
import { companyTitleKeyFor, hrKeyFor } from '@/core/normalize';
import {
  buildRecommendQueries,
  buildSearchQueries,
  pickSearchKeyword,
} from '@/core/search-plan';
import type {
  AbilityProfileRecord,
  AppSettings,
  CriteriaRecord,
  JobCard,
  JobDetail,
  JobRecord,
  RecommendCategory,
  RunControl,
  RunItem,
  RunProgressEvent,
  RunRecord,
  SearchQuery,
} from '@/core/types';
import { RiskControlError, type BossAdapter } from '@/boss/adapter';
import type { Repositories } from '@/storage/repositories';
import type { EvaluationService } from './evaluation-service';

export interface ScreeningDeps {
  adapter: BossAdapter;
  evaluation: EvaluationService;
  repos: Repositories;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  random?: () => number;
  onProgress?: (event: RunProgressEvent) => void;
  deliverQueueItem?: (queueItemId: string) => Promise<void>;
}

export class ScreeningService {
  constructor(private readonly deps: ScreeningDeps) {}

  async run(
    run: RunRecord,
    ability: AbilityProfileRecord,
    criteria: CriteriaRecord,
    settings: AppSettings,
    control: RunControl = { stopped: false },
  ): Promise<void> {
    const { adapter, evaluation, repos, now, sleep, onProgress } = this.deps;
    const ctx: DedupeContext = await repos.buildDedupeContext({
      profileId: run.profileId,
      companyTitleWindowDays: settings.dedupe.companyTitleWindowDays,
      abilityVersion: ability.version,
      criteriaVersion: criteria.version,
      promptVersion: PROMPT_VERSION,
    });
    const processed = new Set<string>();
    const cap = settings.safety.candidateCapPerRun;
    const needsCompanyMeta =
      (criteria.data.companySizes ?? []).length > 0 ||
      (criteria.data.financingStages ?? []).length > 0 ||
      (criteria.data.industries ?? []).length > 0;
    let candidatesEntered = 0;
    let consecutiveDetailErrors = 0;

    const persist = async (): Promise<void> => {
      await repos.saveRun(run);
      onProgress?.({
        runId: run.id,
        phase: run.phase,
        status: run.status,
        counters: { ...run.counters },
        currentJob: run.currentJob ?? null,
      });
    };

    const markFiltered = async (card: JobCard, reason: string): Promise<void> => {
      ctx.filteredJobIds.add(card.jobId);
      await repos.saveFilteredJob({
        profileId: run.profileId,
        jobId: card.jobId,
        criteriaVersion: criteria.version,
        reason,
      });
    };

    const excludeJobIds = (): string[] => [
      ...ctx.appliedJobIds,
      ...ctx.activeJobIds,
      ...ctx.evaluatedJobIds,
      ...ctx.filteredJobIds,
      ...processed,
    ];

    const recordItem = async (
      card: JobCard,
      stage: RunItem['stage'],
      outcome: RunItem['outcome'],
      reason: string,
    ): Promise<void> => {
      await repos.saveRunItem({
        id: `${run.id}:${card.jobId}`,
        runId: run.id,
        jobId: card.jobId,
        title: card.title,
        company: card.company,
        url: card.url,
        ...(card.source ? { source: card.source } : {}),
        ...(card.sourceKeyword ? { sourceKeyword: card.sourceKeyword } : {}),
        ...(card.sourceCondition ? { sourceCondition: card.sourceCondition } : {}),
        stage,
        outcome,
        reason,
        createdAt: now(),
      });
    };

    const processCard = async (card: JobCard): Promise<boolean> => {
      if (control.stopped || run.status !== 'running') return false;
      if (processed.has(card.jobId)) return true;
      if (
        ctx.appliedJobIds.has(card.jobId) ||
        ctx.activeJobIds.has(card.jobId) ||
        ctx.evaluatedJobIds.has(card.jobId) ||
        ctx.filteredJobIds.has(card.jobId)
      ) {
        processed.add(card.jobId);
        return true;
      }
      processed.add(card.jobId);
      run.counters.collected += 1;

      if (card.bossContacted) {
        const hrKey = hrKeyFor(card);
        const companyTitleKey = companyTitleKeyFor(card.company, card.title);
        if (hrKey) {
          await repos.recordContactedHr({
            hrKey,
            company: card.company,
            hrName: card.hrName,
            hrId: card.hrId,
            jobId: card.jobId,
            companyTitleKey,
            source: 'boss_observed',
            contactedAt: now(),
          });
          ctx.contactedHrKeys.add(hrKey);
          addCompanyTitleContact(ctx, companyTitleKey, now());
        }
        run.counters.coarseRejected += 1;
        await markFiltered(card, 'BOSS 显示已沟通');
        await recordItem(card, 'coarse', 'rejected', 'BOSS 显示已沟通');
        await persist();
        return true;
      }

      const dedupe = checkDedupe(card, ctx, now());
      if (dedupe.duplicate) {
        run.counters.coarseRejected += 1;
        const reason = dedupe.reason ?? '重复岗位';
        await markFiltered(card, reason);
        await recordItem(card, 'coarse', 'rejected', reason);
        await persist();
        return true;
      }

      const coarseReason = coarseRejectReason(card, criteria.data);
      if (coarseReason) {
        run.counters.coarseRejected += 1;
        await markFiltered(card, coarseReason);
        await recordItem(card, 'coarse', 'rejected', coarseReason);
        await persist();
        return true;
      }

      if (candidatesEntered >= cap) return false;
      candidatesEntered += 1;
      run.currentJob = {
        jobId: card.jobId,
        title: card.title,
        company: card.company,
        city: card.city,
        salaryText: card.salaryText,
        stage: 'screening',
      };

      let detail: JobDetail | null = null;
      let lastDetailError: unknown = null;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const fetched =
            (this.deps.deliverQueueItem || needsCompanyMeta) && adapter.getDetailOnJobPage
              ? await adapter.getDetailOnJobPage(card)
              : await adapter.getDetail(card);
          detail = { ...fetched, jdHash: fetched.jdHash || hashText(fetched.jd) };
          break;
        } catch (error) {
          if (error instanceof RiskControlError) throw error;
          lastDetailError = error;
          if (attempt === 0) await sleep(500);
        }
      }
      if (!detail) {
        consecutiveDetailErrors += 1;
        run.counters.detailErrors += 1;
        await recordItem(
          card,
          'detail',
          'error',
          lastDetailError instanceof Error ? lastDetailError.message : '获取岗位详情失败',
        );
        await persist();
        if (consecutiveDetailErrors >= 3) {
          const reason =
            lastDetailError instanceof Error ? lastDetailError.message : '未知原因';
          throw new Error(`连续获取岗位详情失败，已暂停：${reason}`);
        }
        return true;
      }
      consecutiveDetailErrors = 0;
      if (control.stopped) return false;

      if (detail.bossContacted) {
        const hrKey = hrKeyFor(detail);
        const companyTitleKey = companyTitleKeyFor(detail.company, detail.title);
        if (hrKey) {
          await repos.recordContactedHr({
            hrKey,
            company: detail.company,
            hrName: detail.hrName,
            hrId: detail.hrId,
            jobId: detail.jobId,
            companyTitleKey,
            source: 'boss_observed',
            contactedAt: now(),
          });
          ctx.contactedHrKeys.add(hrKey);
          addCompanyTitleContact(ctx, companyTitleKey, now());
        }
        run.counters.coarseRejected += 1;
        await recordItem(card, 'coarse', 'rejected', 'BOSS 显示已沟通');
        await persist();
        return true;
      }

      const detailWithSource: JobDetail = {
        ...detail,
        source: card.source,
        ...(card.sourceKeyword ? { sourceKeyword: card.sourceKeyword } : {}),
        ...(card.sourceCondition ? { sourceCondition: card.sourceCondition } : {}),
      };
      const jobRecord: JobRecord = {
        ...detailWithSource,
        detail: detailWithSource,
        discoveredAt: now(),
      };
      await repos.upsertJob(jobRecord);

      const detailHrKey = hrKeyFor(detail);
      const sameHrContacted =
        dedupe.sameHrContacted || (detailHrKey ? ctx.contactedHrKeys.has(detailHrKey) : false);
      const outcome = await evaluation.evaluate({
        profileId: run.profileId,
        jobId: card.jobId,
        detail,
        ability,
        criteria,
        sameHrContacted,
      });
      if (control.stopped) return false;
      let queuedItemId: string | null = null;

      if (outcome.status === 'hard_gate_rejected') {
        run.counters.hardGateRejected += 1;
        await recordItem(card, 'hard_gate', 'rejected', outcome.reason);
      } else if (outcome.status === 'ai_error') {
        run.counters.aiErrors += 1;
        await recordItem(card, 'ai', 'error', outcome.reason);
      } else if (outcome.status === 'rejected') {
        run.counters.aiRejected += 1;
        await recordItem(card, 'ai', 'rejected', outcome.reason);
      } else if (outcome.decision.queueTarget === 'manual') {
        const added = await repos.addManualFollowup({
          jobId: card.jobId,
          profileId: run.profileId,
          evaluationId: outcome.record.id,
          reason: outcome.reason || '已与该 HR 沟通，需手动跟进',
        });
        if (added) {
          run.counters.manualFollowup += 1;
          ctx.activeJobIds.add(card.jobId);
          await recordItem(card, 'manual', 'manual_followup', outcome.reason);
          await repos.addLog({
            level: 'warn',
            category: 'queue',
            message: `需手动跟进：${card.title} · ${card.company}；${outcome.reason || '已与该 HR 沟通'}`,
            runId: run.id,
            jobId: card.jobId,
          });
        } else {
          run.counters.coarseRejected += 1;
          await recordItem(card, 'coarse', 'rejected', '已存在需手动跟进记录');
        }
      } else {
        const added = await repos.addQueueItem({
          jobId: card.jobId,
          profileId: run.profileId,
          fromRunId: run.id,
          evaluationId: outcome.record.id,
        });
        if (added) {
          run.counters.queued += 1;
          queuedItemId = added.id;
          ctx.activeJobIds.add(card.jobId);
          await recordItem(card, 'queue', 'queued', outcome.reason);
          const score = outcome.record.ai?.score;
          await repos.addLog({
            level: 'success',
            category: 'queue',
            message: `加入待投队列：${card.title} · ${card.company}${score != null ? `（匹配分 ${score}）` : ''}`,
            runId: run.id,
            jobId: card.jobId,
          });
        } else {
          run.counters.coarseRejected += 1;
          await recordItem(card, 'coarse', 'rejected', '已在队列中');
        }
      }
      await persist();
      if (
        queuedItemId &&
        this.deps.deliverQueueItem &&
        !control.stopped &&
        run.status === 'running'
      ) {
        await this.deps.deliverQueueItem(queuedItemId);
      }
      return true;
    };

    let recommendCategoriesLoaded = false;
    let recommendCategories: Array<RecommendCategory | null> = [];
    let recommendCategoryCursor = 0;
    const exhaustedRecommendCategories = new Set<number>();
    let recommendExhausted = false;
    const recommendQueries = buildRecommendQueries(criteria.data);
    let recommendQueryCursor = 0;
    const exhaustedRecommendQueries = new Set<number>();

    const loadRecommendCategories = async (): Promise<void> => {
      if (recommendCategoriesLoaded) return;
      recommendCategoriesLoaded = true;
      const categories = adapter.getRecommendCategories
        ? await adapter.getRecommendCategories()
        : [];
      const ordered = [
        ...categories.filter((category) => !category.isDefault),
        ...categories.filter((category) => category.isDefault),
      ];
      recommendCategories = ordered.length > 0 ? ordered : [null];
    };

    const takeRecommendBatch = async (limit: number): Promise<JobCard[]> => {
      while (exhaustedRecommendQueries.size < recommendQueries.length) {
        const total = recommendQueries.length;
        const slot = recommendQueryCursor % total;
        recommendQueryCursor = (slot + 1) % total;
        if (exhaustedRecommendQueries.has(slot)) continue;
        const query = recommendQueries[slot]!;
        const exclude = excludeJobIds();
        const excludeSet = new Set(exclude);
        const cards = await adapter.scanRecommend(limit, { excludeJobIds: exclude, query });
        const fresh = cards.filter((card) => !excludeSet.has(card.jobId));
        if (fresh.length > 0) return fresh;
        exhaustedRecommendQueries.add(slot);
      }
      await loadRecommendCategories();
      if (recommendExhausted || recommendCategories.length === 0) return [];
      const total = recommendCategories.length;
      for (let attempt = 0; attempt < total; attempt += 1) {
        const slot = recommendCategoryCursor % total;
        recommendCategoryCursor = (slot + 1) % total;
        if (exhaustedRecommendCategories.has(slot)) continue;
        const category = recommendCategories[slot]!;
        const exclude = excludeJobIds();
        const excludeSet = new Set(exclude);
        const cards = await adapter.scanRecommend(limit, {
          excludeJobIds: exclude,
          ...(category ? { category } : {}),
        });
        const fresh = cards.filter((card) => !excludeSet.has(card.jobId));
        if (fresh.length > 0) return fresh;
        exhaustedRecommendCategories.add(slot);
      }
      recommendExhausted = true;
      return [];
    };

    if (run.source === 'search') {
      const keyword = pickSearchKeyword(criteria.data, this.deps.random ?? Math.random);
      const queries = keyword ? buildSearchQueries(criteria.data, { keyword }) : [];
      for (let index = 0; index < queries.length; index += 1) {
        if (control.stopped || run.status !== 'running' || candidatesEntered >= cap) break;
        const query = queries[index]!;
        const remainingQueries = queries.length - index;
        const remainingCandidates = cap - candidatesEntered;
        const queryCandidateLimit = Math.max(1, Math.ceil(remainingCandidates / remainingQueries));
        const enteredAtStart = candidatesEntered;
        const cards = await adapter.search(query, queryCandidateLimit, {
          excludeJobIds: excludeJobIds(),
        });
        for (const card of cards) {
          if (!(await processCard(card))) break;
          if (candidatesEntered - enteredAtStart >= queryCandidateLimit) break;
          if (control.stopped || run.status !== 'running' || candidatesEntered >= cap) break;
        }
        run.checkpoint = { queryIndex: index, keywordIndex: index };
        await persist();
      }
    }

    if (run.source === 'both') {
      const batchSize = Math.max(
        1,
        Math.floor(settings.safety.sourceBatchSize || DEFAULT_SETTINGS.safety.sourceBatchSize),
      );
      const random = this.deps.random ?? Math.random;
      const searchQueries = buildSearchQueries(criteria.data);
      const exhaustedQueries = new Set<string>();
      const queryKey = (query: SearchQuery): string =>
        `${query.keyword}|${query.city}|${query.jobType ?? ''}`;

      const processBatch = async (cards: JobCard[]): Promise<void> => {
        for (const card of cards) {
          if (!(await processCard(card))) break;
          if (control.stopped || run.status !== 'running' || candidatesEntered >= cap) break;
        }
        await persist();
      };

      const takeSearchBatch = async (limit: number): Promise<JobCard[]> => {
        while (!control.stopped && run.status === 'running' && candidatesEntered < cap) {
          const available = searchQueries.filter(
            (query) => !exhaustedQueries.has(queryKey(query)),
          );
          if (available.length === 0) return [];
          const index = Math.min(
            available.length - 1,
            Math.max(0, Math.floor(random() * available.length)),
          );
          const query = available[index]!;
          const exclude = excludeJobIds();
          const excludeSet = new Set(exclude);
          const cards = await adapter.search(query, limit, { excludeJobIds: exclude });
          const fresh = cards.filter((card) => !excludeSet.has(card.jobId));
          if (fresh.length > 0) {
            const queryIndex = searchQueries.indexOf(query);
            run.checkpoint = { queryIndex, keywordIndex: queryIndex };
            return fresh;
          }
          exhaustedQueries.add(queryKey(query));
        }
        return [];
      };

      while (!control.stopped && run.status === 'running' && candidatesEntered < cap) {
        const searchDone =
          searchQueries.length === 0 || exhaustedQueries.size >= searchQueries.length;
        if (searchDone && recommendExhausted) break;
        if (!searchDone) {
          const searchLimit = Math.max(1, Math.min(batchSize, cap - candidatesEntered));
          const searchCards = await takeSearchBatch(searchLimit);
          if (searchCards.length > 0) await processBatch(searchCards);
        }
        if (control.stopped || run.status !== 'running' || candidatesEntered >= cap) break;
        if (!recommendExhausted) {
          const recommendLimit = Math.max(1, Math.min(batchSize, cap - candidatesEntered));
          const recommendCards = await takeRecommendBatch(recommendLimit);
          if (recommendCards.length > 0) await processBatch(recommendCards);
        }
      }
    }

    if (
      !control.stopped &&
      run.status === 'running' &&
      candidatesEntered < cap &&
      run.source === 'recommend'
    ) {
      const batchSize = Math.max(
        1,
        Math.floor(settings.safety.sourceBatchSize || DEFAULT_SETTINGS.safety.sourceBatchSize),
      );
      while (!control.stopped && run.status === 'running' && candidatesEntered < cap) {
        const limit = Math.max(1, Math.min(batchSize, cap - candidatesEntered));
        const cards = await takeRecommendBatch(limit);
        if (cards.length === 0) break;
        for (const card of cards) {
          if (!(await processCard(card))) break;
          if (control.stopped || run.status !== 'running' || candidatesEntered >= cap) break;
        }
        await persist();
      }
    }

    await persist();
  }
}
