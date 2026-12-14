import {
  clearSessionCookie,
  cookieNames,
  getCookie,
  getGoogleClientId,
  jsonResponse,
  oauthReady,
  sealRefreshToken,
  setSessionCookie,
  unsealRefreshToken,
} from '../../../_shared/googleOAuth.js';

export async function onRequestPost({ request, env }) {
  if (!oauthReady(env)) return jsonResponse({ error: 'Google web session is not configured.' }, 503);

  const sealedToken = getCookie(request, cookieNames(request).session);
  if (!sealedToken) return jsonResponse({ error: 'No active Google web session.' }, 401);

  let refreshToken;
  try {
    refreshToken = await unsealRefreshToken(sealedToken, env.GOOGLE_SESSION_ENCRYPTION_KEY);
  } catch {
    const response = jsonResponse({ error: 'Google web session is invalid.' }, 401);
    clearSessionCookie(response, request);
    return response;
  }

  const form = new URLSearchParams({
    client_id: getGoogleClientId(env),
    client_secret: env.GOOGLE_CLIENT_SECRET,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });

  let tokenResponse;
  try {
    const refreshed = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form,
    });
    tokenResponse = await refreshed.json();
    if (!refreshed.ok) {
      const response = jsonResponse(
        { error: tokenResponse.error === 'invalid_grant' ? 'Google session expired.' : 'Google token refresh failed.' },
        tokenResponse.error === 'invalid_grant' ? 401 : 502
      );
      if (tokenResponse.error === 'invalid_grant') clearSessionCookie(response, request);
      return response;
    }
  } catch {
    return jsonResponse({ error: 'Could not reach Google token service.' }, 502);
  }

  if (!tokenResponse.access_token) {
    return jsonResponse({ error: 'Google did not return an access token.' }, 502);
  }

  const response = jsonResponse({
    accessToken: tokenResponse.access_token,
    expiresIn: Number(tokenResponse.expires_in) || 3600,
  });
  try {
    const nextRefreshToken = tokenResponse.refresh_token || refreshToken;
    setSessionCookie(
      response,
      request,
      await sealRefreshToken(nextRefreshToken, env.GOOGLE_SESSION_ENCRYPTION_KEY)
    );
  } catch {
    return jsonResponse({ error: 'Could not renew the secure Google session.' }, 503);
  }
  return response;
}
