import type { ExpoConfig } from 'expo/config';

/**
 * Everything that differs between forks comes from the environment.
 * Copy `.env.example` to `.env` and set your own values.
 */
const bundleId = process.env.APP_BUNDLE_ID ?? 'dev.personalplanner.app';

/** Push needs a paid Apple Developer team; signing with a free Apple ID fails when it is on. */
const push = process.env.APP_PUSH === '1';

const config: ExpoConfig = {
  name: process.env.APP_NAME ?? 'Planner',
  slug: 'personal-planner',
  version: '0.1.0',
  scheme: 'planner',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'automatic',
  platforms: ['ios', 'android'],
  ios: {
    bundleIdentifier: bundleId,
    supportsTablet: true,
    appleTeamId: process.env.APPLE_TEAM_ID,
    config: { usesNonExemptEncryption: false },
  },
  android: { package: bundleId },
  locales: { en: './locales/en.json', ru: './locales/ru.json' },
  plugins: [
    'expo-router',
    'expo-sqlite',
    'expo-localization',
    ['expo-secure-store', { faceIDPermission: false }],
    '@react-native-community/datetimepicker',
    ['expo-notifications', { enableRemoteNotifications: push }],
    [
      'expo-splash-screen',
      { image: './assets/splash.png', imageWidth: 220, backgroundColor: '#24346B' },
    ],
  ],
  extra: { push },
  experiments: { typedRoutes: true, reactCompiler: true },
};

export default config;
