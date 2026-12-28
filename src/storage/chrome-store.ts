import { browser } from 'wxt/browser';
import type { KeyValueStore } from './settings';

export function chromeLocalStore(): KeyValueStore {
  return {
    get: (key) => browser.storage.local.get(key) as Promise<Record<string, unknown>>,
    set: (items) => browser.storage.local.set(items),
  };
}
