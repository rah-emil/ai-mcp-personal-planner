import { isWaitingForOwner } from '@planner/shared';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';

import { pushSupported, registerDevice } from '@/api/push';
import { useI18n } from '@/i18n';
import { useConnection } from '@/state/connection';
import { usePlanner } from '@/state/planner';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

/** Keeps the server's record of this device fresh and opens the task behind a tapped notification. */
export function NotificationHandler() {
  const { locale } = useI18n();
  const { connection } = useConnection();
  const { tasks, sync } = usePlanner();
  const response = Notifications.useLastNotificationResponse();
  const waiting = tasks.filter(isWaitingForOwner).length;

  // Apple may change the token, and the owner the language or time zone. Offline, the next start does it.
  useEffect(() => {
    if (connection) registerDevice(connection, locale).catch(() => {});
  }, [connection, locale]);

  // The notification is about a change on the server, so fetch it right away.
  useEffect(() => {
    const subscription = Notifications.addNotificationReceivedListener(() => void sync());
    return () => subscription.remove();
  }, [sync]);

  useEffect(() => {
    if (pushSupported) Notifications.setBadgeCountAsync(waiting).catch(() => {});
  }, [waiting]);

  useEffect(() => {
    if (response?.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const { taskId } = response.notification.request.content.data ?? {};
    // Otherwise the same tap would open the task again after a reload.
    Notifications.clearLastNotificationResponse();
    if (typeof taskId === 'string') router.navigate({ pathname: '/task/[id]', params: { id: taskId } });
  }, [response]);

  return null;
}
