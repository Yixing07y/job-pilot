import { describe, expect, it } from 'vitest';
import { applyConfirmationText, formatTime, shortText } from '@/ui/format';

describe('format helpers', () => {
  it('formats timestamps in local time', () => {
    expect(formatTime(new Date(2026, 0, 2, 3, 4).getTime())).toBe('2026-01-02 03:04');
    expect(formatTime(null)).toBe('—');
  });

  it('shortens long text with ellipsis', () => {
    expect(shortText('abcdef', 3)).toBe('abc…');
    expect(shortText('abc', 10)).toBe('abc');
  });

  it('formats apply confirmation with per-run cap and remaining daily quota', () => {
    const text = applyConfirmationText({ pendingCount: 5, perRunCap: 20, dailyCap: 40, deliveredToday: 12 });
    expect(text).toContain('5 个待投岗位');
    expect(text).toContain('单轮上限：20');
    expect(text).toContain('12/40');
    expect(text).toContain('剩余额度：28');
  });
});
