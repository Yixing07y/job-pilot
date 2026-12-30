import { PROMPT_VERSION } from '@/core/constants';
import { checkDedupe } from '@/core/dedupe';
import { newId } from '@/core/ids';
import { companyTitleKeyFor, hrKeyFor } from '@/core/normalize';
import type {
  AbilityProfileRecord,
  ApplicationAttempt,
  AppSettings,
  CriteriaRecord,
  QueueItem,
  QueueStatus,
  RunControl,
  RunItem,
  RunProgressEvent,
  RunRecord,
} from '@/core/types';
import { RiskControlError, type BossAdapter } from '@/boss/adapter';
import type { Repositories } from '@/storage/repositories';
import type { EvaluationInput, EvaluationOutcome } from './evaluation-service';
import { SafetyController } from './safety';

export interface DeliveryEvaluator {
  evaluate(input: EvaluationInput): Promise<EvaluationOutcome>;
}

export interface DeliveryDeps {
  adapter: Pick<BossAdapter, 'greet'>;
  repos: Repositories;
  evaluation: DeliveryEvaluator;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  random: () => number;
  onProgress?: (event: RunProgressEvent) => void;
}

export interface DeliverySession {
  deliverQueueItem(queueItemId: string): Promise<boolean>;
  drainPending(): Promise<void>;
}

function startOfLocalDay(timestamp: number): number {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

class DeliverySessionImpl implements DeliverySession {
  private safety: SafetyController | null = null;

  constructor(
    private readonly deps: DeliveryDeps,
    private readonly run: RunRecord,
    private readonly ability: AbilityProfileRecord,
    private readonly criteria: CriteriaRecord,
    private readonly settings: AppSettings,
    private readonly control: RunControl,
  ) {}

  private async ensureSafety(): Promise<SafetyController> {
    if (!this.safety) {
      const deliveredToday = await this.deps.repos.countDeliveredSince(
        startOfLocalDay(this.deps.now()),
      );
      this.safety = new SafetyController(
        this.settings.safety,
        {
          now: this.deps.now,
          sleep: this.deps.sleep,
          random: this.deps.random,
          signal: this.control.signal,
        },
        deliveredToday,
      );
    }
    return this.safety;
  }

  private async persist(): Promise<void> {
    await this.deps.repos.saveRun(this.run);
    this.deps.onProgress?.({
      runId: this.run.id,
      phase: this.run.phase,
      status: this.run.status,
      counters: { ...this.run.counters },
      currentJob: this.run.currentJob ?? null,
    });
  }

  private async recordItem(
    job: {
      jobId: string;
      title: string;
      company: string;
      url?: string;
      source?: RunItem['source'];
      sourceKeyword?: string;
      sourceCondition?: string;
    },
    stage: RunItem['stage'],
    outcome: RunItem['outcome'],
    reason: string,
  ): Promise<void> {
    await this.deps.repos.saveRunItem({
      id: `${this.run.id}:${job.jobId}`,
      runId: this.run.id,
      jobId: job.jobId,
      title: job.title,
      company: job.company,
      ...(job.url ? { url: job.url } : {}),
      ...(job.source ? { source: job.source } : {}),
      ...(job.sourceKeyword ? { sourceKeyword: job.sourceKeyword } : {}),
      ...(job.sourceCondition ? { sourceCondition: job.sourceCondition } : {}),
      stage,
      outcome,
      reason,
      createdAt: this.deps.now(),
    });
  }

  private async deliverItem(item: QueueItem): Promise<boolean> {
    const { adapter, repos, evaluation, now } = this.deps;
    if (this.control.stopped || this.run.status !== 'running') return false;
    const safety = await this.ensureSafety();
    const gate = safety.canDeliver();
    if (!gate.allowed) {
      this.run.phase = gate.autoPause ? 'boss_limit_reached' : 'limit_reached';
      this.run.error = gate.reason;
      if (gate.autoPause) {
        this.run.status = 'paused';
        await repos.addLog({
          level: 'warn',
          category: 'risk',
          message: `${gate.reason}`,
          runId: this.run.id,
        });
      }
      await this.persist();
      return false;
    }

    const job = await repos.getJob(item.jobId);
    if (!job?.detail) {
      await repos.updateQueueItemStatus(item.id, 'failed');
      this.run.counters.failed += 1;
      await this.recordItem(
        { jobId: item.jobId, title: job?.title ?? '', company: job?.company ?? '' },
        'queue',
        'failed',
        '岗位详情不存在，无法投递',
      );
      await this.persist();
      return true;
    }

    let evaluationRecord = await repos.getEvaluation(item.evaluationId);
    if (
      !evaluationRecord ||
      evaluationRecord.criteriaVersion !== this.criteria.version ||
      evaluationRecord.abilityVersion !== this.ability.version ||
      evaluationRecord.promptVersion !== PROMPT_VERSION
    ) {
      const hrKey = hrKeyFor(job);
      const sameHrContacted = hrKey ? await repos.hasContactedHr(hrKey) : false;
      const outcome = await evaluation.evaluate({
        profileId: this.run.profileId,
        jobId: item.jobId,
        detail: job.detail,
        ability: this.ability,
        criteria: this.criteria,
        sameHrContacted,
      });
      if (this.control.stopped) return false;
      if (outcome.status !== 'pass') {
        await repos.updateQueueItemStatus(item.id, 'failed');
        this.run.counters.failed += 1;
        await this.recordItem(job, 'queue', 'failed', `重新评估未通过：${outcome.reason}`);
        await this.persist();
        return true;
      }
      if (outcome.decision.queueTarget === 'manual') {
        await repos.updateQueueItemStatus(item.id, 'failed');
        await repos.addManualFollowup({
          jobId: item.jobId,
          profileId: this.run.profileId,
          evaluationId: outcome.record.id,
          reason: outcome.reason || '已与该 HR 沟通，需手动跟进',
        });
        this.run.counters.manualFollowup += 1;
        await this.recordItem(job, 'queue', 'manual_followup', outcome.reason);
        await this.persist();
        return true;
      }
      await repos.updateQueueItemEvaluation(item.id, outcome.record.id);
      evaluationRecord = outcome.record;
    }

    const hrKey = hrKeyFor(job);
    if (hrKey && (await repos.hasContactedHr(hrKey))) {
      await repos.updateQueueItemStatus(item.id, 'failed');
      await repos.addManualFollowup({
        jobId: item.jobId,
        profileId: this.run.profileId,
        evaluationId: evaluationRecord.id,
        reason: '已与该 HR 沟通，需手动跟进',
      });
      this.run.counters.manualFollowup += 1;
      await this.recordItem(job, 'queue', 'manual_followup', '已与该 HR 沟通，需手动跟进');
      await this.persist();
      return true;
    }

    const dedupeContext = await repos.buildDedupeContext({
      profileId: this.run.profileId,
      companyTitleWindowDays: this.settings.dedupe.companyTitleWindowDays,
      abilityVersion: this.ability.version,
      criteriaVersion: this.criteria.version,
      promptVersion: PROMPT_VERSION,
    });
    dedupeContext.activeJobIds.delete(job.jobId);
    dedupeContext.evaluatedJobIds.delete(job.jobId);
    const dedupeResult = checkDedupe(job, dedupeContext, now());
    if (dedupeResult.duplicate) {
      await repos.updateQueueItemStatus(item.id, 'failed');
      this.run.counters.failed += 1;
      await this.recordItem(job, 'queue', 'failed', `投递前去重跳过：${dedupeResult.reason ?? '重复岗位'}`);
      await this.persist();
      return true;
    }

    this.run.currentJob = {
      jobId: job.jobId,
      title: job.title,
      company: job.company,
      city: job.detail.city ?? job.city,
      salaryText: job.detail.salaryText ?? job.salaryText,
      stage: 'delivering',
    };
    await safety.waitBeforeNext();
    if (this.control.stopped || this.run.status !== 'running') return false;

    await repos.updateQueueItemStatus(item.id, 'delivering');
    const startedAt = now();
    let greetOutcome;
    try {
      greetOutcome = await adapter.greet(job.detail);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const finishedAt = now();
      const attempt: ApplicationAttempt = {
        id: newId('attempt'),
        jobId: item.jobId,
        queueItemId: item.id,
        runId: this.run.id,
        startedAt,
        finishedAt,
        result: 'unknown',
        evidence: `投递过程异常：${message}`,
        errorCode: error instanceof RiskControlError ? error.code : 'GREET_EXCEPTION',
        durationMs: finishedAt - startedAt,
        companyTitleKey: companyTitleKeyFor(job.company, job.title),
        source: job.source,
        sourceKeyword: job.sourceKeyword,
        sourceCondition: job.sourceCondition,
      };
      await repos.saveAttempt(attempt);
      await repos.updateQueueItemStatus(item.id, 'unknown');
      this.run.counters.unknown += 1;
      safety.recordResult('unknown');
      await this.recordItem(job, 'delivery', 'unknown', attempt.evidence ?? message);
      await repos.addLog({
        level: error instanceof RiskControlError ? 'warn' : 'error',
        category: error instanceof RiskControlError ? 'risk' : 'delivery',
        message: `投递异常：${job.title} · ${job.company}；${message}`,
        runId: this.run.id,
        jobId: job.jobId,
      });
      this.run.status = 'paused';
      this.run.phase = error instanceof RiskControlError ? 'risk_paused' : 'error';
      this.run.error = message;
      await this.persist();
      return false;
    }

    const finishedAt = now();
    const result = greetOutcome.result;
    const attempt: ApplicationAttempt = {
      id: newId('attempt'),
      jobId: item.jobId,
      queueItemId: item.id,
      runId: this.run.id,
      startedAt,
      finishedAt,
      result: result.status,
      evidence: result.evidence,
      errorCode: result.errorCode ?? null,
      durationMs: finishedAt - startedAt,
      companyTitleKey: companyTitleKeyFor(job.company, job.title),
      source: job.source,
      sourceKeyword: job.sourceKeyword,
      sourceCondition: job.sourceCondition,
    };
    await repos.saveAttempt(attempt);

    const status: QueueStatus =
      result.status === 'applied' ? 'applied' : result.status === 'unknown' ? 'unknown' : 'failed';
    await repos.updateQueueItemStatus(item.id, status);
    safety.recordResult(result.status);

    if (result.status === 'applied') this.run.counters.applied += 1;
    else if (result.status === 'unknown') this.run.counters.unknown += 1;
    else this.run.counters.failed += 1;

    if (result.status !== 'failed' && hrKey) {
      await repos.recordContactedHr({
        hrKey,
        company: job.company,
        hrName: job.hrName,
        hrId: job.hrId,
        jobId: job.jobId,
        companyTitleKey: companyTitleKeyFor(job.company, job.title),
        source: 'plugin',
        contactedAt: finishedAt,
      });
    } else if (result.errorCode === 'ALREADY_CONTACTED' && hrKey) {
      await repos.recordContactedHr({
        hrKey,
        company: job.company,
        hrName: job.hrName,
        hrId: job.hrId,
        jobId: job.jobId,
        companyTitleKey: companyTitleKeyFor(job.company, job.title),
        source: 'boss_observed',
        contactedAt: finishedAt,
      });
    }

    await this.recordItem(
      job,
      'delivery',
      status === 'applied' ? 'applied' : status === 'unknown' ? 'unknown' : 'failed',
      result.evidence,
    );
    await repos.addLog({
      level: status === 'applied' ? 'success' : status === 'unknown' ? 'warn' : 'error',
      category: 'delivery',
      message: `${status === 'applied' ? '投递成功' : status === 'unknown' ? '投递结果未知' : '投递失败'}：${job.title} · ${job.company}；${result.evidence}`,
      runId: this.run.id,
      jobId: job.jobId,
    });
    await this.persist();

    if (greetOutcome.risk) {
      this.run.status = 'paused';
      this.run.phase = greetOutcome.risk.code === 'daily_limit' ? 'boss_limit_reached' : 'risk_paused';
      this.run.error = greetOutcome.risk.message;
      await repos.addLog({
        level: greetOutcome.risk.code === 'daily_limit' ? 'warn' : 'error',
        category: 'risk',
        message: greetOutcome.risk.message,
        runId: this.run.id,
        jobId: job.jobId,
      });
      await this.persist();
      return false;
    }
    return true;
  }

  async deliverQueueItem(queueItemId: string): Promise<boolean> {
    if (this.control.stopped || this.run.status !== 'running') return false;
    await this.ensureSafety();
    const items = await this.deps.repos.listQueueItems({
      profileId: this.run.profileId,
      status: 'pending',
    });
    const item = items.find((candidate) => candidate.id === queueItemId);
    if (!item) return false;
    return this.deliverItem(item);
  }

  async drainPending(): Promise<void> {
    while (!this.control.stopped && this.run.status === 'running') {
      const items = await this.deps.repos.listQueueItems({
        profileId: this.run.profileId,
        status: 'pending',
      });
      if (items.length === 0) break;
      const shouldContinue = await this.deliverItem(items[0]!);
      if (!shouldContinue) break;
    }
    await this.persist();
  }
}

export class DeliveryService {
  constructor(private readonly deps: DeliveryDeps) {}

  createSession(
    run: RunRecord,
    ability: AbilityProfileRecord,
    criteria: CriteriaRecord,
    settings: AppSettings,
    control: RunControl = { stopped: false },
  ): DeliverySession {
    return new DeliverySessionImpl(this.deps, run, ability, criteria, settings, control);
  }

  async deliverQueue(
    run: RunRecord,
    ability: AbilityProfileRecord,
    criteria: CriteriaRecord,
    settings: AppSettings,
    control: RunControl = { stopped: false },
  ): Promise<void> {
    await this.createSession(run, ability, criteria, settings, control).drainPending();
  }
}
