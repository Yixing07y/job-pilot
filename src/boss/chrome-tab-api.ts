import { browser } from 'wxt/browser';
import {
  CONTENT_CHANNEL,
  type ContentRequest,
  type RpcResult,
} from '@/messaging/protocol';
import type { TabApi } from './background-adapter';

const BOSS_TAB_PATTERNS = ['https://www.zhipin.com/*', 'https://*.zhipin.com/*'];
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function sendToTab(tabId: number, request: ContentRequest): Promise<RpcResult<unknown>> {
  try {
    const response = (await browser.tabs.sendMessage(tabId, {
      channel: CONTENT_CHANNEL,
      request,
    })) as RpcResult<unknown> | undefined;
    if (!response) return { ok: false, error: 'content script 无响应' };
    return response;
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

async function waitForContentScript(tabId: number, timeoutMs = 30000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await sleep(500);
    const result = await sendToTab(tabId, { command: 'ping' });
    if (result.ok) return;
  }
  throw new Error('BOSS 页面加载超时，请确认已登录且网络正常');
}

export function createChromeTabApi(): TabApi {
  return {
    async ensureTab(): Promise<number> {
      const tabs = await browser.tabs.query({ url: BOSS_TAB_PATTERNS });
      const existing = [...tabs]
        .filter((tab) => tab.id != null)
        .sort(
          (a, b) =>
            Number(Boolean(b.active)) - Number(Boolean(a.active)) ||
            (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0),
        )[0];
      if (existing?.id != null) {
        await browser.tabs.update(existing.id, { active: true });
        await waitForContentScript(existing.id);
        return existing.id;
      }
      const created = await browser.tabs.create({ url: 'https://www.zhipin.com/', active: true });
      if (created.id == null) throw new Error('无法创建 BOSS 标签页');
      await waitForContentScript(created.id);
      return created.id;
    },

    async navigate(tabId: number, url: string): Promise<void> {
      await browser.tabs.update(tabId, { url, active: true });
      await waitForContentScript(tabId);
    },

    send: sendToTab,
  };
}
