/** Web fallback. Metro selects googleNativeAuth.native.ts for native apps. */
export async function signInWithNativeGoogle(_webClientId: string): Promise<string | null> {
  return null;
}

export async function refreshNativeGoogleAccessToken(
  _webClientId: string,
  _expiredAccessToken?: string | null
): Promise<string | null> {
  return null;
}

export async function requestGoogleDriveAppDataAccess(_webClientId: string): Promise<string | null> {
  return null;
}

export async function clearNativeGoogleAccessToken(_accessToken: string): Promise<void> {}

export async function signOutNativeGoogle(): Promise<void> {}

export function configureNativeGoogleSignIn(_webClientId: string): void {}
