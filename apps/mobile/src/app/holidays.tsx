import { useLocales } from 'expo-localization';
import { router, Stack } from 'expo-router';
import { Fragment, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, TextInput } from 'react-native';

import { fetchHolidays } from '@/api/holidays';
import { Icon } from '@/components/icon';
import { Divider, Section, Text } from '@/components/ui';
import { setHolidays } from '@/db/repository';
import { useI18n } from '@/i18n';
import { COUNTRIES } from '@/i18n/countries';
import { holidayYears } from '@/state/holidays';
import { usePlanner } from '@/state/planner';
import { space, useTheme } from '@/theme';

/** Whose public holidays are days off. A tap downloads them and closes the screen. */
export default function HolidaysScreen() {
  const theme = useTheme();
  const { t, locale } = useI18n();
  const [device] = useLocales();
  const { country, today, mutate } = usePlanner();
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState<string | null>(null);

  const nameOf = (code: string) => COUNTRIES[code]?.[locale === 'ru' ? 1 : 0] ?? code;
  const region = device?.regionCode ?? '';
  const wanted = query.trim().toLocaleLowerCase();
  const all = Object.keys(COUNTRIES).sort((a, b) => nameOf(a).localeCompare(nameOf(b), locale));
  // The chosen country and the one of the phone come first.
  const first = [...new Set([country, region])].filter((code) => code && COUNTRIES[code]) as string[];
  const codes = wanted
    ? all.filter((code) =>
        [code, ...COUNTRIES[code]].some((name) => name.toLocaleLowerCase().startsWith(wanted)),
      )
    : [...first, ...all.filter((code) => !first.includes(code))];

  const choose = async (code: string | null) => {
    if (loading) return;
    setLoading(code);
    const years = holidayYears(today);
    try {
      const days = code
        ? await fetchHolidays(code, years)
        : Object.fromEntries(years.map((year) => [year, []]));
      if (await mutate((db) => setHolidays(db, code, days))) router.back();
    } catch {
      Alert.alert(t.holidays.failed);
    }
    setLoading(null);
  };

  const row = (code: string | null, label: string) => (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: code === country, busy: code !== null && code === loading }}
      onPress={() => void choose(code)}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
      <Text style={styles.label}>{label}</Text>
      {code !== null && code === loading ? (
        <ActivityIndicator />
      ) : code === country ? (
        <Icon name="check" color={theme.accent} size={16} />
      ) : null}
    </Pressable>
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: t.holidays.title,
          headerLeft: () => (
            <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.action}>
              <Text color={theme.accent}>{t.common.close}</Text>
            </Pressable>
          ),
        }}
      />
      <ScrollView
        style={{ backgroundColor: theme.background }}
        contentInsetAdjustmentBehavior="automatic"
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={styles.content}>
        <Section>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={t.holidays.search}
            accessibilityLabel={t.holidays.search}
            placeholderTextColor={theme.textMuted}
            autoCorrect={false}
            clearButtonMode="while-editing"
            style={[styles.input, { color: theme.text }]}
          />
        </Section>
        <Text variant="small" color={theme.textMuted} style={styles.hint}>
          {t.holidays.hint}
        </Text>
        {wanted ? null : <Section>{row(null, t.holidays.none)}</Section>}
        {codes.length > 0 ? (
          <Section>
            {codes.map((code, index) => (
              <Fragment key={code}>
                {index > 0 ? <Divider /> : null}
                {row(code, nameOf(code))}
              </Fragment>
            ))}
          </Section>
        ) : (
          <Text variant="small" color={theme.textMuted} style={styles.hint}>
            {t.holidays.notFound}
          </Text>
        )}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  action: { minHeight: 36, justifyContent: 'center', paddingHorizontal: space.s },
  content: { gap: space.l, paddingVertical: space.xl },
  input: { fontSize: 16, minHeight: 52, paddingHorizontal: space.l, paddingVertical: space.m },
  hint: { paddingHorizontal: space.xl },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: space.l },
  label: { flex: 1 },
});
