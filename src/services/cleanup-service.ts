import type { CleanupResult } from '@/core/types';
import type { Repositories } from '@/storage/repositories';
import { loadSettings, type KeyValueStore } from '@/storage/settings';

const CLEANUP_STATE_KEY = 'job-pilot:cleanup-state';
const DAY_MS = 24 * 60 * 60 * 1000;

export interface CleanupDeps {
  repos: Pick<Repositories, 'cleanupOldData'>;
  settingsStore: KeyValueStore;
  now: () => number;
}

export async function runAutoCleanup(deps: CleanupDeps): Promise<CleanupResult | null> {
  const settings = await loadSettings(deps.settingsStore);
  if (!settings.cleanup.autoCleanupEnabled) return null;
  const state = await deps.settingsStore.get(CLEANUP_STATE_KEY);
  const stored = state[CLEANUP_STATE_KEY] as { lastCleanupAt?: unknown } | undefined;
  const lastCleanupAt =
    typeof stored?.lastCleanupAt === 'number' && Number.isFinite(stored.lastCleanupAt)
      ? stored.lastCleanupAt
      : null;
  const now = deps.now();
  const intervalMs = settings.cleanup.intervalDays * DAY_MS;
  if (lastCleanupAt != null && now - lastCleanupAt < intervalMs) return null;
  const cutoff = now - settings.cleanup.retentionDays * DAY_MS;
  const result = await deps.repos.cleanupOldData(cutoff);
  await deps.settingsStore.set({ [CLEANUP_STATE_KEY]: { lastCleanupAt: now } });
  return result;
}
