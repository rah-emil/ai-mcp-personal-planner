import type { Status } from '@planner/shared';

import { useI18n } from '@/i18n';
import { useTheme } from '@/theme';

import { Text } from './ui';

/** Names the status when it says something a list does not already show. */
export function StatusLabel({ status }: { status: Status }) {
  const theme = useTheme();
  const { t } = useI18n();
  if (status !== 'in_progress' && status !== 'needs_input' && status !== 'in_review') return null;
  return (
    <Text variant="small" color={theme.status[status]} style={{ fontWeight: '600' }}>
      {t.statuses[status]}
    </Text>
  );
}
