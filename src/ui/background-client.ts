import { browser } from 'wxt/browser';
import type {
  CleanupSettings,
  DedupeSettings,
  RunMode,
  RunSource,
  SafetySettings,
} from '@/core/types';
import {
  BACKGROUND_CHANNEL,
  type BackgroundDataMap,
  type BackgroundRequest,
  type RpcResult,
} from '@/messaging/protocol';

async function call<T>(request: BackgroundRequest): Promise<T> {
  const response = (await browser.runtime.sendMessage({
    channel: BACKGROUND_CHANNEL,
    request,
  })) as RpcResult<T> | undefined;
  if (!response) throw new Error('后台无响应，请刷新扩展后重试');
  if (!response.ok) throw new Error(response.error);
  return response.data;
}

export const backgroundApi = {
  startRun(mode: RunMode, source: RunSource) {
    return call<BackgroundDataMap['START_RUN']>({ type: 'START_RUN', mode, source });
  },
  stopRun() {
    return call<BackgroundDataMap['STOP_RUN']>({ type: 'STOP_RUN' });
  },
  getRunStatus() {
    return call<BackgroundDataMap['GET_RUN_STATUS']>({ type: 'GET_RUN_STATUS' });
  },
  parseResume(resumeText: string) {
    return call<BackgroundDataMap['PARSE_RESUME']>({ type: 'PARSE_RESUME', resumeText });
  },
  testAi(ai: { baseUrl: string; model: string; apiKey?: string }) {
    return call<BackgroundDataMap['TEST_AI']>({ type: 'TEST_AI', ai });
  },
  getSettings() {
    return call<BackgroundDataMap['GET_SETTINGS']>({ type: 'GET_SETTINGS' });
  },
  saveSettings(settings: {
    ai: { baseUrl: string; model: string; timeoutMs: number; apiKey?: string };
    safety: SafetySettings;
    dedupe: DedupeSettings;
    cleanup: CleanupSettings;
  }) {
    return call<BackgroundDataMap['SAVE_SETTINGS']>({ type: 'SAVE_SETTINGS', settings });
  },
  reevaluateJob(jobId: string) {
    return call<BackgroundDataMap['REEVALUATE_JOB']>({ type: 'REEVALUATE_JOB', jobId });
  },
  resolveUnknown(queueItemId: string, resolution: 'applied' | 'not_delivered') {
    return call<BackgroundDataMap['RESOLVE_UNKNOWN']>({
      type: 'RESOLVE_UNKNOWN',
      queueItemId,
      resolution,
    });
  },
  selfCheck() {
    return call<BackgroundDataMap['RUN_SELF_CHECK']>({ type: 'RUN_SELF_CHECK' });
  },
  clearData() {
    return call<BackgroundDataMap['CLEAR_DATA']>({ type: 'CLEAR_DATA' });
  },
};
