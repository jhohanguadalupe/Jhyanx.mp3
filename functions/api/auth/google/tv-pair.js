import {
  cookieNames,
  getCookie,
  getGoogleClientId,
  jsonResponse,
  oauthReady,
  randomBase64Url,
  sealRefreshToken,
  unsealRefreshToken,
} from '../../../_shared/googleOAuth.js';

const PAIR_TTL_MS = 10 * 60 * 1000;

async function ensureTable(env) {
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS tv_pair_sessions (
      pair_id TEXT PRIMARY KEY,
      secret TEXT NOT NULL,
      sealed_refresh_token TEXT,
      access_token TEXT,
      expires_in INTEGER,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    )
  `).run();
}

async function refreshGoogleAccessToken(env, refreshToken) {
  const form = new URLSearchParams({
    client_id: getGoogleClientId(env),
    client_secret: env.GOOGLE_CLIENT_SECRET,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form,
  });
  const payload = await response.json();
  if (!response.ok || !payload.access_token) {
    throw new Error(payload.error === 'invalid_grant' ? 'invalid_grant' : 'refresh_failed');
  }
  return {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token || refreshToken,
    expiresIn: Number(payload.expires_in) || 3600,
  };
}

function htmlPage(title, bodyHtml, status = 200) {
  return new Response(`<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
  <style>
    body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; background: #070912; color: #f4f6fb; font-family: system-ui, -apple-system, sans-serif; padding: 20px; box-sizing: border-box; }
    .card { width: 100%; max-width: 420px; background: #101424; border: 1px solid rgba(255,255,255,0.12); border-radius: 20px; padding: 24px; text-align: center; box-shadow: 0 18px 42px rgba(0,0,0,0.45); }
    h1 { margin: 0 0 10px; font-size: 22px; }
    p { margin: 0 0 18px; color: #b7c0d8; font-size: 14px; line-height: 1.5; }
    .btn { display: block; width: 100%; box-sizing: border-box; padding: 13px 16px; border-radius: 12px; border: 0; font-size: 15px; font-weight: 800; cursor: pointer; text-decoration: none; margin-top: 10px; }
    .primary { background: #ffffff; color: #080b14; }
    .secondary { background: rgba(255,255,255,0.1); color: #ffffff; border: 1px solid rgba(255,255,255,0.18); }
    .ok { color: #54f0a8; font-weight: 800; font-size: 16px; margin-top: 12px; }
    .err { color: #ff6b81; font-size: 13px; margin-top: 10px; }
  </style>
</head>
<body>
  <div class="card">${bodyHtml}</div>
</body>
</html>`, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, private',
    },
  });
}

export async function onRequestGet({ request, env }) {
  if (!env.DB || !oauthReady(env)) {
    return jsonResponse({ error: 'TV pairing is not configured.' }, 503);
  }
  await ensureTable(env);

  const url = new URL(request.url);
  const pairId = (url.searchParams.get('pair') || '').trim();
  const secret = (url.searchParams.get('secret') || '').trim();

  if (!pairId) {
    return htmlPage(
      'Código inválido',
      '<h1>Código no válido</h1><p>Escanea nuevamente el código QR desde tu televisor.</p>',
      400
    );
  }

  const now = Date.now();
  await env.DB.prepare('DELETE FROM tv_pair_sessions WHERE expires_at <= ?').bind(now).run();

  if (secret) {
    const row = await env.DB.prepare(
      'SELECT pair_id, sealed_refresh_token, access_token, expires_in FROM tv_pair_sessions WHERE pair_id = ? AND secret = ? AND expires_at > ?'
    ).bind(pairId, secret, now).first();

    if (!row) {
      return jsonResponse({ status: 'expired' }, 404);
    }
    if (!row.sealed_refresh_token) {
      return jsonResponse({ status: 'pending' });
    }

    try {
      const refreshToken = await unsealRefreshToken(
        row.sealed_refresh_token,
        env.GOOGLE_SESSION_ENCRYPTION_KEY
      );
      let accessToken = row.access_token;
      let expiresIn = Number(row.expires_in) || 3600;
      let tvRefreshToken = row.sealed_refresh_token;

      if (!accessToken) {
        const refreshed = await refreshGoogleAccessToken(env, refreshToken);
        accessToken = refreshed.accessToken;
        expiresIn = refreshed.expiresIn;
        tvRefreshToken = await sealRefreshToken(
          refreshed.refreshToken,
          env.GOOGLE_SESSION_ENCRYPTION_KEY
        );
      }

      await env.DB.prepare('DELETE FROM tv_pair_sessions WHERE pair_id = ?').bind(pairId).run();
      return jsonResponse({
        status: 'authorized',
        accessToken,
        tvRefreshToken,
        expiresIn,
      });
    } catch {
      return jsonResponse({ status: 'error', error: 'No se pudo completar la sesión de Google.' }, 500);
    }
  }

  const pending = await env.DB.prepare(
    'SELECT pair_id FROM tv_pair_sessions WHERE pair_id = ? AND expires_at > ?'
  ).bind(pairId, now).first();

  if (!pending) {
    return htmlPage(
      'Código vencido',
      '<h1>Código vencido</h1><p>Este código QR expiró. Genera uno nuevo en tu televisor.</p>',
      410
    );
  }

  const clientId = getGoogleClientId(env);
  const startUrl = `/api/auth/google/start?client_id=${encodeURIComponent(clientId)}&tv_pair=${encodeURIComponent(pairId)}`;
  const existingCookie = getCookie(request, cookieNames(request).session);
  let hasSavedSession = false;
  if (existingCookie) {
    try {
      await unsealRefreshToken(existingCookie, env.GOOGLE_SESSION_ENCRYPTION_KEY);
      hasSavedSession = true;
    } catch {
      hasSavedSession = false;
    }
  }

  if (hasSavedSession) {
    return htmlPage(
      'Conectar Jhyanx.mp3 TV',
      `<h1>Conectar TV</h1>
       <p>Elige si quieres iniciar sesión en tu televisor con la cuenta de Google ya abierta en tu celular o usar otra cuenta.</p>
       <button id="useCurrent" class="btn primary">Conectar con mi cuenta actual</button>
       <a class="btn secondary" href="${startUrl}">Elegir otra cuenta de Google</a>
       <div id="msg"></div>
       <script>
         document.getElementById('useCurrent').addEventListener('click', async function () {
           var btn = this;
           btn.disabled = true;
           btn.textContent = 'Conectando TV...';
           try {
             var res = await fetch('/api/auth/google/tv-pair', {
               method: 'POST',
               credentials: 'include',
               headers: { 'Content-Type': 'application/json' },
               body: JSON.stringify({ action: 'authorize_from_cookie', pairId: ${JSON.stringify(pairId)} })
             });
             if (!res.ok) throw new Error('Error');
             document.getElementById('msg').innerHTML = '<div class="ok">¡TV conectada! Ya puedes cerrar esta página.</div>';
             btn.style.display = 'none';
           } catch (e) {
             btn.disabled = false;
             btn.textContent = 'Conectar con mi cuenta actual';
             document.getElementById('msg').innerHTML = '<div class="err">No se pudo usar la sesión actual. Toca "Elegir otra cuenta de Google".</div>';
           }
         });
       </script>`
    );
  }

  return htmlPage(
    'Conectar Jhyanx.mp3 TV',
    `<h1>Conectar TV</h1>
     <p>Inicia sesión con tu cuenta de Google en este celular para conectar automáticamente Jhyanx.mp3 en tu televisor.</p>
     <a class="btn primary" href="${startUrl}">Iniciar sesión con Google</a>`
  );
}

export async function onRequestPost({ request, env }) {
  if (!env.DB || !oauthReady(env)) {
    return jsonResponse({ error: 'TV pairing is not configured.' }, 503);
  }
  await ensureTable(env);

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  if (body?.action === 'refresh') {
    const tvRefreshToken = typeof body.tvRefreshToken === 'string' ? body.tvRefreshToken.trim() : '';
    if (!tvRefreshToken) {
      return jsonResponse({ error: 'Token faltante.' }, 400);
    }
    try {
      const refreshToken = await unsealRefreshToken(
        tvRefreshToken,
        env.GOOGLE_SESSION_ENCRYPTION_KEY
      );
      const refreshed = await refreshGoogleAccessToken(env, refreshToken);
      const nextSealed = await sealRefreshToken(
        refreshed.refreshToken,
        env.GOOGLE_SESSION_ENCRYPTION_KEY
      );
      return jsonResponse({
        accessToken: refreshed.accessToken,
        tvRefreshToken: nextSealed,
        expiresIn: refreshed.expiresIn,
      });
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error && err.message === 'invalid_grant' ? 'invalid_grant' : 'refresh_failed' },
        err instanceof Error && err.message === 'invalid_grant' ? 401 : 502
      );
    }
  }

  if (body?.action === 'authorize_from_cookie') {
    const pairId = typeof body.pairId === 'string' ? body.pairId.trim() : '';
    const sealedCookie = getCookie(request, cookieNames(request).session);
    if (!pairId || !sealedCookie) {
      return jsonResponse({ error: 'Sesión no disponible.' }, 401);
    }
    try {
      const refreshToken = await unsealRefreshToken(
        sealedCookie,
        env.GOOGLE_SESSION_ENCRYPTION_KEY
      );
      const refreshed = await refreshGoogleAccessToken(env, refreshToken);
      const nextSealed = await sealRefreshToken(
        refreshed.refreshToken,
        env.GOOGLE_SESSION_ENCRYPTION_KEY
      );
      const now = Date.now();
      const result = await env.DB.prepare(
        'UPDATE tv_pair_sessions SET sealed_refresh_token = ?, access_token = ?, expires_in = ? WHERE pair_id = ? AND expires_at > ?'
      ).bind(nextSealed, refreshed.accessToken, refreshed.expiresIn, pairId, now).run();
      if (!result.meta?.changes) {
        return jsonResponse({ error: 'Código vencido.' }, 410);
      }
      return jsonResponse({ ok: true });
    } catch {
      return jsonResponse({ error: 'No se pudo autorizar con la sesión actual.' }, 401);
    }
  }

  const now = Date.now();
  await env.DB.prepare('DELETE FROM tv_pair_sessions WHERE expires_at <= ?').bind(now).run();

  const pairId = randomBase64Url(12);
  const secret = randomBase64Url(24);
  const expiresAt = now + PAIR_TTL_MS;

  await env.DB.prepare(
    'INSERT INTO tv_pair_sessions (pair_id, secret, created_at, expires_at) VALUES (?, ?, ?, ?)'
  ).bind(pairId, secret, now, expiresAt).run();

  const origin = new URL(request.url).origin;
  return jsonResponse({
    pairId,
    secret,
    verifyUrl: `${origin}/api/auth/google/tv-pair?pair=${encodeURIComponent(pairId)}`,
    expiresIn: Math.floor(PAIR_TTL_MS / 1000),
  });
}
