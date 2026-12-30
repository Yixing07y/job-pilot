import type {
  AdapterSelfCheck,
  CleanupSettings,
  DedupeSettings,
  GreetOutcome,
  JobCard,
  JobDetail,
  JobSource,
  RecommendCategory,
  ResumeAiResult,
  RiskSignal,
  RunMode,
  RunRecord,
  RunSource,
  SafetySettings,
} from '@/core/types';

export const CONTENT_CHANNEL = 'job-pilot:content';
export const BACKGROUND_CHANNEL = 'job-pilot:background';
export const KEEPALIVE_CHANNEL = 'job-pilot:keepalive';

export type RpcResult<T> = { ok: true; data: T } | { ok: false; error: string };

export interface ContentEnvelope {
  channel: typeof CONTENT_CHANNEL;
  request: ContentRequest;
}

export interface BackgroundEnvelope {
  channel: typeof BACKGROUND_CHANNEL;
  request: BackgroundRequest;
}

export type ContentRequest =
  | { command: 'ping' }
  | { command: 'selfCheck' }
  | { command: 'recommendCategories' }
  | {
      command: 'scanList';
      source: JobSource;
      maxCandidates: number;
      excludeJobIds?: string[];
      categoryIndex?: number;
    }
  | { command: 'extractDetail'; card: JobCard }
  | { command: 'greet'; job: JobDetail }
  | { command: 'detectRisk' };

export interface ContentDataMap {
  ping: { ready: true; href: string; title: string };
  selfCheck: AdapterSelfCheck;
  recommendCategories: { categories: RecommendCategory[] };
  scanList: { jobs: JobCard[]; reachedEnd: boolean; risk: RiskSignal | null };
  extractDetail: { detail: JobDetail | null; reason?: string; risk: RiskSignal | null };
  greet: GreetOutcome;
  detectRisk: { risk: RiskSignal | null };
}

export interface AiSettingsView {
  baseUrl: string;
  model: string;
  timeoutMs: number;
  hasApiKey: boolean;
}

export interface SettingsView {
  ai: AiSettingsView;
  safety: SafetySettings;
  dedupe: DedupeSettings;
  cleanup: CleanupSettings;
}

export interface RunStatusView {
  starting: boolean;
  activeRun: RunRecord | null;
  latestRun: RunRecord | null;
  error: string | null;
}

export type BackgroundRequest =
  | { type: 'START_RUN'; mode: RunMode; source: RunSource }
  | { type: 'STOP_RUN' }
  | { type: 'GET_RUN_STATUS' }
  | { type: 'PARSE_RESUME'; resumeText: string }
  | { type: 'TEST_AI'; ai: { baseUrl: string; model: string; apiKey?: string } }
  | { type: 'GET_SETTINGS' }
  | {
      type: 'SAVE_SETTINGS';
      settings: {
        ai: { baseUrl: string; model: string; timeoutMs: number; apiKey?: string };
        safety: SafetySettings;
        dedupe: DedupeSettings;
        cleanup: CleanupSettings;
      };
    }
  | { type: 'REEVALUATE_JOB'; jobId: string }
  | { type: 'RESOLVE_UNKNOWN'; queueItemId: string; resolution: 'applied' | 'not_delivered' }
  | { type: 'RUN_SELF_CHECK' }
  | { type: 'CLEAR_DATA' };

export interface BackgroundDataMap {
  START_RUN: { started: true };
  STOP_RUN: { stopping: true };
  GET_RUN_STATUS: RunStatusView;
  PARSE_RESUME: ResumeAiResult;
  TEST_AI: { ok: true };
  GET_SETTINGS: SettingsView;
  SAVE_SETTINGS: SettingsView;
  REEVALUATE_JOB: { status: 'queued' | 'manual_followup' | 'rejected' | 'error'; reason: string };
  RESOLVE_UNKNOWN: { resolved: true };
  RUN_SELF_CHECK: AdapterSelfCheck;
  CLEAR_DATA: { cleared: true };
}
