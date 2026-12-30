/** Public build-time config. Expo inlines `EXPO_PUBLIC_*` only when referenced literally. */
export const config = {
  spotifyClientId: process.env.EXPO_PUBLIC_SPOTIFY_CLIENT_ID ?? '',
  googleClientId: process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID ?? '',
  apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL ?? '',
  webOrigin: process.env.EXPO_PUBLIC_WEB_ORIGIN ?? 'https://playlister-app.netlify.app',
} as const;
