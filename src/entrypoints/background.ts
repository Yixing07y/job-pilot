import { browser } from 'wxt/browser';
import { BackgroundController } from '@/background/controller';
import {
  ensureCleanupAlarm,
  type AlarmsLike,
} from '@/background/cleanup-scheduler';
import {
  registerBackgroundGateway,
  type BackgroundHandler,
} from '@/background/message-gateway';
import { BossTabAdapter } from '@/boss/background-adapter';
import { createChromeTabApi } from '@/boss/chrome-tab-api';
import { OpenAiCompatibleClient } from '@/core/ai-client';
import { createBackgroundHandler } from '@/messaging/background-handler';
import { RunService } from '@/services/run-service';
import { runAutoCleanup } from '@/services/cleanup-service';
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
  const runCleanup = () => {
    void runAutoCleanup({ repos, settingsStore, now: () => Date.now() }).catch((error: unknown) => {
      console.error('job-pilot auto cleanup failed', error);
    });
  };
  runCleanup();
  await ensureCleanupAlarm(browser.alarms as unknown as AlarmsLike, runCleanup);
  const adapter = new BossTabAdapter(createChromeTabApi());
  const createAiClient = (config: AiConfig, signal?: AbortSignal) =>
    new OpenAiCompatibleClient(config, undefined, signal);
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
    console.error('job-pilot background init failed', error);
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
