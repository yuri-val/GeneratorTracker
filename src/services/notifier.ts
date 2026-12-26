// Local notifications, web / fallback build: there are none. The native implementation is
// notifier.native.ts (expo-notifications); both files export the same API.
export type NotificationPermission = 'granted' | 'undetermined' | 'denied';

export interface LocalNotification {
  /** Delivery time, epoch ms. */
  at: number;
  title: string;
  body: string;
  data?: Record<string, string>;
}

export const notificationsSupported: boolean = false;

export const initNotifier = (_onOpen: (data: Record<string, unknown>) => void): (() => void) => () => undefined;
export const getNotificationPermission = async (): Promise<NotificationPermission> => 'denied';
export const requestNotificationPermission = async (): Promise<NotificationPermission> => 'denied';
/** Cancel every pending notification of the app and schedule this list instead. */
export const replaceScheduledNotifications = async (_list: LocalNotification[]): Promise<void> => undefined;
