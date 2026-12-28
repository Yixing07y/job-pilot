import {
  DEFAULT_ACTIVE_WITHIN_DAYS,
  EMPTY_ABILITY_PROFILE,
  EMPTY_CRITERIA,
  resolveActiveWithinDays,
} from '@/core/defaults';
import { normalizeJobType, SUPPORTED_JOB_TYPES } from '@/core/job-types';
import {
  BOSS_COMPANY_SIZE_OPTIONS,
  BOSS_FINANCING_STAGE_OPTIONS,
  BOSS_INDUSTRY_OPTIONS,
  BOSS_SALARY_OPTIONS,
  unsupportedBossFilterLabels,
} from '@/boss/filter-options';
import type {
  AbilityProfileData,
  Confidence,
  CriteriaData,
  EducationLevel,
  RiskFlag,
} from '@/core/types';

export function parseListInput(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[\n,，;；]+/)
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ];
}

export function formatListInput(items: string[]): string {
  return items.join('\n');
}

export interface AbilityForm {
  skills: string;
  projects: string;
  domains: string;
  education: string;
  graduationYear: string;
  strengths: string;
}

export function emptyAbilityForm(): AbilityForm {
  return abilityToForm(EMPTY_ABILITY_PROFILE);
}

export function abilityToForm(data: AbilityProfileData): AbilityForm {
  return {
    skills: formatListInput(data.skills),
    projects: formatListInput(data.projects),
    domains: formatListInput(data.domains),
    education: data.education,
    graduationYear: data.graduationYear,
    strengths: formatListInput(data.strengths),
  };
}

export function formToAbility(form: AbilityForm): AbilityProfileData {
  return {
    skills: parseListInput(form.skills),
    projects: parseListInput(form.projects),
    domains: parseListInput(form.domains),
    education: form.education.trim(),
    graduationYear: form.graduationYear.trim(),
    strengths: parseListInput(form.strengths),
  };
}

export interface CriteriaForm {
  primaryDirections: string;
  acceptableDirections: string;
  excludedDirections: string;
  cities: string;
  jobTypes: string;
  companySizes: string[];
  financingStages: string[];
  industries: string[];
  salaryRange: string;
  excludeKeywords: string;
  searchKeywords: string;
  graduationYears: string;
  acceptedLabels: string;
  educationLevel: EducationLevel;
  salaryMinK: string;
  activeWithinDays: string;
  maxJdMinYears: string;
  scoreThreshold: string;
  minConfidence: Confidence;
  vetoRiskFlags: RiskFlag[];
}

export const RISK_FLAG_LABELS: Record<RiskFlag, string> = {
  sales_disguised: '销售伪装',
  training_fee: '培训贷/收费',
  outsourcing: '外包驻场',
  headhunter: '猎头',
  unclear_scope: '职责不清',
  other: '其他风险',
};

export const ALL_RISK_FLAGS: RiskFlag[] = [
  'sales_disguised',
  'training_fee',
  'outsourcing',
  'headhunter',
  'unclear_scope',
  'other',
];

export function emptyCriteriaForm(): CriteriaForm {
  return criteriaToForm(EMPTY_CRITERIA);
}

export function criteriaToForm(data: CriteriaData): CriteriaForm {
  return {
    primaryDirections: formatListInput(data.directions.primary),
    acceptableDirections: formatListInput(data.directions.acceptable),
    excludedDirections: formatListInput(data.directions.excluded),
    cities: formatListInput(data.cities),
    jobTypes: formatListInput([...new Set(data.jobTypes.map(normalizeJobType).filter(Boolean))]),
    companySizes: [...(data.companySizes ?? [])],
    financingStages: [...(data.financingStages ?? [])],
    industries: [...(data.industries ?? [])],
    salaryRange: data.salaryRange ?? '',
    excludeKeywords: formatListInput(data.excludeKeywords),
    searchKeywords: formatListInput(data.searchKeywords),
    graduationYears: formatListInput(data.graduationYears),
    acceptedLabels: formatListInput(data.experience.acceptedLabels),
    educationLevel: data.educationLevel,
    salaryMinK: data.salaryMinK == null ? '' : String(data.salaryMinK),
    activeWithinDays: String(resolveActiveWithinDays(data.activeWithinDays)),
    maxJdMinYears: String(data.experience.maxJdMinYears),
    scoreThreshold: String(data.scoreThreshold),
    minConfidence: data.minConfidence,
    vetoRiskFlags: [...data.vetoRiskFlags],
  };
}

function parseNumber(value: string, label: string): number {
  if (value.trim() === '') throw new Error(`${label}不能为空`);
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error(`${label}必须是数字`);
  return number;
}

function parseOptionalNumber(value: string, label: string): number | null {
  if (value.trim() === '') return null;
  return parseNumber(value, label);
}

export function formToCriteria(form: CriteriaForm): CriteriaData {
  const scoreThreshold = parseNumber(form.scoreThreshold, '匹配分阈值');
  if (scoreThreshold < 0 || scoreThreshold > 100) {
    throw new Error('匹配分阈值必须在 0-100 之间');
  }
  const maxJdMinYears = parseNumber(form.maxJdMinYears, 'JD 最大允许年限');
  if (!Number.isInteger(maxJdMinYears) || maxJdMinYears < 0) {
    throw new Error('JD 最大允许年限必须是非负整数');
  }
  const salaryMinK = parseOptionalNumber(form.salaryMinK, '薪资下限');
  if (salaryMinK != null && salaryMinK < 0) throw new Error('薪资下限不能为负数');
  const parsedActiveWithinDays = parseOptionalNumber(form.activeWithinDays, 'HR 活跃度');
  const activeWithinDays =
    parsedActiveWithinDays == null ? DEFAULT_ACTIVE_WITHIN_DAYS : parsedActiveWithinDays;
  if (!Number.isInteger(activeWithinDays) || activeWithinDays < 0) {
    throw new Error('HR 活跃度必须是非负整数天数');
  }
  const validateBossFilters = (
    fieldLabel: string,
    selected: string[],
    options: readonly { label: string }[],
  ): string[] => {
    const invalid = unsupportedBossFilterLabels(options, selected);
    if (invalid.length > 0) {
      throw new Error(`${fieldLabel}包含不支持的选项：${invalid.join('、')}`);
    }
    return [...new Set(selected)];
  };
  const salaryRange = form.salaryRange.trim();
  if (salaryRange) {
    validateBossFilters('BOSS 薪资区间', [salaryRange], BOSS_SALARY_OPTIONS);
  }
  const jobTypes = [
    ...new Set(parseListInput(form.jobTypes).map(normalizeJobType).filter(Boolean)),
  ];
  const invalidJobTypes = jobTypes.filter(
    (type) => !(SUPPORTED_JOB_TYPES as readonly string[]).includes(type),
  );
  if (invalidJobTypes.length > 0) {
    throw new Error(`求职类型不支持：${invalidJobTypes.join('、')}（仅支持 全职、实习、兼职）`);
  }
  return {
    directions: {
      primary: parseListInput(form.primaryDirections),
      acceptable: parseListInput(form.acceptableDirections),
      excluded: parseListInput(form.excludedDirections),
    },
    cities: parseListInput(form.cities),
    jobTypes,
    companySizes: validateBossFilters('BOSS 公司规模', form.companySizes, BOSS_COMPANY_SIZE_OPTIONS),
    financingStages: validateBossFilters(
      'BOSS 融资阶段',
      form.financingStages,
      BOSS_FINANCING_STAGE_OPTIONS,
    ),
    industries: validateBossFilters('BOSS 公司行业', form.industries, BOSS_INDUSTRY_OPTIONS),
    salaryRange: salaryRange || null,
    experience: {
      acceptedLabels: parseListInput(form.acceptedLabels),
      maxJdMinYears,
    },
    educationLevel: form.educationLevel,
    graduationYears: parseListInput(form.graduationYears),
    salaryMinK,
    activeWithinDays,
    excludeKeywords: parseListInput(form.excludeKeywords),
    searchKeywords: parseListInput(form.searchKeywords),
    scoreThreshold,
    minConfidence: form.minConfidence,
    vetoRiskFlags: [...form.vetoRiskFlags],
  };
}
