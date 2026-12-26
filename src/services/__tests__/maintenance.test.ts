import AsyncStorage from '@react-native-async-storage/async-storage';
import type { MaintenanceTask, ServiceRecord } from '../../models/types';
import { getMaintenanceTasks, getServiceRecords, saveMaintenanceTask } from '../../utils/storage';
import { markServiced, recordService, removeService } from '../maintenance';

const T0 = '2026-01-01T00:00:00.000Z';
const makeTask = (overrides: Partial<MaintenanceTask> = {}): MaintenanceTask => ({
  id: 'm1',
  generatorId: 'g1',
  title: 'Oil change',
  intervalHours: 50,
  lastServiceHours: 0,
  lastServiceDate: '2026-01-01',
  createdAt: T0,
  lastModified: T0,
  syncStatus: 'pending',
  ...overrides,
});
const makeRecord = (overrides: Partial<ServiceRecord> = {}): ServiceRecord => ({
  id: 'h-manual',
  generatorId: 'g1',
  taskId: 'm1',
  title: 'Oil change',
  date: '2026-02-01',
  engineHours: 48,
  createdAt: T0,
  lastModified: T0,
  syncStatus: 'pending',
  ...overrides,
});
const task = async () => (await getMaintenanceTasks('g1')).find(t => t.id === 'm1')!;

beforeEach(async () => {
  await AsyncStorage.clear();
});

describe('service history (3.4)', () => {
  it('marking a task serviced resets it and writes a pending history record', async () => {
    await saveMaintenanceTask(makeTask());
    const record = await markServiced(await task(), 52.4, '2026-03-10');

    expect(await task()).toMatchObject({ lastServiceHours: 52.4, lastServiceDate: '2026-03-10', syncStatus: 'pending' });
    expect(await getServiceRecords('g1')).toMatchObject([
      { id: record.id, taskId: 'm1', title: 'Oil change', date: '2026-03-10', engineHours: 52.4, syncStatus: 'pending' },
    ]);
  });

  it('keeps every earlier service: a second "done" adds a record instead of replacing one', async () => {
    await saveMaintenanceTask(makeTask());
    await markServiced(await task(), 50, '2026-03-10');
    await markServiced(await task(), 101, '2026-05-02');

    expect((await getServiceRecords('g1')).map(r => r.engineHours).sort((a, b) => a - b)).toEqual([50, 101]);
    expect(await task()).toMatchObject({ lastServiceHours: 101, lastServiceDate: '2026-05-02' });
  });

  it('editing the latest record moves the task with it', async () => {
    await saveMaintenanceTask(makeTask());
    const record = await markServiced(await task(), 52, '2026-03-10');
    await recordService({ ...record, date: '2026-03-08', engineHours: 49.5, cost: 320 });

    expect(await task()).toMatchObject({ lastServiceHours: 49.5, lastServiceDate: '2026-03-08' });
    expect((await getServiceRecords('g1'))[0]).toMatchObject({ cost: 320 });
  });

  it('a backfilled older record does not touch the task; a newer one does', async () => {
    await saveMaintenanceTask(makeTask());
    await markServiced(await task(), 100, '2026-03-10');

    await recordService(makeRecord({ id: 'old', date: '2026-01-15', engineHours: 48 }));
    expect(await task()).toMatchObject({ lastServiceHours: 100, lastServiceDate: '2026-03-10' });

    await recordService(makeRecord({ id: 'new', date: '2026-04-01', engineHours: 151 }));
    expect(await task()).toMatchObject({ lastServiceHours: 151, lastServiceDate: '2026-04-01' });
  });

  it('a record without a task, or of a deleted task, is just stored', async () => {
    await saveMaintenanceTask(makeTask());
    await recordService(makeRecord({ id: 'free', taskId: undefined, title: 'New battery' }));
    await recordService(makeRecord({ id: 'gone', taskId: 'deleted-task' }));

    expect(await getServiceRecords('g1')).toHaveLength(2);
    expect(await task()).toMatchObject({ lastServiceHours: 0, lastServiceDate: '2026-01-01' });
  });

  it('deleting the latest record takes the task back to the previous service', async () => {
    await saveMaintenanceTask(makeTask());
    await markServiced(await task(), 50, '2026-03-10');
    const second = await markServiced(await task(), 101, '2026-05-02');

    await removeService(second);

    expect(await task()).toMatchObject({ lastServiceHours: 50, lastServiceDate: '2026-03-10' });
    expect(await getServiceRecords('g1')).toHaveLength(1);
  });

  it('deleting an older record, or the only one, leaves the task as it is', async () => {
    await saveMaintenanceTask(makeTask());
    const first = await markServiced(await task(), 50, '2026-03-10');
    const second = await markServiced(await task(), 101, '2026-05-02');

    await removeService(first);
    expect(await task()).toMatchObject({ lastServiceHours: 101, lastServiceDate: '2026-05-02' });

    await removeService(second);
    expect(await task()).toMatchObject({ lastServiceHours: 101, lastServiceDate: '2026-05-02' });
    expect(await getServiceRecords('g1')).toEqual([]);
  });
});
