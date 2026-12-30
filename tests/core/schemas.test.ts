import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, EMPTY_CRITERIA } from '@/core/defaults';
import { appSettingsSchema, criteriaDataSchema, parseSettings } from '@/core/schemas';

describe('schemas', () => {
  it('accepts the default settings', () => {
    expect(appSettingsSchema.parse(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
  });

  it('rejects invalid limits', () => {
    const invalid = {
      ...DEFAULT_SETTINGS,
      safety: { ...DEFAULT_SETTINGS.safety, dailyCap: -1 },
    };
    expect(appSettingsSchema.safeParse(invalid).success).toBe(false);
  });

  it('falls back to defaults when stored settings are invalid', () => {
    expect(parseSettings({ ai: { baseUrl: 123 } })).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings(undefined)).toEqual(DEFAULT_SETTINGS);
  });

  it('fills sourceBatchSize default for legacy stored settings', () => {
    const legacy = {
      ...DEFAULT_SETTINGS,
      ai: { ...DEFAULT_SETTINGS.ai, baseUrl: 'https://api.example.com/v1', model: 'm' },
      safety: { ...DEFAULT_SETTINGS.safety } as Record<string, unknown>,
    };
    delete legacy.safety.sourceBatchSize;
    const parsed = parseSettings(legacy);
    expect(parsed.safety.sourceBatchSize).toBe(5);
    expect(parsed.ai.baseUrl).toBe('https://api.example.com/v1');
  });

  it('fills cleanup defaults for legacy stored settings and validates cleanup numbers', () => {
    const legacy = { ...DEFAULT_SETTINGS } as Record<string, unknown>;
    delete legacy.cleanup;
    expect(parseSettings(legacy).cleanup).toEqual({
      autoCleanupEnabled: true,
      retentionDays: 7,
      intervalDays: 7,
    });
    const invalid = {
      ...DEFAULT_SETTINGS,
      cleanup: { ...DEFAULT_SETTINGS.cleanup, retentionDays: 0 },
    };
    expect(appSettingsSchema.safeParse(invalid).success).toBe(false);
  });

  it('accepts the default criteria shape', () => {
    expect(criteriaDataSchema.parse(EMPTY_CRITERIA)).toEqual(EMPTY_CRITERIA);
  });
});
