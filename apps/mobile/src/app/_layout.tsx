import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'react-native';

import { NotificationHandler } from '@/components/notification-handler';
import { migrate } from '@/db/migrations';
import { useI18n } from '@/i18n';
import { ConnectionProvider } from '@/state/connection';
import { PlannerProvider } from '@/state/planner';
import { useTheme } from '@/theme';

void SplashScreen.preventAutoHideAsync();

const hideSplash = () => void SplashScreen.hideAsync();

export default function RootLayout() {
  const theme = useTheme();
  const { t } = useI18n();
  const base = useColorScheme() === 'dark' ? DarkTheme : DefaultTheme;
  const navigationTheme = {
    ...base,
    colors: {
      ...base.colors,
      primary: theme.accent,
      background: theme.background,
      card: theme.background,
      text: theme.text,
      border: theme.border,
    },
  };

  return (
    <ThemeProvider value={navigationTheme}>
      <StatusBar style="auto" />
      <SQLiteProvider databaseName="planner.db" onInit={migrate}>
        <ConnectionProvider>
          <PlannerProvider onReady={hideSplash}>
            <Stack screenOptions={{ headerShadowVisible: false, headerBackButtonDisplayMode: 'minimal' }}>
              <Stack.Screen name="(tabs)" options={{ headerShown: false, title: t.tabs.projects }} />
              <Stack.Screen name="project/[id]" options={{ title: '' }} />
              {/* Forms close with Cancel or Save only: a swipe would lose the input. */}
              <Stack.Screen name="task/new" options={modal} />
              <Stack.Screen name="task/[id]" options={modal} />
              <Stack.Screen name="project/form" options={modal} />
              <Stack.Screen name="server" options={modal} />
              <Stack.Screen name="usage-mark" options={modal} />
              <Stack.Screen name="work-hours" options={modal} />
              <Stack.Screen name="holidays" options={{ presentation: 'modal' }} />
            </Stack>
            <NotificationHandler />
          </PlannerProvider>
        </ConnectionProvider>
      </SQLiteProvider>
    </ThemeProvider>
  );
}

const modal = { presentation: 'modal', gestureEnabled: false } as const;
