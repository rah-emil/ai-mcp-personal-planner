import { router, Stack } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet } from 'react-native';

import { useI18n } from '@/i18n';
import { space, useTheme } from '@/theme';

import { Text } from './ui';

/** A modal with Cancel and Save. `onSave` resolves to `false` to keep it open. */
export function FormScreen({
  title,
  canSave,
  onSave,
  children,
}: {
  title: string;
  canSave: boolean;
  onSave: () => Promise<boolean>;
  children: ReactNode;
}) {
  const theme = useTheme();
  const { t } = useI18n();
  const [saving, setSaving] = useState(false);
  const disabled = !canSave || saving;

  const save = async () => {
    setSaving(true);
    if (await onSave()) router.back();
    else setSaving(false);
  };

  return (
    <>
      <Stack.Screen
        options={{
          title,
          headerLeft: () => (
            <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.action}>
              <Text color={theme.accent}>{t.common.cancel}</Text>
            </Pressable>
          ),
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled }}
              disabled={disabled}
              onPress={() => void save()}
              style={[styles.action, { opacity: disabled ? 0.4 : 1 }]}>
              <Text color={theme.accent} style={styles.save}>
                {t.common.save}
              </Text>
            </Pressable>
          ),
        }}
      />
      <ScrollView
        style={{ backgroundColor: theme.background }}
        contentInsetAdjustmentBehavior="automatic"
        automaticallyAdjustKeyboardInsets
        // Without this, opening the keyboard clamps the offset to 0 and the
        // first field slides under the header.
        scrollToOverflowEnabled
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentContainerStyle={styles.content}>
        {children}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  action: { minHeight: 36, justifyContent: 'center', paddingHorizontal: space.s },
  save: { fontWeight: '600' },
  content: { gap: space.xl, paddingVertical: space.xl },
});
