import { describe, expect, it } from 'vitest';
import {
  POPUP_SOURCE_STORAGE_KEY,
  readSavedSource,
  resolveDisplaySource,
  writeSavedSource,
} from '@/ui/popup-source';

describe('popup source state', () => {
  it('reads the saved source and falls back to search for invalid values', () => {
    const storage = new Map<string, string>();
    const store = {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    };
    expect(readSavedSource(store)).toBe('search');
    writeSavedSource(store, 'both');
    expect(storage.get(POPUP_SOURCE_STORAGE_KEY)).toBe('both');
    expect(readSavedSource(store)).toBe('both');
    storage.set(POPUP_SOURCE_STORAGE_KEY, 'invalid');
    expect(readSavedSource(store)).toBe('search');
  });

  it('ignores non-selectable sources such as queue-only none', () => {
    const storage = new Map<string, string>();
    const store = {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    };
    writeSavedSource(store, 'none');
    expect(storage.size).toBe(0);
  });

  it('displays the active run source while a run is in progress', () => {
    expect(resolveDisplaySource('search', { source: 'both' })).toBe('both');
    expect(resolveDisplaySource('both', { source: 'none' })).toBe('both');
    expect(resolveDisplaySource('both', null)).toBe('both');
  });
});
