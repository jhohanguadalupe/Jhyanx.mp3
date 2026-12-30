import { jsonResponse } from '../../_shared/googleOAuth.js';

const MAX_REQUEST_BYTES = 8 * 1024 * 1024;
const MAX_SESSIONS_PER_REQUEST = 10000;
const MAX_CHANNEL_IDS = 5000;
const MAX_PAGE_SIZE = 1000;
const DRIVE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo';

export async function onRequestGet({ request, env }) {
  if (!env.DB) return jsonResponse({ error: 'La sincronización compartida no está configurada.' }, 503);
  const accessToken = getBearerToken(request);
  if (!accessToken) return jsonResponse({ error: 'Inicia sesión con Google para sincronizar.' }, 401);
  const account = await getGoogleAccount(accessToken);
  if (!account) return jsonResponse({ error: 'La sesión de Google venció. Inicia sesión de nuevo.' }, 401);

  const url = new URL(request.url);
  const source = url.searchParams.get('source');
  if (source !== 'youtube' && source !== 'local') {
    return jsonResponse({ error: 'La fuente de escucha no es válida.' }, 400);
  }
  const afterRevision = Number(url.searchParams.get('afterRevision') || 0);
  const afterId = url.searchParams.get('afterId') || '';
  const requestedLimit = Number(url.searchParams.get('limit') || 500);
  if (!isFiniteNonNegative(afterRevision) || !Number.isInteger(requestedLimit) || requestedLimit < 1) {
    return jsonResponse({ error: 'El cursor de sincronización no es válido.' }, 400);
  }
  const limit = Math.min(requestedLimit, MAX_PAGE_SIZE);
  const resetRow = await env.DB.prepare(`
    SELECT revision, payload FROM listening_sessions
    WHERE google_sub = ? AND source = ? AND session_id = '__summary_reset__'
    LIMIT 1
  `).bind(account.sub, source).first();
  let resetAt = 0;
  if (resetRow?.payload) {
    try {
      const parsed = JSON.parse(resetRow.payload);
      if (Number.isFinite(parsed?.resetAt) && parsed.resetAt > 0) resetAt = Number(parsed.resetAt);
    } catch {
      resetAt = 0;
    }
  }
  const rows = await env.DB.prepare(`
    SELECT revision, payload FROM listening_sessions
    WHERE google_sub = ? AND source = ?
      AND session_id != '__summary_reset__'
      AND (revision > ? OR (revision = ? AND session_id > ?))
    ORDER BY revision ASC, session_id ASC
    LIMIT ?
  `).bind(account.sub, source, afterRevision, afterRevision, afterId, limit).all();
  const sessions = (rows.results || []).flatMap((row) => {
    try {
      const record = JSON.parse(row.payload);
      return record && typeof record === 'object'
        ? [{ ...record, syncRevision: Number(row.revision) || 0, syncUpdatedAt: Number(record.updatedAt) || 0 }]
        : [];
    } catch {
      return [];
    }
  });
  const last = sessions[sessions.length - 1];
  return jsonResponse({
    sessions,
    resetAt,
    cursor: last ? { revision: last.syncRevision, id: last.id } : null,
    hasMore: sessions.length === limit,
  });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return jsonResponse({ error: 'La sincronización compartida no está configurada.' }, 503);
  const accessToken = getBearerToken(request);
  if (!accessToken) return jsonResponse({ error: 'Inicia sesión con Google para sincronizar.' }, 401);

  const account = await getGoogleAccount(accessToken);
  if (!account) return jsonResponse({ error: 'La sesión de Google venció. Inicia sesión de nuevo.' }, 401);

  const contentLength = Number(request.headers.get('Content-Length') || 0);
  if (contentLength > MAX_REQUEST_BYTES) return jsonResponse({ error: 'El lote de sincronización es demasiado grande.' }, 413);

  let input;
  try {
    input = await request.json();
  } catch {
    return jsonResponse({ error: 'El lote de sincronización no tiene un formato válido.' }, 400);
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return jsonResponse({ error: 'El lote de sincronización no tiene un formato válido.' }, 400);
  }

  const source = input.source;
  if (source !== undefined && source !== 'youtube' && source !== 'local') {
    return jsonResponse({ error: 'La fuente de escucha no es válida.' }, 400);
  }

  const response = {};
  if (source && input.resetSummary === true) {
    const resetAt = Number.isFinite(Number(input.resetAt)) && Number(input.resetAt) > 0
      ? Math.floor(Number(input.resetAt))
      : Date.now();
    await env.DB.prepare(
      'DELETE FROM listening_sessions WHERE google_sub = ? AND source = ?'
    ).bind(account.sub, source).run();
    await env.DB.prepare(`
      INSERT INTO sync_accounts (google_sub, revision)
      VALUES (?, 1)
      ON CONFLICT (google_sub) DO UPDATE SET revision = revision + 1
    `).bind(account.sub).run();
    await env.DB.prepare(`
      INSERT INTO listening_sessions (
        google_sub, source, session_id, revision, started_at, updated_at, payload
      ) SELECT ?, ?, '__summary_reset__', revision, ?, ?, ? FROM sync_accounts WHERE google_sub = ?
    `).bind(
      account.sub,
      source,
      resetAt,
      resetAt,
      JSON.stringify({ id: '__summary_reset__', source, resetAt }),
      account.sub
    ).run();
    response.resetAt = resetAt;
    response.sessions = [];
  } else if (source) {
    if (!Array.isArray(input.sessions) || input.sessions.length > MAX_SESSIONS_PER_REQUEST) {
      return jsonResponse({ error: 'El lote de sesiones no es válido.' }, 400);
    }
    const sessions = input.sessions.map((record) => normalizeSession(record, source));
    if (sessions.some((record) => !record)) {
      return jsonResponse({ error: 'Una o más sesiones tienen datos no válidos.' }, 400);
    }
    response.sessions = await upsertSessions(env.DB, account.sub, source, sessions);
  }

  if (input.preferences !== undefined) {
    const existingPreferencesRow = await env.DB.prepare(
      'SELECT payload FROM youtube_preferences WHERE google_sub = ?'
    ).bind(account.sub).first();
    const existingPreferences = parsePreferences(existingPreferencesRow?.payload);
    const incomingPreferences = normalizePreferences(input.preferences, existingPreferences?.playlistSortMode);
    if (!incomingPreferences) return jsonResponse({ error: 'Las preferencias de YouTube no son válidas.' }, 400);
    const preferences = existingPreferences?.playlistVisibilityState
      ? {
          ...incomingPreferences,
          hiddenPlaylistIds: existingPreferences.hiddenPlaylistIds,
          playlistVisibilityState: existingPreferences.playlistVisibilityState,
        }
      : incomingPreferences;
    await env.DB.prepare(`
      INSERT INTO youtube_preferences (google_sub, updated_at, payload)
      VALUES (?, ?, ?)
      ON CONFLICT (google_sub) DO UPDATE SET
        updated_at = excluded.updated_at,
        payload = CASE
          WHEN json_valid(youtube_preferences.payload) THEN
            CASE
              WHEN json_type(youtube_preferences.payload, '$.playlistVisibilityState') = 'object' THEN
                json_set(
                  excluded.payload,
                  '$.hiddenPlaylistIds',
                  json(COALESCE(json_extract(youtube_preferences.payload, '$.hiddenPlaylistIds'), '[]')),
                  '$.playlistVisibilityState',
                  json(json_extract(youtube_preferences.payload, '$.playlistVisibilityState'))
                )
              ELSE
                json_remove(
                  json_set(
                    excluded.payload,
                    '$.hiddenPlaylistIds',
                    json(COALESCE(json_extract(youtube_preferences.payload, '$.hiddenPlaylistIds'), '[]'))
                  ),
                  '$.playlistVisibilityState'
                )
            END
          ELSE excluded.payload
        END
      WHERE excluded.updated_at >= youtube_preferences.updated_at
    `).bind(account.sub, preferences.updatedAt, JSON.stringify(preferences)).run();
  }

  if (input.playlistVisibility !== undefined) {
    const change = input.playlistVisibility;
    if (
      !change || typeof change !== 'object' || Array.isArray(change) ||
      typeof change.playlistId !== 'string' || !change.playlistId.trim() || change.playlistId.length > 180 ||
      typeof change.hidden !== 'boolean'
    ) return jsonResponse({ error: 'El cambio de visibilidad de playlist no es válido.' }, 400);

    const row = await env.DB.prepare(
      'SELECT payload, updated_at FROM youtube_preferences WHERE google_sub = ?'
    ).bind(account.sub).first();
    const existing = parsePreferences(row?.payload) || {
      hiddenChannelIds: [],
      hiddenPlaylistIds: [],
      channelOrderIds: [],
      playlistSortMode: 'modified',
      updatedAt: 0,
    };
    const playlistId = change.playlistId.trim();
    const playlistVisibilityState = existing.playlistVisibilityState || Object.fromEntries(
      existing.hiddenPlaylistIds.map((id) => [id, { hidden: true, updatedAt: existing.updatedAt }])
    );
    const requestedAt = Number(change.requestedAt);
    const updatedAt = Math.max(
      Date.now(),
      (Number(row?.updated_at) || existing.updatedAt) + 1,
      Number.isFinite(requestedAt) && requestedAt > 0 ? Math.floor(requestedAt) : 0
    );
    playlistVisibilityState[playlistId] = { hidden: change.hidden, updatedAt };
    const hiddenPlaylistIds = Object.entries(playlistVisibilityState)
      .filter(([, state]) => state.hidden)
      .map(([id]) => id);
    const preferences = {
      ...existing,
      hiddenPlaylistIds,
      playlistVisibilityState,
      updatedAt,
    };
    await env.DB.prepare(`
      INSERT INTO youtube_preferences (google_sub, updated_at, payload)
      VALUES (?, ?, ?)
      ON CONFLICT (google_sub) DO UPDATE SET
        updated_at = excluded.updated_at,
        payload = excluded.payload
      WHERE excluded.updated_at >= youtube_preferences.updated_at
    `).bind(account.sub, updatedAt, JSON.stringify(preferences)).run();
    response.preferences = preferences;
  }

  if (input.appPreferences !== undefined) {
    const appPreferences = normalizeAppPreferences(input.appPreferences);
    if (!appPreferences) return jsonResponse({ error: 'Las preferencias de la app no son válidas.' }, 400);
    await env.DB.prepare(`
      INSERT INTO app_preferences (google_sub, updated_at, payload)
      VALUES (?, ?, ?)
      ON CONFLICT (google_sub) DO UPDATE SET
        updated_at = excluded.updated_at,
        payload = excluded.payload
      WHERE excluded.updated_at >= app_preferences.updated_at
    `).bind(account.sub, appPreferences.updatedAt, JSON.stringify(appPreferences)).run();
  }

  if (input.preferences !== undefined) {
    const row = await env.DB.prepare(
      'SELECT payload FROM youtube_preferences WHERE google_sub = ?'
    ).bind(account.sub).first();
    response.preferences = parsePreferences(row?.payload) || {
      hiddenChannelIds: [],
      hiddenPlaylistIds: [],
      channelOrderIds: [],
      playlistSortMode: 'modified',
      updatedAt: 0,
    };
  }

  if (input.appPreferences !== undefined) {
    const row = await env.DB.prepare(
      'SELECT payload FROM app_preferences WHERE google_sub = ?'
    ).bind(account.sub).first();
    response.appPreferences = parseAppPreferences(row?.payload) || null;
  }

  return jsonResponse(response);
}

function getBearerToken(request) {
  const value = request.headers.get('Authorization') || '';
  const match = value.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

async function getGoogleAccount(accessToken) {
  try {
    const response = await fetch(DRIVE_USERINFO_URL, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) return null;
    const userInfo = await response.json();
    if (typeof userInfo.sub !== 'string' || !userInfo.sub) return null;
    return { sub: userInfo.sub };
  } catch {
    return null;
  }
}

async function upsertSessions(database, googleSub, source, sessions) {
  const acknowledgements = [];
  const chunks = [];
  for (let offset = 0; offset < sessions.length; offset += 90) {
    chunks.push(sessions.slice(offset, offset + 90));
  }
  for (const chunk of chunks) {
    const statements = [database.prepare(`
      INSERT INTO sync_accounts (google_sub, revision)
      VALUES (?, 1)
      ON CONFLICT (google_sub) DO UPDATE SET revision = revision + 1
    `).bind(googleSub)];
    statements.push(...chunk.map((session) => database.prepare(`
      INSERT INTO listening_sessions (
        google_sub, source, session_id, revision, started_at, updated_at, payload
      ) SELECT ?, ?, ?, revision, ?, ?, ? FROM sync_accounts WHERE google_sub = ?
      ON CONFLICT (google_sub, source, session_id) DO UPDATE SET
        revision = excluded.revision,
        started_at = excluded.started_at,
        updated_at = excluded.updated_at,
        payload = excluded.payload
      WHERE excluded.updated_at >= listening_sessions.updated_at
    `).bind(
      googleSub,
      source,
      session.id,
      session.startedAt,
      session.updatedAt,
      JSON.stringify(session),
      googleSub
    )));
    await database.batch(statements);
    const placeholders = chunk.map(() => '?').join(',');
    const rows = await database.prepare(`
      SELECT revision, payload FROM listening_sessions
      WHERE google_sub = ? AND source = ? AND session_id IN (${placeholders})
    `).bind(googleSub, source, ...chunk.map((session) => session.id)).all();
    acknowledgements.push(...(rows.results || []).flatMap((row) => {
      try {
        const record = JSON.parse(row.payload);
        return record && typeof record === 'object'
          ? [{ ...record, syncRevision: Number(row.revision) || 0, syncUpdatedAt: Number(record.updatedAt) || 0 }]
          : [];
      } catch {
        return [];
      }
    }));
  }
  return acknowledgements;
}

function normalizeSession(value, source) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value;
  if (
    typeof record.id !== 'string' || !record.id || record.id.length > 180 ||
    record.source !== source ||
    typeof record.trackId !== 'string' || record.trackId.length > 500 ||
    typeof record.title !== 'string' || record.title.length > 1000 ||
    typeof record.artist !== 'string' || record.artist.length > 1000 ||
    !isFiniteNonNegative(record.listenedMs) ||
    !isFiniteNonNegative(record.startedAt) ||
    !isFiniteNonNegative(record.updatedAt) ||
    (record.durationMs !== undefined && !isFiniteNonNegative(record.durationMs)) ||
    (record.completed !== undefined && typeof record.completed !== 'boolean') ||
    (record.playCounted !== undefined && typeof record.playCounted !== 'boolean') ||
    (record.imageUri !== undefined && typeof record.imageUri !== 'string') ||
    (record.channelId !== undefined && typeof record.channelId !== 'string') ||
    (record.syncRevision !== undefined && !isFiniteNonNegative(record.syncRevision)) ||
    (record.syncUpdatedAt !== undefined && !isFiniteNonNegative(record.syncUpdatedAt))
  ) return null;
  return record;
}

function isFiniteNonNegative(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function normalizePreferences(value, fallbackPlaylistSortMode = 'modified') {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const hiddenChannelIds = normalizeIds(value.hiddenChannelIds);
  const playlistVisibilityState = value.playlistVisibilityState === undefined
    ? undefined
    : normalizePlaylistVisibilityState(value.playlistVisibilityState);
  if (value.playlistVisibilityState !== undefined && !playlistVisibilityState) return null;
  const hiddenPlaylistIds = playlistVisibilityState
    ? Object.entries(playlistVisibilityState).filter(([, state]) => state.hidden).map(([id]) => id)
    : value.hiddenPlaylistIds === undefined ? [] : normalizeIds(value.hiddenPlaylistIds);
  const channelOrderIds = normalizeIds(value.channelOrderIds);
  if (!hiddenChannelIds || !hiddenPlaylistIds || !channelOrderIds || !isFiniteNonNegative(value.updatedAt)) return null;
  const playlistSortMode = value.playlistSortMode === 'random' || value.playlistSortMode === 'modified'
    ? value.playlistSortMode
    : fallbackPlaylistSortMode === 'random' ? 'random' : 'modified';
  return {
    hiddenChannelIds,
    hiddenPlaylistIds,
    playlistVisibilityState,
    channelOrderIds,
    playlistSortMode,
    updatedAt: value.updatedAt,
  };
}

function normalizePlaylistVisibilityState(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  if (entries.length > MAX_CHANNEL_IDS) return null;
  const normalized = {};
  for (const [playlistId, state] of entries) {
    if (
      !playlistId.trim() || playlistId.length > 180 ||
      !state || typeof state !== 'object' || Array.isArray(state) ||
      typeof state.hidden !== 'boolean' || !isFiniteNonNegative(state.updatedAt)
    ) return null;
    normalized[playlistId] = { hidden: state.hidden, updatedAt: state.updatedAt };
  }
  return normalized;
}

function normalizeIds(value) {
  if (!Array.isArray(value) || value.length > MAX_CHANNEL_IDS) return null;
  const ids = value.filter((id) => typeof id === 'string' && id.trim() && id.length <= 180);
  if (ids.length !== value.length) return null;
  return [...new Set(ids)];
}

function parsePreferences(value) {
  if (typeof value !== 'string') return null;
  try {
    return normalizePreferences(JSON.parse(value));
  } catch {
    return null;
  }
}

function normalizeAppPreferences(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const updatedAt = value.updatedAt;
  const preferences = value.values;
  if (!isFiniteNonNegative(updatedAt) || !preferences || typeof preferences !== 'object' || Array.isArray(preferences)) return null;
  const validAccentModes = ['loop', 'static'];
  const validAccentIds = ['cyan', 'violet', 'magenta', 'emerald', 'gold', 'crimson', 'blue', 'orange'];
  const validSizes = ['small', 'medium', 'large'];
  const validRates = [0.75, 1, 1.25, 1.5];
  if (
    !validAccentModes.includes(preferences.accentMode) ||
    !validAccentIds.includes(preferences.accentId) ||
    typeof preferences.customDisplayName !== 'string' || preferences.customDisplayName.length > 80 ||
    typeof preferences.showGreeting !== 'boolean' ||
    !validRates.includes(preferences.defaultPlaybackRate) ||
    !validSizes.includes(preferences.interfaceSize) ||
    typeof preferences.interfaceScale !== 'number' || !Number.isFinite(preferences.interfaceScale) ||
    preferences.interfaceScale < 0.75 || preferences.interfaceScale > 1.35 ||
    typeof preferences.youtubeAutoPlayNext !== 'boolean' ||
    typeof preferences.youtubeBackgroundPlayback !== 'boolean'
  ) return null;
  return { updatedAt, values: preferences };
}

function parseAppPreferences(value) {
  if (typeof value !== 'string') return null;
  try {
    return normalizeAppPreferences(JSON.parse(value));
  } catch {
    return null;
  }
}
