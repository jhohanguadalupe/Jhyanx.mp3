import {
  clearStateCookie,
  cookieNames,
  cookieOptions,
  getCookie,
  getGoogleClientId,
  getRedirectUri,
  oauthReady,
  redirectWithError,
  sealRefreshToken,
  setSessionCookie,
} from '../../../_shared/googleOAuth.js';

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const receivedState = url.searchParams.get('state');
  const savedState = getCookie(request, cookieNames(request).state);
  if (!receivedState || !savedState || receivedState !== savedState) {
    const response = redirectWithError(request, 'state_mismatch');
    clearStateCookie(response, request);
    return response;
  }

  if (url.searchParams.has('error')) {
    const response = redirectWithError(request, 'access_denied');
    clearStateCookie(response, request);
    return response;
  }
  if (!oauthReady(env)) {
    const response = redirectWithError(request, 'server_config');
    clearStateCookie(response, request);
    return response;
  }

  const code = url.searchParams.get('code');
  if (!code) {
    const response = redirectWithError(request, 'oauth_failed');
    clearStateCookie(response, request);
    return response;
  }

  let redirectUri;
  try {
    redirectUri = getRedirectUri(request, env);
  } catch {
    const response = redirectWithError(request, 'server_config');
    clearStateCookie(response, request);
    return response;
  }

  const form = new URLSearchParams({
    code,
    client_id: getGoogleClientId(env),
    client_secret: env.GOOGLE_CLIENT_SECRET,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  });
  let tokenResponse;
  try {
    const exchange = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form,
    });
    tokenResponse = await exchange.json();
    if (!exchange.ok) throw new Error('OAuth exchange failed.');
  } catch {
    const response = redirectWithError(request, 'oauth_failed');
    clearStateCookie(response, request);
    return response;
  }

  if (!tokenResponse.refresh_token) {
    const response = redirectWithError(request, 'missing_refresh_token');
    clearStateCookie(response, request);
    return response;
  }

  try {
    const sealedToken = await sealRefreshToken(
      tokenResponse.refresh_token,
      env.GOOGLE_SESSION_ENCRYPTION_KEY
    );
    const rawTvPair = getCookie(request, 'jhyanx_tv_pair');
    const tvPairId = rawTvPair ? decodeURIComponent(rawTvPair).trim() : '';

    if (tvPairId && env.DB) {
      await env.DB.prepare(
        'UPDATE tv_pair_sessions SET sealed_refresh_token = ?, access_token = ?, expires_in = ? WHERE pair_id = ? AND expires_at > ?'
      ).bind(
        sealedToken,
        tokenResponse.access_token || null,
        Number(tokenResponse.expires_in) || 3600,
        tvPairId,
        Date.now()
      ).run();

      const tvDoneResponse = new Response(
        `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>TV Conectada</title>
  <style>
    body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; background: #070912; color: #f4f6fb; font-family: system-ui, -apple-system, sans-serif; padding: 20px; box-sizing: border-box; }
    .card { width: 100%; max-width: 420px; background: #101424; border: 1px solid rgba(84, 240, 168, 0.35); border-radius: 20px; padding: 26px; text-align: center; }
    h1 { margin: 0 0 10px; font-size: 22px; color: #54f0a8; }
    p { margin: 0; color: #b7c0d8; font-size: 14px; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <h1>¡TV conectada!</h1>
    <p>Tu cuenta de Google ya se vinculó con Jhyanx.mp3 en tu televisor. Puedes cerrar esta ventana y volver a la TV.</p>
  </div>
</body>
</html>`,
        {
          status: 200,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store, private',
            'Referrer-Policy': 'no-referrer',
          },
        }
      );
      setSessionCookie(tvDoneResponse, request, sealedToken);
      clearStateCookie(tvDoneResponse, request);
      tvDoneResponse.headers.append('Set-Cookie', `jhyanx_tv_pair=; ${cookieOptions(request, 0)}`);
      return tvDoneResponse;
    }

    const target = new URL('/', url.origin);
    target.searchParams.set('google_auth', 'success');
    const response = new Response(null, {
      status: 302,
      headers: { Location: target.toString() },
    });
    setSessionCookie(response, request, sealedToken);
    clearStateCookie(response, request);
    response.headers.set('Cache-Control', 'no-store, private');
    response.headers.set('Referrer-Policy', 'no-referrer');
    return response;
  } catch {
    const response = redirectWithError(request, 'server_config');
    clearStateCookie(response, request);
    return response;
  }
}
