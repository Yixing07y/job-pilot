import type {
  AbilityProfileData,
  AppSettings,
  CriteriaData,
  CriteriaDraft,
  RunCounters,
} from './types';

export const DEFAULT_ACTIVE_WITHIN_DAYS = 3;

export function resolveActiveWithinDays(value: number | null | undefined): number {
  return value == null ? DEFAULT_ACTIVE_WITHIN_DAYS : value;
}

export const DEFAULT_SETTINGS: AppSettings = {
  ai: {
    baseUrl: '',
    apiKey: '',
    model: '',
    timeoutMs: 60000,
  },
  safety: {
    dailyCap: 40,
    perRunCap: 20,
    minIntervalMs: 12000,
    maxIntervalMs: 30000,
    batchSize: 10,
    batchRestMinMs: 180000,
    batchRestMaxMs: 300000,
    candidateCapPerRun: 100,
    aiConcurrency: 2,
    sourceBatchSize: 5,
  },
  dedupe: {
    companyTitleWindowDays: 90,
  },
  cleanup: {
    autoCleanupEnabled: true,
    retentionDays: 7,
    intervalDays: 7,
  },
};

export const EMPTY_CRITERIA: CriteriaData = {
  directions: { primary: [], acceptable: [], excluded: [] },
  cities: [],
  jobTypes: [],
  companySizes: [],
  financingStages: [],
  industries: [],
  salaryRange: null,
  experience: {
    acceptedLabels: ['应届', '在校', '经验不限', '1年以内', '1-3年'],
    maxJdMinYears: 1,
  },
  educationLevel: '不限',
  graduationYears: [],
  salaryMinK: null,
  activeWithinDays: DEFAULT_ACTIVE_WITHIN_DAYS,
  excludeKeywords: [],
  searchKeywords: [],
  scoreThreshold: 80,
  minConfidence: 'high',
  vetoRiskFlags: [],
};

export const EMPTY_ABILITY_PROFILE: AbilityProfileData = {
  skills: [],
  projects: [],
  domains: [],
  education: '',
  graduationYear: '',
  strengths: [],
};

export function buildCriteriaFromDraft(draft: CriteriaDraft): CriteriaData {
  return {
    ...EMPTY_CRITERIA,
    ...draft,
    directions: {
      primary: [...draft.directions.primary],
      acceptable: [...draft.directions.acceptable],
      excluded: [...draft.directions.excluded],
    },
    cities: [...draft.cities],
    jobTypes: [...draft.jobTypes],
    experience: {
      acceptedLabels: [...draft.experience.acceptedLabels],
      maxJdMinYears: draft.experience.maxJdMinYears,
    },
    graduationYears: [...draft.graduationYears],
    excludeKeywords: [...draft.excludeKeywords],
    searchKeywords: [...draft.searchKeywords],
    scoreThreshold: EMPTY_CRITERIA.scoreThreshold,
    minConfidence: EMPTY_CRITERIA.minConfidence,
    activeWithinDays: EMPTY_CRITERIA.activeWithinDays,
    vetoRiskFlags: [...EMPTY_CRITERIA.vetoRiskFlags],
  };
}

export function createEmptyCounters(): RunCounters {
  return {
    collected: 0,
    coarseRejected: 0,
    hardGateRejected: 0,
    aiRejected: 0,
    queued: 0,
    manualFollowup: 0,
    applied: 0,
    unknown: 0,
    failed: 0,
    aiErrors: 0,
    detailErrors: 0,
  };
}
