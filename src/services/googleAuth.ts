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
let scriptLoadPromise: Promise<void> | null = null;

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
    script.addEventListener(
      'error',
      () => {
        window.clearTimeout(timeout);
        scriptLoadPromise = null;
        reject(new Error('No se pudo conectar con Google.'));
      },
      { once: true }
    );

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

export async function requestGooglePopupToken(
  clientId: string,
  promptMode: '' | 'select_account' | 'none' = 'select_account',
  loginHint?: string
): Promise<{ accessToken: string; expiresIn: number }> {
  if (!clientId.trim()) {
    throw new Error('Configura primero tu Google Web Client ID.');
  }
  await loadGoogleIdentityServices();
  const initTokenClient = window.google?.accounts?.oauth2?.initTokenClient;
  if (!initTokenClient) {
    throw new Error('Google Identity Services no está disponible.');
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const timeout = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('Tiempo de espera agotado al autenticar con Google.'));
    }, 60_000);

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      fn();
    };

    const client = initTokenClient({
      client_id: clientId.trim(),
      scope: `openid profile email ${YOUTUBE_READ_SCOPE}`,
      include_granted_scopes: true,
      prompt: promptMode,
      ...(loginHint ? { login_hint: loginHint } : {}),
      callback: (response) => {
        if (response.access_token) {
          finish(() =>
            resolve({
              accessToken: response.access_token as string,
              expiresIn: Number(response.expires_in) || 3600,
            })
          );
        } else {
          finish(() =>
            reject(
              new Error(
                response.error_description || response.error || 'No se completó el acceso.'
              )
            )
          );
        }
      },
      error_callback: (err) => {
        finish(() =>
          reject(new Error(err.message || err.type || 'Cancelaste el inicio de sesión.'))
        );
      },
    });

    client.requestAccessToken({ prompt: promptMode });
  });
}
