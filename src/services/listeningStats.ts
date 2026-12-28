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
  durationMs?: number;
  completed?: boolean;
  playCounted?: boolean;
  startedAt: number;
  updatedAt: number;
  /** Server-assigned revision used to avoid re-uploading an unchanged session. */
  syncRevision?: number;
  /** Server timestamp for detecting local edits to an already synced session. */
  syncUpdatedAt?: number;
}

export const LISTENING_PLAY_THRESHOLD_MS = 45_000;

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
  playCount: number;
  imageUri?: string;
  channelId?: string;
}

export interface ListeningSummaryData {
  totalListenedMs: number;
  topArtists: ListeningSummaryArtist[];
  topTrack: ListeningSummaryTrack | null;
  topTracks: ListeningSummaryTrack[];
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
  const suffixPattern = /\s*[-–—]?\s*(?:official\s+artist\s+channel|official\s+channel|official|oficial|m[uú]sica|music|vevo|topic)$/i;
  let normalized = artist;
  while (suffixPattern.test(normalized)) {
    const stripped = normalized.replace(suffixPattern, '').trim();
    if (stripped.replace(/\s+/g, '').length < 3) break;
    normalized = stripped;
  }
  return normalized.replace(/\s+/g, ' ').trim() || 'Artista desconocido';
}

function splitArtistList(value: string): string[] {
  return value
    .split(/\s*(?:,|;|\s+[&x]\s+)\s*/i)
    .map((part) => part.trim())
    .filter(Boolean);
}

function cleanArtistCandidate(value: string): string {
  if (/(?:\.{3,}|…+)\s*$/u.test(value.trim())) return '';
  return value
    .replace(/\s+(?:official\s+music\s+video|official\s+video|video\s+oficial|audio\s+oficial)\s*$/i, '')
    .trim();
}

/**
 * Read collaborators only from explicit feature markers or from a comma
 * separated title segment that repeats an artist already present in metadata.
 * This avoids treating arbitrary title words as performer names.
 */
function artistsMentionedInTitle(rawTitle: string, knownArtists: string[]): string[] {
  const title = rawTitle.trim();
  if (!title) return [];
  const candidates: Array<{ names: string[]; explicitFeature: boolean }> = [];
  const feature = title.match(/\b(?:feat(?:uring)?\.?|ft\.?)\s+(.+?)(?=\s*(?:[|–—-]\s*|\(|\[)|$)/i);
  if (feature?.[1]) candidates.push({ names: splitArtistList(feature[1]), explicitFeature: true });

  const segments = title.split(/\s+[|–—-]\s+/).map((part) => part.trim());
  for (const segment of segments) {
    if (!segment.includes(',')) continue;
    const names = splitArtistList(segment);
    if (names.length > 1) candidates.push({ names, explicitFeature: false });
  }

  const known = new Set(knownArtists.map((name) => normalizeListeningArtist(name).toLocaleLowerCase()));
  const result: string[] = [];
  for (const candidate of candidates) {
    const { names } = candidate;
    const normalized = names.map((name) => normalizeListeningArtist(cleanArtistCandidate(name)));
    const normalizedKeys = normalized.map((name) => name.toLocaleLowerCase());
    const explicitlyAnchored = normalizedKeys.some((name) => known.has(name));
    if (!explicitlyAnchored && !candidate.explicitFeature) continue;
    for (const name of normalized) {
      if (name && name !== 'Artista desconocido') result.push(name);
    }
  }
  return result;
}

/**
 * A track can list several performers in one metadata field. Treat commas as
 * artist separators for the summary while keeping the full list on the track.
 */
export function normalizeListeningArtists(rawArtists: string, rawTitle = ''): string[] {
  const parts = splitArtistList(rawArtists);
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
  for (const name of artistsMentionedInTitle(rawTitle, artists)) {
    const key = normalizeListeningArtist(name).toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    artists.push(name);
  }
  return artists.length > 0 ? artists : ['Artista desconocido'];
}

export function cleanListeningTitle(rawTitle: string, artist: string): string {
  const originalTitle = rawTitle.trim();
  let title = originalTitle;
  const artistNames = normalizeListeningArtists(artist)
    .filter((name) => name !== 'Artista desconocido')
    .sort((a, b) => b.length - a.length);
  const knownArtists = new Set(artistNames.map((name) => name.toLocaleLowerCase()));
  const knownArtistKeys = new Set(artistNames.map(getArtistIdentityKey));
  const titleParts = title.split(/\s+[|–—-]\s+/);
  const leadingCredits = splitArtistList(titleParts[0] || '');
  if (
    titleParts.length > 1 &&
    leadingCredits.some((candidate) => knownArtistKeys.has(getArtistIdentityKey(candidate)))
  ) {
    title = titleParts.slice(1).join(' - ').trim();
  }

  const possibleCredits = titleParts[titleParts.length - 1] || '';
  const creditNames = possibleCredits.includes(',') ? splitArtistList(possibleCredits) : [];
  if (titleParts.length > 1 && creditNames.length > 1 && creditNames.every((name) =>
    knownArtists.has(normalizeListeningArtist(name).toLocaleLowerCase())
  )) {
    title = titleParts.slice(0, -1).join(' - ').trim();
  }
  for (const artistName of artistNames) {
    const escaped = artistName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    title = title
      .replace(new RegExp(`^${escaped}\\s*[|:–—-]\\s*`, 'i'), '')
      .replace(new RegExp(`\\s*[|:–—-]\\s*${escaped}$`, 'i'), '')
      .trim();
  }
  return title || originalTitle || 'Canción desconocida';
}

function getArtistIdentityKey(value: string): string {
  return normalizeListeningArtist(value)
    .toLocaleLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function choosePreferredArtistName(first: string, firstMs: number, second: string, secondMs: number): string {
  if (firstMs !== secondMs) return firstMs > secondMs ? first : second;
  if (first.length !== second.length) return first.length > second.length ? first : second;
  const firstUpper = first === first.toLocaleUpperCase();
  const secondUpper = second === second.toLocaleUpperCase();
  if (firstUpper !== secondUpper) return firstUpper ? second : first;
  return first;
}

function mergeSimilarSummaryArtists(
  rawArtists: Map<string, ListeningSummaryArtist>,
  channelIdsByKey: Map<string, Set<string>>
): ListeningSummaryArtist[] {
  const entries = Array.from(rawArtists.entries()).map(([key, artist]) => ({
    key,
    artist: { ...artist },
    channels: new Set(channelIdsByKey.get(key) || []),
  }));
  // Process longer/more listened entries first so canonical names like "Rusherking" absorb shorter variants like "RUSHER".
  entries.sort((a, b) => b.artist.listenedMs - a.artist.listenedMs || b.key.length - a.key.length);

  const merged: typeof entries = [];
  for (const entry of entries) {
    const match = merged.find((target) => {
      for (const ch of entry.channels) {
        if (target.channels.has(ch)) return true;
      }
      if (entry.key.length >= 5 && target.key.length >= 5) {
        return target.key.startsWith(entry.key) || entry.key.startsWith(target.key);
      }
      return false;
    });

    if (!match) {
      merged.push(entry);
      continue;
    }

    match.artist.name = choosePreferredArtistName(
      match.artist.name,
      match.artist.listenedMs,
      entry.artist.name,
      entry.artist.listenedMs
    );
    match.artist.listenedMs += entry.artist.listenedMs;
    if (!match.artist.imageUri && entry.artist.imageUri) match.artist.imageUri = entry.artist.imageUri;
    if (!match.artist.channelId && entry.artist.channelId) match.artist.channelId = entry.artist.channelId;
    for (const ch of entry.channels) match.channels.add(ch);
  }

  return merged.map((item) => item.artist);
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
  const channelIdsByArtistKey = new Map<string, Set<string>>();
  const tracks = new Map<string, ListeningSummaryTrack>();
  let totalListenedMs = 0;

  for (const session of eligible) {
    totalListenedMs += session.listenedMs;
    const artistNames = normalizeListeningArtists(session.artist, session.title);
    for (const artistName of artistNames) {
      const artistKey = getArtistIdentityKey(artistName) || artistName.toLocaleLowerCase();
      const artist = artists.get(artistKey) || {
        name: artistName,
        listenedMs: 0,
        imageUri: session.imageUri,
        channelId: artistNames.length === 1 ? session.channelId : undefined,
      };
      artist.listenedMs += session.listenedMs;
      if (!artist.imageUri && session.imageUri) artist.imageUri = session.imageUri;
      if (artistNames.length === 1 && session.channelId) {
        if (!artist.channelId) artist.channelId = session.channelId;
        const channels = channelIdsByArtistKey.get(artistKey) || new Set<string>();
        channels.add(session.channelId);
        channelIdsByArtistKey.set(artistKey, channels);
      }
      artists.set(artistKey, artist);
    }

    const trackArtist = artistNames.join(', ');
    const trackArtistKey = artistNames
      .map((name) => getArtistIdentityKey(name) || name.toLocaleLowerCase())
      .sort()
      .join(', ');
    const title = cleanListeningTitle(session.title, trackArtist);
    const trackKey = `${title.toLocaleLowerCase()}\u0000${trackArtistKey}`;
    const track = tracks.get(trackKey) || {
      id: session.trackId,
      title,
      artist: trackArtist,
      listenedMs: 0,
      playCount: 0,
      imageUri: session.imageUri,
      channelId: session.channelId,
    };
    track.listenedMs += session.listenedMs;
    if (isCountedListeningPlay(session)) track.playCount += 1;
    if (!track.imageUri && session.imageUri) track.imageUri = session.imageUri;
    if (!track.channelId && session.channelId) track.channelId = session.channelId;
    tracks.set(trackKey, track);
  }

  const topTracks = Array.from(tracks.values())
    .filter((track) => track.playCount > 0)
    .sort((a, b) => b.playCount - a.playCount || b.listenedMs - a.listenedMs)
    .slice(0, 5);

  const mergedArtists = mergeSimilarSummaryArtists(artists, channelIdsByArtistKey)
    .sort((a, b) => b.listenedMs - a.listenedMs)
    .slice(0, 5);

  return {
    totalListenedMs,
    topArtists: mergedArtists,
    topTrack: topTracks[0] || null,
    topTracks,
  };
}

function isCountedListeningPlay(session: ListeningSessionRecord): boolean {
  if (session.playCounted === true) return true;
  if (session.playCounted === false) return false;
  if (session.listenedMs >= LISTENING_PLAY_THRESHOLD_MS) return true;

  // For a sub-45-second track, a completed listen counts if at least half of
  // its known duration was actually played. This keeps a brief preview from
  // becoming a play while allowing short songs to appear in the summary.
  return Boolean(
    session.completed &&
    session.durationMs &&
    session.durationMs < LISTENING_PLAY_THRESHOLD_MS &&
    session.listenedMs >= session.durationMs * 0.5
  );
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
    (record.durationMs === undefined || (typeof record.durationMs === 'number' && Number.isFinite(record.durationMs))) &&
    (record.completed === undefined || typeof record.completed === 'boolean') &&
    (record.playCounted === undefined || typeof record.playCounted === 'boolean') &&
    typeof record.startedAt === 'number' && Number.isFinite(record.startedAt) &&
    typeof record.updatedAt === 'number' && Number.isFinite(record.updatedAt);
}
