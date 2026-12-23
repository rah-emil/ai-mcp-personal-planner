import type { Device } from '@planner/shared';
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { deleteDevice, saveDevice, type Connection } from './server';

/** Only an iOS build signed with a paid Apple team can receive push; see `app.config.ts`. */
export const pushSupported = Platform.OS === 'ios' && Constants.expoConfig?.extra?.push === true;

async function environment(): Promise<Device['environment']> {
  const [entitlement, release] = await Promise.all([
    Application.getIosPushNotificationServiceEnvironmentAsync(),
    Application.getIosApplicationReleaseTypeAsync(),
  ]);
  // The simulator and App Store builds have no profile to read the environment from.
  return entitlement === 'development' || release === Application.ApplicationReleaseType.SIMULATOR
    ? 'sandbox'
    : 'production';
}

/** Tells the server where to send notifications, if the owner has allowed them. */
export async function registerDevice(connection: Connection, locale: string): Promise<void> {
  if (!pushSupported || !(await Notifications.getPermissionsAsync()).granted) return;
  const { data } = await Notifications.getDevicePushTokenAsync();
  await saveDevice(connection, {
    token: String(data),
    environment: await environment(),
    bundleId: Application.applicationId ?? '',
    locale: locale === 'ru' ? 'ru' : 'en',
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
}

export async function forgetDevice(connection: Connection): Promise<void> {
  if (!pushSupported || !(await Notifications.getPermissionsAsync()).granted) return;
  const { data } = await Notifications.getDevicePushTokenAsync();
  await deleteDevice(connection, String(data));
}
