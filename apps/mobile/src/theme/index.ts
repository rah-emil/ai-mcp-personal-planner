import type { Priority, ProjectColor, Quadrant, Status } from '@planner/shared';
import { useColorScheme } from 'react-native';

const light = {
  background: '#F3F4F9',
  surface: '#FFFFFF',
  surfaceMuted: '#E6E9F3',
  text: '#161A2B',
  textMuted: '#5F667E',
  border: '#DDE1EC',
  accent: '#33479A',
  onAccent: '#FFFFFF',
  danger: '#C2301E',
  income: '#24733A',
  holiday: '#A8326F',
  priority: {
    highest: '#C2301E',
    high: '#C9620F',
    medium: '#8A6D00',
    low: '#2F6DB8',
    lowest: '#6F768E',
  } satisfies Record<Priority, string>,
  /** Only statuses worth pointing out in a list have a color. */
  status: {
    in_progress: '#33479A',
    needs_input: '#A65A00',
    in_review: '#7A3FB0',
  } satisfies Partial<Record<Status, string>>,
  quadrant: {
    do: '#C2301E',
    schedule: '#33479A',
    delegate: '#A65A00',
    drop: '#5F667E',
  } satisfies Record<Quadrant, string>,
  project: {
    indigo: '#4B5FC0',
    teal: '#1C8C8C',
    orange: '#D9701A',
    pink: '#CC4A84',
    green: '#3F8F45',
    purple: '#8450B8',
    brown: '#8F6446',
    gray: '#737A91',
  } satisfies Record<ProjectColor, string>,
};

export type Theme = typeof light;

const dark: Theme = {
  background: '#0D0F17',
  surface: '#191C28',
  surfaceMuted: '#272C3D',
  text: '#F1F2F7',
  textMuted: '#9DA4BA',
  border: '#2B3042',
  accent: '#A3B2FF',
  onAccent: '#10142A',
  danger: '#FF8474',
  income: '#79C97F',
  holiday: '#F383B2',
  priority: {
    highest: '#FF8474',
    high: '#FFA35C',
    medium: '#E2C04A',
    low: '#79B0F2',
    lowest: '#9DA4BA',
  },
  status: { in_progress: '#A3B2FF', needs_input: '#FFB066', in_review: '#C79CF2' },
  quadrant: { do: '#FF8474', schedule: '#A3B2FF', delegate: '#FFB066', drop: '#9DA4BA' },
  project: {
    indigo: '#8D9DF5',
    teal: '#4FC4C4',
    orange: '#FF9D4F',
    pink: '#F383B2',
    green: '#79C97F',
    purple: '#BB8CEB',
    brown: '#C79A7A',
    gray: '#A0A7BC',
  },
};

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? dark : light;
}

export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 24 } as const;
export const radius = { s: 8, m: 14 } as const;
