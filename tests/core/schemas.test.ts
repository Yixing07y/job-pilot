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

  it('accepts the default criteria shape', () => {
    expect(criteriaDataSchema.parse(EMPTY_CRITERIA)).toEqual(EMPTY_CRITERIA);
  });
});
