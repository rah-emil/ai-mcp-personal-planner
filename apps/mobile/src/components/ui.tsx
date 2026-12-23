import type { ReactNode } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text as NativeText,
  View,
  type TextProps,
} from 'react-native';

import { radius, space, useTheme } from '@/theme';

const variants = StyleSheet.create({
  title: { fontSize: 32, fontWeight: '700', letterSpacing: -0.4 },
  heading: { fontSize: 17, fontWeight: '600' },
  body: { fontSize: 16, lineHeight: 21 },
  small: { fontSize: 13, lineHeight: 18 },
});

export function Text({
  variant = 'body',
  color,
  style,
  ...props
}: TextProps & { variant?: keyof typeof variants; color?: string }) {
  const theme = useTheme();
  return <NativeText {...props} style={[variants[variant], { color: color ?? theme.text }, style]} />;
}

/** A titled group of rows on one surface, with hairlines between the rows. */
export function Section({
  title,
  color,
  children,
}: {
  title?: string;
  color?: string;
  children: ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={styles.section}>
      {title ? (
        <Text
          variant="small"
          color={color ?? theme.textMuted}
          accessibilityRole="header"
          style={styles.sectionTitle}>
          {title}
        </Text>
      ) : null}
      <View style={[styles.surface, { backgroundColor: theme.surface }]}>{children}</View>
    </View>
  );
}

export function Divider() {
  const theme = useTheme();
  return <View style={[styles.divider, { backgroundColor: theme.border }]} />;
}

export function Button({
  label,
  onPress,
  kind = 'primary',
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'plain' | 'danger';
  disabled?: boolean;
}) {
  const theme = useTheme();
  const primary = kind === 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        primary && { backgroundColor: theme.accent },
        { opacity: disabled ? 0.4 : pressed ? 0.7 : 1 },
      ]}>
      <Text
        style={styles.buttonLabel}
        color={primary ? theme.onAccent : kind === 'danger' ? theme.danger : theme.accent}>
        {label}
      </Text>
    </Pressable>
  );
}

export interface ChipOption<Value> {
  value: Value;
  label: string;
  icon?: ReactNode;
}

/** One choice out of a few. Scrolls sideways, or wraps where every option must be visible. */
export function Chips<Value extends string | number | boolean | null>({
  options,
  value,
  onChange,
  label,
  inset = space.l,
  wrap = false,
}: {
  options: ChipOption<Value>[];
  value: Value;
  onChange: (value: Value) => void;
  label: string;
  inset?: number;
  wrap?: boolean;
}) {
  const theme = useTheme();
  const chips = options.map((option) => {
    const selected = option.value === value;
    return (
      <Pressable
        key={String(option.value)}
        accessibilityRole="radio"
        accessibilityState={{ checked: selected }}
        accessibilityLabel={option.label}
        hitSlop={{ top: 5, bottom: 5 }}
        onPress={() => onChange(option.value)}
        style={[
          styles.chip,
          {
            backgroundColor: theme.surfaceMuted,
            borderColor: selected ? theme.accent : 'transparent',
          },
        ]}>
        {option.icon}
        <Text
          variant="small"
          color={selected ? theme.accent : theme.text}
          style={selected && styles.chipSelected}>
          {option.label}
        </Text>
      </Pressable>
    );
  });

  if (wrap) {
    return (
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        style={[styles.chips, styles.chipsWrap, { paddingHorizontal: inset }]}>
        {chips}
      </View>
    );
  }
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      contentContainerStyle={[styles.chips, { paddingHorizontal: inset }]}>
      {chips}
    </ScrollView>
  );
}

export function EmptyState({
  title,
  body,
  children,
}: {
  title: string;
  body?: string;
  children?: ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={styles.empty}>
      <Text variant="heading" style={styles.centered}>
        {title}
      </Text>
      {body ? (
        <Text color={theme.textMuted} style={styles.centered}>
          {body}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingHorizontal: space.l, gap: space.s },
  sectionTitle: { paddingHorizontal: space.xs, fontWeight: '600' },
  surface: { borderRadius: radius.m, borderCurve: 'continuous', overflow: 'hidden' },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: space.l },
  button: {
    minHeight: 48,
    borderRadius: radius.m,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.xl,
  },
  buttonLabel: { fontWeight: '600' },
  chips: { gap: space.s },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap' },
  chip: {
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: space.m,
    borderRadius: 17,
    borderWidth: 1.5,
  },
  chipSelected: { fontWeight: '600' },
  empty: { alignItems: 'center', gap: space.s, paddingHorizontal: 40, paddingVertical: 56 },
  centered: { textAlign: 'center' },
});
