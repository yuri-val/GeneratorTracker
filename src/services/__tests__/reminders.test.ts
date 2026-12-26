import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import i18n from '../../i18n';
import { saveGenerator, saveMaintenanceTask, saveReminderSettings } from '../../utils/storage';
import { startSession } from '../sessions';
import { askReminderPermissionOnce, refreshReminders, requestReminderPermission, updateReminderSettings } from '../reminders';

const mocked = Notifications as jest.Mocked<typeof Notifications>;
const permission = (status: 'granted' | 'undetermined' | 'denied') =>
  ({ granted: status === 'granted', canAskAgain: status !== 'denied', status }) as Notifications.NotificationPermissionsStatus;
const META = { createdAt: '2026-01-01T00:00:00.000Z', lastModified: '2026-01-01T00:00:00.000Z', syncStatus: 'pending' as const };

const seedRunningGenerator = async () => {
  await saveGenerator({ id: 'g1', name: 'Honda', purchaseDate: '2026-01-01', ...META });
  await startSession('g1');
};

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  await i18n.changeLanguage('en');
  mocked.getPermissionsAsync.mockResolvedValue(permission('granted'));
});

describe('reminders service (3.4)', () => {
  it('schedules nothing and cancels nothing without the permission', async () => {
    mocked.getPermissionsAsync.mockResolvedValue(permission('undetermined'));
    await seedRunningGenerator();

    await refreshReminders();

    expect(mocked.cancelAllScheduledNotificationsAsync).not.toHaveBeenCalled();
    expect(mocked.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('replaces the pending notifications with the current plan', async () => {
    await seedRunningGenerator();

    await refreshReminders();

    expect(mocked.cancelAllScheduledNotificationsAsync).toHaveBeenCalledTimes(1);
    expect(mocked.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    const request = mocked.scheduleNotificationAsync.mock.calls[0][0];
    expect(request.content).toMatchObject({
      title: 'Honda',
      body: 'Running for 12 h. If the generator is off, stop the session in the app.',
      data: { generatorId: 'g1', kind: 'longRun' },
    });
    const trigger = request.trigger as { type: string; date: Date; channelId: string };
    expect(trigger.type).toBe('date');
    expect(trigger.channelId).toBe('reminders');
    // Started within the last minute (HH:mm precision), so it fires in 11 h 59 min … 12 h.
    const lead = trigger.date.getTime() - Date.now();
    expect(lead).toBeGreaterThan(11.9 * 3_600_000);
    expect(lead).toBeLessThanOrEqual(12 * 3_600_000);
  });

  it('follows the settings and the language', async () => {
    await seedRunningGenerator();
    await saveMaintenanceTask({
      id: 'm1', generatorId: 'g1', title: 'Заміна масла', intervalDays: 30, lastServiceHours: 0,
      lastServiceDate: new Date().toISOString().slice(0, 10), ...META,
    });
    await i18n.changeLanguage('uk');

    await updateReminderSettings({ maintenance: true, lowFuel: true, longRunHours: 0 });

    const bodies = mocked.scheduleNotificationAsync.mock.calls.map(call => call[0].content.body);
    expect(bodies).toEqual(['Час обслуговування: Заміна масла']);
  });

  it('cancels what is pending when nothing is planned any more', async () => {
    await saveReminderSettings({ maintenance: false, lowFuel: false, longRunHours: 0 });
    await seedRunningGenerator();

    await refreshReminders();

    expect(mocked.cancelAllScheduledNotificationsAsync).toHaveBeenCalledTimes(1);
    expect(mocked.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('asks for the permission on its own only once', async () => {
    mocked.getPermissionsAsync.mockResolvedValue(permission('undetermined'));
    mocked.requestPermissionsAsync.mockResolvedValue(permission('denied'));

    await askReminderPermissionOnce();
    await askReminderPermissionOnce();

    expect(mocked.requestPermissionsAsync).toHaveBeenCalledTimes(1);
  });

  it('asks on Android, where a permission that was never asked reads as denied but askable', async () => {
    mocked.getPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true, status: 'denied' } as Notifications.NotificationPermissionsStatus);
    mocked.requestPermissionsAsync.mockResolvedValue(permission('granted'));

    await askReminderPermissionOnce();

    expect(mocked.requestPermissionsAsync).toHaveBeenCalledTimes(1);
  });

  it('does not prompt when the answer is already known', async () => {
    mocked.getPermissionsAsync.mockResolvedValue(permission('denied'));
    await askReminderPermissionOnce();
    mocked.getPermissionsAsync.mockResolvedValue(permission('granted'));
    await askReminderPermissionOnce();
    expect(mocked.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it('Settings can ask again and schedules right after the permission is granted', async () => {
    mocked.requestPermissionsAsync.mockResolvedValue(permission('granted'));
    await seedRunningGenerator();

    expect(await requestReminderPermission()).toBe('granted');
    expect(mocked.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
  });
});
