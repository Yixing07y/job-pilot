import type { GreetResult, SafetySettings } from '@/core/types';
import { BOSS_DAILY_LIMIT } from '@/core/constants';

export type SafetyGate =
  | { allowed: true }
  | { allowed: false; reason: string; autoPause?: boolean };

export interface SafetyDeps {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  random: () => number;
  signal?: AbortSignal;
}

export class SafetyController {
  private deliveredInRun = 0;
  private deliveredInBatch = 0;

  constructor(
    private readonly settings: SafetySettings,
    private readonly deps: SafetyDeps,
    private deliveredToday = 0,
  ) {}

  canDeliver(): SafetyGate {
    if (this.deliveredToday >= BOSS_DAILY_LIMIT) {
      return {
        allowed: false,
        reason: `已达到 BOSS 每日 ${BOSS_DAILY_LIMIT} 次投递上限，已自动暂停`,
        autoPause: true,
      };
    }
    if (this.deliveredToday >= this.settings.dailyCap) {
      return { allowed: false, reason: `已达到每日投递上限 ${this.settings.dailyCap}` };
    }
    if (this.deliveredInRun >= this.settings.perRunCap) {
      return { allowed: false, reason: `已达到单轮投递上限 ${this.settings.perRunCap}` };
    }
    return { allowed: true };
  }

  async waitBeforeNext(): Promise<void> {
    if (this.deliveredInRun === 0) return;
    if (this.settings.batchSize > 0 && this.deliveredInBatch >= this.settings.batchSize) {
      await this.abortableSleep(
        this.randomRange(this.settings.batchRestMinMs, this.settings.batchRestMaxMs),
      );
      this.deliveredInBatch = 0;
      return;
    }
    await this.abortableSleep(
      this.randomRange(this.settings.minIntervalMs, this.settings.maxIntervalMs),
    );
  }

  private async abortableSleep(ms: number): Promise<void> {
    const signal = this.deps.signal;
    if (!signal) {
      await this.deps.sleep(ms);
      return;
    }
    if (signal.aborted) return;
    await new Promise<void>((resolve) => {
      const onAbort = () => resolve();
      signal.addEventListener('abort', onAbort, { once: true });
      void this.deps.sleep(ms).finally(() => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      });
    });
  }

  recordResult(result: GreetResult['status']): void {
    if (result === 'failed') return;
    this.deliveredInRun += 1;
    this.deliveredInBatch += 1;
    this.deliveredToday += 1;
  }

  private randomRange(min: number, max: number): number {
    if (max <= min) return Math.max(0, min);
    const value = Math.floor(min + this.deps.random() * (max - min + 1));
    return Math.min(max, Math.max(min, value));
  }
}
