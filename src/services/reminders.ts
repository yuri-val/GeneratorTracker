// Reminders (since 3.4): local notifications for a service coming due, fuel running low and a
// session that has been running for a long time. Nothing is sent to a server — the plan
// (utils/reminderPlan.ts) is recomputed from local data and re-scheduled after every change.
import { AppState } from 'react-native';
import i18n from '../i18n';
import { buildFleet } from '../hooks/useFleet';
import { planReminders, type PlannedReminder } from '../utils/reminderPlan';
import {
  getLocalData,
  getReminderSettings,
  markReminderPermissionAsked,
  onLocalDataChanged,
  saveReminderSettings,
  wasReminderPermissionAsked,
  type ReminderSettings,
} from '../utils/storage';
import {
  getNotificationPermission,
  initNotifier,
  notificationsSupported,
  replaceScheduledNotifications,
  requestNotificationPermission,
  type LocalNotification,
  type NotificationPermission,
} from './notifier';

export { notificationsSupported, type NotificationPermission } from './notifier';

const DEBOUNCE_MS = 400;

export const reminderText = (reminder: PlannedReminder): { title: string; body: string } => {
  switch (reminder.kind) {
    case 'longRun':
      return { title: reminder.generatorName, body: i18n.t('reminders.longRunBody', { hours: reminder.hours }) };
    case 'lowFuel':
      return { title: reminder.generatorName, body: i18n.t('reminders.lowFuelBody') };
    case 'maintenance':
      return { title: reminder.generatorName, body: i18n.t('reminders.maintenanceBody', { task: reminder.taskTitle }) };
  }
};

/** Recompute and re-schedule every reminder. Without permission nothing is scheduled. */
export async function refreshReminders(): Promise<void> {
  if (!notificationsSupported) return;
  try {
    if ((await getNotificationPermission()) !== 'granted') return;
    const [data, settings] = await Promise.all([getLocalData(), getReminderSettings()]);
    const now = Date.now();
    const fleet = buildFleet(data.generators, data.workSessions, data.refills, data.maintenanceTasks, now);
    const list: LocalNotification[] = planReminders(fleet, settings, now).map(reminder => ({
      at: reminder.at,
      ...reminderText(reminder),
      data: { generatorId: reminder.generatorId, kind: reminder.kind },
    }));
    await replaceScheduledNotifications(list);
  } catch (error) {
    console.error('Reminders:', error);
  }
}

/**
 * Wire reminders to the app: re-plan after every data change (debounced), when the app comes to
 * the foreground and when the language changes. `onOpen` gets the generator of a tapped reminder.
 * Returns a cleanup function.
 */
export function startReminders(onOpen: (generatorId: string) => void): () => void {
  if (!notificationsSupported) return () => undefined;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      refreshReminders();
    }, DEBOUNCE_MS);
  };

  const stopNotifier = initNotifier(data => {
    if (typeof data.generatorId === 'string') onOpen(data.generatorId);
  });
  const stopData = onLocalDataChanged(schedule);
  const appState = AppState.addEventListener('change', state => {
    if (state === 'active') schedule();
  });
  i18n.on('languageChanged', schedule);
  schedule();

  return () => {
    if (timer) clearTimeout(timer);
    stopNotifier();
    stopData();
    appState.remove();
    i18n.off('languageChanged', schedule);
  };
}

/**
 * Ask for the notification permission once, at a moment when a reminder makes sense (the first
 * started session or the first saved service task). Later changes go through Settings.
 */
export async function askReminderPermissionOnce(): Promise<void> {
  if (!notificationsSupported) return;
  try {
    if (await wasReminderPermissionAsked()) return;
    if ((await getNotificationPermission()) !== 'undetermined') return;
    await markReminderPermissionAsked();
    if ((await requestNotificationPermission()) === 'granted') await refreshReminders();
  } catch (error) {
    console.error('Reminder permission:', error);
  }
}

/** Settings → "Allow notifications". */
export async function requestReminderPermission(): Promise<NotificationPermission> {
  await markReminderPermissionAsked();
  const permission = await requestNotificationPermission();
  if (permission === 'granted') await refreshReminders();
  return permission;
}

export async function updateReminderSettings(settings: ReminderSettings): Promise<void> {
  await saveReminderSettings(settings);
  await refreshReminders();
}

export const getReminderPermission = (): Promise<NotificationPermission> =>
  notificationsSupported ? getNotificationPermission() : Promise.resolve('denied');
