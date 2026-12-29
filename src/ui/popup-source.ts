import type { RunSource } from '@/core/types';

export type SelectableRunSource = 'search' | 'recommend' | 'both';

export const POPUP_SOURCE_STORAGE_KEY = 'job-pilot:popup-source';

export function isSelectableSource(
  value: string | null | undefined,
): value is SelectableRunSource {
  return value === 'search' || value === 'recommend' || value === 'both';
}

export function readSavedSource(
  storage: Pick<Storage, 'getItem'>,
): SelectableRunSource {
  try {
    const saved = storage.getItem(POPUP_SOURCE_STORAGE_KEY);
    return isSelectableSource(saved) ? saved : 'search';
  } catch {
    return 'search';
  }
}

export function writeSavedSource(
  storage: Pick<Storage, 'setItem'>,
  source: RunSource,
): void {
  if (!isSelectableSource(source)) return;
  try {
    storage.setItem(POPUP_SOURCE_STORAGE_KEY, source);
  } catch {
    // Ignore storage failures; source selection is only a UI preference.
  }
}

export function resolveDisplaySource(
  current: SelectableRunSource,
  activeRun: { source: RunSource } | null | undefined,
): SelectableRunSource {
  return activeRun && isSelectableSource(activeRun.source) ? activeRun.source : current;
}
