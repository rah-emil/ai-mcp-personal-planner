import { clockToLocalDate, dayToLocalDate, localClock, localDay } from '@planner/shared';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { formatDay, formatTime, useI18n } from '@/i18n';
import { usePlanner } from '@/state/planner';
import { space, useTheme } from '@/theme';

import { Icon } from './icon';
import { Text } from './ui';

interface FieldProps {
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
}

export function DateField(props: FieldProps) {
  const { t, locale } = useI18n();
  const { today } = usePlanner();
  return (
    <PickerField
      {...props}
      mode="date"
      initial={today}
      clearLabel={t.task.clearDate}
      toDate={dayToLocalDate}
      fromDate={localDay}
      format={(day) => formatDay(dayToLocalDate(day), locale, { dateStyle: 'medium' })}
    />
  );
}

export function TimeField(props: FieldProps) {
  const { t, locale } = useI18n();
  // The next full hour; late in the evening it is still the same day.
  const hour = Math.min(new Date().getHours() + 1, 23);
  return (
    <PickerField
      {...props}
      mode="time"
      initial={`${String(hour).padStart(2, '0')}:00`}
      clearLabel={t.task.clearTime}
      toDate={clockToLocalDate}
      fromDate={localClock}
      format={(time) => formatTime(time, locale)}
    />
  );
}

function PickerField({
  label,
  value,
  onChange,
  mode,
  initial,
  clearLabel,
  toDate,
  fromDate,
  format,
}: FieldProps & {
  mode: 'date' | 'time';
  /** What the field starts with when it is empty. */
  initial: string;
  clearLabel: string;
  toDate: (value: string) => Date;
  fromDate: (date: Date) => string;
  format: (value: string) => string;
}) {
  const theme = useTheme();
  const { t, locale } = useI18n();

  const openAndroidPicker = () =>
    DateTimePickerAndroid.open({
      mode,
      value: toDate(value ?? initial),
      onValueChange: (_event, date) => onChange(fromDate(date)),
    });

  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      {value && Platform.OS === 'ios' ? (
        <DateTimePicker
          mode={mode}
          display="compact"
          locale={locale}
          accentColor={theme.accent}
          value={toDate(value)}
          onValueChange={(_event, date) => onChange(fromDate(date))}
        />
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label}: ${value ? format(value) : t.task.setDate}`}
          onPress={Platform.OS === 'ios' ? () => onChange(initial) : openAndroidPicker}
          style={styles.action}>
          <Text color={theme.accent}>{value ? format(value) : t.task.setDate}</Text>
        </Pressable>
      )}
      {value ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label}: ${clearLabel}`}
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
