import { describe, expect, it, vi } from 'vitest';
import {
  CLEANUP_ALARM,
  ensureCleanupAlarm,
  type AlarmsLike,
} from '@/background/cleanup-scheduler';

function fakeAlarms(existing: unknown): AlarmsLike & {
  create: ReturnType<typeof vi.fn>;
  listeners: Array<(alarm: { name: string }) => void>;
} {
  const listeners: Array<(alarm: { name: string }) => void> = [];
  return {
    get: vi.fn(async () => existing),
    create: vi.fn(async () => undefined),
    onAlarm: {
      addListener: (listener) => {
        listeners.push(listener);
      },
    },
    listeners,
  };
}

describe('cleanup scheduler', () => {
  it('creates the cleanup alarm only when missing and triggers on matching alarms', async () => {
    const missing = fakeAlarms(undefined);
    const onCleanup = vi.fn();
    await ensureCleanupAlarm(missing, onCleanup);
    expect(missing.create).toHaveBeenCalledWith(CLEANUP_ALARM, { periodInMinutes: 1440 });
    missing.listeners.forEach((listener) => listener({ name: 'other' }));
    expect(onCleanup).not.toHaveBeenCalled();
    missing.listeners.forEach((listener) => listener({ name: CLEANUP_ALARM }));
    expect(onCleanup).toHaveBeenCalledTimes(1);

    const existing = fakeAlarms({ name: CLEANUP_ALARM });
    await ensureCleanupAlarm(existing, vi.fn());
    expect(existing.create).not.toHaveBeenCalled();
  });
});
