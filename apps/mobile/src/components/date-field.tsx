import { dayToLocalDate, localDay } from '@planner/shared';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { formatDay, useI18n } from '@/i18n';
import { usePlanner } from '@/state/planner';
import { space, useTheme } from '@/theme';

import { Icon } from './icon';
import { Text } from './ui';

export function DateField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const theme = useTheme();
  const { t, locale } = useI18n();
  const { today } = usePlanner();

  const openAndroidPicker = () =>
    DateTimePickerAndroid.open({
      mode: 'date',
      value: dayToLocalDate(value ?? today),
      onValueChange: (_event, date) => onChange(localDay(date)),
    });

  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      {value && Platform.OS === 'ios' ? (
        <DateTimePicker
          mode="date"
          display="compact"
          locale={locale}
          accentColor={theme.accent}
          value={dayToLocalDate(value)}
          onValueChange={(_event, date) => onChange(localDay(date))}
        />
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label}: ${value ?? t.task.setDate}`}
          onPress={Platform.OS === 'ios' ? () => onChange(today) : openAndroidPicker}
          style={styles.action}>
          <Text color={theme.accent}>
            {value
              ? formatDay(dayToLocalDate(value), locale, { dateStyle: 'medium' })
              : t.task.setDate}
          </Text>
        </Pressable>
      )}
      {value ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label}: ${t.task.clearDate}`}
          hitSlop={8}
          onPress={() => onChange(null)}
          style={styles.clear}>
          <Icon name="close" color={theme.textMuted} size={20} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingHorizontal: space.l },
  label: { flex: 1 },
  action: { minHeight: 44, justifyContent: 'center' },
  clear: { width: 32, height: 44, alignItems: 'flex-end', justifyContent: 'center' },
});
