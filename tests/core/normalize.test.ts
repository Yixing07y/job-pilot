import { describe, expect, it } from 'vitest';
import { hashText } from '@/core/hash';
import {
  companyTitleKeyFor,
  extractGraduationYears,
  extractMinYearsFromJd,
  hrKeyFor,
  normalizeDirection,
  normalizeExpLabel,
  parseActiveDays,
  parseEducationRequired,
  parseSalaryMinK,
} from '@/core/normalize';

describe('text utilities', () => {
  it('hashes deterministically', () => {
    expect(hashText('hello')).toBe(hashText('hello'));
    expect(hashText('hello')).not.toBe(hashText('hello!'));
  });

  it('normalizes direction text', () => {
    expect(normalizeDirection(' Java 开发（后端） ')).toBe('java开发后端');
  });

  it('normalizes experience labels', () => {
    expect(normalizeExpLabel('应届生')).toBe('应届');
    expect(normalizeExpLabel('在校生')).toBe('在校');
    expect(normalizeExpLabel('经验不限')).toBe('经验不限');
    expect(normalizeExpLabel('1—3年')).toBe('1-3年');
  });

  it('parses active days', () => {
    expect(parseActiveDays('刚刚活跃')).toBe(0);
    expect(parseActiveDays('在线')).toBe(0);
    expect(parseActiveDays('今日活跃')).toBe(0);
    expect(parseActiveDays('昨日活跃')).toBe(1);
    expect(parseActiveDays('3日内活跃')).toBe(3);
    expect(parseActiveDays('本周活跃')).toBe(3);
    expect(parseActiveDays('2周内活跃')).toBe(14);
    expect(parseActiveDays('本月活跃')).toBe(30);
    expect(parseActiveDays('近半年活跃')).toBe(180);
    expect(parseActiveDays('半年前活跃')).toBe(180);
    expect(parseActiveDays('较久未活跃')).toBe(60);
    expect(parseActiveDays('活跃')).toBeNull();
  });

  it('parses salary lower bound', () => {
    expect(parseSalaryMinK('15-25K·14薪')).toBe(15);
    expect(parseSalaryMinK('20K')).toBe(20);
    expect(parseSalaryMinK('面议')).toBeNull();
  });

  it('parses education requirement', () => {
    expect(parseEducationRequired('本科')).toEqual({ label: '本科', rank: 2 });
    expect(parseEducationRequired('硕士及以上')).toEqual({ label: '硕士', rank: 3 });
    expect(parseEducationRequired('学历不限')).toBeNull();
    expect(parseEducationRequired('学历要求：本科')).toEqual({ label: '本科', rank: 2 });
  });

  it('extracts graduation years', () => {
    expect(extractGraduationYears('2026届/2027届毕业生')).toEqual(['2026', '2027']);
    expect(extractGraduationYears('不限')).toEqual([]);
  });

  it('extracts minimum years from JD and keeps the strictest requirement', () => {
    expect(extractMinYearsFromJd('要求1-3年相关经验')).toBe(1);
    expect(extractMinYearsFromJd('要求3-5年经验')).toBe(3);
    expect(extractMinYearsFromJd('3年以上工作经验')).toBe(3);
    expect(extractMinYearsFromJd('至少2年经验')).toBe(2);
    expect(extractMinYearsFromJd('经验不限')).toBeNull();
  });

  it('builds HR and company-title keys', () => {
    expect(hrKeyFor({ hrId: 'hr-1', company: '甲公司', hrName: '张三' })).toBe('hr:hr-1');
    expect(hrKeyFor({ company: '甲公司', hrName: '张三' })).toBe('hr:甲公司:张三');
    expect(companyTitleKeyFor('甲公司', 'Java 开发（校招）')).toBe('甲公司::java开发校招');
  });
});
