import { browser } from 'wxt/browser';
import {
  greetJobInPage,
  openDetailInPage,
  scanCurrentList,
} from '@/boss/content-actions';
import { detectRiskSignal, extractJobCards } from '@/boss/dom-extract';
import { SELECTORS } from '@/boss/selectors';
import {
  CONTENT_CHANNEL,
  type ContentRequest,
  type RpcResult,
} from '@/messaging/protocol';
import type { JobSource } from '@/core/types';

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function waitForList(source: JobSource, timeoutMs = 12000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (detectRiskSignal(document, location.href)) return;
    if (extractJobCards(document, source).length > 0) return;
    await wait(300);
  }
}

async function handleRequest(request: ContentRequest): Promise<unknown> {
  switch (request.command) {
    case 'ping':
      return {
        ready: true,
        href: location.href,
        title: document.title,
      };
    case 'selfCheck': {
      const issues: string[] = [];
      if (!/(^|\.)zhipin\.com$/.test(location.hostname)) {
        issues.push('当前页面不是 BOSS 直聘');
      }
      if (!document.querySelector(SELECTORS.appRoot)) {
        issues.push('未找到 BOSS 页面主体，可能页面结构已变化');
      }
      const risk = detectRiskSignal(document, location.href);
      if (risk) issues.push(risk.message);
      return { ok: issues.length === 0, issues, url: location.href };
    }
    case 'scanList': {
      await waitForList(request.source);
      const result = await scanCurrentList(document, request.source, {
        maxCandidates: request.maxCandidates,
        wait,
        scrollToBottom: () => window.scrollTo(0, document.body.scrollHeight),
      });
      return result;
    }
    case 'extractDetail': {
      const result = await openDetailInPage(document, request.card, {
        now: () => Date.now(),
        wait,
        timeoutMs: 10000,
      });
      return result;
    }
    case 'greet': {
      const result = await greetJobInPage(document, request.job, {
        now: () => Date.now(),
        wait,
        timeoutMs: 8000,
      });
      return result;
    }
    case 'detectRisk':
      return { risk: detectRiskSignal(document, location.href) };
    default:
      throw new Error('未知的 content 命令');
  }
}

export default defineContentScript({
  matches: ['https://www.zhipin.com/*', 'https://*.zhipin.com/*'],
  main() {
    const connectKeepalive = () => {
      const port = browser.runtime.connect({ name: 'resume-sender-keepalive' });
      const timer = window.setInterval(() => {
        try {
          port.postMessage('ping');
        } catch {
          // The service worker may be restarting; the next message reconnects it.
        }
      }, 20000);
      port.onDisconnect.addListener(() => {
        window.clearInterval(timer);
      });
    };
    connectKeepalive();

    browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || message.channel !== CONTENT_CHANNEL) return;
      handleRequest(message.request as ContentRequest)
        .then((data) => {
          const response: RpcResult<unknown> = { ok: true, data };
          sendResponse(response);
        })
        .catch((error: unknown) => {
          const response: RpcResult<unknown> = {
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          };
          sendResponse(response);
        });
      return true;
    });
  },
});
