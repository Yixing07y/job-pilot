import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AiAbortedError, AiHttpError, OpenAiCompatibleClient } from '@/core/ai-client';
import type { AiConfig } from '@/core/types';

const config: AiConfig = {
  baseUrl: 'https://api.example.com/v1',
  apiKey: 'sk-test',
  model: 'test-model',
  timeoutMs: 5000,
};

function response(content: string, status = 200): Response {
  return new Response(
    JSON.stringify({ choices: [{ message: { content } }] }),
    { status, headers: { 'content-type': 'application/json' } },
  );
}

describe('OpenAiCompatibleClient', () => {
  it('calls /chat/completions and parses JSON', async () => {
    const fetchImpl = vi.fn(async () => response('{"ok":true}'));
    const client = new OpenAiCompatibleClient(config, fetchImpl as unknown as typeof fetch);
    const result = await client.completeJson(z.object({ ok: z.literal(true) }), [
      { role: 'user', content: 'hi' },
    ]);
    expect(result.ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.example.com/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-test');
  });

  it('retries once on invalid JSON', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(response('not json'))
      .mockResolvedValueOnce(response('{"ok":true}'));
    const client = new OpenAiCompatibleClient(config, fetchImpl as unknown as typeof fetch);
    const result = await client.completeJson(z.object({ ok: z.literal(true) }), []);
    expect(result.ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('retries once on 500 and does not retry 401', async () => {
    const retryFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('oops', { status: 500 }))
      .mockResolvedValueOnce(response('{"ok":true}'));
    const client = new OpenAiCompatibleClient(config, retryFetch as unknown as typeof fetch);
    await expect(client.completeJson(z.object({ ok: z.literal(true) }), [])).resolves.toEqual({ ok: true });

    const authFetch = vi.fn().mockResolvedValue(new Response('unauthorized', { status: 401 }));
    const authClient = new OpenAiCompatibleClient(config, authFetch as unknown as typeof fetch);
    await expect(authClient.completeJson(z.object({ ok: z.literal(true) }), [])).rejects.toBeInstanceOf(AiHttpError);
    expect(authFetch).toHaveBeenCalledTimes(1);
  });

  it('supports testConnection with a minimal prompt', async () => {
    const fetchImpl = vi.fn(async () => response('{"ok":true}'));
    const client = new OpenAiCompatibleClient(config, fetchImpl as unknown as typeof fetch);
    await client.testConnection();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('aborts an in-flight request when the run is stopped and does not retry', async () => {
    const abort = new AbortController();
    const fetchImpl = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    );
    const client = new OpenAiCompatibleClient(
      config,
      fetchImpl as unknown as typeof fetch,
      abort.signal,
    );
    const pending = client.completeJson(z.object({ ok: z.literal(true) }), []);
    abort.abort();
    await expect(pending).rejects.toBeInstanceOf(AiAbortedError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
