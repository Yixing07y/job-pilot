import { describe, expect, it } from 'vitest';
import { aiEvaluationSchema, parseAiJson, resumeAiResultSchema } from '@/core/ai-schemas';

const validEvaluation = {
  direction: '后端开发',
  score: 88,
  confidence: 'high',
  matched: ['Java'],
  gaps: [],
  evidence: [{ field: 'jd', quote: '负责 Java 后端服务开发' }],
  risk_flags: [],
  reason: '方向与经历匹配',
  filter_reason: '',
};

describe('AI schemas', () => {
  it('parses fenced JSON and validates it', () => {
    const parsed = parseAiJson(
      '```json\n{\n  "direction": "后端开发",\n  "score": 88,\n  "confidence": "high",\n  "matched": ["Java"],\n  "gaps": [],\n  "evidence": [{"field":"jd","quote":"负责 Java 后端服务开发"}],\n  "risk_flags": [],\n  "reason": "方向与经历匹配",\n  "filter_reason": ""\n}\n```',
      aiEvaluationSchema,
    );
    expect(parsed).toEqual(validEvaluation);
  });

  it('defaults a missing filter_reason to an empty string', () => {
    const { filter_reason: _ignored, ...withoutFilterReason } = validEvaluation;
    const parsed = aiEvaluationSchema.parse(withoutFilterReason);
    expect(parsed.filter_reason).toBe('');
  });

  it('rejects out-of-range scores and missing evidence', () => {
    expect(() => parseAiJson(JSON.stringify({ ...validEvaluation, score: 101 }), aiEvaluationSchema)).toThrow();
    expect(() => parseAiJson(JSON.stringify({ ...validEvaluation, evidence: [] }), aiEvaluationSchema)).toThrow();
  });

  it('validates the resume AI result shape', () => {
    const result = resumeAiResultSchema.parse({
      abilityProfile: {
        skills: ['Java'],
        projects: ['订单系统'],
        domains: ['电商'],
        education: '本科',
        graduationYear: '2026',
        strengths: ['后端开发'],
      },
      criteriaDraft: {
        directions: { primary: ['后端开发'], acceptable: ['全栈开发'], excluded: ['销售'] },
        cities: ['杭州'],
        jobTypes: ['全职'],
        experience: { acceptedLabels: ['应届', '经验不限', '1-3年'], maxJdMinYears: 1 },
        educationLevel: '本科',
        graduationYears: ['2026'],
        salaryMinK: 10,
        excludeKeywords: ['培训'],
        searchKeywords: ['Java开发', '后端开发'],
      },
    });
    expect(result.abilityProfile.skills).toEqual(['Java']);
  });
});
