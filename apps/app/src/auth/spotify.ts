import {
  createSpotifyProvider,
  readAuthorizationResult,
  SPOTIFY_AUTH,
  SPOTIFY_SCOPES,
} from '@playlister/core';
import * as AuthSession from 'expo-auth-session';
import * as Crypto from 'expo-crypto';
import { useState } from 'react';
import { Platform } from 'react-native';
import { config } from '../config';
import { SPOTIFY_SECURE_KEY, useConnections } from '../state/connections';
import { secureStore } from '../storage';
import { resetProviders, spotifyContext } from '../sync/providers';
import { saveSpotifyToken, spotifyToken } from './spotifyToken';

export { SPOTIFY_SECURE_KEY, spotifyToken };

/** Must match the Spotify dashboard exactly; see docs/providers/spotify.md. */
export function spotifyRedirectUri(): string {
  if (Platform.OS !== 'web') {
    return AuthSession.makeRedirectUri({ scheme: 'playlister', path: 'oauth/spotify' });
  }
  // `window` is undefined during static export.
  return typeof window === 'undefined' ? '' : `${window.location.origin}/oauth/spotify`;
}

/** One sign-in at a time, however many screens use the hook. */
let signingIn = false;

async function completeSignIn(code: string, codeVerifier: string, redirectUri: string) {
  const response = await AuthSession.exchangeCodeAsync(
    {
      clientId: config.spotifyClientId,
      code,
      redirectUri,
      extraParams: { code_verifier: codeVerifier },
    },
    SPOTIFY_AUTH,
  );
  const { accessToken, refreshToken, expiresIn, scope } = response;
  const expiresAt = Date.now() + (expiresIn ?? 3600) * 1000;
  // Read the profile before saving: an account Spotify refuses must not look connected later.
  const me = await createSpotifyProvider(spotifyContext(async () => accessToken)).getMe();
  await saveSpotifyToken({
    accessToken,
    refreshToken,
    expiresAt,
    scope,
    userId: me.id,
    displayName: me.displayName,
  });
  resetProviders();
  return me.displayName || me.id;
}

export function useSpotifySignIn(): {
  signIn(): Promise<'connected' | 'cancelled' | 'error'>;
  ready: boolean;
} {
  // A new state after every attempt makes `useAuthRequest` build a new request, so that no PKCE
  // verifier or state is used twice.
  const [state, setState] = useState(() => Crypto.randomUUID());
  const redirectUri = spotifyRedirectUri();
  const [request, , promptAsync] = AuthSession.useAuthRequest(
    {
      clientId: config.spotifyClientId,
      scopes: SPOTIFY_SCOPES,
      redirectUri,
      usePKCE: true,
      responseType: AuthSession.ResponseType.Code,
      state,
    },
    SPOTIFY_AUTH,
  );
  const ready = config.spotifyClientId !== '' && request?.state === state;

  async function signIn(): Promise<'connected' | 'cancelled' | 'error'> {
    if (signingIn) return 'cancelled';
    const { spotify: previous, set } = useConnections.getState();
    // Giving up on a reconnect leaves the stored sign-in in place.
    const cancelled = () => {
      const signedIn = previous.status === 'connected' || previous.status === 'expired';
      set('spotify', signedIn ? previous : { status: 'disconnected' });
      return 'cancelled' as const;
    };
    const failed = () => {
      set('spotify', { status: 'error', message: "Couldn't connect to Spotify. Try again." });
      return 'error' as const;
    };
    if (!ready || !request?.codeVerifier) return failed();

    signingIn = true;
    set('spotify', { status: 'connecting' });
    try {
      // Nothing may be awaited before this: browsers block popups opened late.
      const outcome = readAuthorizationResult(await promptAsync(), request.state);
      if (outcome.type === 'cancelled') return cancelled();
      if (outcome.type === 'error') return failed();
      const accountLabel = await completeSignIn(outcome.code, request.codeVerifier, redirectUri);
      set('spotify', { status: 'connected', accountLabel, method: 'oauth' });
      return 'connected';
    } catch {
      // Not logged: OAuth errors can carry the code or tokens.
      return failed();
    } finally {
      signingIn = false;
      setState(Crypto.randomUUID());
    }
  }

  return { signIn, ready };
}

export async function disconnectSpotify(): Promise<void> {
  await secureStore.remove(SPOTIFY_SECURE_KEY);
  resetProviders();
  useConnections.getState().set('spotify', { status: 'disconnected' });
}
