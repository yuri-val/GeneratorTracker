import type { Generator, MaintenanceTask, Refill, WorkSession } from '../../models/types';
import { buildFleet } from '../../hooks/useFleet';
import { DUE_DATE_HOUR, LOW_FUEL_LEAD_MS, MAX_REMINDERS, planReminders } from '../reminderPlan';
import type { ReminderSettings } from '../storage';

const HOUR = 3_600_000;
const NOW = new Date(2026, 5, 10, 14, 0, 0).getTime(); // 10 June 2026, 14:00 local
const ALL: ReminderSettings = { maintenance: true, lowFuel: true, longRunHours: 12 };
const OFF: ReminderSettings = { maintenance: false, lowFuel: false, longRunHours: 0 };
const META = { createdAt: '2026-01-01T00:00:00.000Z', lastModified: '2026-01-01T00:00:00.000Z', syncStatus: 'synced' as const };

const generator = (overrides: Partial<Generator> = {}): Generator => ({ id: 'g1', name: 'Honda', purchaseDate: '2026-01-01', ...META, ...overrides });
/** A session that started `hoursAgo` before NOW and is still running. */
const running = (hoursAgo: number, generatorId = 'g1'): WorkSession => {
  const start = new Date(NOW - hoursAgo * HOUR);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    id: `run-${generatorId}`, generatorId, hours: 0, isActive: true, ...META,
    date: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`,
    startTime: `${pad(start.getHours())}:${pad(start.getMinutes())}`,
  };
};
const done = (hours: number, date = '2026-06-01'): WorkSession => ({
  id: `done-${date}-${hours}`, generatorId: 'g1', date, startTime: '08:00', endTime: '10:00', hours, isActive: false, ...META,
});
const fullRefill = (amount: number, date = '2026-06-09'): Refill => ({ id: `r-${date}`, generatorId: 'g1', date, time: '20:00', amount, isFull: true, ...META });
const task = (overrides: Partial<MaintenanceTask> = {}): MaintenanceTask => ({
  id: 'm1', generatorId: 'g1', title: 'Oil change', lastServiceHours: 0, lastServiceDate: '2026-06-01', ...META, ...overrides,
});

const plan = (
  settings: ReminderSettings,
  data: { g?: Generator[]; s?: WorkSession[]; r?: Refill[]; t?: MaintenanceTask[] },
) => planReminders(buildFleet(data.g ?? [generator()], data.s ?? [], data.r ?? [], data.t ?? [], NOW), settings, NOW);

describe('planReminders (3.4)', () => {
  it('plans nothing for an idle generator without date-based tasks', () => {
    expect(plan(ALL, { s: [done(5)], t: [task({ intervalHours: 50 })] })).toEqual([]);
  });

  it('long run: fires N hours after the session started, never in the past', () => {
    expect(plan(ALL, { s: [running(2)] })).toMatchObject([{ kind: 'longRun', at: NOW + 10 * HOUR, hours: 12, generatorName: 'Honda' }]);
    expect(plan(ALL, { s: [running(13)] })).toEqual([]);
    expect(plan({ ...ALL, longRunHours: 0 }, { s: [running(2)] })).toEqual([]);
  });

  it('low fuel: half an hour before the estimate runs out, only when the level is known', () => {
    // 10 L tank filled yesterday, default 0.5 L/h, running for 2 h: 9 L left = 18 h.
    const withTank = { g: [generator({ tankCapacity: 10 })], s: [running(2)], r: [fullRefill(10)] };
    const fuel = plan({ ...OFF, lowFuel: true }, withTank);
    expect(fuel).toHaveLength(1);
    expect(fuel[0].kind).toBe('lowFuel');
    expect(fuel[0].at).toBeCloseTo(NOW + 18 * HOUR - LOW_FUEL_LEAD_MS, -4);

    expect(plan({ ...OFF, lowFuel: true }, { ...withTank, r: [] })).toEqual([]); // level unknown
    expect(plan({ ...OFF, lowFuel: true }, { ...withTank, s: [] })).toEqual([]); // not running
    expect(plan(OFF, withTank)).toEqual([]);
  });

  it('maintenance by hours: when the running generator reaches the mark', () => {
    // 45 h recorded + 2 h running, due at 50 h: 3 h from now.
    const reminders = plan({ ...OFF, maintenance: true }, { s: [done(45), running(2)], t: [task({ intervalHours: 50 })] });
    expect(reminders).toMatchObject([{ kind: 'maintenance', taskTitle: 'Oil change' }]);
    expect(reminders[0].at).toBeCloseTo(NOW + 3 * HOUR, -4);
  });

  it('maintenance by hours counts the hour-meter offset', () => {
    const reminders = plan(
      { ...OFF, maintenance: true },
      { g: [generator({ hoursOffset: 100 })], s: [done(45), running(2)], t: [task({ intervalHours: 50, lastServiceHours: 100 })] },
    );
    expect(reminders[0].at).toBeCloseTo(NOW + 3 * HOUR, -4);
  });

  it('maintenance by date: at nine in the morning of the due day; an overdue task is not announced again', () => {
    const due = new Date(2026, 5, 15, DUE_DATE_HOUR, 0, 0).getTime();
    expect(plan({ ...OFF, maintenance: true }, { t: [task({ intervalDays: 14 })] })).toMatchObject([{ kind: 'maintenance', at: due }]);
    expect(plan({ ...OFF, maintenance: true }, { t: [task({ intervalDays: 5 })] })).toEqual([]);
  });

  it('one reminder per task: the earlier of the two axes', () => {
    const reminders = plan({ ...OFF, maintenance: true }, { s: [done(45), running(2)], t: [task({ intervalHours: 50, intervalDays: 14 })] });
    expect(reminders).toHaveLength(1);
    expect(reminders[0].at).toBeCloseTo(NOW + 3 * HOUR, -4);
  });

  it('sorts by time and stays under the iOS limit of pending notifications', () => {
    const tasks = Array.from({ length: 80 }, (_, i) => task({ id: `m${i}`, title: `Task ${i}`, intervalDays: 10 + i }));
    const reminders = plan(ALL, { s: [running(2)], t: tasks });
    expect(reminders).toHaveLength(MAX_REMINDERS);
    expect(reminders[0].kind).toBe('longRun');
    expect([...reminders].sort((a, b) => a.at - b.at)).toEqual(reminders);
  });
});
