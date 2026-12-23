import type { Income } from '@planner/shared';

import { useTheme } from '@/theme';

import { Text } from './ui';

export const incomeSymbols = (income: Income) => '$'.repeat(income);

/** `$` to `$$$$`; nothing for a task that does not bring income. */
export function IncomeLabel({ income }: { income: Income }) {
  const theme = useTheme();
  if (income === 0) return null;
  return (
    <Text variant="small" color={theme.income} style={{ fontWeight: '700' }}>
      {incomeSymbols(income)}
    </Text>
  );
}
