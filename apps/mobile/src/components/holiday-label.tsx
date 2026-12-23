import { StyleSheet, View } from 'react-native';

import { useI18n } from '@/i18n';
import { HOLIDAYS_RU } from '@/i18n/holidays-ru';
import { usePlanner } from '@/state/planner';
import { space, useTheme } from '@/theme';

import { Icon } from './icon';
import { Text } from './ui';

/** Name of the public holiday on a day, in the language of the app where it is known. */
export function useHolidayName(): (day: string) => string | null {
  const { holidays } = usePlanner();
  const { locale } = useI18n();
  return (day) => {
    const name = holidays.get(day);
    if (!name) return null;
    return (locale === 'ru' && HOLIDAYS_RU[name]) || name;
  };
}

/** Nothing on an ordinary day. */
export function HolidayLabel({ day }: { day: string }) {
  const theme = useTheme();
  const name = useHolidayName()(day);
  if (!name) return null;
  return (
    <View style={styles.label}>
      <Icon name="holiday" color={theme.holiday} size={13} />
      <Text variant="small" color={theme.holiday} style={styles.name}>
        {name}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  label: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  name: { flexShrink: 1, fontWeight: '600' },
});
