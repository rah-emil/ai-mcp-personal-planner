import * as Notifications from 'expo-notifications';
import { useEffect, useState } from 'react';
import { Alert, AppState, Linking, StyleSheet } from 'react-native';

import { pushSupported, registerDevice } from '@/api/push';
import { sendTestNotification, type Connection } from '@/api/server';
import { Button, Section, Text } from '@/components/ui';
import { useI18n } from '@/i18n';
import { space, useTheme } from '@/theme';

/** Asks for permission, registers this iPhone on the server and sends a test. */
export function NotificationSettings({ connection }: { connection: Connection }) {
  const theme = useTheme();
  const { t, locale } = useI18n();
  const [permission, setPermission] = useState<Notifications.NotificationPermissionsStatus>();
  const [busy, setBusy] = useState(false);

  // The owner may come back from iOS Settings with a different answer.
  useEffect(() => {
    if (!pushSupported) return;
    const update = () => void Notifications.getPermissionsAsync().then(setPermission);
    update();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') update();
    });
    return () => subscription.remove();
  }, []);

  if (!permission) return null;

  const run = (failure: string, action: () => Promise<void>) => async () => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      Alert.alert(failure, error instanceof Error ? error.message : String(error));
    }
    setBusy(false);
  };

  const enable = run(t.notifications.notRegistered, async () => {
    setPermission(await Notifications.requestPermissionsAsync());
    await registerDevice(connection, locale);
  });

  const test = run(t.notifications.notSent, async () => {
    await registerDevice(connection, locale);
    const { sent, errors } = await sendTestNotification(connection);
    if (sent > 0) return;
    const [reason] = errors;
    throw new Error(
      reason === undefined
        ? t.notifications.noDevice
        : reason === 'NotConfigured'
          ? t.notifications.notConfigured
          : reason,
    );
  });

  const denied = !permission.granted && !permission.canAskAgain;
  return (
    <>
      <Section title={t.notifications.title}>
        {permission.granted ? (
          <Button kind="plain" label={t.notifications.test} disabled={busy} onPress={test} />
        ) : denied ? (
          <Button
            kind="plain"
            label={t.notifications.openSettings}
            onPress={() => void Linking.openSettings()}
          />
        ) : (
          <Button kind="plain" label={t.notifications.enable} disabled={busy} onPress={enable} />
        )}
      </Section>
      <Text variant="small" color={theme.textMuted} style={styles.hint}>
        {denied ? t.notifications.denied : t.notifications.hint}
      </Text>
    </>
  );
}

const styles = StyleSheet.create({ hint: { paddingHorizontal: space.xl } });
