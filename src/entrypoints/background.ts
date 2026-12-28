import { browser } from 'wxt/browser';
import { BackgroundController } from '@/background/controller';
import {
  registerBackgroundGateway,
  type BackgroundHandler,
} from '@/background/message-gateway';
import { BossTabAdapter } from '@/boss/background-adapter';
import { createChromeTabApi } from '@/boss/chrome-tab-api';
import { OpenAiCompatibleClient } from '@/core/ai-client';
import { createBackgroundHandler } from '@/messaging/background-handler';
import { RunService } from '@/services/run-service';
import { chromeLocalStore } from '@/storage/chrome-store';
import { openAppDb } from '@/storage/db';
import { Repositories } from '@/storage/repositories';
import type { AiConfig } from '@/core/types';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function setup(): Promise<BackgroundHandler> {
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
  return createBackgroundHandler({
    controller,
    repos,
    settingsStore,
    adapter,
    createAiClient,
  });
}

export default defineBackground(() => {
  const ready = setup();
  ready.catch((error: unknown) => {
    console.error('resume-sender background init failed', error);
  });
  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== 'resume-sender-keepalive') return;
    port.onMessage.addListener(() => undefined);
  });
  registerBackgroundGateway({
    addListener: (listener) => {
      browser.runtime.onMessage.addListener((message, sender, sendResponse) =>
        listener(message, sender, sendResponse),
      );
    },
    ready,
  });
});
