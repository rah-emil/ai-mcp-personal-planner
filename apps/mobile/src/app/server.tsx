import { localDay } from '@planner/shared';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, TextInput } from 'react-native';

import { fetchUsage, isWrongToken, serverOrigin } from '@/api/server';
import { FormScreen } from '@/components/form-screen';
import { NotificationSettings } from '@/components/notification-settings';
import { Button, Divider, Section, Text } from '@/components/ui';
import { useI18n } from '@/i18n';
import { useConnection } from '@/state/connection';
import { usePlanner } from '@/state/planner';
import { space, useTheme } from '@/theme';

/** Connects the app to the owner's server. Saves only what the server has accepted. */
export default function ServerScreen() {
  const theme = useTheme();
  const { t, locale } = useI18n();
  const { connection, setConnection } = useConnection();
  const { syncStatus } = usePlanner();
  const [address, setAddress] = useState(connection?.url ?? '');
  const [token, setToken] = useState('');
  const url = serverOrigin(address);

  const save = async () => {
    if (!url) return false;
    const next = { url, token: token.trim() };
    const today = localDay(new Date());
    try {
      await fetchUsage(next, { from: today, to: today, project: null });
      await setConnection(next);
      return true;
    } catch (error) {
      Alert.alert(isWrongToken(error) ? t.server.wrongToken : t.server.unreachable);
      return false;
    }
  };

  return (
    <FormScreen title={t.server.title} canSave={url !== null && token.trim() !== ''} onSave={save}>
      <Section>
        <TextInput
          value={address}
          onChangeText={setAddress}
          placeholder="https://planner.example.com"
          accessibilityLabel={t.server.address}
          placeholderTextColor={theme.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          style={[styles.input, { color: theme.text }]}
        />
        <Divider />
        <TextInput
          value={token}
          onChangeText={setToken}
          placeholder={t.server.token}
          accessibilityLabel={t.server.token}
          placeholderTextColor={theme.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
          textContentType="none"
          style={[styles.input, { color: theme.text }]}
        />
      </Section>
      <Text variant="small" color={theme.textMuted} style={styles.hint}>
        {t.server.hint}
      </Text>
      {syncStatus ? (
        <Text variant="small" color={theme.textMuted} style={styles.hint}>
          {syncStatus.problem
            ? t.sync[syncStatus.problem]
            : syncStatus.syncedAt
              ? t.sync.done(
                  new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(
                    syncStatus.syncedAt,
                  ),
                )
              : t.sync.running}
        </Text>
      ) : null}
      {connection ? (
        <>
          <NotificationSettings connection={connection} />
          <Button
            kind="danger"
            label={t.server.disconnect}
            onPress={() => void setConnection(null).then(() => router.back())}
          />
        </>
      ) : null}
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  input: { fontSize: 16, minHeight: 52, paddingHorizontal: space.l, paddingVertical: space.m },
  hint: { paddingHorizontal: space.xl },
});
