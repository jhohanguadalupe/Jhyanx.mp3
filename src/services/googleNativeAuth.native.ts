import {
  GoogleSignin,
  isSuccessResponse,
} from '@react-native-google-signin/google-signin';

const YOUTUBE_READ_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
let configuredClientId = '';

export function configureNativeGoogleSignIn(webClientId: string): void {
  const cleanId = webClientId.trim();
  if (!cleanId || cleanId === configuredClientId) return;

  GoogleSignin.configure({
    webClientId: cleanId,
    scopes: [YOUTUBE_READ_SCOPE],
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
  try {
    const tokens = await GoogleSignin.getTokens();
    if (tokens.accessToken) return tokens.accessToken;
  } catch {
    // A silent account restore below may still obtain a fresh token.
  }

  try {
    const restored = await GoogleSignin.signInSilently();
    if (restored.type !== 'success') return null;
    const tokens = await GoogleSignin.getTokens();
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
