import type { ExpoConfig } from 'expo/config';
import { withXcodeProject, type ConfigPlugin } from 'expo/config-plugins';

/**
 * Everything that differs between forks comes from the environment.
 * Copy `.env.example` to `.env` and set your own values.
 */
const bundleId = process.env.APP_BUNDLE_ID ?? 'dev.personalplanner.app';

/** Push needs a paid Apple Developer team; signing with a free Apple ID fails when it is on. */
const push = process.env.APP_PUSH === '1';

/** Signs with a profile downloaded from Apple, for a Mac where Xcode is not signed in to the account. */
const profile = process.env.APPLE_PROFILE;
const withProfile: ConfigPlugin = (expoConfig) =>
  withXcodeProject(expoConfig, (result) => {
    for (const { buildSettings } of Object.values<{ buildSettings?: Record<string, string> }>(
      result.modResults.pbxXCBuildConfigurationSection(),
    )) {
      // Only the app itself has a bundle ID here.
      if (!buildSettings?.PRODUCT_BUNDLE_IDENTIFIER) continue;
      buildSettings.CODE_SIGN_STYLE = 'Manual';
      buildSettings['"CODE_SIGN_IDENTITY[sdk=iphoneos*]"'] = '"Apple Development"';
      buildSettings['"PROVISIONING_PROFILE_SPECIFIER[sdk=iphoneos*]"'] = JSON.stringify(profile);
    }
    return result;
  });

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
    [
      'expo-audio',
      // Only a short sound of the app itself: no recording, nothing in the background.
      { microphonePermission: false, recordAudioAndroid: false, enableBackgroundPlayback: false },
    ],
    ['expo-notifications', { enableRemoteNotifications: push }],
    [
      'expo-splash-screen',
      { image: './assets/splash.png', imageWidth: 220, backgroundColor: '#24346B' },
    ],
  ],
  extra: { push },
  experiments: { typedRoutes: true, reactCompiler: true },
};

export default profile ? withProfile(config) : config;
