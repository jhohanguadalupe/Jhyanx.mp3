export const DEFAULT_GOOGLE_WEB_CLIENT_ID =
  '697423680053-o5hdgsb472b2rihsnms5jsp99tl65vqi.apps.googleusercontent.com';

const SESSION_COOKIE = '__Host-jhyanx_google_session';
const STATE_COOKIE = '__Host-jhyanx_google_oauth_state';
const LOCAL_SESSION_COOKIE = 'jhyanx_google_session';
const LOCAL_STATE_COOKIE = 'jhyanx_google_oauth_state';
const SESSION_MAX_AGE = 60 * 60 * 24 * 180;

export function getGoogleClientId(env) {
  return env.GOOGLE_WEB_CLIENT_ID || DEFAULT_GOOGLE_WEB_CLIENT_ID;
}

export function getRedirectUri(request, env) {
  if (env.GOOGLE_REDIRECT_URI) return env.GOOGLE_REDIRECT_URI;
  const url = new URL(request.url);
  if (url.hostname === 'jhyanxmp3.pages.dev' || url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
    return `${url.origin}/api/auth/google/callback`;
  }
  throw new Error('GOOGLE_REDIRECT_URI is not configured for this host.');
}

export function oauthReady(env) {
  return Boolean(env.GOOGLE_CLIENT_SECRET && env.GOOGLE_SESSION_ENCRYPTION_KEY);
}

export function cookieNames(request) {
  return new URL(request.url).protocol === 'https:'
    ? { session: SESSION_COOKIE, state: STATE_COOKIE }
    : { session: LOCAL_SESSION_COOKIE, state: LOCAL_STATE_COOKIE };
}

export function cookieOptions(request, maxAge) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function getCookie(request, name) {
  const header = request.headers.get('Cookie') || '';
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() === name) return part.slice(separator + 1).trim();
  }
  return null;
}

export function randomBase64Url(byteCount = 32) {
  const bytes = crypto.getRandomValues(new Uint8Array(byteCount));
  return bytesToBase64Url(bytes);
}

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, private',
      'Pragma': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

export function redirectWithError(request, code) {
  const url = new URL(request.url);
  const target = new URL('/', url.origin);
  target.searchParams.set('google_auth_error', code);
  return new Response(null, {
    status: 302,
    headers: {
      Location: target.toString(),
      'Cache-Control': 'no-store, private',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

export async function sealRefreshToken(refreshToken, secret) {
  const key = await getEncryptionKey(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(refreshToken)
  );
  return `${bytesToBase64Url(iv)}.${bytesToBase64Url(new Uint8Array(encrypted))}`;
}

export async function unsealRefreshToken(value, secret) {
  const [ivText, encryptedText] = (value || '').split('.');
  if (!ivText || !encryptedText) throw new Error('Invalid session cookie.');
  const key = await getEncryptionKey(secret);
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64UrlToBytes(ivText) },
    key,
    base64UrlToBytes(encryptedText)
  );
  return new TextDecoder().decode(decrypted);
}

export function setSessionCookie(response, request, sealedToken) {
  const name = cookieNames(request).session;
  response.headers.append('Set-Cookie', `${name}=${sealedToken}; ${cookieOptions(request, SESSION_MAX_AGE)}`);
}

export function clearSessionCookie(response, request) {
  const name = cookieNames(request).session;
  response.headers.append('Set-Cookie', `${name}=; ${cookieOptions(request, 0)}`);
}

export function clearStateCookie(response, request) {
  const name = cookieNames(request).state;
  response.headers.append('Set-Cookie', `${name}=; ${cookieOptions(request, 0)}`);
}

function bytesToBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
  const binary = atob(base64);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function getEncryptionKey(secret) {
  if (!secret || secret.length < 32) throw new Error('Invalid session encryption key.');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}
