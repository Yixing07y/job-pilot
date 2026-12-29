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

  it('waits for the navigated page URL before sending commands', async () => {
    const tabs = fakeTabs({
      sendMessage: vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          data: {
            ready: true,
            href: 'https://www.zhipin.com/web/geek/jobs?query=old',
          },
        })
        .mockResolvedValueOnce({
          ok: true,
          data: {
            ready: true,
            href: 'https://www.zhipin.com/job_detail/job-2.html',
          },
        }),
    });
    const api = createChromeTabApi(tabs, {
      initialPingTimeoutMs: 0,
      contentScriptTimeoutMs: 1500,
    });
    await api.navigate(1, 'https://www.zhipin.com/job_detail/job-2.html');
    expect(tabs.sendMessage).toHaveBeenCalledTimes(2);
  });

  it('does not reload when already on the same target URL before greeting', async () => {
    const tabs = fakeTabs({
      get: vi.fn(async () => ({
        url: 'https://www.zhipin.com/job_detail/job-2.html?ka=job-breadcrumb-bottom4',
      })),
    });
    const api = createChromeTabApi(tabs, {
      initialPingTimeoutMs: 0,
      contentScriptTimeoutMs: 0,
    });
    await api.navigate(1, 'https://www.zhipin.com/job_detail/job-2.html');
    expect(tabs.update).toHaveBeenCalledWith(1, { active: true });
    expect(tabs.update).not.toHaveBeenCalledWith(1, expect.objectContaining({ url: expect.anything() }));
    expect(tabs.sendMessage).not.toHaveBeenCalled();
  });

  it('navigates from a search URL to the canonical recommend URL without query params', async () => {
    const tabs = fakeTabs({
      get: vi.fn(async () => ({
        url: 'https://www.zhipin.com/web/geek/jobs?query=Java&city=101210100',
      })),
      sendMessage: vi.fn(async () => ({
        ok: true,
        data: { ready: true, href: 'https://www.zhipin.com/web/geek/jobs' },
      })),
    });
    const api = createChromeTabApi(tabs, {
      initialPingTimeoutMs: 0,
      contentScriptTimeoutMs: 50,
    });
    await api.navigate(1, 'https://www.zhipin.com/web/geek/jobs');
    expect(tabs.update).toHaveBeenCalledWith(1, {
      url: 'https://www.zhipin.com/web/geek/jobs',
      active: true,
    });
  });
});
