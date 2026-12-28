import {
  cookieNames,
  cookieOptions,
  getGoogleClientId,
  getRedirectUri,
  oauthReady,
  randomBase64Url,
  redirectWithError,
} from '../../../_shared/googleOAuth.js';

export async function onRequestGet({ request, env }) {
  if (!oauthReady(env)) return redirectWithError(request, 'server_config');

  const reqUrl = new URL(request.url);
  const requestedClientId = reqUrl.searchParams.get('client_id');
  const tvPair = (reqUrl.searchParams.get('tv_pair') || '').trim();
  const clientId = getGoogleClientId(env);
  if (!requestedClientId || requestedClientId !== clientId) {
    return redirectWithError(request, 'client_mismatch');
  }

  let redirectUri;
  try {
    redirectUri = getRedirectUri(request, env);
  } catch {
    return redirectWithError(request, 'server_config');
  }

  const state = randomBase64Url();
  const authorization = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authorization.searchParams.set('client_id', clientId);
  authorization.searchParams.set('redirect_uri', redirectUri);
  authorization.searchParams.set('response_type', 'code');
  authorization.searchParams.set(
    'scope',
    'openid profile email https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/drive.appdata'
  );
  authorization.searchParams.set('access_type', 'offline');
  authorization.searchParams.set('include_granted_scopes', 'true');
  authorization.searchParams.set('prompt', 'consent');
  authorization.searchParams.set('state', state);

  const response = new Response(null, {
    status: 302,
    headers: { Location: authorization.toString() },
  });
  const stateCookie = cookieNames(request).state;
  response.headers.append('Set-Cookie', `${stateCookie}=${state}; ${cookieOptions(request, 600)}`);
  if (tvPair) {
    response.headers.append('Set-Cookie', `jhyanx_tv_pair=${encodeURIComponent(tvPair)}; ${cookieOptions(request, 600)}`);
  }
  response.headers.set('Cache-Control', 'no-store, private');
  response.headers.set('Referrer-Policy', 'no-referrer');
  return response;
}
