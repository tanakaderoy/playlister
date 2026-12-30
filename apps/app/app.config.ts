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
  plugins: [
    'expo-router',
    'expo-secure-store',
    [
      'expo-splash-screen',
      {
        // The `bg` tokens. Android only shows the middle two thirds of the 288 dp canvas.
        backgroundColor: '#F6F6F9',
        image: './assets/splash-light.png',
        dark: { backgroundColor: '#0F1016', image: './assets/splash-dark.png' },
        imageWidth: 256,
      },
    ],
    './plugins/withAndroidRelease.js',
  ],
});
