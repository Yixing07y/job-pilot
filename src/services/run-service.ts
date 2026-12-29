import type { AiClient } from '@/core/ai-client';
import { RiskControlError, type BossAdapter } from '@/boss/adapter';
import { createEmptyCounters } from '@/core/defaults';
import { newId } from '@/core/ids';
import type {
  AiConfig,
  RunControl,
  RunMode,
  RunProgressEvent,
  RunRecord,
  RunSource,
} from '@/core/types';
import type { Repositories } from '@/storage/repositories';
import { loadSettings, type KeyValueStore } from '@/storage/settings';
import { DeliveryService } from './delivery-service';
import { EvaluationService } from './evaluation-service';
import { ScreeningService } from './screening-service';

export interface RunServiceDeps {
  adapter: BossAdapter;
  createAiClient: (config: AiConfig, signal?: AbortSignal) => AiClient;
  repos: Repositories;
  settingsStore: KeyValueStore;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  random: () => number;
  onProgress?: (event: RunProgressEvent) => void;
}

export class RunService {
  constructor(private readonly deps: RunServiceDeps) {}

  async start(
    input: { mode: RunMode; source: RunSource },
    control: RunControl = { stopped: false },
    onRunCreated?: (run: RunRecord) => void,
  ): Promise<RunRecord> {
    const { repos, settingsStore, now, onProgress } = this.deps;
    const settings = await loadSettings(settingsStore);
    const profile = await repos.ensureDefaultProfile();
    const ability = await repos.getCurrentAbilityProfile(profile.id);
    const criteria = await repos.getCurrentCriteria(profile.id);

    if (!ability) throw new Error('请先上传并解析简历');
    if (!criteria || !criteria.confirmed) throw new Error('请先确认并保存筛选条件');
    if (!settings.ai.baseUrl.trim() || !settings.ai.apiKey.trim() || !settings.ai.model.trim()) {
      throw new Error('请先配置 AI 模型');
    }
    const selfCheck = await this.deps.adapter.selfCheck();
    if (!selfCheck.ok) {
      throw new Error(`BOSS 页面自检失败：${selfCheck.issues.join('；') || '页面结构异常'}`);
    }

    const queueOnly = input.mode === 'apply' && input.source === 'none';
    const modeLabel = input.mode === 'apply' ? '筛选且投递' : '仅筛选';
    const sourceLabel =
      { search: '条件搜索', recommend: '首页推荐', both: '两者都跑', none: '仅投待投队列' }[
        input.source
      ] ?? input.source;
    const run: RunRecord = {
      id: newId('run'),
      profileId: profile.id,
      mode: input.mode,
      source: input.source,
      status: 'running',
      phase: queueOnly ? 'delivery' : 'screening',
      startedAt: now(),
      endedAt: null,
      error: null,
      snapshot: {
        abilityVersion: ability.version,
        criteriaVersion: criteria.version,
        scoreThreshold: criteria.data.scoreThreshold,
        minConfidence: criteria.data.minConfidence,
        safety: settings.safety,
        dedupe: settings.dedupe,
        ai: { baseUrl: settings.ai.baseUrl, model: settings.ai.model },
      },
      checkpoint: null,
      counters: createEmptyCounters(),
    };

    await repos.saveRun(run);
    await repos.addLog({
      level: 'info',
      category: 'run',
      message: `任务开始：${modeLabel} · 来源 ${sourceLabel}`,
      runId: run.id,
    });
    onRunCreated?.(run);
    onProgress?.({
      runId: run.id,
      phase: run.phase,
      status: run.status,
      counters: { ...run.counters },
      currentJob: run.currentJob ?? null,
    });

    const ai = this.deps.createAiClient(settings.ai, control.signal);
    const evaluation = new EvaluationService({
      ai,
      store: repos,
      now,
    });
    const delivery = new DeliveryService({
      adapter: this.deps.adapter,
      repos,
      evaluation,
      now,
      sleep: this.deps.sleep,
      random: this.deps.random,
      onProgress,
    });
    const deliverySession =
      input.mode === 'apply'
        ? delivery.createSession(run, ability, criteria, settings, control)
        : null;
    const screening = new ScreeningService({
      adapter: this.deps.adapter,
      evaluation,
      repos,
      now,
      sleep: this.deps.sleep,
      random: this.deps.random,
      onProgress,
      deliverQueueItem: deliverySession
        ? async (queueItemId) => {
            await deliverySession.deliverQueueItem(queueItemId);
          }
        : undefined,
    });

    try {
      if (!queueOnly) {
        await screening.run(run, ability, criteria, settings, control);
      }
      if (run.status === 'running' && input.mode === 'apply' && !control.stopped) {
        if (run.phase !== 'delivery') {
          run.phase = 'delivery';
          await repos.saveRun(run);
          onProgress?.({
            runId: run.id,
            phase: run.phase,
            status: run.status,
            counters: { ...run.counters },
            currentJob: run.currentJob ?? null,
          });
        }
        await deliverySession?.drainPending();
        if (queueOnly && run.status === 'running' && !control.stopped) {
          await repos.addLog({
            level: 'success',
            category: 'queue',
            message: '待投队列已清空，仅投队列任务自动结束',
            runId: run.id,
          });
        }
      }
    } catch (error) {
      if (control.stopped || control.signal?.aborted) {
        run.status = 'stopped';
        run.phase = 'stopped';
        run.error = null;
      } else {
        run.status = 'paused';
        run.phase =
          error instanceof RiskControlError
            ? error.code === 'daily_limit'
              ? 'boss_limit_reached'
              : 'risk_paused'
            : 'error';
        run.error = error instanceof Error ? error.message : String(error);
      }
    }

    run.currentJob = null;
    if (run.status === 'running') {
      run.status = control.stopped ? 'stopped' : 'completed';
      run.phase = control.stopped
        ? 'stopped'
        : run.phase === 'limit_reached'
          ? 'limit_reached'
          : 'done';
    }
    run.endedAt = now();
    await repos.saveRun(run);
    const statusLabel =
      run.status === 'completed'
        ? '已完成'
        : run.status === 'stopped'
          ? '已停止'
          : run.status === 'paused'
            ? '已暂停'
            : '失败';
    await repos.addLog({
      level: run.status === 'completed' ? 'success' : run.status === 'stopped' ? 'warn' : 'error',
      category: run.phase === 'risk_paused' ? 'risk' : 'run',
      message: `任务${statusLabel}：采集 ${run.counters.collected}，不匹配 ${run.counters.coarseRejected + run.counters.hardGateRejected + run.counters.aiRejected}（粗筛 ${run.counters.coarseRejected} / 硬门槛 ${run.counters.hardGateRejected} / AI ${run.counters.aiRejected}），入队 ${run.counters.queued}，已投 ${run.counters.applied}，未知 ${run.counters.unknown}，失败 ${run.counters.failed}${run.error ? `；${run.error}` : ''}`,
      runId: run.id,
    });
    onProgress?.({
      runId: run.id,
      phase: run.phase,
      status: run.status,
      counters: { ...run.counters },
      currentJob: null,
      message: run.error ?? undefined,
    });
    return run;
  }
}
