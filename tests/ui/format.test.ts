import { describe, expect, it } from 'vitest';
import {
  applyConfirmationText,
  deliverQueueConfirmationText,
  formatTime,
  rejectedCount,
  runItemOutcomeLabel,
  shortText,
} from '@/ui/format';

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

  it('formats queue-only delivery confirmation', () => {
    const text = deliverQueueConfirmationText({
      pendingCount: 9,
      perRunCap: 1,
      dailyCap: 2,
      deliveredToday: 1,
    });
    expect(text).toContain('只投递待投队列中的 9 个岗位');
    expect(text).toContain('不重新扫描岗位');
    expect(text).toContain('重新评估');
    expect(text).toContain('单轮上限：1');
    expect(text).toContain('1/2');
    expect(text).toContain('剩余额度：1');
  });

  it('counts rejected jobs across coarse, hard gate and AI stages', () => {
    expect(rejectedCount(null)).toBe(0);
    expect(
      rejectedCount({ coarseRejected: 4, hardGateRejected: 2, aiRejected: 6 }),
    ).toBe(12);
  });

  it('formats per-job outcomes with the rejection stage', () => {
    expect(runItemOutcomeLabel({ stage: 'coarse', outcome: 'rejected' })).toBe('粗筛过滤');
    expect(runItemOutcomeLabel({ stage: 'hard_gate', outcome: 'rejected' })).toBe(
      '硬门槛过滤',
    );
    expect(runItemOutcomeLabel({ stage: 'ai', outcome: 'rejected' })).toBe('AI 复筛过滤');
    expect(runItemOutcomeLabel({ stage: 'delivery', outcome: 'applied' })).toBe('已投递');
  });
});
