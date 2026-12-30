import type { ExpoConfig } from 'expo/config';

export default (): ExpoConfig => ({
  name: 'Playlister',
  slug: 'playlister',
  scheme: 'playlister',
  version: process.env.APP_VERSION ?? '0.0.0',
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  icon: './assets/icon.png',
  web: { bundler: 'metro', output: 'single', favicon: './assets/favicon.png' },
  android: {
    package: 'com.tanakaderoy.playlister',
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      monochromeImage: './assets/monochrome-icon.png',
      backgroundColor: '#4C47D6',
    },
  },
  plugins: ['expo-router', 'expo-secure-store', './plugins/withAndroidRelease.js'],
});
