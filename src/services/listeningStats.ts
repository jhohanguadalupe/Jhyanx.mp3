import AsyncStorage from '@react-native-async-storage/async-storage';

export type ListeningSource = 'local' | 'youtube';

export interface ListeningSessionRecord {
  id: string;
  source: ListeningSource;
  trackId: string;
  title: string;
  artist: string;
  imageUri?: string;
  channelId?: string;
  listenedMs: number;
  startedAt: number;
  updatedAt: number;
}

export interface ListeningSummaryArtist {
  name: string;
  listenedMs: number;
  imageUri?: string;
  channelId?: string;
}

export interface ListeningSummaryTrack {
  id: string;
  title: string;
  artist: string;
  listenedMs: number;
  imageUri?: string;
  channelId?: string;
}

export interface ListeningSummaryData {
  totalListenedMs: number;
  topArtists: ListeningSummaryArtist[];
  topTrack: ListeningSummaryTrack | null;
}

const LOCAL_STATS_KEY = '@jhyanx/listening/local_v1';
const YOUTUBE_STATS_KEY_PREFIX = '@jhyanx/listening/youtube_v1_';
const MAX_LISTENING_SESSIONS = 50_000;
const writesByKey = new Map<string, Promise<void>>();

export function getListeningStorageKey(source: ListeningSource, accountId?: string): string {
  if (source === 'local') return LOCAL_STATS_KEY;
  return `${YOUTUBE_STATS_KEY_PREFIX}${encodeURIComponent(accountId || 'guest')}`;
}

export function createListeningSessionId(source: ListeningSource): string {
  return `${source}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 11)}`;
}

export function normalizeListeningArtist(rawArtist: string, rawTitle = ''): string {
  let artist = rawArtist.trim();
  if (!artist || /^(unknown|unknown artist|desconocido|artista desconocido|n\/a)$/i.test(artist)) {
    const titleArtist = rawTitle.match(/^(.{1,60}?)\s+[–—-]\s+.{1,2}/);
    artist = titleArtist?.[1]?.trim() || 'Artista desconocido';
  }
  return artist
    .replace(/\s*[-–—]?\s*(?:official\s+artist\s+channel|official\s+channel|topic)$/i, '')
    .replace(/\s*vevo$/i, '')
    .replace(/\s+/g, ' ')
    .trim() || 'Artista desconocido';
}

/**
 * A track can list several performers in one metadata field. Treat commas as
 * artist separators for the summary while keeping the full list on the track.
 */
export function normalizeListeningArtists(rawArtists: string, rawTitle = ''): string[] {
  const parts = rawArtists.split(',').map((part) => part.trim()).filter(Boolean);
  const candidates = parts.length > 0 ? parts : [rawArtists];
  const seen = new Set<string>();
  const artists: string[] = [];
  for (const candidate of candidates) {
    const name = normalizeListeningArtist(candidate, rawTitle);
    const key = name.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    artists.push(name);
  }
  return artists.length > 0 ? artists : ['Artista desconocido'];
}

export function cleanListeningTitle(rawTitle: string, artist: string): string {
  const title = rawTitle.trim();
  const cleanArtist = normalizeListeningArtist(artist).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!cleanArtist || cleanArtist === 'Artista desconocido') return title || 'Canción desconocida';
  const leadingArtist = new RegExp(`^${cleanArtist}\\s*[|:–—-]\\s*`, 'i');
  const trailingArtist = new RegExp(`\\s*[|:–—-]\\s*${cleanArtist}$`, 'i');
  return title.replace(leadingArtist, '').replace(trailingArtist, '').trim() || title;
}

export async function loadListeningSessions(
  source: ListeningSource,
  accountId?: string
): Promise<ListeningSessionRecord[]> {
  const raw = await AsyncStorage.getItem(getListeningStorageKey(source, accountId));
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isListeningSessionRecord).slice(-MAX_LISTENING_SESSIONS);
  } catch {
    return [];
  }
}

export async function saveListeningSessions(
  source: ListeningSource,
  accountId: string | undefined,
  sessions: ListeningSessionRecord[]
): Promise<void> {
  const key = getListeningStorageKey(source, accountId);
  const previousWrite = writesByKey.get(key) || Promise.resolve();
  const nextWrite = previousWrite.catch(() => {}).then(async () => {
    await AsyncStorage.setItem(
      key,
      JSON.stringify(sessions.slice(-MAX_LISTENING_SESSIONS))
    );
  });
  writesByKey.set(key, nextWrite);
  try {
    await nextWrite;
  } finally {
    if (writesByKey.get(key) === nextWrite) writesByKey.delete(key);
  }
}

export async function upsertListeningSession(
  session: ListeningSessionRecord,
  accountId?: string
): Promise<void> {
  const key = getListeningStorageKey(session.source, accountId);
  const previousWrite = writesByKey.get(key) || Promise.resolve();
  const nextWrite = previousWrite.catch(() => {}).then(async () => {
    const raw = await AsyncStorage.getItem(key);
    let records: ListeningSessionRecord[] = [];
    if (raw) {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) records = parsed.filter(isListeningSessionRecord);
      } catch {
        records = [];
      }
    }
    const index = records.findIndex((record) => record.id === session.id);
    if (index >= 0) records[index] = session;
    else records.push(session);
    await AsyncStorage.setItem(key, JSON.stringify(records.slice(-MAX_LISTENING_SESSIONS)));
  });
  writesByKey.set(key, nextWrite);
  try {
    await nextWrite;
  } finally {
    if (writesByKey.get(key) === nextWrite) writesByKey.delete(key);
  }
}

export function mergeListeningSessions(
  first: ListeningSessionRecord[],
  second: ListeningSessionRecord[]
): ListeningSessionRecord[] {
  const byId = new Map<string, ListeningSessionRecord>();
  for (const record of [...first, ...second]) {
    const current = byId.get(record.id);
    if (!current || record.updatedAt >= current.updatedAt) byId.set(record.id, record);
  }
  return Array.from(byId.values())
    .sort((a, b) => a.startedAt - b.startedAt)
    .slice(-MAX_LISTENING_SESSIONS);
}

export function buildListeningSummary(
  sessions: ListeningSessionRecord[],
  sinceTimestamp?: number
): ListeningSummaryData {
  const eligible = sessions.filter(
    (session) => session.listenedMs > 0 &&
      (sinceTimestamp === undefined || session.startedAt >= sinceTimestamp)
  );
  const artists = new Map<string, ListeningSummaryArtist>();
  const tracks = new Map<string, ListeningSummaryTrack>();
  let totalListenedMs = 0;

  for (const session of eligible) {
    totalListenedMs += session.listenedMs;
    const artistNames = normalizeListeningArtists(session.artist, session.title);
    for (const artistName of artistNames) {
      const artistKey = artistName.toLocaleLowerCase();
      const artist = artists.get(artistKey) || {
        name: artistName,
        listenedMs: 0,
        imageUri: session.imageUri,
        channelId: artistNames.length === 1 ? session.channelId : undefined,
      };
      artist.listenedMs += session.listenedMs;
      if (!artist.imageUri && session.imageUri) artist.imageUri = session.imageUri;
      if (artistNames.length === 1 && !artist.channelId && session.channelId) {
        artist.channelId = session.channelId;
      }
      artists.set(artistKey, artist);
    }

    const trackArtist = artistNames.join(', ');
    const trackArtistKey = trackArtist.toLocaleLowerCase();
    const title = cleanListeningTitle(session.title, trackArtist);
    const trackKey = `${title.toLocaleLowerCase()}\u0000${trackArtistKey}`;
    const track = tracks.get(trackKey) || {
      id: session.trackId,
      title,
      artist: trackArtist,
      listenedMs: 0,
      imageUri: session.imageUri,
      channelId: session.channelId,
    };
    track.listenedMs += session.listenedMs;
    if (!track.imageUri && session.imageUri) track.imageUri = session.imageUri;
    if (!track.channelId && session.channelId) track.channelId = session.channelId;
    tracks.set(trackKey, track);
  }

  return {
    totalListenedMs,
    topArtists: Array.from(artists.values())
      .sort((a, b) => b.listenedMs - a.listenedMs)
      .slice(0, 5),
    topTrack: Array.from(tracks.values()).sort((a, b) => b.listenedMs - a.listenedMs)[0] || null,
  };
}

function isListeningSessionRecord(value: unknown): value is ListeningSessionRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Partial<ListeningSessionRecord>;
  return typeof record.id === 'string' &&
    (record.source === 'local' || record.source === 'youtube') &&
    typeof record.trackId === 'string' &&
    typeof record.title === 'string' &&
    typeof record.artist === 'string' &&
    typeof record.listenedMs === 'number' && Number.isFinite(record.listenedMs) &&
    typeof record.startedAt === 'number' && Number.isFinite(record.startedAt) &&
    typeof record.updatedAt === 'number' && Number.isFinite(record.updatedAt);
}
