import { describe, expect, it, vi } from 'vitest';
import { registerBackgroundGateway, type RuntimeMessageListener } from '@/background/message-gateway';
import { BACKGROUND_CHANNEL, KEEPALIVE_CHANNEL } from '@/messaging/protocol';
import type { BackgroundHandler } from '@/background/message-gateway';

describe('registerBackgroundGateway', () => {
  it('registers the listener synchronously and waits for a lazily ready handler', async () => {
    let resolveReady: (handler: BackgroundHandler) => void = () => undefined;
    const ready = new Promise<BackgroundHandler>((resolve) => {
      resolveReady = resolve;
    });
    let listener: RuntimeMessageListener | undefined;
    const addListener = vi.fn((fn: RuntimeMessageListener) => {
      listener = fn;
    });
    registerBackgroundGateway({ addListener, ready });

    expect(addListener).toHaveBeenCalledTimes(1);
    expect(listener).toBeTypeOf('function');

    const sendResponse = vi.fn();
    const returned = listener?.(
      { channel: BACKGROUND_CHANNEL, request: { type: 'STOP_RUN' } },
      {},
      sendResponse,
    );
    expect(returned).toBe(true);
    expect(sendResponse).not.toHaveBeenCalled();

    const handler = vi.fn(async () => ({ ok: true as const, data: { stopping: true } }));
    resolveReady(handler);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(handler).toHaveBeenCalledWith({ type: 'STOP_RUN' });
    expect(sendResponse).toHaveBeenCalledWith({ ok: true, data: { stopping: true } });
  });

  it('ignores unrelated messages', () => {
    let listener: RuntimeMessageListener | undefined;
    registerBackgroundGateway({
      addListener: (fn) => {
        listener = fn;
      },
      ready: Promise.resolve(async () => ({ ok: true as const, data: null })),
    });
    const sendResponse = vi.fn();
    const returned = listener?.({ channel: 'other' }, {}, sendResponse);
    expect(returned).toBeUndefined();
    expect(sendResponse).not.toHaveBeenCalled();
  });

  it('sends an error response when initialization fails', async () => {
    let listener: RuntimeMessageListener | undefined;
    registerBackgroundGateway({
      addListener: (fn) => {
        listener = fn;
      },
      ready: Promise.reject(new Error('init failed')),
    });
    const sendResponse = vi.fn();
    listener?.({ channel: BACKGROUND_CHANNEL, request: { type: 'STOP_RUN' } }, {}, sendResponse);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sendResponse).toHaveBeenCalledWith({ ok: false, error: 'init failed' });
  });

  it('answers content-script keepalive immediately without waiting for ready', () => {
    let listener: RuntimeMessageListener | undefined;
    registerBackgroundGateway({
      addListener: (fn) => {
        listener = fn;
      },
      ready: new Promise<BackgroundHandler>(() => undefined),
    });
    const sendResponse = vi.fn();
    const returned = listener?.({ channel: KEEPALIVE_CHANNEL }, {}, sendResponse);
    expect(returned).toBe(true);
    expect(sendResponse).toHaveBeenCalledWith({ ok: true, data: { alive: true } });
  });
});
