import { z } from 'zod';
import { AiFormatError, parseAiJson, type SchemaParser } from './ai-schemas';
import type { AiConfig, ChatMessage } from './types';

export class AiHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'AiHttpError';
  }
}

export interface AiClient {
  completeJson<T>(schema: SchemaParser<T>, messages: ChatMessage[]): Promise<T>;
  testConnection(): Promise<void>;
}

function chatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/chat/completions')) return trimmed;
  return `${trimmed}/chat/completions`;
}

export class OpenAiCompatibleClient implements AiClient {
  constructor(
    private readonly config: AiConfig,
    private readonly fetchImpl: typeof fetch = (input, init) => fetch(input, init),
  ) {}

  async completeJson<T>(schema: SchemaParser<T>, messages: ChatMessage[]): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const content = await this.request(messages);
        return parseAiJson(content, schema);
      } catch (error) {
        lastError = error;
        const retryable =
          error instanceof AiFormatError ||
          (error instanceof AiHttpError &&
            (error.status === 408 || error.status === 429 || error.status >= 500));
        if (!retryable || attempt === 1) throw error;
      }
    }
    throw lastError;
  }

  async testConnection(): Promise<void> {
    await this.completeJson(z.object({ ok: z.literal(true) }), [
      {
        role: 'system',
        content: 'Return exactly the JSON object {"ok": true} and nothing else.',
      },
      { role: 'user', content: 'ping' },
    ]);
  }

  private async request(messages: ChatMessage[]): Promise<string> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);
    try {
      const response = await this.fetchImpl(chatCompletionsUrl(this.config.baseUrl), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.config.apiKey}`,
        },
        body: JSON.stringify({
          model: this.config.model,
          messages,
          temperature: 0.1,
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new AiHttpError(`AI HTTP ${response.status}: ${body.slice(0, 200)}`, response.status);
      }
      const json = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = json.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || !content.trim()) {
        throw new AiFormatError('AI 返回内容为空');
      }
      return content;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new AiHttpError('AI 请求超时', 408);
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
}
