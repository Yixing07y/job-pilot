import { describe, expect, it } from 'vitest';
import type { RunItem } from '@/core/types';
import {
  applyConfirmationText,
  collapseRunItemsByJob,
  deliverQueueConfirmationText,
  formatTime,
  rejectedCount,
  runItemOutcomeLabel,
  shortText,
} from '@/ui/format';

function runItem(overrides: Partial<RunItem>): RunItem {
  return {
    id: 'run-1:job-1',
    runId: 'run-1',
    jobId: 'job-1',
    title: '后端开发实习生',
    company: '携程集团',
    stage: 'queue',
    outcome: 'queued',
    reason: '匹配',
    createdAt: 100,
    ...overrides,
  };
}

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

describe('collapseRunItemsByJob', () => {
  it('keeps only the final record for each job', () => {
    const result = collapseRunItemsByJob([
      runItem({
        id: 'run-1:job-1',
        stage: 'queue',
        outcome: 'queued',
        reason: '匹配分 88',
        createdAt: 100,
      }),
      runItem({
        id: 'run-1:job-1:delivery',
        stage: 'delivery',
        outcome: 'applied',
        reason: '按钮状态：继续沟通',
        createdAt: 200,
      }),
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      jobId: 'job-1',
      stage: 'delivery',
      outcome: 'applied',
      reason: '按钮状态：继续沟通',
    });
  });

  it('sorts collapsed jobs by their latest record first', () => {
    const result = collapseRunItemsByJob([
      runItem({
        id: 'a',
        jobId: 'job-1',
        stage: 'hard_gate',
        outcome: 'rejected',
        createdAt: 100,
      }),
      runItem({ id: 'b', jobId: 'job-2', createdAt: 200 }),
      runItem({
        id: 'c',
        jobId: 'job-1',
        stage: 'delivery',
        outcome: 'applied',
        createdAt: 300,
      }),
    ]);
    expect(result.map((item) => item.jobId)).toEqual(['job-1', 'job-2']);
    expect(result[0]).toMatchObject({ outcome: 'applied', createdAt: 300 });
    expect(result[1]).toMatchObject({ outcome: 'queued', createdAt: 200 });
  });

  it('prefers the more advanced outcome when timestamps match', () => {
    const result = collapseRunItemsByJob([
      runItem({
        id: 'queued',
        stage: 'queue',
        outcome: 'queued',
        createdAt: 100,
      }),
      runItem({
        id: 'delivered',
        stage: 'delivery',
        outcome: 'applied',
        createdAt: 100,
      }),
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ outcome: 'applied' });
  });
});
