import { describe, expect, it } from 'vitest';
import { EMPTY_ABILITY_PROFILE, EMPTY_CRITERIA } from '@/core/defaults';
import {
  abilityToForm,
  criteriaToForm,
  formToAbility,
  formToCriteria,
  parseListInput,
} from '@/ui/form-models';

describe('form models', () => {
  it('parses lists separated by newlines or commas and removes duplicates', () => {
    expect(parseListInput('Java开发\n后端开发,全栈开发，Java开发;')).toEqual([
      'Java开发',
      '后端开发',
      '全栈开发',
    ]);
  });

  it('round-trips ability profile data', () => {
    const data = {
      ...EMPTY_ABILITY_PROFILE,
      skills: ['Java', 'Spring Boot'],
      projects: ['订单系统'],
      education: '本科',
      graduationYear: '2026',
    };
    expect(formToAbility(abilityToForm(data))).toEqual(data);
  });

  it('round-trips criteria data with optional numbers', () => {
    const data = {
      ...EMPTY_CRITERIA,
      directions: { primary: ['后端开发'], acceptable: ['全栈开发'], excluded: ['销售'] },
      cities: ['杭州'],
      jobTypes: ['全职'],
      searchKeywords: ['Java开发'],
      companySizes: ['100-499人'],
      financingStages: ['A轮'],
      industries: ['互联网'],
      salaryRange: '10-20K',
      scoreThreshold: 85,
      minConfidence: 'high' as const,
    };
    expect(formToCriteria(criteriaToForm(data))).toEqual(data);
  });

  it('defaults missing BOSS native filter fields for old saved criteria', () => {
    const legacy = { ...EMPTY_CRITERIA } as Record<string, unknown>;
    delete legacy.companySizes;
    delete legacy.financingStages;
    delete legacy.industries;
    delete legacy.salaryRange;
    const form = criteriaToForm(legacy as unknown as typeof EMPTY_CRITERIA);
    expect(form.companySizes).toEqual([]);
    expect(form.financingStages).toEqual([]);
    expect(form.industries).toEqual([]);
    expect(form.salaryRange).toBe('');
  });

  it('rejects unsupported BOSS native filter labels', () => {
    const form = criteriaToForm(EMPTY_CRITERIA);
    expect(() => formToCriteria({ ...form, companySizes: ['999人以上'] })).toThrow(
      'BOSS 公司规模',
    );
  });

  it('defaults the HR active threshold to 3 days and treats 0 as unlimited', () => {
    const legacyForm = criteriaToForm({ ...EMPTY_CRITERIA, activeWithinDays: null });
    expect(legacyForm.activeWithinDays).toBe('3');
    expect(formToCriteria({ ...legacyForm, activeWithinDays: '' }).activeWithinDays).toBe(3);
    expect(formToCriteria({ ...legacyForm, activeWithinDays: '0' }).activeWithinDays).toBe(0);
  });

  it('normalizes 校招 job type to 全职', () => {
    const form = criteriaToForm({ ...EMPTY_CRITERIA, jobTypes: ['校招', '实习'] });
    expect(formToCriteria(form).jobTypes).toEqual(['全职', '实习']);
  });

  it('validates numeric fields', () => {
    const form = criteriaToForm(EMPTY_CRITERIA);
    expect(() => formToCriteria({ ...form, scoreThreshold: 'abc' })).toThrow('匹配分阈值');
    expect(() => formToCriteria({ ...form, scoreThreshold: '120' })).toThrow('0-100');
    expect(() => formToCriteria({ ...form, maxJdMinYears: '-1' })).toThrow('非负整数');
  });
});
