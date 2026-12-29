import { browser } from 'wxt/browser';
import {
  CONTENT_CHANNEL,
  type ContentRequest,
  type RpcResult,
} from '@/messaging/protocol';
import type { TabApi } from './background-adapter';

const BOSS_TAB_PATTERNS = ['https://www.zhipin.com/*', 'https://*.zhipin.com/*'];
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface ChromeTabsLike {
  query(queryInfo: { url: string[] }): Promise<
    Array<{ id?: number; active?: boolean; lastAccessed?: number }>
  >;
  get?(tabId: number): Promise<{ url?: string }>;
  update(tabId: number, properties: { active?: boolean; url?: string }): Promise<unknown>;
  create(properties: { url: string; active?: boolean }): Promise<{ id?: number }>;
  reload(tabId: number): Promise<void>;
  sendMessage(tabId: number, message: unknown): Promise<unknown>;
}

export interface ChromeTabApiOptions {
  initialPingTimeoutMs?: number;
  contentScriptTimeoutMs?: number;
}

async function sendToTab(
  tabs: ChromeTabsLike,
  tabId: number,
  request: ContentRequest,
): Promise<RpcResult<unknown>> {
  try {
    const response = (await tabs.sendMessage(tabId, {
      channel: CONTENT_CHANNEL,
      request,
    })) as RpcResult<unknown> | undefined;
    if (!response) return { ok: false, error: 'content script 无响应' };
    return response;
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

async function waitForContentScript(
  tabs: ChromeTabsLike,
  tabId: number,
  timeoutMs: number,
  expectedUrl?: string,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  do {
    const result = await sendToTab(tabs, tabId, { command: 'ping' });
    if (result.ok) {
      if (!expectedUrl) return true;
      const data = result.data as { href?: unknown } | undefined;
      if (typeof data?.href === 'string' && urlsMatch(data.href, expectedUrl)) return true;
    }
    if (Date.now() >= deadline) break;
    await sleep(500);
  } while (Date.now() < deadline);
  return false;
}

function urlsMatch(currentHref: string, expectedUrl: string): boolean {
  try {
    const current = new URL(currentHref);
    const expected = new URL(expectedUrl);
    if (current.origin !== expected.origin || current.pathname !== expected.pathname) {
      return false;
    }
    const currentParams = new URLSearchParams(current.search);
    const expectedParams = new URLSearchParams(expected.search);
    if (expectedParams.size === 0) {
      if (
        expected.pathname === '/web/geek/jobs' ||
        expected.pathname === '/web/geek/job-recommend'
      ) {
        return currentParams.size === 0;
      }
      return true;
    }
    for (const [key, value] of expectedParams) {
      if (currentParams.get(key) !== value) return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function ensureContentScript(
  tabs: ChromeTabsLike,
  tabId: number,
  options: Required<ChromeTabApiOptions>,
): Promise<void> {
  if (await waitForContentScript(tabs, tabId, options.initialPingTimeoutMs)) return;
  await tabs.reload(tabId);
  if (await waitForContentScript(tabs, tabId, options.contentScriptTimeoutMs)) return;
  throw new Error('BOSS 页面加载超时，请确认已登录且网络正常');
}

export function createChromeTabApi(
  tabs: ChromeTabsLike = browser.tabs as unknown as ChromeTabsLike,
  options: ChromeTabApiOptions = {},
): TabApi {
  const resolvedOptions: Required<ChromeTabApiOptions> = {
    initialPingTimeoutMs: options.initialPingTimeoutMs ?? 1000,
    contentScriptTimeoutMs: options.contentScriptTimeoutMs ?? 30000,
  };
  return {
    async ensureTab(): Promise<number> {
      const existingTabs = await tabs.query({ url: BOSS_TAB_PATTERNS });
      const existing = [...existingTabs]
        .filter((tab) => tab.id != null)
        .sort(
          (a, b) =>
            Number(Boolean(b.active)) - Number(Boolean(a.active)) ||
            (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0),
        )[0];
      if (existing?.id != null) {
        await tabs.update(existing.id, { active: true });
        await ensureContentScript(tabs, existing.id, resolvedOptions);
        return existing.id;
      }
      const created = await tabs.create({ url: 'https://www.zhipin.com/', active: true });
      if (created.id == null) throw new Error('无法创建 BOSS 标签页');
      if (!(await waitForContentScript(tabs, created.id, resolvedOptions.contentScriptTimeoutMs))) {
        throw new Error('BOSS 页面加载超时，请确认已登录且网络正常');
      }
      return created.id;
    },

    async navigate(tabId: number, url: string): Promise<void> {
      if (tabs.get) {
        try {
          const current = await tabs.get(tabId);
          if (current.url && urlsMatch(current.url, url)) {
            await tabs.update(tabId, { active: true });
            return;
          }
        } catch {
          // Fall through and navigate normally.
        }
      }
      await tabs.update(tabId, { url, active: true });
      if (
        !(await waitForContentScript(
          tabs,
          tabId,
          resolvedOptions.contentScriptTimeoutMs,
          url,
        ))
      ) {
        throw new Error('BOSS 页面加载超时，请确认已登录且网络正常');
      }
    },

    send: (tabId, request) => sendToTab(tabs, tabId, request),
  };
}
