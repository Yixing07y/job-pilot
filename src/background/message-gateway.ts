import {
  BACKGROUND_CHANNEL,
  KEEPALIVE_CHANNEL,
  type BackgroundEnvelope,
  type BackgroundRequest,
  type RpcResult,
} from '@/messaging/protocol';

export type BackgroundHandler = (request: BackgroundRequest) => Promise<RpcResult<unknown>>;

export type RuntimeMessageListener = (
  message: unknown,
  sender: unknown,
  sendResponse: (response: RpcResult<unknown>) => void,
) => boolean | void;

export function registerBackgroundGateway(input: {
  addListener: (listener: RuntimeMessageListener) => void;
  ready: Promise<BackgroundHandler>;
}): void {
  input.addListener((message, _sender, sendResponse) => {
    if (
      message &&
      typeof message === 'object' &&
      (message as { channel?: unknown }).channel === KEEPALIVE_CHANNEL
    ) {
      sendResponse({ ok: true, data: { alive: true } });
      return true;
    }
    if (
      !message ||
      typeof message !== 'object' ||
      (message as { channel?: unknown }).channel !== BACKGROUND_CHANNEL
    ) {
      return;
    }
    const request = (message as BackgroundEnvelope).request;
    void input.ready
      .then((handler) => handler(request))
      .then((response) => sendResponse(response))
      .catch((error: unknown) => {
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        });
      });
    return true;
  });
}
