import { PROMPT_VERSION } from '@/core/constants';
import { AiAbortedError, type AiClient } from '@/core/ai-client';
import { aiEvaluationSchema } from '@/core/ai-schemas';
import { decideEvaluation } from '@/core/decision';
import { evaluateHardGates } from '@/core/hard-gates';
import { hashText } from '@/core/hash';
import { newId } from '@/core/ids';
import { buildScoringMessages } from '@/core/prompts';
import type {
  AbilityProfileRecord,
  CriteriaRecord,
  EvaluationDecision,
  EvaluationRecord,
  JobDetail,
} from '@/core/types';

export interface EvaluationStore {
  findEvaluationByCacheKey(cacheKey: string): Promise<EvaluationRecord | null>;
  saveEvaluation(record: EvaluationRecord): Promise<void>;
}

export interface EvaluationInput {
  profileId: string;
  jobId: string;
  detail: JobDetail;
  ability: AbilityProfileRecord;
  criteria: CriteriaRecord;
  sameHrContacted: boolean;
}

export interface EvaluationOutcome {
  status: 'pass' | 'rejected' | 'hard_gate_rejected' | 'ai_error';
  record: EvaluationRecord;
  decision: EvaluationDecision;
  reason: string;
}

export class EvaluationService {
  constructor(
    private readonly deps: {
      ai: AiClient;
      store: EvaluationStore;
      now: () => number;
    },
  ) {}

  async evaluate(input: EvaluationInput): Promise<EvaluationOutcome> {
    const { profileId, jobId, detail, ability, criteria, sameHrContacted } = input;
    const jdHash = detail.jdHash || hashText(detail.jd);
    const cacheKey = [
      profileId,
      ability.version,
      criteria.version,
      PROMPT_VERSION,
      jobId,
      jdHash,
    ].join(':');

    const cached = await this.deps.store.findEvaluationByCacheKey(cacheKey);
    if (cached && cached.ai && !cached.error) {
      const decision = decideEvaluation({
        criteria: criteria.data,
        ai: cached.ai,
        sameHrContacted,
      });
      return {
        status: decision.outcome === 'pass' ? 'pass' : 'rejected',
        record: cached,
        decision,
        reason: decision.reasons.join('；'),
      };
    }

    const hardGate = evaluateHardGates(detail, criteria.data);
    if (!hardGate.passed) {
      const reasons = hardGate.failures.map((failure) => failure.message);
      const decision: EvaluationDecision = { outcome: 'reject', queueTarget: 'none', reasons };
      const record: EvaluationRecord = {
        id: newId('eval'),
        jobId,
        profileId,
        abilityVersion: ability.version,
        criteriaVersion: criteria.version,
        promptVersion: PROMPT_VERSION,
        jdHash,
        cacheKey,
        hardGate,
        ai: null,
        decision,
        error: null,
        createdAt: this.deps.now(),
      };
      await this.deps.store.saveEvaluation(record);
      return {
        status: 'hard_gate_rejected',
        record,
        decision,
        reason: reasons.join('；'),
      };
    }

    try {
      const ai = await this.deps.ai.completeJson(
        aiEvaluationSchema,
        buildScoringMessages({ ability, criteria: criteria.data, job: detail }),
      );
      const decision = decideEvaluation({
        criteria: criteria.data,
        ai,
        sameHrContacted,
      });
      const record: EvaluationRecord = {
        id: newId('eval'),
        jobId,
        profileId,
        abilityVersion: ability.version,
        criteriaVersion: criteria.version,
        promptVersion: PROMPT_VERSION,
        jdHash,
        cacheKey,
        hardGate,
        ai,
        decision,
        error: null,
        createdAt: this.deps.now(),
      };
      await this.deps.store.saveEvaluation(record);
      return {
        status: decision.outcome === 'pass' ? 'pass' : 'rejected',
        record,
        decision,
        reason: decision.reasons.join('；'),
      };
    } catch (error) {
      if (error instanceof AiAbortedError) throw error;
      const message = error instanceof Error ? error.message : String(error);
      const decision: EvaluationDecision = {
        outcome: 'reject',
        queueTarget: 'none',
        reasons: [`评估失败：${message}`],
      };
      const record: EvaluationRecord = {
        id: newId('eval'),
        jobId,
        profileId,
        abilityVersion: ability.version,
        criteriaVersion: criteria.version,
        promptVersion: PROMPT_VERSION,
        jdHash,
        cacheKey,
        hardGate,
        ai: null,
        decision,
        error: message,
        createdAt: this.deps.now(),
      };
      await this.deps.store.saveEvaluation(record);
      return {
        status: 'ai_error',
        record,
        decision,
        reason: message,
      };
    }
  }
}
