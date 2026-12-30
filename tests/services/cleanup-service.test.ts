import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '@/core/defaults';
import { createMemoryStore, saveSettings } from '@/storage/settings';
import { runAutoCleanup } from '@/services/cleanup-service';
import type { CleanupResult } from '@/core/types';

const day = 24 * 60 * 60 * 1000;
const now = 1_800_000_000_000;

function emptyResult(): CleanupResult {
  return {
    removedRuns: 0,
    removedRunItems: 0,
    removedLogs: 0,
    removedAttempts: 0,
    removedQueueItems: 0,
    removedManualFollowups: 0,
    removedEvaluations: 0,
    removedJobs: 0,
    removedFilteredJobs: 0,
  };
}

describe('cleanup service', () => {
  it('skips cleanup when auto cleanup is disabled', async () => {
    const store = createMemoryStore();
    await saveSettings(store, {
      ...DEFAULT_SETTINGS,
      cleanup: { ...DEFAULT_SETTINGS.cleanup, autoCleanupEnabled: false },
    });
    const cleanupOldData = vi.fn(async () => emptyResult());
    await expect(
      runAutoCleanup({
        repos: { cleanupOldData },
        settingsStore: store,
        now: () => now,
      }),
    ).resolves.toBeNull();
    expect(cleanupOldData).not.toHaveBeenCalled();
  });

  it('runs cleanup on first check and respects the configured interval and retention', async () => {
    const store = createMemoryStore();
    await saveSettings(store, {
      ...DEFAULT_SETTINGS,
      cleanup: { autoCleanupEnabled: true, retentionDays: 3, intervalDays: 2 },
    });
    let clock = now;
    const cleanupOldData = vi.fn(async () => emptyResult());
    const deps = {
      repos: { cleanupOldData },
      settingsStore: store,
      now: () => clock,
    };

    await runAutoCleanup(deps);
    expect(cleanupOldData).toHaveBeenCalledWith(now - 3 * day);

    clock = now + day;
    await expect(runAutoCleanup(deps)).resolves.toBeNull();
    expect(cleanupOldData).toHaveBeenCalledTimes(1);

    clock = now + 2 * day;
    await runAutoCleanup(deps);
    expect(cleanupOldData).toHaveBeenCalledTimes(2);
    expect(cleanupOldData).toHaveBeenLastCalledWith(now + 2 * day - 3 * day);
  });
});
