import {
  addDays,
  dayToLocalDate,
  daysBetween,
  sumUsage,
  USAGE_DIMENSIONS,
  type UsageDimension,
  type UsageGroup,
  type UsageMark,
  type UsageReport,
  type UsageTotals,
} from '@planner/shared';
import { router, useFocusEffect } from 'expo-router';
import { Fragment, useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';

import { deleteUsageMark, fetchUsage, type Connection } from '@/api/server';
import { Icon } from '@/components/icon';
import { TabScreen } from '@/components/tab-screen';
import { Button, Chips, Divider, EmptyState, Section, Text } from '@/components/ui';
import { UsageChart } from '@/components/usage-chart';
import { formatDay, useI18n } from '@/i18n';
import { useConnection } from '@/state/connection';
import { usePlanner } from '@/state/planner';
import { space, useTheme } from '@/theme';

const PERIODS = [7, 14, 30, 90] as const;
/** Days on each side of a mark that are compared. The marked day itself is a mix of both. */
const COMPARED_DAYS = 7;

export default function UsageScreen() {
  const { t } = useI18n();
  const { connection } = useConnection();
  if (connection) return <Usage connection={connection} />;
  return (
    <TabScreen title={t.tabs.usage} filter={false} onAdd={null}>
      {connection === null ? (
        <EmptyState title={t.usage.connectTitle} body={t.usage.connectBody}>
          <Button label={t.usage.connect} onPress={() => router.push('/server')} />
        </EmptyState>
      ) : null}
    </TabScreen>
  );
}

function Usage({ connection }: { connection: Connection }) {
  const theme = useTheme();
  const { t } = useI18n();
  const { today } = usePlanner();
  const { money } = useFormats();
  const [period, setPeriod] = useState<number>(14);
  const [project, setProject] = useState<string | null>(null);
  const [dimension, setDimension] = useState<UsageDimension>('project');
  const [loaded, setLoaded] = useState<{
    report: UsageReport;
    from: string;
    project: string | null;
  } | null>(null);
  const [failed, setFailed] = useState(false);

  const start = addDays(today, 1 - period);
  const load = useCallback(() => {
    let current = true;
    fetchUsage(connection, { from: start, to: today, project }).then(
      (report) => {
        if (!current) return;
        setLoaded({ report, from: start, project });
        setFailed(false);
      },
      () => {
        if (current) setFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [connection, start, today, project]);
  useFocusEffect(load);

  // Numbers always belong to the period and project they were loaded for. Without a
  // connection, a new choice shows nothing rather than the previous numbers.
  const report = loaded?.report;
  const from = loaded?.from ?? start;
  const outdated = from !== start || loaded?.project !== project;
  const used = new Map(report?.days.map((item) => [item.day, item]));
  const days = Array.from({ length: daysBetween(from, today) + 1 }, (_, index) => {
    const day = addDays(from, index);
    return { day, value: used.get(day)?.cost ?? 0 };
  });
  const now = sumUsage(report?.days.filter(({ day }) => day >= from) ?? []);
  const before = sumUsage(report?.days.filter(({ day }) => day < from) ?? []);
  // Older marks would be compared with days that are not loaded.
  const marks = report?.marks.filter(({ day }) => day >= from) ?? [];

  return (
    <TabScreen
      title={t.tabs.usage}
      filter={false}
      addLabel={t.usage.newMark}
      onAdd={() => router.push('/usage-mark')}>
      <Chips
        label={t.usage.period}
        value={period}
        onChange={setPeriod}
        options={PERIODS.map((value) => ({ value, label: t.usage.days(value) }))}
      />
      {failed ? (
        <EmptyState title={t.usage.failedTitle} body={t.usage.failedBody}>
          <Button kind="plain" label={t.usage.retry} onPress={load} />
        </EmptyState>
      ) : null}
      {!report && !failed ? <ActivityIndicator color={theme.accent} /> : null}
      {report ? (
        <>
          <Chips
            label={t.task.project}
            value={project}
            onChange={setProject}
            options={[
              { value: null, label: t.filter.all },
              ...report.groups.project.map(({ key }) => ({
                value: key,
                label: key || t.usage.unnamed.project,
              })),
            ]}
          />
          {failed && outdated ? null : now.responses === 0 ? (
            <EmptyState title={t.usage.emptyTitle} body={t.usage.emptyBody} />
          ) : (
            <>
              <Summary now={now} before={before} />
              <Section title={t.usage.byDay}>
                <UsageChart days={days} marks={marks} format={money} />
              </Section>
              <View style={styles.group}>
                <Chips
                  label={t.usage.breakdown}
                  value={dimension}
                  onChange={setDimension}
                  options={USAGE_DIMENSIONS.map((value) => ({
                    value,
                    label: t.usage.dimensions[value],
                  }))}
                />
                <Section>
                  <Breakdown
                    groups={report.groups[dimension]}
                    dimension={dimension}
                    total={dimension === 'project' ? sumUsage(report.groups.project) : now}
                  />
                </Section>
              </View>
            </>
          )}
          {marks.length > 0 && !(failed && outdated) ? (
            <Section title={t.usage.marks}>
              {marks.map((mark, index) => (
                <Fragment key={mark.id}>
                  {index > 0 ? <Divider /> : null}
                  <Mark
                    mark={mark}
                    days={report.days}
                    onDelete={() =>
                      deleteUsageMark(connection, mark.id).then(load, () =>
                        Alert.alert(t.common.error),
                      )
                    }
                  />
                </Fragment>
              ))}
            </Section>
          ) : null}
          <Text variant="small" color={theme.textMuted} style={styles.hint}>
            {t.usage.hint}
            {now.unpriced > 0 ? ` ${t.usage.unpriced(now.unpriced)}` : ''}
          </Text>
        </>
      ) : null}
      <Button kind="plain" label={t.usage.server} onPress={() => router.push('/server')} />
    </TabScreen>
  );
}

function useFormats() {
  const { t, locale } = useI18n();
  return {
    money: (value: number) =>
      t.usage.dollars(
        new Intl.NumberFormat(locale, {
          maximumFractionDigits: value >= 10 ? 0 : value >= 0.1 ? 2 : 3,
        }).format(value),
      ),
    number: (value: number) => new Intl.NumberFormat(locale).format(value),
    thousands: (value: number) => t.usage.thousands(Math.round(value / 1000)),
  };
}

const perResponse = (value: number, { responses }: UsageTotals) =>
  responses > 0 ? value / responses : 0;

function Summary({ now, before }: { now: UsageTotals; before: UsageTotals }) {
  const theme = useTheme();
  const { t } = useI18n();
  const { money, number, thousands } = useFormats();
  const tiles = [
    { label: t.usage.spent, read: (totals: UsageTotals) => totals.cost, format: money },
    { label: t.usage.responses, read: (totals: UsageTotals) => totals.responses, format: number },
    {
      label: t.usage.costPerResponse,
      read: (totals: UsageTotals) => perResponse(totals.cost, totals),
      format: money,
    },
    {
      label: t.usage.averageContext,
      read: (totals: UsageTotals) => perResponse(totals.context, totals),
      format: thousands,
    },
  ];
  return (
    <View style={styles.tiles}>
      {tiles.map(({ label, read, format }) => {
        const previous = read(before);
        const change = Math.round((read(now) / previous - 1) * 100);
        return (
          <View key={label} accessible style={[styles.tile, { backgroundColor: theme.surface }]}>
            <Text variant="small" color={theme.textMuted}>
              {label}
            </Text>
            <Text style={styles.value}>{format(read(now))}</Text>
            <Text variant="small" color={theme.textMuted}>
              {previous > 0 ? t.usage.change(change) : t.usage.noPrevious}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

function Breakdown({
  groups,
  dimension,
  total,
}: {
  groups: UsageGroup[];
  dimension: UsageDimension;
  total: UsageTotals;
}) {
  const theme = useTheme();
  const { t } = useI18n();
  const { money, thousands } = useFormats();
  return groups.map((group, index) => {
    const name = group.title || (dimension === 'session' ? '' : group.key);
    const share = total.cost > 0 ? group.cost / total.cost : 0;
    const details = [
      dimension === 'session' ? group.project || t.usage.unnamed.project : null,
      `${t.usage.context}: ${thousands(perResponse(group.context, group))}`,
    ];
    return (
      <Fragment key={group.key}>
        {index > 0 ? <Divider /> : null}
        <View accessible style={styles.row}>
          <View style={styles.rowText}>
            <Text numberOfLines={1} style={styles.rowName}>
              {name || t.usage.unnamed[dimension]}
            </Text>
            <Text style={styles.number}>
              {group.unpriced === group.responses ? t.usage.noPrice : money(group.cost)}
            </Text>
          </View>
          <View style={[styles.track, { backgroundColor: theme.surfaceMuted }]}>
            <View
              style={[
                styles.fill,
                { width: `${Math.min(100, share * 100)}%`, backgroundColor: theme.accent },
              ]}
            />
          </View>
          <View style={styles.rowText}>
            <Text
              variant="small"
              numberOfLines={1}
              color={theme.textMuted}
              style={styles.rowName}>
              {details.filter(Boolean).join(' · ')}
            </Text>
            <Text variant="small" color={theme.textMuted} style={styles.number}>
              {Math.round(share * 100)}%
            </Text>
          </View>
        </View>
      </Fragment>
    );
  });
}

function Mark({
  mark,
  days,
  onDelete,
}: {
  mark: UsageMark;
  days: UsageReport['days'];
  onDelete: () => void;
}) {
  const theme = useTheme();
  const { t, locale } = useI18n();
  const { money, thousands } = useFormats();
  const between = (first: string, last: string) =>
    sumUsage(days.filter(({ day }) => day >= first && day <= last));
  const before = between(addDays(mark.day, -COMPARED_DAYS), addDays(mark.day, -1));
  const after = between(addDays(mark.day, 1), addDays(mark.day, COMPARED_DAYS));
  const compare = (read: (totals: UsageTotals) => number, format: (value: number) => string) =>
    `${format(perResponse(read(before), before))} → ${format(perResponse(read(after), after))}`;

  return (
    <View style={styles.markRow}>
      <View style={styles.markText}>
        <Text>{mark.label}</Text>
        <Text variant="small" color={theme.textMuted}>
          {formatDay(dayToLocalDate(mark.day), locale, { day: 'numeric', month: 'long' })}
        </Text>
        <Text variant="small" color={theme.textMuted}>
          {before.responses > 0 && after.responses > 0
            ? `${t.usage.context}: ${compare((totals) => totals.context, thousands)}\n${t.usage.costPerResponse}: ${compare((totals) => totals.cost, money)}`
            : t.usage.notEnough}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t.common.delete}: ${mark.label}`}
        hitSlop={8}
        onPress={() =>
          Alert.alert(t.usage.deleteMark, mark.label, [
            { text: t.common.cancel, style: 'cancel' },
            { text: t.common.delete, style: 'destructive', onPress: onDelete },
          ])
        }
        style={styles.markDelete}>
        <Icon name="close" color={theme.textMuted} size={20} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: space.m },
  hint: { paddingHorizontal: space.xl },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s, paddingHorizontal: space.l },
  tile: {
    flexGrow: 1,
    flexBasis: '45%',
    gap: 2,
    padding: space.m,
    borderRadius: 14,
    borderCurve: 'continuous',
  },
  value: { fontSize: 22, lineHeight: 28, fontWeight: '600', fontVariant: ['tabular-nums'] },
  number: { fontVariant: ['tabular-nums'] },
  row: { gap: 6, paddingHorizontal: space.l, paddingVertical: space.m },
  rowText: { flexDirection: 'row', gap: space.m },
  rowName: { flex: 1 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3 },
  markRow: { flexDirection: 'row', paddingLeft: space.l, paddingVertical: space.m },
  markText: { flex: 1, gap: 2 },
  markDelete: { width: 52, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
