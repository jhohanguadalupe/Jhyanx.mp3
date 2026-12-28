interface GoogleWebSessionResponse {
  accessToken?: string;
  expiresIn?: number;
  error?: string;
}

interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GoogleTokenClient {
  requestAccessToken: (override?: { prompt?: string }) => void;
}

interface GoogleIdentityServices {
  accounts?: {
    oauth2?: {
      initTokenClient: (config: {
        client_id: string;
        scope: string;
        include_granted_scopes: boolean;
        prompt: string;
        login_hint?: string;
        callback: (response: GoogleTokenResponse) => void;
        error_callback?: (error: { type?: string; message?: string }) => void;
      }) => GoogleTokenClient;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleIdentityServices;
  }
}

const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const YOUTUBE_READ_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
const DRIVE_APPDATA_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
let scriptLoadPromise: Promise<void> | null = null;
let pendingSilentTokenRequest: Promise<{ accessToken: string; expiresIn: number } | null> | null = null;

let pendingWebTokenRequest: Promise<{ accessToken: string; expiresIn: number } | null> | null = null;

export type WebGoogleAuthRedirect =
  | { status: 'success' }
  | { status: 'error'; error: string }
  | { status: 'none' };

/** Requests a short-lived access token from the same-origin Cloudflare session. */
export async function requestGoogleWebSessionToken(): Promise<{
  accessToken: string;
  expiresIn: number;
} | null> {
  if (typeof window === 'undefined') return null;
  if (pendingWebTokenRequest) return pendingWebTokenRequest;
  pendingWebTokenRequest = (async () => {
    const response = await fetch('/api/auth/google/session', {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });

    if (response.status === 401) return null;
    const result = (await response.json().catch(() => ({}))) as GoogleWebSessionResponse;
    if (!response.ok || !result.accessToken) {
      throw new Error(result.error || 'No se pudo renovar la sesión segura de Google.');
    }

    return {
      accessToken: result.accessToken,
      expiresIn: Math.max(60, Number(result.expiresIn) || 3600),
    };
  })();
  try {
    return await pendingWebTokenRequest;
  } finally {
    pendingWebTokenRequest = null;
  }
}

/** Compatibility fallback for sessions created before Cloudflare offline access is configured. */
export function requestSilentGoogleWebToken(
  clientId: string,
  loginHint?: string
): Promise<{ accessToken: string; expiresIn: number } | null> {
  if (pendingSilentTokenRequest) return pendingSilentTokenRequest;
  pendingSilentTokenRequest = (async () => {
    await loadGoogleIdentityServices();
    const initTokenClient = window.google?.accounts?.oauth2?.initTokenClient;
    if (!initTokenClient) throw new Error('La renovación de Google no está disponible.');
    return new Promise<{ accessToken: string; expiresIn: number } | null>((resolve, reject) => {
      let settled = false;
      const timeout = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error('Google no respondió a la renovación silenciosa.'));
      }, 15_000);
      const finish = (callback: () => void) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        callback();
      };
      const client = initTokenClient({
        client_id: clientId,
        scope: `openid profile email ${YOUTUBE_READ_SCOPE} ${DRIVE_APPDATA_SCOPE}`,
        include_granted_scopes: true,
        prompt: 'none',
        ...(loginHint ? { login_hint: loginHint } : {}),
        callback: (response) => {
          if (response.access_token) {
            finish(() => resolve({
              accessToken: response.access_token as string,
              expiresIn: Number(response.expires_in) || 3600,
            }));
          } else {
            finish(() => reject(new Error(response.error_description || response.error || 'Google requiere volver a iniciar sesión.')));
          }
        },
        error_callback: (error) => {
          finish(() => reject(new Error(error.message || error.type || 'No se pudo renovar la sesión de Google.')));
        },
      });
      client.requestAccessToken({ prompt: 'none' });
    });
  })().finally(() => {
    pendingSilentTokenRequest = null;
  });
  return pendingSilentTokenRequest;
}

export async function requestWebDriveAppDataAccess(
  clientId: string,
  loginHint?: string
): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  await loadGoogleIdentityServices();
  const initTokenClient = window.google?.accounts?.oauth2?.initTokenClient;
  if (!initTokenClient) return null;
  return new Promise<string | null>((resolve) => {
    let settled = false;
    const timeout = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(null);
    }, 60_000);
    const finish = (token: string | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      resolve(token);
    };
    const client = initTokenClient({
      client_id: clientId,
      scope: `openid profile email ${YOUTUBE_READ_SCOPE} ${DRIVE_APPDATA_SCOPE}`,
      include_granted_scopes: true,
      prompt: 'consent',
      ...(loginHint ? { login_hint: loginHint } : {}),
      callback: (response) => {
        finish(response.access_token || null);
      },
      error_callback: () => {
        finish(null);
      },
    });
    client.requestAccessToken({ prompt: 'consent' });
  });
}

export async function beginGoogleWebSignIn(clientId: string): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    const status = await fetch('/api/auth/google/status', {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
    });
    if (!status.ok) return false;
    const config = (await status.json()) as { persistentSessionEnabled?: boolean };
    if (!config.persistentSessionEnabled) return false;
  } catch {
    // Keep the existing browser OAuth flow available until Pages Functions are configured.
    return false;
  }
  const query = new URLSearchParams({ client_id: clientId });
  window.location.assign(`/api/auth/google/start?${query.toString()}`);
  return true;
}

export async function clearGoogleWebSession(): Promise<void> {
  if (typeof window === 'undefined') return;
  await fetch('/api/auth/google/logout', {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  }).catch(() => {});
}

/** Removes the one-time OAuth result from the address bar after returning to the app. */
export function consumeGoogleWebAuthRedirect(): WebGoogleAuthRedirect {
  if (typeof window === 'undefined') return { status: 'none' };
  const params = new URLSearchParams(window.location.search);
  const success = params.get('google_auth') === 'success';
  const error = params.get('google_auth_error');
  if (!success && !error) return { status: 'none' };

  params.delete('google_auth');
  params.delete('google_auth_error');
  const query = params.toString();
  const cleanUrl = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`;
  window.history.replaceState(window.history.state, '', cleanUrl);

  return success
    ? { status: 'success' }
    : { status: 'error', error: error || 'oauth_failed' };
}

export function googleWebAuthErrorMessage(code: string): string {
  switch (code) {
    case 'access_denied':
      return 'Cancelaste el inicio de sesión con Google.';
    case 'state_mismatch':
      return 'La solicitud de Google venció. Vuelve a iniciar sesión.';
    case 'server_config':
      return 'Falta terminar la configuración segura de Google en Cloudflare.';
    case 'client_mismatch':
      return 'El Client ID de la web no coincide con el configurado en Cloudflare.';
    case 'missing_refresh_token':
      return 'Google no entregó el permiso para mantener la sesión. Vuelve a autorizar el acceso.';
    default:
      return 'No se pudo completar el inicio de sesión con Google. Inténtalo otra vez.';
  }
}

function loadGoogleIdentityServices(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Google requiere un navegador.'));
  }
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (scriptLoadPromise) return scriptLoadPromise;
  scriptLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SCRIPT_URL}"]`);
    const script = existing || document.createElement('script');
    const timeout = window.setTimeout(() => {
      scriptLoadPromise = null;
      reject(new Error('Google tardó demasiado en cargar.'));
    }, 15_000);
    const finish = () => {
      window.clearTimeout(timeout);
      if (window.google?.accounts?.oauth2) resolve();
      else reject(new Error('No se pudo cargar la autenticación de Google.'));
    };
    script.addEventListener('load', finish, { once: true });
    script.addEventListener('error', () => {
      window.clearTimeout(timeout);
      scriptLoadPromise = null;
      reject(new Error('No se pudo conectar con Google.'));
    }, { once: true });
    if (!existing) {
      script.src = GIS_SCRIPT_URL;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
  }).catch((error: unknown) => {
    scriptLoadPromise = null;
    throw error;
  });
  return scriptLoadPromise;
}
