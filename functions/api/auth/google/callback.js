import {
  clearStateCookie,
  cookieNames,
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
