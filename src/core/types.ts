export type Confidence = 'high' | 'medium' | 'low';
export type EducationLevel = '不限' | '大专' | '本科' | '硕士' | '博士';
export type RiskFlag =
  | 'sales_disguised'
  | 'training_fee'
  | 'outsourcing'
  | 'headhunter'
  | 'unclear_scope'
  | 'other';
export type JobSource = 'search' | 'recommend';
export type RunMode = 'screen' | 'apply';
export type RunSource = 'search' | 'recommend' | 'both' | 'none';
export type QueueStatus = 'pending' | 'delivering' | 'applied' | 'unknown' | 'failed';
export type RunStatus = 'running' | 'paused' | 'completed' | 'failed' | 'stopped';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AiConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
}

export interface SafetySettings {
  dailyCap: number;
  perRunCap: number;
  minIntervalMs: number;
  maxIntervalMs: number;
  batchSize: number;
  batchRestMinMs: number;
  batchRestMaxMs: number;
  candidateCapPerRun: number;
  aiConcurrency: number;
  sourceBatchSize: number;
}

export interface DedupeSettings {
  /** 0 means permanent; otherwise the window in days. */
  companyTitleWindowDays: number;
}

export interface CleanupSettings {
  autoCleanupEnabled: boolean;
  retentionDays: number;
  intervalDays: number;
}

export interface CleanupResult {
  removedRuns: number;
  removedRunItems: number;
  removedLogs: number;
  removedAttempts: number;
  removedQueueItems: number;
  removedManualFollowups: number;
  removedEvaluations: number;
  removedJobs: number;
  removedFilteredJobs: number;
}

export interface AppliedJobRecord {
  jobId: string;
  appliedAt: number;
}

export interface AppSettings {
  ai: AiConfig;
  safety: SafetySettings;
  dedupe: DedupeSettings;
  cleanup: CleanupSettings;
}

export interface DirectionConfig {
  primary: string[];
  acceptable: string[];
  excluded: string[];
}

export interface ExperienceRule {
  acceptedLabels: string[];
  maxJdMinYears: number;
}

export interface CriteriaData {
  directions: DirectionConfig;
  cities: string[];
  jobTypes: string[];
  companySizes: string[];
  financingStages: string[];
  industries: string[];
  salaryRange: string | null;
  experience: ExperienceRule;
  educationLevel: EducationLevel;
  graduationYears: string[];
  salaryMinK: number | null;
  activeWithinDays: number | null;
  excludeKeywords: string[];
  searchKeywords: string[];
  scoreThreshold: number;
  minConfidence: Confidence;
  vetoRiskFlags: RiskFlag[];
}

export interface CriteriaDraft {
  directions: DirectionConfig;
  cities: string[];
  jobTypes: string[];
  experience: ExperienceRule;
  educationLevel: EducationLevel;
  graduationYears: string[];
  salaryMinK: number | null;
  excludeKeywords: string[];
  searchKeywords: string[];
}

export interface AbilityProfileData {
  skills: string[];
  projects: string[];
  domains: string[];
  education: string;
  graduationYear: string;
  strengths: string[];
}

export interface ResumeAiResult {
  abilityProfile: AbilityProfileData;
  criteriaDraft: CriteriaDraft;
}

export interface ProfileRecord {
  id: string;
  name: string;
  active: boolean;
  createdAt: number;
}

export interface ResumeRecord {
  id: string;
  profileId: string;
  fileName: string;
  mime: string;
  blob: Blob;
  text: string;
  textHash: string;
  createdAt: number;
}

export interface AbilityProfileRecord extends AbilityProfileData {
  id: string;
  profileId: string;
  resumeId: string;
  version: number;
  model: string;
  promptVersion: string;
  createdAt: number;
  updatedAt: number;
}

export interface CriteriaRecord {
  id: string;
  profileId: string;
  version: number;
  data: CriteriaData;
  confirmed: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface JobCard {
  jobId: string;
  title: string;
  company: string;
  companyId?: string;
  hrId?: string;
  hrName?: string;
  salaryText?: string;
  city?: string;
  experienceText?: string;
  educationText?: string;
  activeText?: string;
  hrActiveDays?: number | null;
  companySize?: string;
  financingStage?: string;
  industry?: string;
  tags: string[];
  jobType?: string | null;
  bossContacted?: boolean;
  url: string;
  source: JobSource;
  sourceKeyword?: string;
  sourceCondition?: string;
}

export interface RecommendCategory {
  index: number;
  label: string;
  isDefault: boolean;
}

export interface JobDetail extends JobCard {
  jd: string;
  location?: string;
  jdHash: string;
  fetchedAt: number;
}

export interface JobRecord extends JobCard {
  detail?: JobDetail;
  discoveredAt: number;
}

export interface HardGateFailure {
  code: string;
  message: string;
}

export interface HardGateResult {
  passed: boolean;
  failures: HardGateFailure[];
}

export interface AiEvidence {
  field: string;
  quote: string;
}

export interface AiEvaluation {
  direction: string;
  score: number;
  confidence: Confidence;
  matched: string[];
  gaps: string[];
  evidence: AiEvidence[];
  risk_flags: RiskFlag[];
  reason: string;
  filter_reason: string;
}

export interface EvaluationDecision {
  outcome: 'pass' | 'reject';
  queueTarget: 'auto' | 'manual' | 'none';
  reasons: string[];
}

export interface EvaluationRecord {
  id: string;
  jobId: string;
  profileId: string;
  abilityVersion: number;
  criteriaVersion: number;
  promptVersion: string;
  jdHash: string;
  cacheKey: string;
  hardGate: HardGateResult | null;
  ai: AiEvaluation | null;
  decision: EvaluationDecision;
  error: string | null;
  createdAt: number;
}

export interface FilteredJobRecord {
  id: string;
  profileId: string;
  jobId: string;
  criteriaVersion: number;
  reason: string;
  filteredAt: number;
}

export interface QueueItem {
  id: string;
  jobId: string;
  profileId: string;
  fromRunId: string;
  evaluationId: string;
  status: QueueStatus;
  order: number;
  createdAt: number;
  updatedAt: number;
}

export interface ManualFollowup {
  id: string;
  jobId: string;
  profileId: string;
  evaluationId: string;
  reason: string;
  status: 'open' | 'done';
  createdAt: number;
  updatedAt: number;
}

export interface ContactedHr {
  hrKey: string;
  company: string;
  hrName?: string;
  hrId?: string;
  jobId: string;
  companyTitleKey: string;
  source: 'plugin' | 'boss_observed';
  contactedAt: number;
}

export interface ApplicationAttempt {
  id: string;
  jobId: string;
  queueItemId: string;
  runId: string;
  startedAt: number;
  finishedAt: number | null;
  result: 'applied' | 'unknown' | 'failed';
  evidence: string | null;
  errorCode: string | null;
  durationMs: number | null;
  companyTitleKey: string;
  source?: JobSource;
  sourceKeyword?: string;
  sourceCondition?: string;
}

export interface RunCounters {
  collected: number;
  coarseRejected: number;
  hardGateRejected: number;
  aiRejected: number;
  queued: number;
  manualFollowup: number;
  applied: number;
  unknown: number;
  failed: number;
  aiErrors: number;
  detailErrors: number;
}

export interface RunRecord {
  id: string;
  profileId: string;
  mode: RunMode;
  source: RunSource;
  status: RunStatus;
  phase: string;
  startedAt: number;
  endedAt: number | null;
  error: string | null;
  snapshot: {
    abilityVersion: number;
    criteriaVersion: number;
    scoreThreshold: number;
    minConfidence: Confidence;
    safety: SafetySettings;
    dedupe: DedupeSettings;
    ai: { baseUrl: string; model: string };
  };
  checkpoint: { keywordIndex: number; queryIndex: number } | null;
  counters: RunCounters;
  currentJob?: RunCurrentJob | null;
}

export interface RunCurrentJob {
  jobId: string;
  title: string;
  company: string;
  city?: string;
  salaryText?: string;
  stage: 'screening' | 'delivering';
}

export interface RunItem {
  id: string;
  runId: string;
  jobId: string;
  title: string;
  company: string;
  stage: 'coarse' | 'detail' | 'hard_gate' | 'ai' | 'queue' | 'manual' | 'delivery';
  outcome: 'rejected' | 'queued' | 'manual_followup' | 'applied' | 'unknown' | 'failed' | 'error';
  reason: string;
  createdAt: number;
  url?: string;
  source?: JobSource;
  sourceKeyword?: string;
  sourceCondition?: string;
}

export interface GreetResult {
  status: 'applied' | 'unknown' | 'failed';
  evidence: string;
  errorCode?: string;
}

export interface GreetOutcome {
  result: GreetResult;
  risk: RiskSignal | null;
}

export interface RiskSignal {
  code: 'captcha' | 'rate_limit' | 'daily_limit' | 'login_required' | 'structure_changed';
  message: string;
}

export interface AdapterSelfCheck {
  ok: boolean;
  issues: string[];
  url: string;
}

export interface RunProgressEvent {
  runId: string;
  phase: string;
  status: RunStatus;
  counters: RunCounters;
  currentJob?: RunCurrentJob | null;
  message?: string;
}

export type ActivityLogLevel = 'info' | 'success' | 'warn' | 'error';

export interface ActivityLog {
  id: string;
  createdAt: number;
  level: ActivityLogLevel;
  category: string;
  message: string;
  runId?: string;
  jobId?: string;
}

export interface RunControl {
  stopped: boolean;
  signal?: AbortSignal;
}

export interface SearchQuery {
  keyword: string;
  city: string;
  jobType: string | null;
  experienceLabels?: string[];
  companySizes?: string[];
  financingStages?: string[];
  industries?: string[];
  salaryRange?: string;
}

export type RecommendQuery = Omit<SearchQuery, 'keyword'>;
