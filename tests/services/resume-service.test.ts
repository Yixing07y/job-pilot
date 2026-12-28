import { describe, expect, it, vi } from 'vitest';
import type { AiClient } from '@/core/ai-client';
import type { ResumeAiResult } from '@/core/types';
import { parseResumeWithAi } from '@/services/resume-service';

const aiResult: ResumeAiResult = {
  abilityProfile: {
    skills: ['Java'],
    projects: ['订单系统'],
    domains: ['电商'],
    education: '本科',
    graduationYear: '2026',
    strengths: ['后端开发'],
  },
  criteriaDraft: {
    directions: { primary: ['后端开发'], acceptable: ['全栈开发'], excluded: ['销售'] },
    cities: ['杭州'],
    jobTypes: ['全职'],
    experience: { acceptedLabels: ['应届', '经验不限', '1-3年'], maxJdMinYears: 1 },
    educationLevel: '本科',
    graduationYears: ['2026'],
    salaryMinK: null,
    excludeKeywords: ['培训'],
    searchKeywords: ['Java开发'],
  },
};

describe('parseResumeWithAi', () => {
  it('delegates to the AI client with the resume messages', async () => {
    const completeJson = vi.fn(async () => aiResult);
    const ai: AiClient = {
      completeJson: completeJson as unknown as AiClient['completeJson'],
      testConnection: vi.fn(async () => undefined),
    };
    await expect(parseResumeWithAi(ai, 'Java 后端简历')).resolves.toEqual(aiResult);
    expect(completeJson).toHaveBeenCalledTimes(1);
    const calls = completeJson.mock.calls as unknown as Array<[unknown, Array<{ role: string; content: string }>]>;
    const messages = calls[0]?.[1] ?? [];
    expect(messages[1]?.content).toContain('<resume>');
    expect(messages[1]?.content).toContain('Java 后端简历');
  });

  it('rejects empty resume text before calling AI', async () => {
    const completeJson = vi.fn();
    const ai: AiClient = {
      completeJson: completeJson as unknown as AiClient['completeJson'],
      testConnection: vi.fn(async () => undefined),
    };
    await expect(parseResumeWithAi(ai, '   ')).rejects.toThrow('简历文本为空');
    expect(completeJson).not.toHaveBeenCalled();
  });
});
