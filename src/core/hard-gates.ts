import { resolveActiveWithinDays } from './defaults';
import { normalizeJobType } from './job-types';
import type { CriteriaData, HardGateFailure, HardGateResult, JobDetail } from './types';
import {
  bossFilterLabelMatches,
  educationRank,
  extractGraduationYears,
  extractMinYearsFromJd,
  normalizeExpLabel,
  normalizeText,
  parseEducationRequired,
  parseSalaryMinK,
} from './normalize';

export function evaluateHardGates(job: JobDetail, criteria: CriteriaData): HardGateResult {
  const failures: HardGateFailure[] = [];
  const fail = (code: string, message: string) => failures.push({ code, message });

  const searchable = normalizeText(
    [job.title, job.company, job.jd, job.tags.join(' ')].join('\n'),
  );
  for (const keyword of criteria.excludeKeywords) {
    const trimmed = keyword.trim();
    if (trimmed && searchable.includes(normalizeText(trimmed))) {
      fail('exclude_keyword', `命中排除词：${trimmed}`);
      break;
    }
  }

  if (job.experienceText && criteria.experience.acceptedLabels.length > 0) {
    const accepted = criteria.experience.acceptedLabels.map(normalizeExpLabel);
    const actual = normalizeExpLabel(job.experienceText);
    if (!accepted.includes(actual)) {
      fail('experience_label', `经验要求不在白名单：${job.experienceText}`);
    }
  }
  const jdMinYears = extractMinYearsFromJd(job.jd);
  if (jdMinYears != null && jdMinYears > criteria.experience.maxJdMinYears) {
    fail('experience_jd', `JD 要求 ${jdMinYears} 年以上经验`);
  }

  if (criteria.educationLevel !== '不限') {
    const required = parseEducationRequired(job.educationText || job.jd);
    if (required && required.rank > educationRank(criteria.educationLevel)) {
      fail('education', `学历要求 ${required.label} 高于当前学历 ${criteria.educationLevel}`);
    }
  }

  if (criteria.graduationYears.length > 0) {
    const years = extractGraduationYears([job.tags.join(' '), job.title, job.jd].join(' '));
    if (years.length > 0 && !years.some((year) => criteria.graduationYears.includes(year))) {
      fail('graduation_year', `届别要求 ${years.join('/')} 不在期望列表`);
    }
  }

  if (criteria.cities.length > 0 && job.city) {
    const jobCity = normalizeText(job.city);
    const firstSegment = normalizeText(job.city.split(/[·\-\s]/)[0] ?? '');
    const matched = criteria.cities.some((city) => {
      const expected = normalizeText(city);
      return expected.length > 0 && (jobCity.includes(expected) || firstSegment.includes(expected));
    });
    if (!matched) fail('city', `城市不符合：${job.city}`);
  }

  if (criteria.jobTypes.length > 0 && job.jobType) {
    const actual = normalizeJobType(job.jobType);
    const allowed = criteria.jobTypes.map((type) => normalizeJobType(type));
    if (!allowed.includes(actual)) fail('job_type', `求职类型不符合：${job.jobType}`);
  }

  const companySizes = criteria.companySizes ?? [];
  const financingStages = criteria.financingStages ?? [];
  const industries = criteria.industries ?? [];
  if (companySizes.length > 0) {
    if (!job.companySize) {
      fail('company_size', '无法确认公司规模');
    } else if (!bossFilterLabelMatches(job.companySize, companySizes)) {
      fail('company_size', `公司规模不符合：${job.companySize}`);
    }
  }

  if (financingStages.length > 0) {
    if (!job.financingStage) {
      fail('financing_stage', '无法确认公司融资阶段');
    } else if (!bossFilterLabelMatches(job.financingStage, financingStages)) {
      fail('financing_stage', `融资阶段不符合：${job.financingStage}`);
    }
  }

  if (industries.length > 0) {
    if (!job.industry) {
      fail('industry', '无法确认公司行业');
    } else if (!bossFilterLabelMatches(job.industry, industries)) {
      fail('industry', `公司行业不符合：${job.industry}`);
    }
  }

  if (criteria.salaryMinK != null) {
    const minK = parseSalaryMinK(job.salaryText);
    if (minK != null && minK < criteria.salaryMinK) {
      fail('salary', `薪资下限 ${minK}K 低于要求 ${criteria.salaryMinK}K`);
    }
  }

  const activeLimit = resolveActiveWithinDays(criteria.activeWithinDays);
  if (activeLimit > 0) {
    const days = job.hrActiveDays ?? null;
    if (days == null) {
      fail('inactive', '无法确认 HR 活跃度');
    } else if (days > activeLimit) {
      fail('inactive', `HR 最近活跃为 ${days} 天前，超过门槛 ${activeLimit} 天`);
    }
  }

  return { passed: failures.length === 0, failures };
}
