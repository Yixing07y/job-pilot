import { appSettingsSchema, parseSettings } from '@/core/schemas';
import type { AppSettings } from '@/core/types';

export interface KeyValueStore {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

const SETTINGS_KEY = 'appSettings';

export async function loadSettings(store: KeyValueStore): Promise<AppSettings> {
  const data = await store.get(SETTINGS_KEY);
  return parseSettings(data[SETTINGS_KEY]);
}

export async function saveSettings(store: KeyValueStore, settings: AppSettings): Promise<AppSettings> {
  const validated = appSettingsSchema.parse(settings);
  await store.set({ [SETTINGS_KEY]: validated });
  return validated;
}

export function createMemoryStore(initial: Record<string, unknown> = {}): KeyValueStore {
  const data: Record<string, unknown> = { ...initial };
  return {
    async get(key: string) {
      return key in data ? { [key]: data[key] } : {};
    },
    async set(items: Record<string, unknown>) {
      Object.assign(data, items);
    },
  };
}
