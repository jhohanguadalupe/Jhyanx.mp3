import {
  GoogleSignin,
  isSuccessResponse,
} from '@react-native-google-signin/google-signin';

const YOUTUBE_READ_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
const YOUTUBE_WRITE_SCOPE = 'https://www.googleapis.com/auth/youtube.force-ssl';
const DRIVE_APPDATA_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
let configuredClientId = '';

export function configureNativeGoogleSignIn(webClientId: string): void {
  const cleanId = webClientId.trim();
  if (!cleanId || cleanId === configuredClientId) return;

  GoogleSignin.configure({
    webClientId: cleanId,
    // Required for YouTube likes/dislikes, channel subscriptions, and Drive appData summary sync.
    scopes: [YOUTUBE_READ_SCOPE, YOUTUBE_WRITE_SCOPE, DRIVE_APPDATA_SCOPE],
    offlineAccess: false,
  });
  configuredClientId = cleanId;
}

export async function signInWithNativeGoogle(webClientId: string): Promise<string | null> {
  configureNativeGoogleSignIn(webClientId);
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  const result = await GoogleSignin.signIn();
  if (!isSuccessResponse(result)) return null;

  const tokens = await GoogleSignin.getTokens();
  return tokens.accessToken || null;
}

export async function refreshNativeGoogleAccessToken(
  webClientId: string,
  expiredAccessToken?: string | null
): Promise<string | null> {
  configureNativeGoogleSignIn(webClientId);
  if (expiredAccessToken) {
    await GoogleSignin.clearCachedAccessToken(expiredAccessToken).catch(() => {});
  }

  // Restore the Google account first on cold start. In particular, do not rely
  // on a short-lived cached access token being present after Android kills the
  // app process; the native sign-in SDK keeps the account and can mint a fresh
  // token without showing the consent screen again.
  try {
    const restored = await GoogleSignin.signInSilently();
    if (restored.type === 'success') {
      const tokens = await GoogleSignin.getTokens();
      if (tokens.accessToken) return tokens.accessToken;
    }
  } catch {
    // Fall through to the token cache in case it is still valid.
  }

  try {
    const tokens = await GoogleSignin.getTokens();
    return tokens.accessToken || null;
  } catch {
    return null;
  }
}

export async function requestGoogleDriveAppDataAccess(webClientId: string): Promise<string | null> {
  configureNativeGoogleSignIn(webClientId);
  try {
    const prevTokens = await GoogleSignin.getTokens().catch(() => null);
    if (prevTokens?.accessToken) {
      await GoogleSignin.clearCachedAccessToken(prevTokens.accessToken).catch(() => {});
    }
    const response = await GoogleSignin.addScopes({ scopes: [DRIVE_APPDATA_SCOPE] });
    if (response?.type !== 'success') return null;
    const tokens = await GoogleSignin.getTokens();
    if (tokens.accessToken && prevTokens?.accessToken && tokens.accessToken === prevTokens.accessToken) {
      await GoogleSignin.clearCachedAccessToken(tokens.accessToken).catch(() => {});
      const refreshed = await GoogleSignin.getTokens();
      return refreshed.accessToken || null;
    }
    return tokens.accessToken || null;
  } catch {
    return null;
  }
}

export async function clearNativeGoogleAccessToken(accessToken: string): Promise<void> {
  await GoogleSignin.clearCachedAccessToken(accessToken).catch(() => {});
}

export async function signOutNativeGoogle(): Promise<void> {
  await GoogleSignin.signOut().catch(() => {});
}
