import { deleteDB, openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  ActivityLog,
  AbilityProfileRecord,
  AppliedJobRecord,
  ApplicationAttempt,
  ContactedHr,
  CriteriaRecord,
  EvaluationRecord,
  FilteredJobRecord,
  JobRecord,
  ManualFollowup,
  ProfileRecord,
  QueueItem,
  ResumeRecord,
  RunItem,
  RunRecord,
} from '@/core/types';

export const APP_STORE_NAMES = [
  'profiles',
  'resumes',
  'ability_profiles',
  'criteria',
  'jobs',
  'evaluations',
  'queue_items',
  'manual_followups',
  'contacted_hrs',
  'application_attempts',
  'runs',
  'run_items',
  'activity_logs',
  'filtered_jobs',
  'applied_jobs',
] as const;

export interface AppDB extends DBSchema {
  profiles: { key: string; value: ProfileRecord };
  resumes: { key: string; value: ResumeRecord };
  ability_profiles: {
    key: string;
    value: AbilityProfileRecord;
    indexes: { 'by-profile': string };
  };
  criteria: {
    key: string;
    value: CriteriaRecord;
    indexes: { 'by-profile': string };
  };
  jobs: { key: string; value: JobRecord };
  evaluations: {
    key: string;
    value: EvaluationRecord;
    indexes: { 'by-cache': string; 'by-job': string };
  };
  queue_items: {
    key: string;
    value: QueueItem;
    indexes: { 'by-status': string; 'by-job': string };
  };
  manual_followups: {
    key: string;
    value: ManualFollowup;
    indexes: { 'by-profile': string; 'by-job': string };
  };
  contacted_hrs: { key: string; value: ContactedHr };
  application_attempts: {
    key: string;
    value: ApplicationAttempt;
    indexes: { 'by-job': string; 'by-run': string };
  };
  runs: { key: string; value: RunRecord };
  run_items: {
    key: string;
    value: RunItem;
    indexes: { 'by-run': string };
  };
  activity_logs: { key: string; value: ActivityLog };
  filtered_jobs: {
    key: string;
    value: FilteredJobRecord;
    indexes: { 'by-profile': string };
  };
  applied_jobs: { key: string; value: AppliedJobRecord };
}

export async function openAppDb(name = 'job-pilot'): Promise<IDBPDatabase<AppDB>> {
  return openDB<AppDB>(name, 4, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        db.createObjectStore('profiles', { keyPath: 'id' });
        db.createObjectStore('resumes', { keyPath: 'id' });

        const ability = db.createObjectStore('ability_profiles', { keyPath: 'id' });
        ability.createIndex('by-profile', 'profileId');

        const criteria = db.createObjectStore('criteria', { keyPath: 'id' });
        criteria.createIndex('by-profile', 'profileId');

        db.createObjectStore('jobs', { keyPath: 'jobId' });

        const evaluations = db.createObjectStore('evaluations', { keyPath: 'id' });
        evaluations.createIndex('by-cache', 'cacheKey');
        evaluations.createIndex('by-job', 'jobId');

        const queue = db.createObjectStore('queue_items', { keyPath: 'id' });
        queue.createIndex('by-status', 'status');
        queue.createIndex('by-job', 'jobId');

        const manual = db.createObjectStore('manual_followups', { keyPath: 'id' });
        manual.createIndex('by-profile', 'profileId');
        manual.createIndex('by-job', 'jobId');

        db.createObjectStore('contacted_hrs', { keyPath: 'hrKey' });

        const attempts = db.createObjectStore('application_attempts', { keyPath: 'id' });
        attempts.createIndex('by-job', 'jobId');
        attempts.createIndex('by-run', 'runId');

        db.createObjectStore('runs', { keyPath: 'id' });

        const runItems = db.createObjectStore('run_items', { keyPath: 'id' });
        runItems.createIndex('by-run', 'runId');
      }
      if (oldVersion < 2) {
        db.createObjectStore('activity_logs', { keyPath: 'id' });
      }
      if (oldVersion < 3) {
        const filtered = db.createObjectStore('filtered_jobs', { keyPath: 'id' });
        filtered.createIndex('by-profile', 'profileId');
      }
      if (oldVersion < 4) {
        db.createObjectStore('applied_jobs', { keyPath: 'jobId' });
      }
    },
  });
}

export async function deleteAppDb(name = 'job-pilot'): Promise<void> {
  await deleteDB(name);
}
