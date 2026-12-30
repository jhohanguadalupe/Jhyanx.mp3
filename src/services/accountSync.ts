import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import {
  mergeListeningSessions,
  saveListeningSessions,
  type ListeningSessionRecord,
  type ListeningSource,
} from './listeningStats';
import type { YouTubePreferencesSnapshot } from './youtubePreferencesSync';

const API_PATH = '/api/sync/account';
const NATIVE_API_ORIGIN = 'https://jhyanxmp3.pages.dev';
const UPLOAD_BATCH_SIZE = 90;
const DOWNLOAD_PAGE_SIZE = 500;

interface SyncCursor {
  revision: number;
  id: string;
}

interface SessionsPage {
  sessions: ListeningSessionRecord[];
  resetAt?: number;
  cursor: SyncCursor | null;
  hasMore: boolean;
}

function endpoint(): string {
  return Platform.OS === 'web' ? API_PATH : `${NATIVE_API_ORIGIN}${API_PATH}`;
}

function cursorKey(accountId: string, source: ListeningSource): string {
  return `@jhyanx/account_sync_cursor_v1_${encodeURIComponent(accountId)}_${source}`;
}

function resetAtKey(accountId: string, source: ListeningSource): string {
  return `@jhyanx/account_sync_reset_v1_${encodeURIComponent(accountId)}_${source}`;
}

async function syncRequest<T>(
  accessToken: string,
  init: RequestInit,
  url = endpoint()
): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.headers || {}),
    },
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    let message = `No se pudo sincronizar con Google (${response.status}).`;
    try {
      const payload = JSON.parse(body) as { error?: unknown };
      if (typeof payload.error === 'string') message = payload.error;
    } catch {
      // Keep the short user-facing fallback instead of exposing a server page.
    }
    throw new Error(message);
  }
  return response.json() as Promise<T>;
}

function isCursor(value: unknown): value is SyncCursor {
  if (!value || typeof value !== 'object') return false;
  const cursor = value as Partial<SyncCursor>;
  return typeof cursor.revision === 'number' && Number.isFinite(cursor.revision) &&
    typeof cursor.id === 'string';
}

function cursorIsAfter(first: SyncCursor | null, second: SyncCursor | null): boolean {
  if (!first) return false;
  if (!second) return true;
  return first.revision > second.revision ||
    (first.revision === second.revision && first.id > second.id);
}

/** Merge local sessions into the shared Google account and pull its newer records. */
export async function syncAccountListeningSessions(
  accessToken: string,
  accountId: string,
  source: ListeningSource,
  localSessions: ListeningSessionRecord[]
): Promise<ListeningSessionRecord[]> {
  const key = cursorKey(accountId, source);
  const resetKey = resetAtKey(accountId, source);
  let cursor: SyncCursor | null = null;
  let localResetAt = 0;
  try {
    const [raw, resetRaw] = await Promise.all([
      AsyncStorage.getItem(key),
      AsyncStorage.getItem(resetKey),
    ]);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isCursor(parsed)) cursor = parsed;
    }
    const parsedReset = Number(resetRaw || 0);
    if (Number.isFinite(parsedReset) && parsedReset > 0) localResetAt = parsedReset;
  } catch {
    cursor = null;
    localResetAt = 0;
  }

  // A missing server revision means this local record has not yet been acknowledged.
  const validLocalSessions = localResetAt > 0
    ? localSessions.filter((session) => session.updatedAt > localResetAt)
    : localSessions;
  const unsynced = validLocalSessions.filter(
    (session) => !Number.isFinite(session.syncRevision) || (session.syncRevision || 0) <= 0 ||
      session.updatedAt > (session.syncUpdatedAt || 0)
  );
  let merged = validLocalSessions;
  for (let offset = 0; offset < unsynced.length; offset += UPLOAD_BATCH_SIZE) {
    const batch = unsynced.slice(offset, offset + UPLOAD_BATCH_SIZE);
    const result = await syncRequest<{ sessions?: ListeningSessionRecord[] }>(accessToken, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source, sessions: batch }),
    });
    if (!Array.isArray(result.sessions)) throw new Error('Google devolvió una respuesta incompleta al guardar el resumen.');
    merged = mergeListeningSessions(merged, result.sessions);
  }

  let nextCursor = cursor;
  let hasMore = true;
  while (hasMore) {
    const query = new URLSearchParams({
      source,
      afterRevision: String(nextCursor?.revision || 0),
      afterId: nextCursor?.id || '',
      limit: String(DOWNLOAD_PAGE_SIZE),
    });
    const url = Platform.OS === 'web'
      ? `${API_PATH}?${query.toString()}`
      : `${NATIVE_API_ORIGIN}${API_PATH}?${query.toString()}`;
    const page = await syncRequest<SessionsPage>(accessToken, { method: 'GET' }, url);
    if (!Array.isArray(page.sessions) || typeof page.hasMore !== 'boolean') {
      throw new Error('Google devolvió una página de resumen incompleta.');
    }
    if (typeof page.resetAt === 'number' && Number.isFinite(page.resetAt) && page.resetAt > localResetAt) {
      localResetAt = page.resetAt;
      await AsyncStorage.setItem(resetKey, String(localResetAt));
      merged = merged.filter((session) => session.updatedAt > localResetAt);
    }
    merged = mergeListeningSessions(merged, page.sessions);
    if (cursorIsAfter(page.cursor, nextCursor)) nextCursor = page.cursor;
    hasMore = page.hasMore && page.sessions.length > 0;
  }

  // Persist the records before advancing the cursor so interrupted syncs retry safely.
  await saveListeningSessions(source, source === 'youtube' ? accountId : undefined, merged);
  if (nextCursor) await AsyncStorage.setItem(key, JSON.stringify(nextCursor));
  return merged;
}

/** Clears listening summary locally and on the shared Google account so all devices reset. */
export async function resetAccountListeningSummary(
  accessToken: string,
  accountId: string,
  source: ListeningSource,
  resetAt = Date.now()
): Promise<void> {
  const safeResetAt = Math.max(1, Math.floor(resetAt));
  await AsyncStorage.setItem(resetAtKey(accountId, source), String(safeResetAt));
  await AsyncStorage.removeItem(cursorKey(accountId, source));
  await saveListeningSessions(source, source === 'youtube' ? accountId : undefined, []);
  await syncRequest<{ resetAt?: number }>(accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ source, resetSummary: true, resetAt: safeResetAt }),
  });
}

export async function syncAccountYouTubePreferences(
  accessToken: string,
  localPreferences: YouTubePreferencesSnapshot
): Promise<YouTubePreferencesSnapshot> {
  const result = await syncRequest<{ preferences?: YouTubePreferencesSnapshot }>(accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ preferences: localPreferences }),
  });
  const value = result.preferences;
  if (!value || !Array.isArray(value.hiddenChannelIds) || !Array.isArray(value.channelOrderIds)) {
    throw new Error('Google devolvió unas preferencias de YouTube incompletas.');
  }
  return {
    hiddenChannelIds: [...new Set(value.hiddenChannelIds.filter((id) => typeof id === 'string'))],
    hiddenPlaylistIds: Array.isArray(value.hiddenPlaylistIds)
      ? [...new Set(value.hiddenPlaylistIds.filter((id) => typeof id === 'string'))]
      : [],
    channelOrderIds: [...new Set(value.channelOrderIds.filter((id) => typeof id === 'string'))],
    playlistSortMode: value.playlistSortMode === 'random' ? 'random' : 'modified',
    updatedAt: Number.isFinite(value.updatedAt) ? value.updatedAt : 0,
  };
}

export async function syncAccountYouTubePlaylistVisibility(
  accessToken: string,
  playlistId: string,
  hidden: boolean,
  requestedAt = Date.now()
): Promise<YouTubePreferencesSnapshot> {
  const result = await syncRequest<{ preferences?: YouTubePreferencesSnapshot }>(accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ playlistVisibility: { playlistId, hidden, requestedAt } }),
  });
  const value = result.preferences;
  if (!value || !Array.isArray(value.hiddenChannelIds) || !Array.isArray(value.hiddenPlaylistIds) || !Array.isArray(value.channelOrderIds)) {
    throw new Error('Google devolvió unas preferencias de playlists incompletas.');
  }
  return {
    hiddenChannelIds: [...new Set(value.hiddenChannelIds.filter((id) => typeof id === 'string'))],
    hiddenPlaylistIds: [...new Set(value.hiddenPlaylistIds.filter((id) => typeof id === 'string'))],
    channelOrderIds: [...new Set(value.channelOrderIds.filter((id) => typeof id === 'string'))],
    playlistSortMode: value.playlistSortMode === 'random' ? 'random' : 'modified',
    updatedAt: Number.isFinite(value.updatedAt) ? value.updatedAt : 0,
  };
}

export async function syncAccountAppPreferences<T extends object>(
  accessToken: string,
  values: T,
  updatedAt: number
): Promise<{ values: T; updatedAt: number } | null> {
  const result = await syncRequest<{
    appPreferences?: { values?: unknown; updatedAt?: unknown } | null;
  }>(accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ appPreferences: { values, updatedAt } }),
  });
  const synced = result.appPreferences;
  if (!synced || !synced.values || typeof synced.values !== 'object' || Array.isArray(synced.values)) return null;
  const revision = Number(synced.updatedAt);
  if (!Number.isFinite(revision) || revision < 0) return null;
  return { values: synced.values as T, updatedAt: revision };
}
