// Local notifications on iOS and Android (expo-notifications). Only local scheduling is used:
// no push token is ever requested, and the iOS build has no push entitlement
// (see plugins/withLocalNotifications.js).
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { createMutex } from '../utils/mutex';
import type { LocalNotification, NotificationPermission } from './notifier';

export type { LocalNotification, NotificationPermission } from './notifier';

export const notificationsSupported: boolean = true;

const CHANNEL_ID = 'reminders';
const scheduleMutex = createMutex();

/** Android 8+: notifications need a channel, and Android 13+ only shows the permission prompt once one exists. */
const ensureChannel = async (): Promise<void> => {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'Reminders',
    importance: Notifications.AndroidImportance.HIGH,
  });
};

const toPermission = (status: Notifications.NotificationPermissionsStatus): NotificationPermission => {
  const ios = status.ios?.status;
  if (
    status.granted ||
    ios === Notifications.IosAuthorizationStatus.PROVISIONAL ||
    ios === Notifications.IosAuthorizationStatus.EPHEMERAL
  ) {
    return 'granted';
  }
  // Android reports a permission that was never asked as `denied` with `canAskAgain: true`, so only
  // `canAskAgain` tells whether the system prompt can still be shown.
  return status.canAskAgain ? 'undetermined' : 'denied';
};

/**
 * Show reminders while the app is open too, and report taps on a notification (also the one that
 * launched the app). Returns a cleanup function.
 */
export const initNotifier = (onOpen: (data: Record<string, unknown>) => void): (() => void) => {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
  ensureChannel().catch(error => console.error('Notification channel:', error));

  const open = (response: Notifications.NotificationResponse | null) => {
    if (!response) return;
    onOpen((response.notification.request.content.data ?? {}) as Record<string, unknown>);
    // Otherwise the same tap is reported again on every later launch.
    Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
  };
  Notifications.getLastNotificationResponseAsync().then(open).catch(() => undefined);
  const subscription = Notifications.addNotificationResponseReceivedListener(open);
  return () => subscription.remove();
};

export const getNotificationPermission = async (): Promise<NotificationPermission> => {
  try {
    return toPermission(await Notifications.getPermissionsAsync());
  } catch (error) {
    console.error('Notification permission:', error);
    return 'denied';
  }
};

export const requestNotificationPermission = async (): Promise<NotificationPermission> => {
  try {
    await ensureChannel();
    return toPermission(
      await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } })
    );
  } catch (error) {
    console.error('Notification permission request:', error);
    return 'denied';
  }
};

/** Cancel every pending notification of the app and schedule this list instead (calls never interleave). */
export const replaceScheduledNotifications = (list: LocalNotification[]): Promise<void> =>
  scheduleMutex.run(async () => {
    await Notifications.cancelAllScheduledNotificationsAsync();
    for (const item of list) {
      await Notifications.scheduleNotificationAsync({
        content: { title: item.title, body: item.body, data: item.data ?? {}, sound: true },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(item.at), channelId: CHANNEL_ID },
      });
    }
  });
