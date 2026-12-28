import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '@/core/defaults';
import { SafetyController } from '@/services/safety';

function makeSafety(overrides: Partial<typeof DEFAULT_SETTINGS.safety> = {}) {
  const settings = {
    ...DEFAULT_SETTINGS.safety,
    dailyCap: 3,
    perRunCap: 2,
    minIntervalMs: 100,
    maxIntervalMs: 200,
    batchSize: 2,
    batchRestMinMs: 1000,
    batchRestMaxMs: 2000,
    ...overrides,
  };
  const sleep = vi.fn(async () => undefined);
  const controller = new SafetyController(
    settings,
    { now: () => 0, sleep, random: () => 0.5 },
    0,
  );
  return { controller, sleep, settings };
}

describe('SafetyController', () => {
  it('enforces daily and per-run caps while ignoring failed attempts', () => {
    const { controller } = makeSafety();
    controller.recordResult('failed');
    expect(controller.canDeliver()).toEqual({ allowed: true });
    controller.recordResult('applied');
    controller.recordResult('unknown');
    expect(controller.canDeliver()).toMatchObject({ allowed: false, reason: expect.stringContaining('单轮') });

    const daily = new SafetyController(
      makeSafety().settings,
      { now: () => 0, sleep: vi.fn(async () => undefined), random: () => 0.5 },
      3,
    );
    expect(daily.canDeliver()).toMatchObject({ allowed: false, reason: expect.stringContaining('每日') });
  });

  it('does not sleep before the first delivery', async () => {
    const { controller, sleep } = makeSafety();
    await controller.waitBeforeNext();
    expect(sleep).not.toHaveBeenCalled();
  });

  it('sleeps a random interval between deliveries and a batch rest after batchSize', async () => {
    const { controller, sleep } = makeSafety();
    controller.recordResult('applied');
    await controller.waitBeforeNext();
    expect(sleep).toHaveBeenNthCalledWith(1, 150);

    controller.recordResult('applied');
    await controller.waitBeforeNext();
    expect(sleep).toHaveBeenNthCalledWith(2, 1500);

    controller.recordResult('applied');
    await controller.waitBeforeNext();
    expect(sleep).toHaveBeenNthCalledWith(3, 150);
  });

  it('ends the between-delivery wait immediately when the run is aborted', async () => {
    const abort = new AbortController();
    const neverResolve = vi.fn(() => new Promise<void>(() => undefined));
    const controller = new SafetyController(
      { ...DEFAULT_SETTINGS.safety, dailyCap: 3, perRunCap: 2 },
      { now: () => 0, sleep: neverResolve, random: () => 0.5, signal: abort.signal },
      0,
    );
    controller.recordResult('applied');
    const waiting = controller.waitBeforeNext();
    abort.abort();
    await waiting;
    expect(neverResolve).toHaveBeenCalledTimes(1);
  });

  it('auto-pauses at the BOSS daily limit of 150 even if the configured cap is higher', () => {
    const settings = { ...DEFAULT_SETTINGS.safety, dailyCap: 150, perRunCap: 20 };
    const atLimit = new SafetyController(
      settings,
      { now: () => 0, sleep: vi.fn(async () => undefined), random: () => 0.5 },
      150,
    );
    expect(atLimit.canDeliver()).toMatchObject({
      allowed: false,
      autoPause: true,
      reason: expect.stringContaining('150'),
    });
    const belowLimit = new SafetyController(
      settings,
      { now: () => 0, sleep: vi.fn(async () => undefined), random: () => 0.5 },
      149,
    );
    expect(belowLimit.canDeliver()).toEqual({ allowed: true });
  });
});
