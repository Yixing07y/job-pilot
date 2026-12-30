import { z } from 'zod';
import { DEFAULT_SETTINGS } from './defaults';
import type { AppSettings } from './types';

export const confidenceSchema = z.enum(['high', 'medium', 'low']);
export const educationLevelSchema = z.enum(['不限', '大专', '本科', '硕士', '博士']);
export const riskFlagSchema = z.enum([
  'sales_disguised',
  'training_fee',
  'outsourcing',
  'headhunter',
  'unclear_scope',
  'other',
]);

export const aiConfigSchema = z.object({
  baseUrl: z.string().refine((value) => value === '' || /^https?:\/\//.test(value), {
    message: 'Base URL 必须以 http:// 或 https:// 开头',
  }),
  apiKey: z.string(),
  model: z.string(),
  timeoutMs: z.number().int().positive(),
});

export const safetySettingsSchema = z.object({
  dailyCap: z.number().int().min(0),
  perRunCap: z.number().int().min(0),
  minIntervalMs: z.number().int().min(0),
  maxIntervalMs: z.number().int().min(0),
  batchSize: z.number().int().positive(),
  batchRestMinMs: z.number().int().min(0),
  batchRestMaxMs: z.number().int().min(0),
  candidateCapPerRun: z.number().int().positive(),
  aiConcurrency: z.number().int().min(1).max(8),
  sourceBatchSize: z.number().int().min(1).default(DEFAULT_SETTINGS.safety.sourceBatchSize),
});

export const dedupeSettingsSchema = z.object({
  companyTitleWindowDays: z.number().int().min(0),
});

export const cleanupSettingsSchema = z.object({
  autoCleanupEnabled: z.boolean(),
  retentionDays: z.number().int().positive(),
  intervalDays: z.number().int().positive(),
});

export const appSettingsSchema = z.object({
  ai: aiConfigSchema,
  safety: safetySettingsSchema,
  dedupe: dedupeSettingsSchema,
  cleanup: cleanupSettingsSchema.default(DEFAULT_SETTINGS.cleanup),
});

export const directionConfigSchema = z.object({
  primary: z.array(z.string()),
  acceptable: z.array(z.string()),
  excluded: z.array(z.string()),
});

export const experienceRuleSchema = z.object({
  acceptedLabels: z.array(z.string()),
  maxJdMinYears: z.number().int().min(0),
});

export const abilityProfileDataSchema = z.object({
  skills: z.array(z.string()),
  projects: z.array(z.string()),
  domains: z.array(z.string()),
  education: z.string(),
  graduationYear: z.string(),
  strengths: z.array(z.string()),
});

export const criteriaDataSchema = z.object({
  directions: directionConfigSchema,
  cities: z.array(z.string()),
  jobTypes: z.array(z.string()),
  companySizes: z.array(z.string()).default([]),
  financingStages: z.array(z.string()).default([]),
  industries: z.array(z.string()).default([]),
  salaryRange: z.string().nullable().default(null),
  experience: experienceRuleSchema,
  educationLevel: educationLevelSchema,
  graduationYears: z.array(z.string()),
  salaryMinK: z.number().nullable(),
  activeWithinDays: z.number().int().min(0).nullable(),
  excludeKeywords: z.array(z.string()),
  searchKeywords: z.array(z.string()),
  scoreThreshold: z.number().min(0).max(100),
  minConfidence: confidenceSchema,
  vetoRiskFlags: z.array(riskFlagSchema),
});

export const criteriaDraftSchema = z.object({
  directions: directionConfigSchema,
  cities: z.array(z.string()),
  jobTypes: z.array(z.string()),
  experience: experienceRuleSchema,
  educationLevel: educationLevelSchema,
  graduationYears: z.array(z.string()),
  salaryMinK: z.number().nullable(),
  excludeKeywords: z.array(z.string()),
  searchKeywords: z.array(z.string()),
});

export function parseSettings(raw: unknown): AppSettings {
  if (raw == null) return DEFAULT_SETTINGS;
  const parsed = appSettingsSchema.safeParse(raw);
  return parsed.success ? parsed.data : DEFAULT_SETTINGS;
}
