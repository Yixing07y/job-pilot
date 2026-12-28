import { describe, expect, it } from 'vitest';
import { EMPTY_CRITERIA } from '@/core/defaults';
import { decideEvaluation, isDirectionAllowed } from '@/core/decision';
import type { AiEvaluation, CriteriaData } from '@/core/types';

const criteria: CriteriaData = {
  ...EMPTY_CRITERIA,
  directions: {
    primary: ['后端开发'],
    acceptable: ['全栈开发', 'Java开发'],
    excluded: ['销售'],
  },
  scoreThreshold: 80,
  minConfidence: 'high',
  vetoRiskFlags: ['training_fee'],
};

const evaluation: AiEvaluation = {
  direction: 'Java开发',
  score: 85,
  confidence: 'high',
  matched: ['Java'],
  gaps: [],
  evidence: [{ field: 'jd', quote: '负责 Java 服务端开发' }],
  risk_flags: [],
  reason: '匹配',
  filter_reason: '',
};

describe('decision', () => {
  it('treats primary/acceptable as allowed and excluded as not allowed', () => {
    expect(isDirectionAllowed('Java 开发', criteria)).toBe(true);
    expect(isDirectionAllowed('全栈开发', criteria)).toBe(true);
    expect(isDirectionAllowed('后端开发（Java方向）', criteria)).toBe(true);
    expect(isDirectionAllowed('销售', criteria)).toBe(false);
    expect(isDirectionAllowed('销售顾问', criteria)).toBe(false);
    expect(isDirectionAllowed('教师', criteria)).toBe(false);
  });

  it('passes a high score high confidence job into the auto queue', () => {
    expect(decideEvaluation({ criteria, ai: evaluation, sameHrContacted: false })).toMatchObject({
      outcome: 'pass',
      queueTarget: 'auto',
    });
  });

  it('routes a matching job from a contacted HR to manual follow-up', () => {
    expect(decideEvaluation({ criteria, ai: evaluation, sameHrContacted: true })).toMatchObject({
      outcome: 'pass',
      queueTarget: 'manual',
    });
  });

  it('rejects low score, low confidence, excluded direction and veto risk flags', () => {
    expect(decideEvaluation({ criteria, ai: { ...evaluation, score: 79 }, sameHrContacted: false }).outcome).toBe('reject');
    expect(decideEvaluation({ criteria, ai: { ...evaluation, confidence: 'medium' }, sameHrContacted: false }).outcome).toBe('reject');
    expect(decideEvaluation({ criteria, ai: { ...evaluation, direction: '销售' }, sameHrContacted: false }).outcome).toBe('reject');
    expect(decideEvaluation({ criteria, ai: { ...evaluation, risk_flags: ['training_fee'] }, sameHrContacted: false }).outcome).toBe('reject');
  });

  it('includes the AI filter reason when confidence is below requirement', () => {
    const decision = decideEvaluation({
      criteria,
      ai: {
        ...evaluation,
        confidence: 'low',
        filter_reason: 'JD 未说明核心技术栈，无法确认匹配度',
      },
      sameHrContacted: false,
    });
    expect(decision.outcome).toBe('reject');
    expect(decision.reasons).toContain('置信度 low 低于要求 high');
    expect(decision.reasons).toContain('AI 过滤原因：JD 未说明核心技术栈，无法确认匹配度');
  });

  it('keeps deterministic reasons when the AI filter reason is empty', () => {
    const decision = decideEvaluation({
      criteria,
      ai: { ...evaluation, confidence: 'low', filter_reason: '   ' },
      sameHrContacted: false,
    });
    expect(decision.reasons).toEqual(['置信度 low 低于要求 high']);
  });
});
