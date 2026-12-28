import { PROMPT_VERSION } from '@/core/constants';
import { checkDedupe } from '@/core/dedupe';
import { newId } from '@/core/ids';
import { companyTitleKeyFor, hrKeyFor } from '@/core/normalize';
import type {
  AbilityProfileRecord,
  ApplicationAttempt,
  AppSettings,
  CriteriaRecord,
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

function startOfLocalDay(timestamp: number): number {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export class DeliveryService {
  constructor(private readonly deps: DeliveryDeps) {}

  async deliverQueue(
    run: RunRecord,
    ability: AbilityProfileRecord,
    criteria: CriteriaRecord,
    settings: AppSettings,
    control: RunControl = { stopped: false },
  ): Promise<void> {
    const { adapter, repos, evaluation, now, sleep, random, onProgress } = this.deps;
    const deliveredToday = await repos.countDeliveredSince(startOfLocalDay(now()));
    const safety = new SafetyController(settings.safety, { now, sleep, random }, deliveredToday);
    const items = await repos.listQueueItems({ profileId: run.profileId, status: 'pending' });

    const persist = async (): Promise<void> => {
      await repos.saveRun(run);
      onProgress?.({
        runId: run.id,
        phase: run.phase,
        status: run.status,
        counters: { ...run.counters },
      });
    };

    const recordItem = async (
      job: { jobId: string; title: string; company: string },
      stage: RunItem['stage'],
      outcome: RunItem['outcome'],
      reason: string,
    ): Promise<void> => {
      await repos.saveRunItem({
        id: `${run.id}:${job.jobId}:delivery`,
        runId: run.id,
        jobId: job.jobId,
        title: job.title,
        company: job.company,
        stage,
        outcome,
        reason,
        createdAt: now(),
      });
    };

    for (const item of items) {
      if (control.stopped) break;
      const gate = safety.canDeliver();
      if (!gate.allowed) {
        run.phase = 'limit_reached';
        run.error = gate.reason;
        await persist();
        break;
      }

      const job = await repos.getJob(item.jobId);
      if (!job?.detail) {
        await repos.updateQueueItemStatus(item.id, 'failed');
        run.counters.failed += 1;
        await recordItem(
          { jobId: item.jobId, title: job?.title ?? '', company: job?.company ?? '' },
          'queue',
          'failed',
          '岗位详情不存在，无法投递',
        );
        await persist();
        continue;
      }

      let evaluationRecord = await repos.getEvaluation(item.evaluationId);
      if (
        !evaluationRecord ||
        evaluationRecord.criteriaVersion !== criteria.version ||
        evaluationRecord.abilityVersion !== ability.version ||
        evaluationRecord.promptVersion !== PROMPT_VERSION
      ) {
        const hrKey = hrKeyFor(job);
        const sameHrContacted = hrKey ? await repos.hasContactedHr(hrKey) : false;
        const outcome = await evaluation.evaluate({
          profileId: run.profileId,
          jobId: item.jobId,
          detail: job.detail,
          ability,
          criteria,
          sameHrContacted,
        });
        if (outcome.status !== 'pass') {
          await repos.updateQueueItemStatus(item.id, 'failed');
          run.counters.failed += 1;
          await recordItem(job, 'queue', 'failed', `重新评估未通过：${outcome.reason}`);
          await persist();
          continue;
        }
        if (outcome.decision.queueTarget === 'manual') {
          await repos.updateQueueItemStatus(item.id, 'failed');
          await repos.addManualFollowup({
            jobId: item.jobId,
            profileId: run.profileId,
            evaluationId: outcome.record.id,
            reason: outcome.reason || '已与该 HR 沟通，需手动跟进',
          });
          run.counters.manualFollowup += 1;
          await recordItem(job, 'queue', 'manual_followup', outcome.reason);
          await persist();
          continue;
        }
        await repos.updateQueueItemEvaluation(item.id, outcome.record.id);
        evaluationRecord = outcome.record;
      }

      const hrKey = hrKeyFor(job);
      if (hrKey && (await repos.hasContactedHr(hrKey))) {
        await repos.updateQueueItemStatus(item.id, 'failed');
        await repos.addManualFollowup({
          jobId: item.jobId,
          profileId: run.profileId,
          evaluationId: evaluationRecord.id,
          reason: '已与该 HR 沟通，需手动跟进',
        });
        run.counters.manualFollowup += 1;
        await recordItem(job, 'queue', 'manual_followup', '已与该 HR 沟通，需手动跟进');
        await persist();
        continue;
      }

      const dedupeContext = await repos.buildDedupeContext({
        profileId: run.profileId,
        companyTitleWindowDays: settings.dedupe.companyTitleWindowDays,
        abilityVersion: ability.version,
        criteriaVersion: criteria.version,
        promptVersion: PROMPT_VERSION,
      });
      dedupeContext.activeJobIds.delete(job.jobId);
      dedupeContext.evaluatedJobIds.delete(job.jobId);
      const dedupeResult = checkDedupe(job, dedupeContext, now());
      if (dedupeResult.duplicate) {
        await repos.updateQueueItemStatus(item.id, 'failed');
        run.counters.failed += 1;
        await recordItem(job, 'queue', 'failed', `投递前去重跳过：${dedupeResult.reason ?? '重复岗位'}`);
        await persist();
        continue;
      }

      await safety.waitBeforeNext();
      if (control.stopped) break;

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
          runId: run.id,
          startedAt,
          finishedAt,
          result: 'unknown',
          evidence: `投递过程异常：${message}`,
          errorCode: error instanceof RiskControlError ? error.code : 'GREET_EXCEPTION',
          durationMs: finishedAt - startedAt,
          companyTitleKey: companyTitleKeyFor(job.company, job.title),
        };
        await repos.saveAttempt(attempt);
        await repos.updateQueueItemStatus(item.id, 'unknown');
        run.counters.unknown += 1;
        safety.recordResult('unknown');
        await recordItem(job, 'delivery', 'unknown', attempt.evidence ?? message);
        run.status = 'paused';
        run.phase = error instanceof RiskControlError ? 'risk_paused' : 'error';
        run.error = message;
        await persist();
        break;
      }

      const finishedAt = now();
      const result = greetOutcome.result;
      const attempt: ApplicationAttempt = {
        id: newId('attempt'),
        jobId: item.jobId,
        queueItemId: item.id,
        runId: run.id,
        startedAt,
        finishedAt,
        result: result.status,
        evidence: result.evidence,
        errorCode: result.errorCode ?? null,
        durationMs: finishedAt - startedAt,
        companyTitleKey: companyTitleKeyFor(job.company, job.title),
      };
      await repos.saveAttempt(attempt);

      const status: QueueStatus =
        result.status === 'applied' ? 'applied' : result.status === 'unknown' ? 'unknown' : 'failed';
      await repos.updateQueueItemStatus(item.id, status);
      safety.recordResult(result.status);

      if (result.status === 'applied') run.counters.applied += 1;
      else if (result.status === 'unknown') run.counters.unknown += 1;
      else run.counters.failed += 1;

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

      await recordItem(
        job,
        'delivery',
        status === 'applied' ? 'applied' : status === 'unknown' ? 'unknown' : 'failed',
        result.evidence,
      );
      await persist();

      if (greetOutcome.risk) {
        run.status = 'paused';
        run.phase = 'risk_paused';
        run.error = greetOutcome.risk.message;
        await persist();
        break;
      }
    }

    await persist();
  }
}
