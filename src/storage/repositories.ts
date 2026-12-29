import type { IDBPDatabase } from 'idb';
import { DEFAULT_PROFILE_ID, PROMPT_VERSION } from '@/core/constants';
import { addCompanyTitleContact, type DedupeContext } from '@/core/dedupe';
import { hashText } from '@/core/hash';
import { newId } from '@/core/ids';
import { companyTitleKeyFor } from '@/core/normalize';
import type {
  ActivityLog,
  ActivityLogLevel,
  AbilityProfileData,
  AbilityProfileRecord,
  ApplicationAttempt,
  ContactedHr,
  CriteriaData,
  CriteriaRecord,
  EvaluationRecord,
  FilteredJobRecord,
  JobRecord,
  ManualFollowup,
  ProfileRecord,
  QueueItem,
  QueueStatus,
  ResumeRecord,
  RunItem,
  RunRecord,
} from '@/core/types';
import { APP_STORE_NAMES, type AppDB } from './db';

const MAX_ACTIVITY_LOGS = 500;
const FILTERED_JOB_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export class Repositories {
  constructor(
    private readonly db: IDBPDatabase<AppDB>,
    private readonly now: () => number = () => Date.now(),
  ) {}

  async ensureDefaultProfile(profileId = DEFAULT_PROFILE_ID): Promise<ProfileRecord> {
    const existing = await this.db.get('profiles', profileId);
    if (existing) return existing;
    const profile: ProfileRecord = {
      id: profileId,
      name: '默认档案',
      active: true,
      createdAt: this.now(),
    };
    await this.db.put('profiles', profile);
    return profile;
  }

  async addLog(input: {
    level: ActivityLogLevel;
    category: string;
    message: string;
    runId?: string;
    jobId?: string;
  }): Promise<ActivityLog> {
    const log: ActivityLog = {
      id: newId('log'),
      createdAt: this.now(),
      ...input,
    };
    await this.db.put('activity_logs', log);
    const rows = await this.db.getAll('activity_logs');
    if (rows.length > MAX_ACTIVITY_LOGS) {
      rows.sort((a, b) => a.createdAt - b.createdAt);
      for (const old of rows.slice(0, rows.length - MAX_ACTIVITY_LOGS)) {
        await this.db.delete('activity_logs', old.id);
      }
    }
    return log;
  }

  async listLogs(limit = 200): Promise<ActivityLog[]> {
    const rows = await this.db.getAll('activity_logs');
    return rows.sort((a, b) => b.createdAt - a.createdAt).slice(0, Math.max(0, limit));
  }

  async clearLogs(): Promise<void> {
    await this.db.clear('activity_logs');
  }

  async getProfile(profileId = DEFAULT_PROFILE_ID): Promise<ProfileRecord | null> {
    return (await this.db.get('profiles', profileId)) ?? null;
  }

  async saveResume(input: {
    profileId: string;
    fileName: string;
    mime: string;
    blob: Blob;
    text: string;
  }): Promise<ResumeRecord> {
    const record: ResumeRecord = {
      id: newId('resume'),
      ...input,
      textHash: hashText(input.text),
      createdAt: this.now(),
    };
    await this.db.put('resumes', record);
    return record;
  }

  async getResume(id: string): Promise<ResumeRecord | null> {
    return (await this.db.get('resumes', id)) ?? null;
  }

  async getLatestResume(profileId: string): Promise<ResumeRecord | null> {
    const rows = await this.db.getAll('resumes');
    return (
      rows
        .filter((record) => record.profileId === profileId)
        .sort((a, b) => b.createdAt - a.createdAt)[0] ?? null
    );
  }

  async saveAbilityProfile(
    profileId: string,
    resumeId: string,
    data: AbilityProfileData,
    model: string,
  ): Promise<AbilityProfileRecord> {
    const current = await this.getCurrentAbilityProfile(profileId);
    const timestamp = this.now();
    const record: AbilityProfileRecord = {
      id: newId('ability'),
      profileId,
      resumeId,
      version: (current?.version ?? 0) + 1,
      ...data,
      model,
      promptVersion: PROMPT_VERSION,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await this.db.put('ability_profiles', record);
    return record;
  }

  async getCurrentAbilityProfile(profileId: string): Promise<AbilityProfileRecord | null> {
    const rows = await this.db.getAllFromIndex('ability_profiles', 'by-profile', profileId);
    rows.sort((a, b) => b.version - a.version);
    return rows[0] ?? null;
  }

  async saveCriteria(profileId: string, data: CriteriaData, confirmed: boolean): Promise<CriteriaRecord> {
    const current = await this.getCurrentCriteria(profileId);
    const timestamp = this.now();
    const record: CriteriaRecord = {
      id: newId('criteria'),
      profileId,
      version: (current?.version ?? 0) + 1,
      data,
      confirmed,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await this.db.put('criteria', record);
    return record;
  }

  async getCurrentCriteria(profileId: string): Promise<CriteriaRecord | null> {
    const rows = await this.db.getAllFromIndex('criteria', 'by-profile', profileId);
    rows.sort((a, b) => b.version - a.version);
    return rows[0] ?? null;
  }

  async upsertJob(record: JobRecord): Promise<void> {
    await this.db.put('jobs', record);
  }

  async getJob(jobId: string): Promise<JobRecord | null> {
    return (await this.db.get('jobs', jobId)) ?? null;
  }

  async saveEvaluation(record: EvaluationRecord): Promise<void> {
    await this.db.put('evaluations', record);
  }

  async saveFilteredJob(input: {
    profileId: string;
    jobId: string;
    criteriaVersion: number;
    reason: string;
  }): Promise<FilteredJobRecord> {
    const record: FilteredJobRecord = {
      id: `${input.profileId}:${input.jobId}`,
      profileId: input.profileId,
      jobId: input.jobId,
      criteriaVersion: input.criteriaVersion,
      reason: input.reason,
      filteredAt: this.now(),
    };
    await this.db.put('filtered_jobs', record);
    return record;
  }

  async listFilteredJobs(profileId: string): Promise<FilteredJobRecord[]> {
    const rows = await this.db.getAllFromIndex('filtered_jobs', 'by-profile', profileId);
    return rows.sort((a, b) => b.filteredAt - a.filteredAt);
  }

  async getEvaluation(id: string): Promise<EvaluationRecord | null> {
    return (await this.db.get('evaluations', id)) ?? null;
  }

  async findEvaluationByCacheKey(cacheKey: string): Promise<EvaluationRecord | null> {
    const rows = await this.db.getAllFromIndex('evaluations', 'by-cache', cacheKey);
    return rows[0] ?? null;
  }

  async listFailedEvaluations(profileId: string): Promise<EvaluationRecord[]> {
    const rows = await this.db.getAll('evaluations');
    return rows
      .filter((record) => record.profileId === profileId && record.error)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  async addQueueItem(input: {
    jobId: string;
    profileId: string;
    fromRunId: string;
    evaluationId: string;
  }): Promise<QueueItem | null> {
    const existing = await this.db.getAllFromIndex('queue_items', 'by-job', input.jobId);
    if (existing.length > 0) return null;
    const all = await this.db.getAll('queue_items');
    const order = all.reduce((max, item) => Math.max(max, item.order), 0) + 1;
    const timestamp = this.now();
    const item: QueueItem = {
      id: newId('queue'),
      ...input,
      status: 'pending',
      order,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await this.db.put('queue_items', item);
    return item;
  }

  async listQueueItems(filter: { status?: QueueStatus; profileId?: string } = {}): Promise<QueueItem[]> {
    const all = await this.db.getAll('queue_items');
    return all
      .filter((item) => (filter.status ? item.status === filter.status : true))
      .filter((item) => (filter.profileId ? item.profileId === filter.profileId : true))
      .sort((a, b) => a.order - b.order);
  }

  async updateQueueItemStatus(id: string, status: QueueStatus): Promise<QueueItem | null> {
    const item = await this.db.get('queue_items', id);
    if (!item) return null;
    const updated: QueueItem = { ...item, status, updatedAt: this.now() };
    await this.db.put('queue_items', updated);
    return updated;
  }

  async updateQueueItemEvaluation(id: string, evaluationId: string): Promise<void> {
    const item = await this.db.get('queue_items', id);
    if (!item) return;
    await this.db.put('queue_items', { ...item, evaluationId, updatedAt: this.now() });
  }

  async removeQueueItem(id: string): Promise<void> {
    await this.db.delete('queue_items', id);
  }

  async reconcileDeliveringItems(now = this.now()): Promise<number> {
    const items = await this.db.getAll('queue_items');
    let count = 0;
    for (const item of items.filter((candidate) => candidate.status === 'delivering')) {
      await this.db.put('queue_items', { ...item, status: 'unknown', updatedAt: now });
      const job = await this.db.get('jobs', item.jobId);
      await this.db.put('application_attempts', {
        id: newId('attempt'),
        jobId: item.jobId,
        queueItemId: item.id,
        runId: item.fromRunId,
        startedAt: item.updatedAt,
        finishedAt: now,
        result: 'unknown',
        evidence: '扩展后台重启，投递结果未知，请人工核对',
        errorCode: 'SW_RESTART',
        durationMs: Math.max(0, now - item.updatedAt),
        companyTitleKey: job ? companyTitleKeyFor(job.company, job.title) : '',
      });
      count += 1;
    }
    return count;
  }

  async resolveUnknownQueueItem(
    queueItemId: string,
    resolution: 'applied' | 'not_delivered',
  ): Promise<void> {
    const item = await this.db.get('queue_items', queueItemId);
    if (!item) throw new Error('队列项不存在');
    if (item.status !== 'unknown') throw new Error('只能处理结果未知的队列项');
    const timestamp = this.now();
    if (resolution === 'applied') {
      await this.db.put('queue_items', { ...item, status: 'applied', updatedAt: timestamp });
      return;
    }

    await this.db.put('queue_items', { ...item, status: 'failed', updatedAt: timestamp });
    const attempts = await this.db.getAll('application_attempts');
    for (const attempt of attempts.filter(
      (candidate) => candidate.queueItemId === queueItemId && candidate.result === 'unknown',
    )) {
      await this.db.put('application_attempts', {
        ...attempt,
        result: 'failed',
        evidence: `${attempt.evidence ?? '投递结果未知'}（人工标记未投递）`,
      });
    }
    const contacts = await this.db.getAll('contacted_hrs');
    for (const contact of contacts.filter(
      (candidate) => candidate.jobId === item.jobId && candidate.source === 'plugin',
    )) {
      await this.db.delete('contacted_hrs', contact.hrKey);
    }
  }

  async addManualFollowup(input: {
    jobId: string;
    profileId: string;
    evaluationId: string;
    reason: string;
  }): Promise<ManualFollowup | null> {
    const existing = await this.db.getAllFromIndex('manual_followups', 'by-job', input.jobId);
    if (existing.some((item) => item.profileId === input.profileId)) return null;
    const timestamp = this.now();
    const item: ManualFollowup = {
      id: newId('manual'),
      ...input,
      status: 'open',
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await this.db.put('manual_followups', item);
    return item;
  }

  async listManualFollowups(profileId: string): Promise<ManualFollowup[]> {
    const rows = await this.db.getAllFromIndex('manual_followups', 'by-profile', profileId);
    return rows.sort((a, b) => b.createdAt - a.createdAt);
  }

  async markManualFollowupDone(id: string): Promise<void> {
    const item = await this.db.get('manual_followups', id);
    if (!item) return;
    await this.db.put('manual_followups', { ...item, status: 'done', updatedAt: this.now() });
  }

  async recordContactedHr(contact: ContactedHr): Promise<void> {
    const existing = await this.db.get('contacted_hrs', contact.hrKey);
    if (existing) {
      await this.db.put('contacted_hrs', {
        ...contact,
        contactedAt: Math.max(existing.contactedAt, contact.contactedAt),
      });
      return;
    }
    await this.db.put('contacted_hrs', contact);
  }

  async hasContactedHr(hrKey: string): Promise<boolean> {
    return Boolean(await this.db.get('contacted_hrs', hrKey));
  }

  async saveAttempt(attempt: ApplicationAttempt): Promise<void> {
    await this.db.put('application_attempts', attempt);
  }

  async listAttempts(): Promise<ApplicationAttempt[]> {
    const rows = await this.db.getAll('application_attempts');
    return rows.sort((a, b) => b.startedAt - a.startedAt);
  }

  async countDeliveredSince(since: number): Promise<number> {
    const rows = await this.db.getAll('application_attempts');
    return rows.filter((attempt) => attempt.result !== 'failed' && attempt.startedAt >= since).length;
  }

  async buildDedupeContext(input: {
    profileId: string;
    companyTitleWindowDays: number;
    abilityVersion: number;
    criteriaVersion: number;
    promptVersion: string;
  }): Promise<DedupeContext> {
    const [attempts, queue, manual, contacts, evaluations, filteredJobs] = await Promise.all([
      this.db.getAll('application_attempts'),
      this.db.getAll('queue_items'),
      this.db.getAll('manual_followups'),
      this.db.getAll('contacted_hrs'),
      this.db.getAll('evaluations'),
      this.db.getAll('filtered_jobs'),
    ]);

    const appliedJobIds = new Set(
      attempts
        .filter((attempt) => attempt.result === 'applied' || attempt.result === 'unknown')
        .map((attempt) => attempt.jobId),
    );
    const activeJobIds = new Set([...queue.map((item) => item.jobId), ...manual.map((item) => item.jobId)]);
    const now = this.now();
    const filteredJobIds = new Set(
      filteredJobs
        .filter(
          (record) =>
            record.profileId === input.profileId &&
            record.criteriaVersion === input.criteriaVersion &&
            now - record.filteredAt <= FILTERED_JOB_TTL_MS,
        )
        .map((record) => record.jobId),
    );
    const evaluatedJobIds = new Set(
      evaluations
        .filter(
          (evaluation) =>
            evaluation.profileId === input.profileId &&
            evaluation.abilityVersion === input.abilityVersion &&
            evaluation.criteriaVersion === input.criteriaVersion &&
            evaluation.promptVersion === input.promptVersion &&
            !evaluation.error,
        )
        .map((evaluation) => evaluation.jobId),
    );

    const ctx: DedupeContext = {
      appliedJobIds,
      activeJobIds,
      evaluatedJobIds,
      filteredJobIds,
      contactedHrKeys: new Set(contacts.map((contact) => contact.hrKey)),
      contactedCompanyTitles: [],
      companyTitleWindowDays: input.companyTitleWindowDays,
    };

    for (const attempt of attempts) {
      if (attempt.result === 'applied' || attempt.result === 'unknown') {
        addCompanyTitleContact(ctx, attempt.companyTitleKey, attempt.startedAt);
      }
    }
    for (const contact of contacts) {
      addCompanyTitleContact(ctx, contact.companyTitleKey, contact.contactedAt);
    }
    return ctx;
  }

  async saveRun(run: RunRecord): Promise<void> {
    await this.db.put('runs', run);
  }

  async getRun(id: string): Promise<RunRecord | null> {
    return (await this.db.get('runs', id)) ?? null;
  }

  async listRuns(): Promise<RunRecord[]> {
    const rows = await this.db.getAll('runs');
    return rows.sort((a, b) => b.startedAt - a.startedAt);
  }

  async saveRunItem(item: RunItem): Promise<void> {
    await this.db.put('run_items', item);
  }

  async listRunItems(runId: string): Promise<RunItem[]> {
    const rows = await this.db.getAllFromIndex('run_items', 'by-run', runId);
    return rows.sort((a, b) => a.createdAt - b.createdAt);
  }

  async clearAll(): Promise<void> {
    for (const name of APP_STORE_NAMES) {
      await this.db.clear(name);
    }
  }
}
