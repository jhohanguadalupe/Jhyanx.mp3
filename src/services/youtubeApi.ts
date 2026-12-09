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
  categoryId?: string;
  isMusic?: boolean;
  publishedAt?: string;
  viewCount?: number;
  durationSeconds?: number;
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
  /\b(tv|plus|gaming|gameplay|anime|manga|vlog|shorts|sketch|comedy|podcast|news|asmr|react|clips|lat hd|dross|dalto)\b/i;

const MUSIC_SUBGENRE_TOPIC_RE =
  /(?:_music|reggaeton|singing|musician|rhythm_and_blues|hip_hop|trap|rap|pop_music|latin_music|rock_music|electronic_music|jazz|folk_music|country_music|classical_music|music_of_latin_america)/i;

const NON_MUSIC_TOPIC_RE =
  /(?:video_game|gaming|anime|animation|television|film|humor|comedy|technology|software|lifestyle|asmr|sports|food|news|politics|society|knowledge)/i;

const NON_SONG_TITLE_RE =
  /(megamix|opening|ending|theme song|1 hora|1 hour|2 horas|doble chileno|tributo|parodia|karaoke|reaction|reacci[oó]n|entrevista|interview|podcast|trailer|teaser|making of|vlog|detr[aá]s de|behind the scenes|concierto completo|en vivo completo)/i;

const SPAM_COVER_CHANNEL_RE = /\b(covers duo|karaoke|parodia|doble|tributo)\b/i;
const MIN_MUSIC_DURATION_SECONDS = 90;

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
    'https://www.googleapis.com/youtube/v3/videos?part=snippet,topicDetails&myRating=like&maxResults=50',
    accessToken
  );
  const items: any[] = data.items || [];
  return items.map((item) => {
    const categoryId = item.snippet?.categoryId;
    const channelTitle = item.snippet?.channelTitle || 'YouTube';
    const title = item.snippet?.title || 'Video sin título';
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
      categoryId,
      isMusic: looksMusic && !NON_MUSIC_CHANNEL_NAME_RE.test(channelTitle),
      thumbnailUrl: pickThumbnail(item.snippet?.thumbnails),
      ...urls,
    };
  });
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
  return items
    .map((item): YouTubeVideoItem | null => {
      const videoId = item.snippet?.resourceId?.videoId;
      if (!videoId) return null;
      const urls = buildVideoUrls(videoId, playlistId);
      return {
        id: videoId,
        title: item.snippet?.title || 'Video',
        channelTitle:
          item.snippet?.videoOwnerChannelTitle ||
          item.snippet?.channelTitle ||
          'YouTube',
        isMusic: true,
        thumbnailUrl: pickThumbnail(item.snippet?.thumbnails),
        ...urls,
      };
    })
    .filter((x): x is YouTubeVideoItem => Boolean(x));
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
  const data = await fetchJsonWithAuth(
    'https://www.googleapis.com/youtube/v3/subscriptions?part=snippet&mine=true&maxResults=50',
    accessToken
  );
  const items: any[] = data.items || [];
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

  // Enrich with topicDetails + uploads playlist in one 1-unit batch call
  try {
    const idsParam = baseSubs
      .slice(0, 50)
      .map((s) => s.channelId)
      .join(',');
    const chData = await fetchJsonWithAuth(
      `https://www.googleapis.com/youtube/v3/channels?part=topicDetails,contentDetails,snippet&id=${encodeURIComponent(idsParam)}`,
      accessToken
    );
    const chMap = new Map<
      string,
      { isMusicChannel: boolean; uploadsPlaylistId?: string }
    >();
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

export async function searchYouTubeMusic(
  accessToken: string,
  query: string,
  maxResults = 20
): Promise<YouTubeVideoItem[]> {
  const data = await fetchJsonWithAuth(
    `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoCategoryId=10&maxResults=${maxResults}&q=${encodeURIComponent(query)}`,
    accessToken
  );
  const items: any[] = data.items || [];
  return items
    .map((item): YouTubeVideoItem | null => {
      const videoId = item.id?.videoId;
      if (!videoId) return null;
      const urls = buildVideoUrls(videoId);
      return {
        id: videoId,
        title: item.snippet?.title || 'Pista',
        channelTitle: item.snippet?.channelTitle || 'YouTube Music',
        isMusic: true,
        thumbnailUrl: pickThumbnail(item.snippet?.thumbnails),
        ...urls,
      };
    })
    .filter((x): x is YouTubeVideoItem => Boolean(x));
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
        const channelTitle: string = item.snippet?.channelTitle || '';
        const seconds = parseIsoDurationSeconds(item.contentDetails?.duration);

        // Must be official Music category (10), at least 1:30 and not spam/cover/megamix.
        if (categoryId !== '10') continue;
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
          categoryId,
          isMusic: true,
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
 * Builds a 40+ song personalized music mix using the user's verified music
 * artist subscriptions, playlists, clean liked music tracks, and recent searches/plays.
 */
export async function fetchPersonalizedYouTubeMix(
  accessToken: string,
  likedVideos: YouTubeVideoItem[],
  subscriptions: YouTubeSubscriptionItem[],
  playlists: YouTubePlaylistItem[] = [],
  extraSeeds: string[] = [],
  excludeVideoIds: string[] = [],
  options: { includeLikedTracks?: boolean; broadenSearch?: boolean } = {}
): Promise<YouTubeVideoItem[]> {
  const TARGET_SONGS = 44;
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
            .then((list) => list.slice(0, 12))
            .catch(() => [] as YouTubeVideoItem[])
        : Promise.resolve([] as YouTubeVideoItem[])
    )
  );

  // 3. Peek at up to 3 user playlists for additional music taste context (1 unit each)
  const candidatePlaylists = shuffleArray(
    playlists.filter((pl) => pl.itemCount >= 2 && !NON_MUSIC_CHANNEL_NAME_RE.test(pl.title))
  ).slice(0, 3);
  const playlistBucketsPromise = Promise.all(
    candidatePlaylists.map((pl) =>
      fetchYouTubePlaylistVideos(accessToken, pl.id).catch(() => [] as YouTubeVideoItem[])
    )
  );

  // 4. Build clean search seeds for collaborations & related music discovery
  const seedSet = new Set<string>();
  for (const s of extraSeeds) {
    const clean = cleanSeedName(s);
    if (clean.length >= 2 && !NON_MUSIC_CHANNEL_NAME_RE.test(clean)) {
      seedSet.add(clean);
    }
  }
  for (const sub of selectedMusicSubs) {
    const clean = cleanSeedName(sub.title);
    if (clean.length >= 2) seedSet.add(clean);
    if (seedSet.size >= 8) break;
  }
  // Only use liked tracks from official music channels or clean Artist - Song titles
  for (const v of likedVideos) {
    if (v.categoryId !== '10' || NON_SONG_TITLE_RE.test(v.title)) continue;
    if (/ - Topic$|VEVO$/i.test(v.channelTitle)) {
      const clean = cleanSeedName(v.channelTitle);
      if (clean.length >= 2 && !/youtube/i.test(clean)) {
        seedSet.add(clean);
      }
    }
    if (seedSet.size >= 10) break;
  }

  const allSeeds = [...seedSet];
  const maxPersonalizedSearches = options.broadenSearch ? 5 : 3;
  const searchSeeds = shuffleArray(allSeeds).slice(0, maxPersonalizedSearches);
  const searchQueries = searchSeeds.map((seed, idx) => {
    if (!options.broadenSearch) {
      return idx % 2 === 0 ? `${seed} official` : `${seed} feat`;
    }
    // Mix songs from the user's own listening/search seeds with discoveries
    // from nearby artists, even when they follow only one or two channels.
    return idx % 2 === 0
      ? `${seed} official music`
      : `${seed} similar artists music`;
  });
  if (options.broadenSearch && searchQueries.length < 4) {
    const discoveryQueries = [
      'popular latin pop reggaeton official songs',
      'popular hip hop pop rock music official songs',
      'popular latin urban music official songs',
      'popular pop rock electronic music official songs',
    ];
    for (const query of shuffleArray(discoveryQueries)) {
      if (searchQueries.length >= 4) break;
      searchQueries.push(query);
    }
  }
  if (!options.broadenSearch && searchQueries.length === 0) {
    searchQueries.push('top latin urban pop hits');
  }
  const searchBucketsPromise = Promise.all(
    searchQueries.map((query) =>
      searchYouTubeMusic(accessToken, query, options.broadenSearch ? 20 : 15).catch(
        () => []
      )
    )
  );

  const [artistBuckets, playlistBuckets, searchBuckets] = await Promise.all([
    artistBucketsPromise,
    playlistBucketsPromise,
    searchBucketsPromise,
  ]);

  const rawBuckets = [
    ...artistBuckets,
    ...searchBuckets,
    ...playlistBuckets,
    ...(options.includeLikedTracks
      ? [likedVideos.filter((video) => video.isMusic && video.categoryId === '10')]
      : []),
  ].filter((b) => b.length > 0);

  const allCandidates = rawBuckets.flat();
  if (allCandidates.length === 0) {
    return [];
  }

  // 5. Batch-validate category (Music=10), duration (70s-9m), and clean titles
  const validMap = await filterValidMusicSongs(accessToken, allCandidates);

  const cleanedBuckets = rawBuckets
    .map((bucket) =>
      shuffleArray(
        bucket
          .map((item) => validMap.get(item.id))
          .filter((v): v is YouTubeVideoItem => Boolean(v))
      )
    )
    .filter((b) => b.length > 0);

  // 6. Interleave round-robin so artists & collaborations alternate smoothly
  const freshSeen = new Set<string>();
  const freshMixed: YouTubeVideoItem[] = [];
  const fallbackPool: YouTubeVideoItem[] = [];
  const maxLen = Math.max(...cleanedBuckets.map((b) => b.length), 0);

  for (let i = 0; i < maxLen; i += 1) {
    for (const bucket of cleanedBuckets) {
      const item = bucket[i];
      if (!item || freshSeen.has(item.id)) continue;
      freshSeen.add(item.id);
      if (!excludeSet.has(item.id)) {
        freshMixed.push(item);
      } else {
        fallbackPool.push(item);
      }
    }
  }

  // Ensure at least 40 songs if enough validated songs exist
  if (freshMixed.length < 40 && fallbackPool.length > 0) {
    for (const item of shuffleArray(fallbackPool)) {
      if (freshMixed.length >= TARGET_SONGS) break;
      freshMixed.push(item);
    }
  }

  return freshMixed.slice(0, TARGET_SONGS);
}
