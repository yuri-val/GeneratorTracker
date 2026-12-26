import type { ServiceRecord, WorkSession } from '../../models/types';
import { engineHoursOf, latestServiceOfTask, offsetForMeterReading, sortServiceRecords } from '../calculations';

const session = (hours: number, isActive = false): WorkSession => ({
  id: `s-${hours}-${isActive}`,
  generatorId: 'g1',
  date: '2026-06-01',
  startTime: '09:00',
  hours,
  isActive,
  createdAt: '2026-06-01T00:00:00.000Z',
  lastModified: '2026-06-01T00:00:00.000Z',
  syncStatus: 'synced',
});

const record = (id: string, date: string, engineHours: number, taskId?: string, createdAt = '2026-06-01T00:00:00.000Z'): ServiceRecord => ({
  id, generatorId: 'g1', taskId, title: 'Oil', date, engineHours, createdAt, lastModified: createdAt, syncStatus: 'synced',
});

describe('engine hours with the hour-meter offset (3.4)', () => {
  it('is the sum of completed sessions when no reading was entered', () => {
    expect(engineHoursOf({}, [session(2.5), session(1.2), session(0, true)])).toBe(3.7);
  });

  it('adds the offset and never goes below zero', () => {
    expect(engineHoursOf({ hoursOffset: 120 }, [session(2.5)])).toBe(122.5);
    expect(engineHoursOf({ hoursOffset: -10 }, [session(2.5)])).toBe(0);
  });

  it('a meter reading becomes the offset that reproduces it', () => {
    const sessions = [session(2.5), session(1.5)];
    const offset = offsetForMeterReading(150, sessions);
    expect(offset).toBe(146);
    expect(engineHoursOf({ hoursOffset: offset }, sessions)).toBe(150);
  });

  it('the running session is on the meter but not recorded yet', () => {
    const sessions = [session(4), session(0, true)];
    const offset = offsetForMeterReading(20, sessions, 1.5);
    // 4 recorded + 14.5 offset; once the 1.5 h session is saved the total is the 20 h that were on the meter.
    expect(offset).toBe(14.5);
    expect(engineHoursOf({ hoursOffset: offset }, [session(4), session(1.5)])).toBe(20);
  });

  it('a reading below the recorded hours gives a negative offset', () => {
    expect(offsetForMeterReading(3, [session(5)])).toBe(-2);
  });
});

describe('service history order (3.4)', () => {
  const records = [
    record('a', '2026-05-01', 40, 't1'),
    record('b', '2026-06-01', 90, 't1'),
    record('c', '2026-06-01', 95, 't2'),
    record('d', '2026-06-01', 90, 't1', '2026-06-02T00:00:00.000Z'),
    record('e', '2026-07-01', 10),
  ];

  it('sorts newest first by date, then hours, then creation', () => {
    expect(sortServiceRecords(records).map(r => r.id)).toEqual(['e', 'c', 'd', 'b', 'a']);
  });

  it('finds the latest service of one task', () => {
    expect(latestServiceOfTask(records, 't1')?.id).toBe('d');
    expect(latestServiceOfTask(records, 't2')?.id).toBe('c');
    expect(latestServiceOfTask(records, 'missing')).toBeUndefined();
  });
});
