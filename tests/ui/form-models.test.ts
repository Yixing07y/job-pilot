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
      scoreThreshold: 85,
      minConfidence: 'high' as const,
    };
    expect(formToCriteria(criteriaToForm(data))).toEqual(data);
  });

  it('validates numeric fields', () => {
    const form = criteriaToForm(EMPTY_CRITERIA);
    expect(() => formToCriteria({ ...form, scoreThreshold: 'abc' })).toThrow('匹配分阈值');
    expect(() => formToCriteria({ ...form, scoreThreshold: '120' })).toThrow('0-100');
    expect(() => formToCriteria({ ...form, maxJdMinYears: '-1' })).toThrow('非负整数');
  });
});
