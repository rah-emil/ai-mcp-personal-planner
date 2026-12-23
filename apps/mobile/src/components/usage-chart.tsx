import { dayToLocalDate, type UsageMark } from '@planner/shared';
import { useState } from 'react';
import { StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { formatDay, useI18n } from '@/i18n';
import { space, useTheme } from '@/theme';

import { Text } from './ui';

const HEIGHT = 132;

/** Daily usage as bars, with a line at every marked change. Touch or drag to read a day. */
export function UsageChart({
  days,
  marks,
  format,
}: {
  days: { day: string; value: number }[];
  marks: UsageMark[];
  format: (value: number) => string;
}) {
  const theme = useTheme();
  const { t, locale } = useI18n();
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);

  const highest = days.reduce((top, item) => (item.value > top.value ? item : top), days[0]);
  const shown = days.find((item) => item.day === picked) ?? highest;
  const short = (day: string) =>
    formatDay(dayToLocalDate(day), locale, { day: 'numeric', month: 'short' });
  const markLabels = marks.filter((mark) => mark.day === shown.day).map((mark) => mark.label);
  const caption = [
    `${shown.day === picked ? '' : `${t.usage.peak}: `}${short(shown.day)}`,
    format(shown.value),
    ...markLabels,
  ].join(' · ');

  const pick = (event: GestureResponderEvent) => {
    const index = Math.floor((event.nativeEvent.locationX / width) * days.length);
    setPicked(days[Math.max(0, Math.min(days.length - 1, index))].day);
  };

  return (
    <View style={styles.chart}>
      <Text variant="small" color={theme.textMuted} accessibilityLiveRegion="polite">
        {caption}
      </Text>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={`${t.usage.byDay}. ${caption}`}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={pick}
        onResponderMove={pick}
        style={[styles.plot, { borderBottomColor: theme.border }]}>
        {days.map(({ day, value }) => (
          // Touches go to the plot itself, so that positions are measured from its edge.
          <View key={day} pointerEvents="none" style={styles.column}>
            {marks.some((mark) => mark.day === day) ? (
              <View style={[styles.mark, { borderColor: theme.textMuted }]} />
            ) : null}
            <View
              style={[
                styles.bar,
                {
                  height: value > 0 ? Math.max(2, (value / highest.value) * HEIGHT) : 0,
                  backgroundColor: theme.accent,
                  opacity: picked === null || picked === day ? 1 : 0.45,
                },
              ]}
            />
          </View>
        ))}
      </View>
      <View style={styles.axis}>
        <Text variant="small" color={theme.textMuted}>
          {short(days[0].day)}
        </Text>
        <Text variant="small" color={theme.textMuted}>
          {short(days[days.length - 1].day)}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  chart: { gap: space.s, padding: space.l },
  plot: {
    height: HEIGHT + 8,
    flexDirection: 'row',
    alignItems: 'flex-end',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  column: { flex: 1, height: '100%', justifyContent: 'flex-end', paddingHorizontal: 1 },
  bar: { width: '100%', maxWidth: 24, alignSelf: 'center', borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  mark: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: '50%',
    borderLeftWidth: 1,
    borderStyle: 'dashed',
  },
  axis: { flexDirection: 'row', justifyContent: 'space-between' },
});
