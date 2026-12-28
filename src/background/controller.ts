import type { RunControl, RunMode, RunRecord, RunSource } from '@/core/types';
import type { RunStatusView } from '@/messaging/protocol';
import type { Repositories } from '@/storage/repositories';

export interface RunStarter {
  start(
    input: { mode: RunMode; source: RunSource },
    control?: RunControl,
    onRunCreated?: (run: RunRecord) => void,
  ): Promise<RunRecord>;
}

export class BackgroundController {
  private activeRun: RunRecord | null = null;
  private starting = false;
  private startError: string | null = null;
  private control: RunControl | null = null;
  private abortController: AbortController | null = null;

  constructor(
    private readonly deps: {
      repos: Repositories;
      runService: RunStarter;
      now: () => number;
    },
  ) {}

  async init(): Promise<void> {
    const reconciled = await this.deps.repos.reconcileDeliveringItems(this.deps.now());
    const runs = await this.deps.repos.listRuns();
    for (const run of runs) {
      if (run.status !== 'running') continue;
      run.status = 'paused';
      run.phase = 'interrupted';
      run.error =
        reconciled > 0
          ? `扩展后台被重启，任务已暂停；有 ${reconciled} 个投递结果未知，请人工核对后再开始`
          : '扩展后台被重启，任务已暂停；请重新开始，已处理岗位不会重复';
      run.endedAt = this.deps.now();
      await this.deps.repos.saveRun(run);
    }
    this.activeRun = null;
    this.starting = false;
    this.startError = null;
    this.control = null;
    this.abortController = null;
  }

  async startRun(mode: RunMode, source: RunSource): Promise<{ started: true }> {
    if (this.starting || this.activeRun?.status === 'running') {
      throw new Error('已有任务正在运行');
    }
    this.starting = true;
    this.startError = null;
    const abortController = new AbortController();
    const control: RunControl = { stopped: false, signal: abortController.signal };
    this.control = control;
    this.abortController = abortController;
    void this.deps.runService
      .start({ mode, source }, control, (run) => {
        this.activeRun = run;
      })
      .then((run) => {
        this.activeRun = run;
      })
      .catch((error: unknown) => {
        this.startError = error instanceof Error ? error.message : String(error);
        void this.deps.repos
          .addLog({
            level: 'error',
            category: 'run',
            message: `任务启动失败：${this.startError}`,
          })
          .catch(() => undefined);
      })
      .finally(() => {
        this.starting = false;
        this.control = null;
        this.abortController = null;
      });
    return { started: true };
  }

  stopRun(): { stopping: true } {
    if (this.control) this.control.stopped = true;
    this.abortController?.abort();
    return { stopping: true };
  }

  async getRunStatus(): Promise<RunStatusView> {
    const fallback = (await this.deps.repos.listRuns())[0] ?? null;
    return {
      starting: this.starting,
      activeRun: this.activeRun,
      latestRun: this.activeRun ?? fallback,
      error: this.startError,
    };
  }
}
