import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '@/core/defaults';
import { createMemoryStore, loadSettings, saveSettings } from '@/storage/settings';

describe('settings storage', () => {
  it('returns defaults when empty', async () => {
    const store = createMemoryStore();
    await expect(loadSettings(store)).resolves.toEqual(DEFAULT_SETTINGS);
  });

  it('saves and reloads validated settings', async () => {
    const store = createMemoryStore();
    const settings = {
      ...DEFAULT_SETTINGS,
      ai: { ...DEFAULT_SETTINGS.ai, baseUrl: 'https://api.example.com/v1', apiKey: 'sk-1', model: 'm1' },
      safety: { ...DEFAULT_SETTINGS.safety, dailyCap: 10 },
    };
    await saveSettings(store, settings);
    await expect(loadSettings(store)).resolves.toEqual(settings);
  });

  it('falls back to defaults when stored data is invalid', async () => {
    const store = createMemoryStore({ appSettings: { ai: { baseUrl: 123 } } });
    await expect(loadSettings(store)).resolves.toEqual(DEFAULT_SETTINGS);
  });

  it('rejects invalid settings on save', async () => {
    const store = createMemoryStore();
    const invalid = {
      ...DEFAULT_SETTINGS,
      safety: { ...DEFAULT_SETTINGS.safety, dailyCap: -1 },
    };
    await expect(saveSettings(store, invalid)).rejects.toThrow();
  });
});
