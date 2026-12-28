import { z } from 'zod';
import {
  abilityProfileDataSchema,
  confidenceSchema,
  criteriaDraftSchema,
  riskFlagSchema,
} from './schemas';

export interface SchemaParser<T> {
  parse(input: unknown): T;
}

export class AiFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiFormatError';
  }
}

export const aiEvidenceSchema = z.object({
  field: z.string(),
  quote: z.string(),
});

export const aiEvaluationSchema = z.object({
  direction: z.string().min(1),
  score: z.number().min(0).max(100),
  confidence: confidenceSchema,
  matched: z.array(z.string()),
  gaps: z.array(z.string()),
  evidence: z.array(aiEvidenceSchema).min(1),
  risk_flags: z.array(riskFlagSchema),
  reason: z.string().min(1),
  filter_reason: z.string().default(''),
});

export const resumeAiResultSchema = z.object({
  abilityProfile: abilityProfileDataSchema,
  criteriaDraft: criteriaDraftSchema,
});

export function extractJsonText(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = (fenced?.[1] ?? trimmed).trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end < start) {
    throw new AiFormatError('AI 返回内容不是 JSON 对象');
  }
  return candidate.slice(start, end + 1);
}

export function parseAiJson<T>(text: string, schema: SchemaParser<T>): T {
  let value: unknown;
  try {
    value = JSON.parse(extractJsonText(text));
  } catch (error) {
    if (error instanceof AiFormatError) throw error;
    throw new AiFormatError(`AI 返回的 JSON 无法解析：${error instanceof Error ? error.message : String(error)}`);
  }
  try {
    return schema.parse(value);
  } catch (error) {
    throw new AiFormatError(`AI 返回内容不符合 Schema：${error instanceof Error ? error.message : String(error)}`);
  }
}
