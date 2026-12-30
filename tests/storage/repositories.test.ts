import { afterEach, describe, expect, it } from 'vitest';
import { openDB } from 'idb';
import { DEFAULT_PROFILE_ID } from '@/core/constants';
import {
  DEFAULT_SETTINGS,
  EMPTY_ABILITY_PROFILE,
  EMPTY_CRITERIA,
  createEmptyCounters,
} from '@/core/defaults';
import { deleteAppDb, openAppDb } from '@/storage/db';
import { Repositories } from '@/storage/repositories';
import type {
  ActivityLog,
  ApplicationAttempt,
  ContactedHr,
  EvaluationRecord,
  FilteredJobRecord,
  JobDetail,
  JobRecord,
  ManualFollowup,
  QueueItem,
  RunRecord,
} from '@/core/types';

const dbNames: string[] = [];
const openDbs: Array<{ close(): void }> = [];
const now = 1_800_000_000_000;

async function setup() {
  const name = `test-${crypto.randomUUID()}`;
  dbNames.push(name);
  let clock = now;
  const db = await openAppDb(name);
  openDbs.push(db);
  const repos = new Repositories(db, () => {
    clock += 1000;
    return clock;
  });
  await repos.ensureDefaultProfile();
  return { db, repos };
}

afterEach(async () => {
  for (const db of openDbs.splice(0)) db.close();
  for (const name of dbNames.splice(0)) {
    await deleteAppDb(name);
  }
});

function detail(jobId = 'job-1'): JobDetail {
  return {
    jobId,
    title: 'Java开发工程师',
    company: '甲公司',
    hrId: 'hr-1',
    hrName: '张三',
    salaryText: '15-25K',
    city: '杭州',
    experienceText: '1-3年',
    educationText: '本科',
    hrActiveDays: 0,
    tags: ['1-3年', '本科'],
    jobType: '全职',
    url: `https://www.zhipin.com/job_detail/${jobId}.html`,
    source: 'search',
    jd: '负责 Java 后端开发。1-3年经验，本科及以上。',
    jdHash: 'hash-' + jobId,
    fetchedAt: now,
  };
}

describe('Repositories', () => {
  it('creates a default profile and versions resume data', async () => {
    const { repos } = await setup();
    const profile = await repos.ensureDefaultProfile();
    expect(profile.id).toBe(DEFAULT_PROFILE_ID);

    const resume = await repos.saveResume({
      profileId: profile.id,
      fileName: 'cv.pdf',
      mime: 'application/pdf',
      blob: new Blob(['resume']),
      text: 'Java 后端开发',
    });
    expect(resume.textHash).toHaveLength(16);

    const first = await repos.saveAbilityProfile(profile.id, resume.id, EMPTY_ABILITY_PROFILE, 'model-a');
    const second = await repos.saveAbilityProfile(profile.id, resume.id, { ...EMPTY_ABILITY_PROFILE, skills: ['Java'] }, 'model-a');
    expect(first.version).toBe(1);
    expect(second.version).toBe(2);
    expect((await repos.getCurrentAbilityProfile(profile.id))?.skills).toEqual(['Java']);

    await repos.saveCriteria(profile.id, EMPTY_CRITERIA, false);
    const criteria = await repos.saveCriteria(profile.id, { ...EMPTY_CRITERIA, scoreThreshold: 85 }, true);
    expect(criteria.version).toBe(2);
    expect(criteria.confirmed).toBe(true);
    expect((await repos.getCurrentCriteria(profile.id))?.version).toBe(2);
  });

  it('stores jobs and evaluations and finds cache entries', async () => {
    const { repos } = await setup();
    const jobDetail = detail('job-1');
    const jobRecord: JobRecord = { ...jobDetail, detail: jobDetail, discoveredAt: now };
    await repos.upsertJob(jobRecord);
    expect((await repos.getJob('job-1'))?.detail?.jdHash).toBe('hash-job-1');

    const evaluation: EvaluationRecord = {
      id: 'eval-1',
      jobId: 'job-1',
      profileId: DEFAULT_PROFILE_ID,
      abilityVersion: 1,
      criteriaVersion: 1,
      promptVersion: '2026-12-28.v1',
      jdHash: 'hash-job-1',
      cacheKey: 'cache-1',
      hardGate: { passed: true, failures: [] },
      ai: null,
      decision: { outcome: 'reject', queueTarget: 'none', reasons: ['低分'] },
      error: null,
      createdAt: now,
    };
    await repos.saveEvaluation(evaluation);
    expect((await repos.findEvaluationByCacheKey('cache-1'))?.id).toBe('eval-1');
    expect((await repos.getEvaluation('eval-1'))?.jobId).toBe('job-1');
  });

  it('persists filtered jobs for dedupe scoped by criteria version', async () => {
    const { repos } = await setup();
    await repos.saveFilteredJob({
      profileId: DEFAULT_PROFILE_ID,
      jobId: 'job-filtered',
      criteriaVersion: 2,
      reason: '城市不符合：北京',
    });
    const saved = await repos.listFilteredJobs(DEFAULT_PROFILE_ID);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      profileId: DEFAULT_PROFILE_ID,
      jobId: 'job-filtered',
      criteriaVersion: 2,
      reason: '城市不符合：北京',
    });
    const matching = await repos.buildDedupeContext({
      profileId: DEFAULT_PROFILE_ID,
      companyTitleWindowDays: 90,
      abilityVersion: 1,
      criteriaVersion: 2,
      promptVersion: '2026-12-28.v3',
    });
    expect(matching.filteredJobIds.has('job-filtered')).toBe(true);
    const stale = await repos.buildDedupeContext({
      profileId: DEFAULT_PROFILE_ID,
      companyTitleWindowDays: 90,
      abilityVersion: 1,
      criteriaVersion: 3,
      promptVersion: '2026-12-28.v3',
    });
    expect(stale.filteredJobIds.has('job-filtered')).toBe(false);
  });

  it('manages queue items, manual follow-ups, contacts and attempts', async () => {
    const { repos } = await setup();
    const first = await repos.addQueueItem({ jobId: 'job-1', profileId: DEFAULT_PROFILE_ID, fromRunId: 'run-1', evaluationId: 'eval-1' });
    expect(first?.order).toBe(1);
    expect(await repos.addQueueItem({ jobId: 'job-1', profileId: DEFAULT_PROFILE_ID, fromRunId: 'run-1', evaluationId: 'eval-1' })).toBeNull();

    const second = await repos.addQueueItem({ jobId: 'job-2', profileId: DEFAULT_PROFILE_ID, fromRunId: 'run-1', evaluationId: 'eval-2' });
    expect(second?.order).toBe(2);
    expect((await repos.listQueueItems({ status: 'pending' })).map((item) => item.jobId)).toEqual(['job-1', 'job-2']);
    expect((await repos.updateQueueItemStatus(first!.id, 'applied'))?.status).toBe('applied');

    expect(await repos.addManualFollowup({ jobId: 'job-3', profileId: DEFAULT_PROFILE_ID, evaluationId: 'eval-3', reason: '同 HR' })).not.toBeNull();
    expect(await repos.addManualFollowup({ jobId: 'job-3', profileId: DEFAULT_PROFILE_ID, evaluationId: 'eval-3', reason: '同 HR' })).toBeNull();
    expect((await repos.listManualFollowups(DEFAULT_PROFILE_ID)).length).toBe(1);

    await repos.recordContactedHr({
      hrKey: 'hr:hr-1',
      company: '甲公司',
      hrName: '张三',
      hrId: 'hr-1',
      jobId: 'job-1',
      companyTitleKey: '甲公司::java开发工程师',
      source: 'plugin',
      contactedAt: now,
    });
    expect(await repos.hasContactedHr('hr:hr-1')).toBe(true);

    await repos.saveAttempt({
      id: 'attempt-1',
      jobId: 'job-1',
      queueItemId: 'q-1',
      runId: 'run-1',
      startedAt: now,
      finishedAt: now + 500,
      result: 'applied',
      evidence: '继续沟通',
      errorCode: null,
      durationMs: 500,
      companyTitleKey: '甲公司::java开发工程师',
    });
    expect(await repos.countDeliveredSince(now - 1)).toBe(1);
    expect((await repos.listAttempts()).length).toBe(1);
  });

  it('builds dedupe context from persisted facts', async () => {
    const { repos } = await setup();
    await repos.addQueueItem({ jobId: 'queued-job', profileId: DEFAULT_PROFILE_ID, fromRunId: 'run-1', evaluationId: 'e-0' });
    await repos.saveAttempt({
      id: 'attempt-1',
      jobId: 'applied-job',
      queueItemId: 'q-1',
      runId: 'run-1',
      startedAt: now,
      finishedAt: now,
      result: 'applied',
      evidence: 'ok',
      errorCode: null,
      durationMs: 0,
      companyTitleKey: '甲公司::java开发工程师',
    });
    await repos.recordContactedHr({
      hrKey: 'hr:hr-9',
      company: '乙公司',
      jobId: 'applied-job',
      companyTitleKey: '乙公司::后端开发',
      source: 'plugin',
      contactedAt: now,
    });
    await repos.saveEvaluation({
      id: 'eval-1',
      jobId: 'evaluated-job',
      profileId: DEFAULT_PROFILE_ID,
      abilityVersion: 1,
      criteriaVersion: 2,
      promptVersion: 'p1',
      jdHash: 'h',
      cacheKey: 'c',
      hardGate: { passed: true, failures: [] },
      ai: null,
      decision: { outcome: 'reject', queueTarget: 'none', reasons: ['no'] },
      error: null,
      createdAt: now,
    });

    const ctx = await repos.buildDedupeContext({
      profileId: DEFAULT_PROFILE_ID,
      companyTitleWindowDays: 90,
      abilityVersion: 1,
      criteriaVersion: 2,
      promptVersion: 'p1',
    });
    expect(ctx.appliedJobIds.has('applied-job')).toBe(true);
    expect(ctx.activeJobIds.has('queued-job')).toBe(true);
    expect(ctx.evaluatedJobIds.has('evaluated-job')).toBe(true);
    expect(ctx.contactedHrKeys.has('hr:hr-9')).toBe(true);
    expect(ctx.contactedCompanyTitles.map((item) => item.key)).toContain('甲公司::java开发工程师');
  });

  it('resolves unknown queue items and repairs dedupe records when not delivered', async () => {
    const { repos } = await setup();
    const item = await repos.addQueueItem({
      jobId: 'job-unknown',
      profileId: DEFAULT_PROFILE_ID,
      fromRunId: 'run-unknown',
      evaluationId: 'eval-unknown',
    });
    await repos.updateQueueItemStatus(item!.id, 'unknown');
    await repos.saveAttempt({
      id: 'attempt-unknown',
      jobId: 'job-unknown',
      queueItemId: item!.id,
      runId: 'run-unknown',
      startedAt: now,
      finishedAt: now + 100,
      result: 'unknown',
      evidence: '无法确认',
      errorCode: 'UNCERTAIN',
      durationMs: 100,
      companyTitleKey: '甲公司::java开发工程师',
    });
    await repos.recordContactedHr({
      hrKey: 'hr:hr-unknown',
      company: '甲公司',
      jobId: 'job-unknown',
      companyTitleKey: '甲公司::java开发工程师',
      source: 'plugin',
      contactedAt: now,
    });

    await repos.resolveUnknownQueueItem(item!.id, 'not_delivered');
    expect((await repos.listQueueItems())[0]?.status).toBe('failed');
    expect((await repos.listAttempts())[0]?.result).toBe('failed');
    expect(await repos.hasContactedHr('hr:hr-unknown')).toBe(false);
    const ctx = await repos.buildDedupeContext({
      profileId: DEFAULT_PROFILE_ID,
      companyTitleWindowDays: 90,
      abilityVersion: 1,
      criteriaVersion: 1,
      promptVersion: 'p',
    });
    expect(ctx.appliedJobIds.has('job-unknown')).toBe(false);
    expect(ctx.contactedCompanyTitles).toEqual([]);

    const appliedItem = await repos.addQueueItem({
      jobId: 'job-unknown-applied',
      profileId: DEFAULT_PROFILE_ID,
      fromRunId: 'run-unknown',
      evaluationId: 'eval-unknown-2',
    });
    await repos.updateQueueItemStatus(appliedItem!.id, 'unknown');
    await repos.resolveUnknownQueueItem(appliedItem!.id, 'applied');
    expect((await repos.listQueueItems()).find((entry) => entry.id === appliedItem!.id)?.status).toBe('applied');
  });

  it('stores runs and run items, and clears all stores', async () => {
    const { db, repos } = await setup();
    const run: RunRecord = {
      id: 'run-1',
      profileId: DEFAULT_PROFILE_ID,
      mode: 'screen',
      source: 'search',
      status: 'running',
      phase: 'screening',
      startedAt: now,
      endedAt: null,
      error: null,
      snapshot: {
        abilityVersion: 1,
        criteriaVersion: 1,
        scoreThreshold: 80,
        minConfidence: 'high',
        safety: {
          dailyCap: 40,
          perRunCap: 20,
          minIntervalMs: 1,
          maxIntervalMs: 2,
          batchSize: 10,
          batchRestMinMs: 1,
          batchRestMaxMs: 2,
          candidateCapPerRun: 100,
          aiConcurrency: 2,
          sourceBatchSize: 5,
        },
        dedupe: { companyTitleWindowDays: 90 },
        ai: { baseUrl: 'https://api.example.com/v1', model: 'm' },
      },
      checkpoint: null,
      counters: createEmptyCounters(),
    };
    await repos.saveRun(run);
    await repos.saveRunItem({ id: 'run-1:job-1', runId: 'run-1', jobId: 'job-1', title: 'Java', company: '甲公司', stage: 'queue', outcome: 'queued', reason: 'ok', createdAt: now });
    expect((await repos.getRun('run-1'))?.status).toBe('running');
    expect((await repos.listRuns()).length).toBe(1);
    expect((await repos.listRunItems('run-1')).length).toBe(1);

    await repos.clearAll();
    expect(await repos.getProfile(DEFAULT_PROFILE_ID)).toBeNull();
  });

  it('lists run items newest first', async () => {
    const { repos } = await setup();
    await repos.saveRunItem({
      id: 'run-1:old',
      runId: 'run-1',
      jobId: 'old',
      title: '旧岗位',
      company: '甲公司',
      stage: 'coarse',
      outcome: 'rejected',
      reason: '旧',
      createdAt: 100,
    });
    await repos.saveRunItem({
      id: 'run-1:new',
      runId: 'run-1',
      jobId: 'new',
      title: '新岗位',
      company: '乙公司',
      stage: 'queue',
      outcome: 'queued',
      reason: '新',
      createdAt: 200,
    });
    expect((await repos.listRunItems('run-1')).map((item) => item.jobId)).toEqual([
      'new',
      'old',
    ]);
  });

  it('cleans old history data while preserving active queue and dedupe records', async () => {
    const { db, repos } = await setup();
    const day = 24 * 60 * 60 * 1000;
    const old = now - 8 * day;
    const recent = now - day;
    const cutoff = now - 7 * day;
    const run = (id: string, startedAt: number): RunRecord => ({
      id,
      profileId: DEFAULT_PROFILE_ID,
      mode: 'screen',
      source: 'search',
      status: 'completed',
      phase: 'done',
      startedAt,
      endedAt: startedAt + 1000,
      error: null,
      snapshot: {
        abilityVersion: 1,
        criteriaVersion: 1,
        scoreThreshold: 80,
        minConfidence: 'high',
        safety: DEFAULT_SETTINGS.safety,
        dedupe: DEFAULT_SETTINGS.dedupe,
        ai: { baseUrl: '', model: '' },
      },
      checkpoint: null,
      counters: createEmptyCounters(),
    });
    await repos.saveRun(run('run-old', old));
    await repos.saveRun(run('run-recent', recent));
    await repos.saveRunItem({
      id: 'run-old:job-old',
      runId: 'run-old',
      jobId: 'job-old',
      title: '旧岗位',
      company: '甲公司',
      stage: 'coarse',
      outcome: 'rejected',
      reason: '旧',
      createdAt: old,
    });
    await repos.saveRunItem({
      id: 'run-recent:job-recent',
      runId: 'run-recent',
      jobId: 'job-recent',
      title: '新岗位',
      company: '甲公司',
      stage: 'queue',
      outcome: 'queued',
      reason: '新',
      createdAt: recent,
    });
    const log = (id: string, createdAt: number): ActivityLog => ({
      id,
      createdAt,
      level: 'info',
      category: 'run',
      message: id,
    });
    await db.put('activity_logs', log('log-old', old));
    await db.put('activity_logs', log('log-recent', recent));
    const filtered = (jobId: string, filteredAt: number): FilteredJobRecord => ({
      id: `${DEFAULT_PROFILE_ID}:${jobId}`,
      profileId: DEFAULT_PROFILE_ID,
      jobId,
      criteriaVersion: 1,
      reason: '旧过滤',
      filteredAt,
    });
    await db.put('filtered_jobs', filtered('filtered-old', old));
    await db.put('filtered_jobs', filtered('filtered-recent', recent));
    const attempt = (id: string, jobId: string, startedAt: number): ApplicationAttempt => ({
      id,
      jobId,
      queueItemId: `queue-${jobId}`,
      runId: 'run-old',
      startedAt,
      finishedAt: startedAt + 10,
      result: 'applied',
      evidence: 'ok',
      errorCode: null,
      durationMs: 10,
      companyTitleKey: `甲公司::${jobId}`,
    });
    await repos.saveAttempt(attempt('attempt-old', 'applied-old', old));
    await repos.saveAttempt(attempt('attempt-recent', 'applied-recent', recent));
    const queueItem = (id: string, jobId: string, status: QueueItem['status'], updatedAt: number): QueueItem => ({
      id,
      jobId,
      profileId: DEFAULT_PROFILE_ID,
      fromRunId: 'run-old',
      evaluationId: 'eval-pending',
      status,
      order: 1,
      createdAt: updatedAt,
      updatedAt,
    });
    await db.put('queue_items', queueItem('queue-applied-old', 'queue-applied-old-job', 'applied', old));
    await db.put('queue_items', queueItem('queue-pending-old', 'queue-pending-job', 'pending', old));
    const manual = (id: string, status: ManualFollowup['status'], updatedAt: number): ManualFollowup => ({
      id,
      jobId: id,
      profileId: DEFAULT_PROFILE_ID,
      evaluationId: 'eval-manual',
      reason: '手动',
      status,
      createdAt: updatedAt,
      updatedAt,
    });
    await db.put('manual_followups', manual('manual-done-old', 'done', old));
    await db.put('manual_followups', manual('manual-open-old', 'open', old));
    const evaluation = (id: string, jobId: string, createdAt: number): EvaluationRecord => ({
      id,
      jobId,
      profileId: DEFAULT_PROFILE_ID,
      abilityVersion: 1,
      criteriaVersion: 1,
      promptVersion: '2026-12-28.v3',
      jdHash: `hash-${jobId}`,
      cacheKey: `cache-${id}`,
      hardGate: { passed: true, failures: [] },
      ai: null,
      decision: { outcome: 'reject', queueTarget: 'none', reasons: ['旧'] },
      error: null,
      createdAt,
    });
    await db.put('evaluations', evaluation('eval-old-unused', 'job-eval-old', old));
    await db.put('evaluations', evaluation('eval-pending', 'queue-pending-job', old));
    await db.put('evaluations', evaluation('eval-recent', 'job-eval-recent', recent));
    const oldJob = detail('job-meta-old');
    await db.put('jobs', { ...oldJob, discoveredAt: old });
    const pendingJob = detail('queue-pending-job');
    await db.put('jobs', { ...pendingJob, discoveredAt: old });
    const recentJob = detail('job-meta-recent');
    await db.put('jobs', { ...recentJob, discoveredAt: recent });
    const contact: ContactedHr = {
      hrKey: 'hr:keep',
      company: '甲公司',
      jobId: 'applied-old',
      companyTitleKey: '甲公司::旧岗位',
      source: 'plugin',
      contactedAt: old,
    };
    await db.put('contacted_hrs', contact);

    const removed = await repos.cleanupOldData(cutoff);

    expect(removed).toMatchObject({
      removedRuns: 1,
      removedRunItems: 1,
      removedLogs: 1,
      removedAttempts: 1,
      removedQueueItems: 1,
      removedManualFollowups: 1,
      removedEvaluations: 1,
      removedJobs: 1,
      removedFilteredJobs: 1,
    });
    expect(await db.get('runs', 'run-old')).toBeUndefined();
    expect(await db.get('runs', 'run-recent')).toBeDefined();
    expect(await db.get('run_items', 'run-old:job-old')).toBeUndefined();
    expect(await db.get('run_items', 'run-recent:job-recent')).toBeDefined();
    expect(await db.get('activity_logs', 'log-old')).toBeUndefined();
    expect(await db.get('activity_logs', 'log-recent')).toBeDefined();
    expect(await db.get('filtered_jobs', `${DEFAULT_PROFILE_ID}:filtered-old`)).toBeUndefined();
    expect(await db.get('filtered_jobs', `${DEFAULT_PROFILE_ID}:filtered-recent`)).toBeDefined();
    expect(await db.get('application_attempts', 'attempt-old')).toBeUndefined();
    expect(await db.get('application_attempts', 'attempt-recent')).toBeDefined();
    expect(await db.get('applied_jobs', 'applied-old')).toBeDefined();
    expect(await db.get('queue_items', 'queue-applied-old')).toBeUndefined();
    expect(await db.get('queue_items', 'queue-pending-old')).toBeDefined();
    expect(await db.get('manual_followups', 'manual-done-old')).toBeUndefined();
    expect(await db.get('manual_followups', 'manual-open-old')).toBeDefined();
    expect(await db.get('evaluations', 'eval-old-unused')).toBeUndefined();
    expect(await db.get('evaluations', 'eval-pending')).toBeDefined();
    expect(await db.get('evaluations', 'eval-recent')).toBeDefined();
    expect(await db.get('jobs', 'job-meta-old')).toBeUndefined();
    expect(await db.get('jobs', 'queue-pending-job')).toBeDefined();
    expect(await db.get('jobs', 'job-meta-recent')).toBeDefined();
    expect(await db.get('contacted_hrs', 'hr:keep')).toBeDefined();
    const dedupe = await repos.buildDedupeContext({
      profileId: DEFAULT_PROFILE_ID,
      companyTitleWindowDays: 90,
      abilityVersion: 1,
      criteriaVersion: 1,
      promptVersion: '2026-12-28.v3',
    });
    expect(dedupe.appliedJobIds.has('applied-old')).toBe(true);
  });

  it('stores activity logs newest first, caps history and clears them', async () => {
    const { repos } = await setup();
    for (let index = 0; index < 505; index += 1) {
      await repos.addLog({
        level: index % 2 === 0 ? 'info' : 'warn',
        category: 'queue',
        message: `日志 ${index}`,
      });
    }
    const all = await repos.listLogs(1000);
    expect(all).toHaveLength(500);
    expect(all[0]?.message).toBe('日志 504');
    expect(all[499]?.message).toBe('日志 5');
    expect((await repos.listLogs(3)).map((log) => log.message)).toEqual([
      '日志 504',
      '日志 503',
      '日志 502',
    ]);
    await repos.clearLogs();
    expect(await repos.listLogs()).toEqual([]);
  });

  it('upgrades an existing v1 database without losing profile data', async () => {
    const name = `upgrade-${crypto.randomUUID()}`;
    dbNames.push(name);
    const legacy = await openDB(name, 1, {
      upgrade(db) {
        db.createObjectStore('profiles', { keyPath: 'id' });
      },
    });
    await legacy.put('profiles', {
      id: DEFAULT_PROFILE_ID,
      name: '旧档案',
      active: true,
      createdAt: now,
    });
    legacy.close();

    const db = await openAppDb(name);
    openDbs.push(db);
    const repos = new Repositories(db, () => now);
    expect((await repos.getProfile(DEFAULT_PROFILE_ID))?.name).toBe('旧档案');
    await repos.addLog({ level: 'info', category: 'system', message: '升级后日志' });
    expect((await repos.listLogs())[0]?.message).toBe('升级后日志');
  });
});
