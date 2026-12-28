import type { AiClient } from '@/core/ai-client';
import { resumeAiResultSchema } from '@/core/ai-schemas';
import { buildResumeMessages } from '@/core/prompts';
import type { ResumeAiResult } from '@/core/types';

export async function parseResumeWithAi(ai: AiClient, resumeText: string): Promise<ResumeAiResult> {
  const text = resumeText.trim();
  if (!text) throw new Error('简历文本为空');
  return ai.completeJson(resumeAiResultSchema, buildResumeMessages(text));
}
