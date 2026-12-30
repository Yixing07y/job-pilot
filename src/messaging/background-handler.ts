import type { BossAdapter } from '@/boss/adapter';
import type { AiClient } from '@/core/ai-client';
import { DEFAULT_SETTINGS } from '@/core/defaults';
import { hrKeyFor } from '@/core/normalize';
import type {
  AiConfig,
  AppSettings,
  RunMode,
  RunSource,
} from '@/core/types';
import { EvaluationService } from '@/services/evaluation-service';
import { parseResumeWithAi } from '@/services/resume-service';
import type { Repositories } from '@/storage/repositories';
import { loadSettings, saveSettings, type KeyValueStore } from '@/storage/settings';
import type {
  BackgroundRequest,
  RpcResult,
  RunStatusView,
  SettingsView,
} from './protocol';

export interface BackgroundControllerPort {
  startRun(mode: RunMode, source: RunSource): Promise<{ started: true }>;
  stopRun(): { stopping: true };
  getRunStatus(): Promise<RunStatusView>;
}

export interface BackgroundHandlerDeps {
  controller: BackgroundControllerPort;
  repos: Repositories;
  settingsStore: KeyValueStore;
  adapter: BossAdapter;
  createAiClient: (config: AiConfig) => AiClient;
  now?: () => number;
}

function toSettingsView(settings: AppSettings): SettingsView {
  return {
    ai: {
      baseUrl: settings.ai.baseUrl,
      model: settings.ai.model,
      timeoutMs: settings.ai.timeoutMs,
      hasApiKey: Boolean(settings.ai.apiKey),
    },
    safety: settings.safety,
    dedupe: settings.dedupe,
    cleanup: settings.cleanup,
  };
}

function ensureAiConfig(config: AiConfig): void {
  if (!config.baseUrl.trim() || !config.apiKey.trim() || !config.model.trim()) {
    throw new Error('请先配置 AI 模型');
  }
}

export function createBackgroundHandler(deps: BackgroundHandlerDeps) {
  const now = deps.now ?? (() => Date.now());

  async function dispatch(request: BackgroundRequest): Promise<unknown> {
    switch (request.type) {
      case 'START_RUN':
        return deps.controller.startRun(request.mode, request.source);
      case 'STOP_RUN':
        return deps.controller.stopRun();
      case 'GET_RUN_STATUS':
        return deps.controller.getRunStatus();
      case 'GET_SETTINGS': {
        const settings = await loadSettings(deps.settingsStore);
        return toSettingsView(settings);
      }
      case 'SAVE_SETTINGS': {
        const current = await loadSettings(deps.settingsStore);
        const newKey = request.settings.ai.apiKey?.trim();
        const next: AppSettings = {
          ai: {
            baseUrl: request.settings.ai.baseUrl,
            model: request.settings.ai.model,
            timeoutMs: request.settings.ai.timeoutMs,
            apiKey: newKey ? newKey : current.ai.apiKey,
          },
          safety: request.settings.safety,
          dedupe: request.settings.dedupe,
          cleanup: request.settings.cleanup ?? current.cleanup,
        };
        return toSettingsView(await saveSettings(deps.settingsStore, next));
      }
      case 'TEST_AI': {
        const current = await loadSettings(deps.settingsStore);
        const config: AiConfig = {
          ...current.ai,
          baseUrl: request.ai.baseUrl,
          model: request.ai.model,
          apiKey: request.ai.apiKey?.trim() || current.ai.apiKey,
        };
        ensureAiConfig(config);
        await deps.createAiClient(config).testConnection();
        return { ok: true };
      }
      case 'PARSE_RESUME': {
        const settings = await loadSettings(deps.settingsStore);
        ensureAiConfig(settings.ai);
        return parseResumeWithAi(deps.createAiClient(settings.ai), request.resumeText);
      }
      case 'REEVALUATE_JOB': {
        const settings = await loadSettings(deps.settingsStore);
        ensureAiConfig(settings.ai);
        const job = await deps.repos.getJob(request.jobId);
        if (!job?.detail) throw new Error('岗位详情不存在，无法重新评估');
        const profile = await deps.repos.ensureDefaultProfile();
        const ability = await deps.repos.getCurrentAbilityProfile(profile.id);
        const criteria = await deps.repos.getCurrentCriteria(profile.id);
        if (!ability) throw new Error('请先上传并解析简历');
        if (!criteria || !criteria.confirmed) throw new Error('请先确认并保存筛选条件');
        const service = new EvaluationService({
          ai: deps.createAiClient(settings.ai),
          store: deps.repos,
          now,
        });
        const hrKey = hrKeyFor(job);
        const sameHrContacted = hrKey ? await deps.repos.hasContactedHr(hrKey) : false;
        const outcome = await service.evaluate({
          profileId: profile.id,
          jobId: job.jobId,
          detail: job.detail,
          ability,
          criteria,
          sameHrContacted,
        });
        if (outcome.status !== 'pass') {
          return {
            status: outcome.status === 'ai_error' ? 'error' : 'rejected',
            reason: outcome.reason,
          };
        }
        if (outcome.decision.queueTarget === 'manual') {
          const added = await deps.repos.addManualFollowup({
            jobId: job.jobId,
            profileId: profile.id,
            evaluationId: outcome.record.id,
            reason: outcome.reason || '已与该 HR 沟通，需手动跟进',
          });
          return {
            status: 'manual_followup',
            reason: added ? outcome.reason : '已存在需手动跟进记录',
          };
        }
        const added = await deps.repos.addQueueItem({
          jobId: job.jobId,
          profileId: profile.id,
          fromRunId: 'manual-reevaluate',
          evaluationId: outcome.record.id,
        });
        return {
          status: added ? 'queued' : 'rejected',
          reason: added ? outcome.reason : '岗位已在队列中',
        };
      }
      case 'RUN_SELF_CHECK':
        return deps.adapter.selfCheck();
      case 'RESOLVE_UNKNOWN':
        await deps.repos.resolveUnknownQueueItem(request.queueItemId, request.resolution);
        return { resolved: true };
      case 'CLEAR_DATA': {
        const status = await deps.controller.getRunStatus();
        if (status.starting || status.activeRun?.status === 'running') {
          throw new Error('任务运行中，无法清空数据');
        }
        await deps.repos.clearAll();
        await deps.repos.ensureDefaultProfile();
        await saveSettings(deps.settingsStore, DEFAULT_SETTINGS);
        return { cleared: true };
      }
      default:
        throw new Error('未知的后台命令');
    }
  }

  return async function handle(request: BackgroundRequest): Promise<RpcResult<unknown>> {
    try {
      return { ok: true, data: await dispatch(request) };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  };
}
