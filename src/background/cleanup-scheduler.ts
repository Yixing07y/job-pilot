export const CLEANUP_ALARM = 'job-pilot:auto-cleanup';

export interface AlarmsLike {
  get(name: string): Promise<unknown | undefined> | unknown | undefined;
  create(name: string, info: { periodInMinutes: number }): void | Promise<void>;
  onAlarm: { addListener(listener: (alarm: { name: string }) => void): void };
}

export async function ensureCleanupAlarm(
  alarms: AlarmsLike,
  onCleanup: () => void,
): Promise<void> {
  alarms.onAlarm.addListener((alarm) => {
    if (alarm?.name === CLEANUP_ALARM) onCleanup();
  });
  const existing = await alarms.get(CLEANUP_ALARM);
  if (!existing) {
    await alarms.create(CLEANUP_ALARM, { periodInMinutes: 1440 });
  }
}
