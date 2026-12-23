import { randomUUID } from 'expo-crypto';
import { useState } from 'react';
import { Alert, StyleSheet, TextInput } from 'react-native';

import { saveUsageMark } from '@/api/server';
import { DateField } from '@/components/date-field';
import { FormScreen } from '@/components/form-screen';
import { Divider, Section, Text } from '@/components/ui';
import { useI18n } from '@/i18n';
import { useConnection } from '@/state/connection';
import { usePlanner } from '@/state/planner';
import { space, useTheme } from '@/theme';

/** Marks the day something changed, to compare usage before and after it. */
export default function UsageMarkScreen() {
  const theme = useTheme();
  const { t } = useI18n();
  const { today } = usePlanner();
  const { connection } = useConnection();
  const [label, setLabel] = useState('');
  const [day, setDay] = useState<string | null>(today);

  const save = async () => {
    if (!connection || !day) return false;
    try {
      await saveUsageMark(connection, { id: randomUUID(), day, label: label.trim() });
      return true;
    } catch {
      Alert.alert(t.common.error);
      return false;
    }
  };

  return (
    <FormScreen
      title={t.usage.newMark}
      canSave={label.trim() !== '' && day !== null}
      onSave={save}>
      <Section>
        <TextInput
          autoFocus
          value={label}
          onChangeText={setLabel}
          placeholder={t.usage.markLabel}
          accessibilityLabel={t.usage.markLabel}
          placeholderTextColor={theme.textMuted}
          maxLength={120}
          style={[styles.input, { color: theme.text }]}
        />
        <Divider />
        <DateField label={t.usage.markDay} value={day} onChange={setDay} />
      </Section>
      <Text variant="small" color={theme.textMuted} style={styles.hint}>
        {t.usage.markHint}
      </Text>
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  input: { fontSize: 16, minHeight: 52, paddingHorizontal: space.l, paddingVertical: space.m },
  hint: { paddingHorizontal: space.xl },
});
