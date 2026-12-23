import type { ProjectColor } from '@planner/shared';
import { View } from 'react-native';

import { useTheme } from '@/theme';

export function ProjectDot({ color, size = 9 }: { color: ProjectColor; size?: number }) {
  const theme = useTheme();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 3,
        backgroundColor: theme.project[color],
      }}
    />
  );
}
