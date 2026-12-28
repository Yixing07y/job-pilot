import { describe, expect, it, vi } from 'vitest';
import { createChromeTabApi, type ChromeTabsLike } from '@/boss/chrome-tab-api';

function fakeTabs(
  overrides: Partial<ChromeTabsLike> = {},
): ChromeTabsLike & {
  query: ReturnType<typeof vi.fn>;
  update: ReturnType<typeof vi.fn>;
  create: ReturnType<typeof vi.fn>;
  reload: ReturnType<typeof vi.fn>;
  sendMessage: ReturnType<typeof vi.fn>;
} {
  return {
    query: vi.fn(async () => [{ id: 1, active: true, lastAccessed: 10 }]),
    update: vi.fn(async () => undefined),
    create: vi.fn(async () => ({ id: 9 })),
    reload: vi.fn(async () => undefined),
    sendMessage: vi.fn(async () => ({ ok: true, data: { ready: true } })),
    ...overrides,
  } as ChromeTabsLike & {
    query: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    reload: ReturnType<typeof vi.fn>;
    sendMessage: ReturnType<typeof vi.fn>;
  };
}

describe('createChromeTabApi', () => {
  it('reloads an existing BOSS tab when its old content script stops responding', async () => {
    let pings = 0;
    const tabs = fakeTabs({
      query: vi.fn(async () => [
        { id: 1, active: false, lastAccessed: 100 },
        { id: 2, active: true, lastAccessed: 20 },
      ]),
      sendMessage: vi.fn(async (tabId: number) => {
        expect(tabId).toBe(2);
        pings += 1;
        if (pings === 1) throw new Error('Extension context invalidated.');
        return { ok: true, data: { ready: true } };
      }),
    });
    const api = createChromeTabApi(tabs, {
      initialPingTimeoutMs: 0,
      contentScriptTimeoutMs: 0,
    });
    await expect(api.ensureTab()).resolves.toBe(2);
    expect(tabs.update).toHaveBeenCalledWith(2, { active: true });
    expect(tabs.reload).toHaveBeenCalledWith(2);
    expect(tabs.sendMessage).toHaveBeenCalledTimes(2);
  });

  it('does not reload a responsive existing BOSS tab', async () => {
    const tabs = fakeTabs();
    const api = createChromeTabApi(tabs, {
      initialPingTimeoutMs: 0,
      contentScriptTimeoutMs: 0,
    });
    await expect(api.ensureTab()).resolves.toBe(1);
    expect(tabs.update).toHaveBeenCalledWith(1, { active: true });
    expect(tabs.reload).not.toHaveBeenCalled();
  });
});
