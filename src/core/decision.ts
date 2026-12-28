import type { AiEvaluation, Confidence, CriteriaData, EvaluationDecision } from './types';
import { normalizeDirection } from './normalize';

const CONFIDENCE_RANK: Record<Confidence, number> = {
  low: 0,
  medium: 1,
  high: 2,
};

export function isDirectionAllowed(direction: string, criteria: CriteriaData): boolean {
  const actual = normalizeDirection(direction);
  const excluded = criteria.directions.excluded.map(normalizeDirection);
  if (excluded.some((item) => item.length > 0 && (actual === item || actual.includes(item)))) {
    return false;
  }
  const allowed = [
    ...criteria.directions.primary,
    ...criteria.directions.acceptable,
  ].map(normalizeDirection);
  return allowed.some(
    (item) =>
      item.length > 0 &&
      (actual === item ||
        (actual.length >= 2 && item.length >= 2 && (actual.includes(item) || item.includes(actual)))),
  );
}

export function decideEvaluation(input: {
  criteria: CriteriaData;
  ai: AiEvaluation;
  sameHrContacted: boolean;
}): EvaluationDecision {
  const { criteria, ai, sameHrContacted } = input;
  const reasons: string[] = [];

  if (!isDirectionAllowed(ai.direction, criteria)) {
    reasons.push(`岗位方向不在主投/可接受范围：${ai.direction}`);
  }
  if (ai.score < criteria.scoreThreshold) {
    reasons.push(`匹配分 ${ai.score} 低于阈值 ${criteria.scoreThreshold}`);
  }
  if (CONFIDENCE_RANK[ai.confidence] < CONFIDENCE_RANK[criteria.minConfidence]) {
    reasons.push(`置信度 ${ai.confidence} 低于要求 ${criteria.minConfidence}`);
  }
  const vetoed = ai.risk_flags.filter((flag) => criteria.vetoRiskFlags.includes(flag));
  if (vetoed.length > 0) {
    reasons.push(`命中风险否决项：${vetoed.join('、')}`);
  }

  if (reasons.length > 0) {
    const filterReason = (ai.filter_reason ?? '').trim();
    if (filterReason) {
      reasons.push(`AI 过滤原因：${filterReason}`);
    }
    return { outcome: 'reject', queueTarget: 'none', reasons };
  }

  if (sameHrContacted) {
    return {
      outcome: 'pass',
      queueTarget: 'manual',
      reasons: ['已与该 HR 沟通，需手动跟进'],
    };
  }

  return {
    outcome: 'pass',
    queueTarget: 'auto',
    reasons: [`匹配分 ${ai.score}，置信度 ${ai.confidence}，方向 ${ai.direction}`],
  };
}
