import { describe, expect, it } from 'vitest';
import { formatTime, shortText } from '@/ui/format';

describe('format helpers', () => {
  it('formats timestamps in local time', () => {
    expect(formatTime(new Date(2026, 0, 2, 3, 4).getTime())).toBe('2026-01-02 03:04');
    expect(formatTime(null)).toBe('—');
  });

  it('shortens long text with ellipsis', () => {
    expect(shortText('abcdef', 3)).toBe('abc…');
    expect(shortText('abc', 10)).toBe('abc');
  });
});
