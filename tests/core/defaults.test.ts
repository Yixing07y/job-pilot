import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  EMPTY_CRITERIA,
  buildCriteriaFromDraft,
  createEmptyCounters,
} from '@/core/defaults';

describe('defaults', () => {
  it('uses conservative safety defaults', () => {
    expect(DEFAULT_SETTINGS.safety.dailyCap).toBe(40);
    expect(DEFAULT_SETTINGS.safety.perRunCap).toBe(20);
    expect(DEFAULT_SETTINGS.safety.candidateCapPerRun).toBe(100);
    expect(DEFAULT_SETTINGS.safety.sourceBatchSize).toBe(5);
    expect(DEFAULT_SETTINGS.dedupe.companyTitleWindowDays).toBe(90);
    expect(DEFAULT_SETTINGS.cleanup).toEqual({
      autoCleanupEnabled: true,
      retentionDays: 7,
      intervalDays: 7,
    });
  });

  it('uses precision-oriented criteria defaults', () => {
    expect(EMPTY_CRITERIA.scoreThreshold).toBe(80);
    expect(EMPTY_CRITERIA.minConfidence).toBe('high');
    expect(EMPTY_CRITERIA.experience.acceptedLabels).toEqual([
      '应届',
      '在校',
      '经验不限',
      '1年以内',
      '1-3年',
    ]);
    expect(EMPTY_CRITERIA.experience.maxJdMinYears).toBe(1);
    expect(EMPTY_CRITERIA.activeWithinDays).toBe(3);
  });

  it('builds criteria from an AI draft while preserving safe defaults', () => {
    const criteria = buildCriteriaFromDraft({
      directions: { primary: ['后端开发'], acceptable: ['Java开发'], excluded: ['销售'] },
      cities: ['杭州'],
      jobTypes: ['全职'],
      experience: { acceptedLabels: ['应届', '经验不限', '1-3年'], maxJdMinYears: 1 },
      educationLevel: '本科',
      graduationYears: ['2026'],
      salaryMinK: 10,
      excludeKeywords: ['教师'],
      searchKeywords: ['Java开发', '后端开发'],
    });
    expect(criteria.directions.primary).toEqual(['后端开发']);
    expect(criteria.scoreThreshold).toBe(80);
    expect(criteria.minConfidence).toBe('high');
    expect(criteria.activeWithinDays).toBe(3);
    expect(criteria.vetoRiskFlags).toEqual([]);
  });

  it('creates fresh zeroed counters', () => {
    const counters = createEmptyCounters();
    expect(counters.collected).toBe(0);
    expect(counters.applied).toBe(0);
    expect(counters.detailErrors).toBe(0);
  });
});
