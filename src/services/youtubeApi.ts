export interface GoogleUserProfile {
  id: string;
  name: string;
  email?: string;
  picture?: string;
}

export interface YouTubeVideoItem {
  id: string;
  title: string;
  channelTitle: string;
  channelId?: string;
  categoryId?: string;
  isMusic?: boolean;
  publishedAt?: string;
  viewCount?: number;
  durationSeconds?: number;
  isShort?: boolean;
  thumbnailUrl: string;
  url: string;
  embedUrl: string;
}

export interface YouTubePlaylistItem {
  id: string;
  title: string;
  itemCount: number;
  thumbnailUrl: string;
  url: string;
  embedUrl: string;
}

export interface YouTubeSubscriptionItem {
  id: string;
  channelId: string;
  title: string;
  thumbnailUrl: string;
  url: string;
  isMusicChannel?: boolean;
  uploadsPlaylistId?: string;
}

export interface YouTubeArtistMusicPage {
  videos: YouTubeVideoItem[];
  nextPageToken: string | null;
}

const NON_MUSIC_CHANNEL_NAME_RE =
  /(?:enchufe\s*(?:plus|tv)|\b(tv|plus|gaming|gameplay|anime|manga|vlog|shorts|sketch|comedy|podcast|news|asmr|react|clips|lat hd|dross|dalto)\b)/i;

const MUSIC_SUBGENRE_TOPIC_RE =
  /(?:_music|reggaeton|singing|musician|rhythm_and_blues|hip_hop|trap|rap|pop_music|latin_music|rock_music|electronic_music|jazz|folk_music|country_music|classical_music|music_of_latin_america)/i;

const NON_MUSIC_TOPIC_RE =
  /(?:video_game|gaming|anime|animation|television|film|humor|comedy|technology|software|lifestyle|asmr|sports|food|news|politics|society|knowledge)/i;

const NON_SONG_TITLE_RE =
  /(megamix|opening|ending|theme song|1 hora|1 hour|2 horas|doble chileno|tributo|parodia|karaoke|reaction|reacci[oó]n|entrevista|interview|podcast|trailer|teaser|making of|vlog|detr[aá]s de|behind the scenes|concierto completo|en vivo completo)/i;

const SPAM_COVER_CHANNEL_RE = /\b(covers duo|karaoke|parodia|doble|tributo)\b/i;
const MIN_MUSIC_DURATION_SECONDS = 90;
const YOUTUBE_SHORT_MARKER_RE = /(?:#shorts?\b|\byoutube(?:-nocookie)?\.com\/shorts\/|\bshorts?\s*(?:video|clip)\b)/i;

export function isYouTubeShortVideo(video: Partial<YouTubeVideoItem> & { description?: string }): boolean {
  return video.isShort === true || YOUTUBE_SHORT_MARKER_RE.test(
    `${video.title || ''} ${video.description || ''} ${video.url || ''} ${video.embedUrl || ''}`
  );
}

function isShortFormat(
  title: string,
  description: string,
  thumbnails: Record<string, { url?: string; width?: number; height?: number }> | undefined,
  durationSeconds?: number
): boolean {
  if (YOUTUBE_SHORT_MARKER_RE.test(`${title} ${description}`)) return true;
  if (!durationSeconds || durationSeconds > 180) return false;
  return Object.values(thumbnails || {}).some((thumbnail) =>
    Boolean(thumbnail.width && thumbnail.height && thumbnail.height > thumbnail.width * 1.08)
  );
}

async function filterShortYouTubeVideos(
  accessToken: string,
  candidates: YouTubeVideoItem[]
): Promise<YouTubeVideoItem[]> {
  if (candidates.length === 0) return [];
  const details = new Map<string, { title: string; description: string; thumbnails: any; durationSeconds: number }>();
  for (let offset = 0; offset < candidates.length; offset += 50) {
    const ids = candidates.slice(offset, offset + 50).map((candidate) => candidate.id);
    try {
      const response = await fetchJsonWithAuth(
        `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails&id=${encodeURIComponent(ids.join(','))}`,
        accessToken
      );
      for (const item of response.items || []) {
        details.set(item.id, {
          title: item.snippet?.title || '',
          description: item.snippet?.description || '',
          thumbnails: item.snippet?.thumbnails,
          durationSeconds: parseIsoDurationSeconds(item.contentDetails?.duration),
        });
      }
    } catch {
      // Keep known non-Short results if YouTube temporarily rejects enrichment.
    }
  }
  return candidates
    .map((candidate) => {
      const metadata = details.get(candidate.id);
      if (!metadata) return candidate;
      return {
        ...candidate,
        title: metadata.title || candidate.title,
        durationSeconds: metadata.durationSeconds || candidate.durationSeconds,
        isShort: isShortFormat(metadata.title || candidate.title, metadata.description, metadata.thumbnails, metadata.durationSeconds),
      };
    })
    .filter((candidate) => !isYouTubeShortVideo(candidate));
}

function parseIsoDurationSeconds(iso?: string): number {
  if (!iso) return 0;
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(iso);
  if (!match) return 0;
  const hours = Number(match[1] || 0);
  const mins = Number(match[2] || 0);
  const secs = Number(match[3] || 0);
  return hours * 3600 + mins * 60 + secs;
}

function isMusicTopicSet(topics: string[] = [], title = ''): boolean {
  if (NON_MUSIC_CHANNEL_NAME_RE.test(title)) {
    return false;
  }
  if (/ - Topic$/i.test(title) || /VEVO$/i.test(title)) {
    return true;
  }
  const hasSubgenre = topics.some((t) => MUSIC_SUBGENRE_TOPIC_RE.test(t));
  const hasNonMusic = topics.some((t) => NON_MUSIC_TOPIC_RE.test(t));
  if (hasSubgenre && !hasNonMusic) {
    return true;
  }
  const hasGenericMusic = topics.some((t) => /\/wiki\/Music$/i.test(t));
  if (hasGenericMusic && !hasNonMusic) {
    return true;
  }
  return false;
}

function pickThumbnail(thumbnails: Record<string, { url?: string }> | undefined): string {
  return (
    thumbnails?.high?.url ||
    thumbnails?.medium?.url ||
    thumbnails?.default?.url ||
    ''
  );
}

function buildVideoUrls(videoId: string, listId?: string) {
  const listParam = listId ? `&list=${encodeURIComponent(listId)}` : '';
  return {
    url: listId
      ? `https://www.youtube.com/watch?v=${videoId}&list=${listId}`
      : `https://www.youtube.com/watch?v=${videoId}`,
    embedUrl: `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?playsinline=1&rel=0&enablejsapi=1${listParam}&origin=https://com.pulsebeat.personalplayer`,
  };
}

async function fetchJsonWithAuth(url: string, accessToken: string) {
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    if (res.status === 401) {
      throw new Error('SESSION_EXPIRED');
    }
    throw new Error(
      `Error ${res.status} al consultar YouTube API${errBody ? `: ${errBody.slice(0, 140)}` : ''}`
    );
  }
  return res.json();
}

async function mutateYouTubeApi(
  url: string,
  accessToken: string,
  method: 'POST' | 'DELETE',
  body?: Record<string, unknown>
): Promise<any> {
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    const errorBody = await response.text().catch(() => '');
    if (response.status === 401) throw new Error('SESSION_EXPIRED');
    throw new Error(
      `Error ${response.status} al actualizar YouTube${errorBody ? `: ${errorBody.slice(0, 180)}` : ''}`
    );
  }
  if (response.status === 204 || response.status === 205) return null;
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

export type YouTubeVideoRating = 'like' | 'dislike' | 'none';

export async function fetchYouTubeVideoRating(
  accessToken: string,
  videoId: string
): Promise<YouTubeVideoRating> {
  const data = await fetchJsonWithAuth(
    `https://www.googleapis.com/youtube/v3/videos/getRating?id=${encodeURIComponent(videoId)}`,
    accessToken
  );
  const rating = data.items?.find((item: any) => item.videoId === videoId)?.rating;
  return rating === 'like' || rating === 'dislike' ? rating : 'none';
}

export async function rateYouTubeVideo(
  accessToken: string,
  videoId: string,
  rating: YouTubeVideoRating
): Promise<void> {
  await mutateYouTubeApi(
    `https://www.googleapis.com/youtube/v3/videos/rate?id=${encodeURIComponent(videoId)}&rating=${rating}`,
    accessToken,
    'POST'
  );
}

export async function subscribeToYouTubeChannel(
  accessToken: string,
  channelId: string
): Promise<void> {
  await mutateYouTubeApi(
    'https://www.googleapis.com/youtube/v3/subscriptions?part=snippet',
    accessToken,
    'POST',
    { snippet: { resourceId: { kind: 'youtube#channel', channelId } } }
  );
}

export async function unsubscribeFromYouTubeChannel(
  accessToken: string,
  subscriptionId: string
): Promise<void> {
  await mutateYouTubeApi(
    `https://www.googleapis.com/youtube/v3/subscriptions?id=${encodeURIComponent(subscriptionId)}`,
    accessToken,
    'DELETE'
  );
}

export async function fetchGoogleUserProfile(
  accessToken: string
): Promise<GoogleUserProfile> {
  const data = await fetchJsonWithAuth(
    'https://www.googleapis.com/oauth2/v2/userinfo',
    accessToken
  );
  return {
    id: data.id || 'google-user',
    name: data.name || 'Usuario Google',
    email: data.email,
    picture: data.picture,
  };
}

export async function fetchYouTubeLikedVideos(
  accessToken: string
): Promise<YouTubeVideoItem[]> {
  const data = await fetchJsonWithAuth(
    'https://www.googleapis.com/youtube/v3/videos?part=snippet,topicDetails,contentDetails&myRating=like&maxResults=50',
    accessToken
  );
  const items: any[] = data.items || [];
  return items.map((item) => {
    const categoryId = item.snippet?.categoryId;
    const channelTitle = item.snippet?.channelTitle || 'YouTube';
    const title = item.snippet?.title || 'Video sin título';
    const description = item.snippet?.description || '';
    const durationSeconds = parseIsoDurationSeconds(item.contentDetails?.duration);
    const isShort = isShortFormat(title, description, item.snippet?.thumbnails, durationSeconds);
    const topics: string[] = item.topicDetails?.topicCategories || [];
    const hasNonMusicTopic = topics.some((t) => NON_MUSIC_TOPIC_RE.test(t));
    const looksMusic =
      categoryId === '10' ||
      / - Topic$/i.test(channelTitle) ||
      (/VEVO$/i.test(channelTitle) && !hasNonMusicTopic) ||
      (/(official music video|official audio|lyric video)/i.test(title) &&
        !hasNonMusicTopic);
    const urls = buildVideoUrls(item.id);
    return {
      id: item.id,
      title,
      channelTitle,
      channelId: item.snippet?.channelId,
      categoryId,
      isMusic: looksMusic && !NON_MUSIC_CHANNEL_NAME_RE.test(channelTitle),
      isShort,
      durationSeconds,
      thumbnailUrl: pickThumbnail(item.snippet?.thumbnails),
      ...urls,
    };
  }).filter((video: YouTubeVideoItem) => !isYouTubeShortVideo(video));
}

export async function fetchYouTubePlaylists(
  accessToken: string
): Promise<YouTubePlaylistItem[]> {
  const data = await fetchJsonWithAuth(
    'https://www.googleapis.com/youtube/v3/playlists?part=snippet,contentDetails&mine=true&maxResults=25',
    accessToken
  );
  const items: any[] = data.items || [];
  return items.map((item) => ({
    id: item.id,
    title: item.snippet?.title || 'Playlist',
    itemCount: item.contentDetails?.itemCount ?? 0,
    thumbnailUrl: pickThumbnail(item.snippet?.thumbnails),
    url: `https://www.youtube.com/playlist?list=${item.id}`,
    embedUrl: `https://www.youtube.com/embed/videoseries?list=${encodeURIComponent(item.id)}&playsinline=1&origin=https://com.pulsebeat.personalplayer`,
  }));
}

export async function fetchYouTubePlaylistVideos(
  accessToken: string,
  playlistId: string
): Promise<YouTubeVideoItem[]> {
  const data = await fetchJsonWithAuth(
    `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&maxResults=30&playlistId=${encodeURIComponent(playlistId)}`,
    accessToken
  );
  const items: any[] = data.items || [];
  const candidates = items
    .map((item): YouTubeVideoItem | null => {
      const videoId = item.snippet?.resourceId?.videoId;
      if (!videoId) return null;
      const urls = buildVideoUrls(videoId, playlistId);
      return {
        id: videoId,
        title: item.snippet?.title || 'Video',
        isShort: isShortFormat(item.snippet?.title || '', item.snippet?.description || '', item.snippet?.thumbnails),
        channelTitle:
          item.snippet?.videoOwnerChannelTitle ||
          item.snippet?.channelTitle ||
          'YouTube',
        channelId: item.snippet?.videoOwnerChannelId || item.snippet?.channelId,
        isMusic: true,
        thumbnailUrl: pickThumbnail(item.snippet?.thumbnails),
        ...urls,
      };
    })
    .filter((x): x is YouTubeVideoItem => Boolean(x));
  return filterShortYouTubeVideos(accessToken, candidates);
}

export async function fetchYouTubeArtistMusicPage(
  accessToken: string,
  uploadsPlaylistId: string,
  pageToken?: string | null
): Promise<YouTubeArtistMusicPage> {
  const pageParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
  const data = await fetchJsonWithAuth(
    `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&maxResults=50&playlistId=${encodeURIComponent(uploadsPlaylistId)}${pageParam}`,
    accessToken
  );
  const candidates: YouTubeVideoItem[] = (data.items || [])
    .map((item: any): YouTubeVideoItem | null => {
      const videoId = item.snippet?.resourceId?.videoId;
      if (!videoId) return null;
      return {
        id: videoId,
        title: item.snippet?.title || 'Video',
        channelTitle:
          item.snippet?.videoOwnerChannelTitle ||
          item.snippet?.channelTitle ||
          'YouTube',
        channelId: item.snippet?.videoOwnerChannelId || item.snippet?.channelId,
        isMusic: true,
        thumbnailUrl: pickThumbnail(item.snippet?.thumbnails),
        ...buildVideoUrls(videoId, uploadsPlaylistId),
      };
    })
    .filter((video: YouTubeVideoItem | null): video is YouTubeVideoItem => Boolean(video));
  const videos = await filterYouTubeMusicSongs(accessToken, candidates, null);
  return {
    videos,
    nextPageToken: data.nextPageToken || null,
  };
}

export async function fetchYouTubeSubscriptions(
  accessToken: string
): Promise<YouTubeSubscriptionItem[]> {
  const items: any[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({ part: 'snippet', mine: 'true', maxResults: '50' });
    if (pageToken) params.set('pageToken', pageToken);
    const data = await fetchJsonWithAuth(
      `https://www.googleapis.com/youtube/v3/subscriptions?${params.toString()}`,
      accessToken
    );
    items.push(...(data.items || []));
    pageToken = data.nextPageToken || undefined;
  } while (pageToken);

  const baseSubs: YouTubeSubscriptionItem[] = items.map((item) => {
    const channelId = item.snippet?.resourceId?.channelId || item.id;
    return {
      id: item.id,
      channelId,
      title: item.snippet?.title || 'Canal',
      thumbnailUrl: pickThumbnail(item.snippet?.thumbnails),
      url: `https://www.youtube.com/channel/${channelId}`,
    };
  });

  if (baseSubs.length === 0) return baseSubs;

  // Enrich channel metadata in batches of 50, the YouTube API limit.
  try {
    const chMap = new Map<
      string,
      { isMusicChannel: boolean; uploadsPlaylistId?: string }
    >();
    for (let offset = 0; offset < baseSubs.length; offset += 50) {
      const batch = baseSubs.slice(offset, offset + 50);
      const idsParam = batch.map((s) => s.channelId).join(',');
      const chData = await fetchJsonWithAuth(
        `https://www.googleapis.com/youtube/v3/channels?part=topicDetails,contentDetails,snippet&id=${encodeURIComponent(idsParam)}`,
        accessToken
      );
      for (const ch of chData.items || []) {
        const topics: string[] = ch.topicDetails?.topicCategories || [];
        const title: string = ch.snippet?.title || '';
        const uploadsPlaylistId: string | undefined =
          ch.contentDetails?.relatedPlaylists?.uploads;
        chMap.set(ch.id, {
          isMusicChannel: isMusicTopicSet(topics, title),
          uploadsPlaylistId,
        });
      }
    }
    return baseSubs.map((sub) => {
      const extra = chMap.get(sub.channelId);
      return {
        ...sub,
        isMusicChannel: extra?.isMusicChannel ?? false,
        uploadsPlaylistId: extra?.uploadsPlaylistId,
      };
    });
  } catch {
    return baseSubs;
  }
}

/** Returns true only for channels that YouTube classified as music channels. */
export function isYouTubeMusicSubscription(
  subscription: YouTubeSubscriptionItem
): boolean {
  const title = subscription.title || '';
  if (NON_MUSIC_CHANNEL_NAME_RE.test(title)) return false;
  if (subscription.isMusicChannel !== undefined) {
    return subscription.isMusicChannel;
  }
  // Conservative fallback for the rare case channel enrichment failed.
  return /(?:- Topic$|VEVO$|\b(?:music|musica|música|records|recordings)\b)/i.test(title);
}

export async function searchYouTubeMusic(
  accessToken: string,
  query: string,
  maxResults = 20
): Promise<YouTubeVideoItem[]> {
  const data = await fetchJsonWithAuth(
    `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=${maxResults}&q=${encodeURIComponent(query)}`,
    accessToken
  );
  const items: any[] = data.items || [];
  const candidates = items
    .map((item): YouTubeVideoItem | null => {
      const videoId = item.id?.videoId;
      if (!videoId) return null;
      const urls = buildVideoUrls(videoId);
      return {
        id: videoId,
        title: item.snippet?.title || 'Pista',
        isShort: isShortFormat(item.snippet?.title || '', item.snippet?.description || '', item.snippet?.thumbnails),
        channelTitle: item.snippet?.channelTitle || 'YouTube Music',
        channelId: item.snippet?.channelId,
        isMusic: true,
        thumbnailUrl: pickThumbnail(item.snippet?.thumbnails),
        ...urls,
      };
    })
    .filter((x): x is YouTubeVideoItem => Boolean(x));
  return filterShortYouTubeVideos(accessToken, candidates);
}

/** Finds a channel avatar only when YouTube's channel title closely matches the artist. */
export async function searchYouTubeArtistChannelAvatar(
  accessToken: string,
  artistName: string
): Promise<string | null> {
  const artistKey = normalizeChannelArtistName(artistName);
  if (!artistKey) return null;
  const params = new URLSearchParams({
    part: 'snippet',
    type: 'channel',
    maxResults: '5',
    q: artistName,
  });
  const data = await fetchJsonWithAuth(
    `https://www.googleapis.com/youtube/v3/search?${params.toString()}`,
    accessToken
  );
  const candidates: Array<{ title: string; avatar: string }> = (data.items || [])
    .map((item: any) => ({
      title: String(item.snippet?.channelTitle || item.snippet?.title || ''),
      avatar: pickThumbnail(item.snippet?.thumbnails),
    }))
    .filter((item: { title: string; avatar: string }) => item.title && item.avatar);
  const exact = candidates.find((candidate) => {
    const channelKey = normalizeChannelArtistName(candidate.title);
    return channelKey === artistKey ||
      (channelKey.length >= 4 && artistKey.length >= 4 &&
        (channelKey.startsWith(artistKey) || artistKey.startsWith(channelKey)));
  });
  return exact?.avatar || null;
}

/** Resolves channel profile photos for already-known YouTube channel IDs. */
export async function fetchYouTubeChannelAvatars(
  accessToken: string,
  channelIds: string[]
): Promise<Record<string, string>> {
  const uniqueIds = Array.from(new Set(channelIds.filter(Boolean)));
  const avatars: Record<string, string> = {};
  for (let offset = 0; offset < uniqueIds.length; offset += 50) {
    const batch = uniqueIds.slice(offset, offset + 50);
    const params = new URLSearchParams({
      part: 'snippet',
      id: batch.join(','),
      maxResults: String(batch.length),
    });
    const data = await fetchJsonWithAuth(
      `https://www.googleapis.com/youtube/v3/channels?${params.toString()}`,
      accessToken
    );
    for (const item of data.items || []) {
      const channelId = String(item.id || '');
      const avatar = pickThumbnail(item.snippet?.thumbnails);
      if (channelId && avatar) avatars[channelId] = avatar;
    }
  }
  return avatars;
}

function normalizeChannelArtistName(value: string): string {
  return value
    .toLocaleLowerCase()
    .replace(/\b(?:official|music|channel|topic|vevo)\b/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .trim();
}

async function fetchPopularMusicVideos(accessToken: string): Promise<YouTubeVideoItem[]> {
  const videos: YouTubeVideoItem[] = [];
  let pageToken: string | undefined;
  // These chart pages broaden discovery beyond channels the user follows.
  for (let page = 0; page < 3; page += 1) {
    try {
      const pageParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
      const data = await fetchJsonWithAuth(
        `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,statistics&chart=mostPopular&regionCode=PE&videoCategoryId=10&maxResults=50${pageParam}`,
        accessToken
      );
      for (const item of data.items || []) {
        const title: string = item.snippet?.title || '';
        const description: string = item.snippet?.description || '';
        const channelTitle: string = item.snippet?.channelTitle || '';
        const seconds = parseIsoDurationSeconds(item.contentDetails?.duration);
        const isShort = isShortFormat(title, description, item.snippet?.thumbnails, seconds);
        if (isShort || item.snippet?.categoryId !== '10' || seconds < MIN_MUSIC_DURATION_SECONDS || seconds > 540) continue;
        if (NON_SONG_TITLE_RE.test(title) || SPAM_COVER_CHANNEL_RE.test(channelTitle)) continue;
        videos.push({
          id: item.id,
          title,
          channelTitle,
          channelId: item.snippet?.channelId,
          categoryId: '10',
          isMusic: true,
          isShort: false,
          publishedAt: item.snippet?.publishedAt,
          viewCount: Number(item.statistics?.viewCount || 0),
          durationSeconds: seconds,
          thumbnailUrl: pickThumbnail(item.snippet?.thumbnails),
          ...buildVideoUrls(item.id),
        });
      }
      pageToken = data.nextPageToken || undefined;
      if (!pageToken) break;
    } catch {
      // Charts may be unavailable for a region. Other taste sources still work.
      break;
    }
  }
  return videos;
}

function cleanSeedName(raw: string): string {
  return raw
    .replace(/ - Topic$/i, '')
    .replace(/VEVO$/i, '')
    .replace(/Official$/i, '')
    .trim();
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

async function filterValidMusicSongs(
  accessToken: string,
  candidates: YouTubeVideoItem[],
  maxDurationSeconds: number | null = 540
): Promise<Map<string, YouTubeVideoItem>> {
  const uniqueIds = Array.from(new Set(candidates.map((c) => c.id)));
  const validMap = new Map<string, YouTubeVideoItem>();

  for (let i = 0; i < uniqueIds.length; i += 50) {
    const chunk = uniqueIds.slice(i, i + 50);
    if (chunk.length === 0) continue;
    try {
      const data = await fetchJsonWithAuth(
        `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,statistics&id=${encodeURIComponent(chunk.join(','))}`,
        accessToken
      );
      for (const item of data.items || []) {
        const categoryId: string | undefined = item.snippet?.categoryId;
        const title: string = item.snippet?.title || '';
        const description: string = item.snippet?.description || '';
        const channelTitle: string = item.snippet?.channelTitle || '';
        const seconds = parseIsoDurationSeconds(item.contentDetails?.duration);
        const isShort = isShortFormat(title, description, item.snippet?.thumbnails, seconds);

        // Must be official Music category (10), at least 1:30 and not spam/cover/megamix.
        if (categoryId !== '10') continue;
        if (isShort) continue;
        if (
          seconds < MIN_MUSIC_DURATION_SECONDS ||
          (maxDurationSeconds !== null && seconds > maxDurationSeconds)
        ) continue;
        if (NON_SONG_TITLE_RE.test(title) || SPAM_COVER_CHANNEL_RE.test(channelTitle)) {
          continue;
        }

        const urls = buildVideoUrls(item.id);
        validMap.set(item.id, {
          id: item.id,
          title,
          channelTitle,
          channelId: item.snippet?.channelId,
          categoryId,
          isMusic: true,
          isShort: false,
          publishedAt: item.snippet?.publishedAt,
          viewCount: Number(item.statistics?.viewCount || 0),
          durationSeconds: seconds,
          thumbnailUrl: pickThumbnail(item.snippet?.thumbnails),
          ...urls,
        });
      }
    } catch {
      // Skip failing batch
    }
  }

  return validMap;
}

/** Returns only verified music videos that meet the minimum duration. */
export async function filterYouTubeMusicSongs(
  accessToken: string,
  candidates: YouTubeVideoItem[],
  maxDurationSeconds: number | null = 540
): Promise<YouTubeVideoItem[]> {
  if (candidates.length === 0) return [];
  const validMap = await filterValidMusicSongs(
    accessToken,
    candidates,
    maxDurationSeconds
  );
  return candidates
    .map((candidate) => validMap.get(candidate.id))
    .filter((video): video is YouTubeVideoItem => Boolean(video));
}

/**
 * Builds a 100-song mix using followed channels, playlists and liked tracks,
 * supplemented by music-chart discoveries from channels the user may not follow.
 */
export async function fetchPersonalizedYouTubeMix(
  accessToken: string,
  likedVideos: YouTubeVideoItem[],
  subscriptions: YouTubeSubscriptionItem[],
  playlists: YouTubePlaylistItem[] = [],
  extraSeeds: string[] = [],
  excludeVideoIds: string[] = []
): Promise<YouTubeVideoItem[]> {
  const TARGET_SONGS = 100;
  const excludeSet = new Set(excludeVideoIds);

  // 1. Prioritize verified music artist channels from user's subscriptions
  const musicSubs = subscriptions.filter(
    (s) => s.isMusicChannel && !NON_MUSIC_CHANNEL_NAME_RE.test(s.title)
  );
  const selectedMusicSubs = shuffleArray(musicSubs).slice(0, 12);

  // 2. Gather recent uploads from each artist channel (1 quota unit each)
  const artistBucketsPromise = Promise.all(
    selectedMusicSubs.map((sub) =>
      sub.uploadsPlaylistId
        ? fetchYouTubePlaylistVideos(accessToken, sub.uploadsPlaylistId)
            .then((list) => list.slice(0, 15))
            .catch(() => [] as YouTubeVideoItem[])
        : Promise.resolve([] as YouTubeVideoItem[])
    )
  );

  // 3. Peek at up to 5 playlists for additional music taste context.
  const candidatePlaylists = shuffleArray(
    playlists.filter((pl) => pl.itemCount >= 2 && !NON_MUSIC_CHANNEL_NAME_RE.test(pl.title))
  ).slice(0, 4);
  const playlistBucketsPromise = Promise.all(
    candidatePlaylists.map((pl) =>
      fetchYouTubePlaylistVideos(accessToken, pl.id).catch(() => [] as YouTubeVideoItem[])
    )
  );

  // 4. Gather chart discoveries alongside the user's follows, playlists, and likes.
  const [artistBuckets, playlistBuckets, popularDiscoveries] = await Promise.all([
    artistBucketsPromise,
    playlistBucketsPromise,
    fetchPopularMusicVideos(accessToken),
  ]);

  const rawBuckets = [
    ...artistBuckets,
    ...playlistBuckets,
    likedVideos.filter((video) => video.isMusic && video.categoryId === '10'),
    popularDiscoveries,
  ].filter((b) => b.length > 0);

  const allCandidates = rawBuckets.flat();
  if (allCandidates.length === 0) {
    return [];
  }

  // 5. Batch-validate category (Music=10), duration (70s-9m), and clean titles
  const validMap = await filterValidMusicSongs(accessToken, allCandidates);
  const tasteSeeds = extraSeeds
    .map((seed) => cleanSeedName(seed).toLocaleLowerCase())
    .filter((seed) => seed.length > 1);

  const cleanedBuckets = rawBuckets
    .map((bucket) =>
      shuffleArray(
        bucket
          .map((item) => validMap.get(item.id))
          .filter((v): v is YouTubeVideoItem => Boolean(v))
      ).sort((a, b) => {
        const score = (video: YouTubeVideoItem) => tasteSeeds.reduce(
          (total, seed) => total + (seed.length > 1 && `${video.title} ${video.channelTitle}`.toLocaleLowerCase().includes(seed) ? 1 : 0),
          0
        );
        return score(b) - score(a);
      })
    )
    .filter((b) => b.length > 0);

  // 6. Interleave discovery tracks first, then add familiar followed artists.
  const freshSeen = new Set<string>();
  const freshMixed: YouTubeVideoItem[] = [];
  const excludedFallback: YouTubeVideoItem[] = [];
  const followedChannelIds = new Set(musicSubs.map((sub) => sub.channelId));
  const discoveryBuckets = cleanedBuckets
    .map((bucket) => bucket.filter((video) => !video.channelId || !followedChannelIds.has(video.channelId)))
    .filter((bucket) => bucket.length > 0);
  const followedBuckets = cleanedBuckets
    .map((bucket) => bucket.filter((video) => Boolean(video.channelId && followedChannelIds.has(video.channelId))))
    .filter((bucket) => bucket.length > 0);

  for (const buckets of [discoveryBuckets, followedBuckets]) {
    const maxLen = Math.max(...buckets.map((bucket) => bucket.length), 0);
    for (let i = 0; i < maxLen && freshMixed.length < TARGET_SONGS; i += 1) {
      for (const bucket of buckets) {
        const item = bucket[i];
        if (!item || freshSeen.has(item.id)) continue;
        freshSeen.add(item.id);
        if (!excludeSet.has(item.id)) freshMixed.push(item);
        else excludedFallback.push(item);
        if (freshMixed.length >= TARGET_SONGS) break;
      }
    }
  }

  // Prefer unseen songs across remixes, but still fill a complete 100-song
  // queue if the account has a smaller discoverable catalog.
  if (freshMixed.length < TARGET_SONGS) {
    freshMixed.push(...shuffleArray(excludedFallback).slice(0, TARGET_SONGS - freshMixed.length));
  }

  return freshMixed.slice(0, TARGET_SONGS);
}
