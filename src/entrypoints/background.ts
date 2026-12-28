import { browser } from 'wxt/browser';
import { BackgroundController } from '@/background/controller';
import { BossTabAdapter } from '@/boss/background-adapter';
import { createChromeTabApi } from '@/boss/chrome-tab-api';
import { OpenAiCompatibleClient } from '@/core/ai-client';
import { createBackgroundHandler } from '@/messaging/background-handler';
import {
  BACKGROUND_CHANNEL,
  type BackgroundEnvelope,
  type RpcResult,
} from '@/messaging/protocol';
import { RunService } from '@/services/run-service';
import { chromeLocalStore } from '@/storage/chrome-store';
import { openAppDb } from '@/storage/db';
import { Repositories } from '@/storage/repositories';
import type { AiConfig } from '@/core/types';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export default defineBackground(() => {
  const setup = async (): Promise<void> => {
    const db = await openAppDb();
    const repos = new Repositories(db);
    await repos.ensureDefaultProfile();
    const settingsStore = chromeLocalStore();
    const adapter = new BossTabAdapter(createChromeTabApi());
    const createAiClient = (config: AiConfig) => new OpenAiCompatibleClient(config);
    const runService = new RunService({
      adapter,
      createAiClient,
      repos,
      settingsStore,
      now: () => Date.now(),
      sleep,
      random: () => Math.random(),
    });
    const controller = new BackgroundController({
      repos,
      runService,
      now: () => Date.now(),
    });
    await controller.init();
    const handler = createBackgroundHandler({
      controller,
      repos,
      settingsStore,
      adapter,
      createAiClient,
    });

    browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || message.channel !== BACKGROUND_CHANNEL) return;
      const envelope = message as BackgroundEnvelope;
      handler(envelope.request)
        .then((response) => sendResponse(response))
        .catch((error: unknown) => {
          const response: RpcResult<unknown> = {
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          };
          sendResponse(response);
        });
      return true;
    });
  };

  void setup().catch((error: unknown) => {
    console.error('resume-sender background init failed', error);
  });
});
