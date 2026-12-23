import type { Priority } from '@planner/shared';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';

import { useTheme } from '@/theme';

const icons = {
  add: { ios: 'plus', android: 'add', web: 'add' },
  agent: { ios: 'sparkles', android: 'auto_awesome', web: 'auto_awesome' },
  check: { ios: 'checkmark', android: 'check', web: 'check' },
  close: { ios: 'xmark.circle.fill', android: 'cancel', web: 'cancel' },
  next: { ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' },
  previous: { ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' },
  remove: { ios: 'minus', android: 'remove', web: 'remove' },
  repeat: { ios: 'repeat', android: 'repeat', web: 'repeat' },
  highest: {
    ios: 'chevron.up.2',
    android: 'keyboard_double_arrow_up',
    web: 'keyboard_double_arrow_up',
  },
  high: { ios: 'chevron.up', android: 'keyboard_arrow_up', web: 'keyboard_arrow_up' },
  medium: { ios: 'equal', android: 'drag_handle', web: 'drag_handle' },
  low: { ios: 'chevron.down', android: 'keyboard_arrow_down', web: 'keyboard_arrow_down' },
  lowest: {
    ios: 'chevron.down.2',
    android: 'keyboard_double_arrow_down',
    web: 'keyboard_double_arrow_down',
  },
} satisfies Record<string, SymbolViewProps['name']>;

export function Icon({
  name,
  color,
  size = 18,
}: {
  name: keyof typeof icons;
  color: string;
  size?: number;
}) {
  return <SymbolView name={icons[name]} tintColor={color} size={size} weight="semibold" />;
}

export function PriorityIcon({ priority, size = 16 }: { priority: Priority; size?: number }) {
  const theme = useTheme();
  return <Icon name={priority} color={theme.priority[priority]} size={size} />;
}
