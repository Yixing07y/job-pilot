import { describe, expect, it } from 'vitest';
import { DEFAULT_PROFILE_ID, PROMPT_VERSION, RECOMMEND_PAGE } from '@/core/constants';

describe('constants', () => {
  it('exposes the prompt version', () => {
    expect(PROMPT_VERSION).toBe('2026-12-28.v1');
  });

  it('exposes the default profile id and recommend page', () => {
    expect(DEFAULT_PROFILE_ID).toBe('default');
    expect(RECOMMEND_PAGE).toBe('https://www.zhipin.com/web/geek/job-recommend');
  });
});
