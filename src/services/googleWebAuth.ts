const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const YOUTUBE_READ_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';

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

let scriptLoadPromise: Promise<void> | null = null;
let pendingTokenRequest: Promise<{ accessToken: string; expiresIn: number } | null> | null = null;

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

/** Requests a fresh token without showing an account or consent prompt. */
export function requestSilentGoogleWebToken(
  clientId: string,
  loginHint?: string
): Promise<{ accessToken: string; expiresIn: number } | null> {
  if (pendingTokenRequest) return pendingTokenRequest;

  pendingTokenRequest = (async () => {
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
        scope: `openid profile email ${YOUTUBE_READ_SCOPE}`,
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
    pendingTokenRequest = null;
  });

  return pendingTokenRequest;
}
