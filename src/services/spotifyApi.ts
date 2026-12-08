export interface SpotifyUserProfile {
  id: string;
  displayName: string;
  email?: string;
  imageUrl?: string;
}

export interface SpotifyTrackItem {
  id: string;
  title: string;
  artist: string;
  album: string;
  imageUrl: string;
  url: string;
  embedUrl: string;
  deepLinkUrl: string;
  popularity?: number;
}

export interface SpotifyPlaylistSummary {
  id: string;
  name: string;
  tracksTotal: number;
  imageUrl: string;
  url: string;
  embedUrl: string;
  deepLinkUrl: string;
}

export interface SpotifyArtistSummary {
  id: string;
  name: string;
  imageUrl: string;
  url: string;
}

async function fetchSpotifyJson(url: string, accessToken: string) {
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  if (!res.ok) {
    if (res.status === 401) {
      throw new Error('SPOTIFY_SESSION_EXPIRED');
    }
    const text = await res.text().catch(() => '');
    throw new Error(`Error ${res.status} de Spotify${text ? `: ${text.slice(0, 120)}` : ''}`);
  }
  return res.json();
}

export async function fetchSpotifyProfile(
  accessToken: string
): Promise<SpotifyUserProfile> {
  const data = await fetchSpotifyJson('https://api.spotify.com/v1/me', accessToken);
  return {
    id: data.id || 'spotify-user',
    displayName: data.display_name || data.id || 'Usuario Spotify',
    email: data.email,
    imageUrl: data.images?.[0]?.url,
  };
}

export async function fetchSpotifyPlaylists(
  accessToken: string
): Promise<SpotifyPlaylistSummary[]> {
  const data = await fetchSpotifyJson(
    'https://api.spotify.com/v1/me/playlists?limit=25',
    accessToken
  );
  const items: any[] = data.items || [];
  return items.map((pl) => ({
    id: pl.id,
    name: pl.name || 'Playlist',
    tracksTotal: pl.tracks?.total ?? 0,
    imageUrl: pl.images?.[0]?.url || '',
    url: pl.external_urls?.spotify || `https://open.spotify.com/playlist/${pl.id}`,
    embedUrl: `https://open.spotify.com/embed/playlist/${pl.id}?utm_source=generator&theme=0`,
    deepLinkUrl: `spotify://playlist/${pl.id}`,
  }));
}

export async function fetchSpotifySavedTracks(
  accessToken: string
): Promise<SpotifyTrackItem[]> {
  const data = await fetchSpotifyJson(
    'https://api.spotify.com/v1/me/tracks?limit=25',
    accessToken
  );
  const items: any[] = data.items || [];
  return items
    .map((entry) => {
      const t = entry.track;
      if (!t?.id) return null;
      const artists = (t.artists || []).map((a: any) => a.name).join(', ');
      return {
        id: t.id,
        title: t.name || 'Pista',
        artist: artists || 'Artista',
        album: t.album?.name || 'Spotify',
        imageUrl: t.album?.images?.[0]?.url || '',
        url: t.external_urls?.spotify || `https://open.spotify.com/track/${t.id}`,
        embedUrl: `https://open.spotify.com/embed/track/${t.id}?utm_source=generator&theme=0`,
        deepLinkUrl: `spotify://track/${t.id}`,
      };
    })
    .filter((x): x is SpotifyTrackItem => Boolean(x));
}

export async function fetchSpotifyTopArtists(
  accessToken: string
): Promise<SpotifyArtistSummary[]> {
  const data = await fetchSpotifyJson(
    'https://api.spotify.com/v1/me/top/artists?limit=15',
    accessToken
  );
  const items: any[] = data.items || [];
  return items.map((a) => ({
    id: a.id,
    name: a.name || 'Artista',
    imageUrl: a.images?.[0]?.url || '',
    url: a.external_urls?.spotify || `https://open.spotify.com/artist/${a.id}`,
  }));
}

export async function searchSpotifyTracks(
  accessToken: string,
  query: string
): Promise<SpotifyTrackItem[]> {
  const data = await fetchSpotifyJson(
    `https://api.spotify.com/v1/search?type=track&limit=10&q=${encodeURIComponent(query)}`,
    accessToken
  );
  const items: any[] = data.tracks?.items || [];
  return items.map((t) => ({
    id: t.id,
    title: t.name || 'Pista',
    artist: (t.artists || []).map((a: any) => a.name).join(', ') || 'Artista',
    album: t.album?.name || 'Spotify',
    imageUrl: t.album?.images?.[0]?.url || '',
    url: t.external_urls?.spotify || `https://open.spotify.com/track/${t.id}`,
    embedUrl: `https://open.spotify.com/embed/track/${t.id}?utm_source=generator&theme=0`,
    deepLinkUrl: `spotify://track/${t.id}`,
    popularity: typeof t.popularity === 'number' ? t.popularity : undefined,
  }));
}

const POPULAR_ARTIST_SEARCH_GROUPS = [
  [
    'artist:Bad Bunny', 'artist:Taylor Swift', 'artist:The Weeknd', 'artist:Karol G',
    'artist:Bruno Mars', 'artist:Feid', 'artist:Billie Eilish', 'artist:Kendrick Lamar',
  ],
  [
    'artist:Rauw Alejandro', 'artist:Sabrina Carpenter', 'artist:Dua Lipa', 'artist:Myke Towers',
    'artist:Ariana Grande', 'artist:Peso Pluma', 'artist:Drake', 'artist:Shakira',
  ],
  [
    'artist:ROSALÍA', 'artist:Karol G', 'artist:Olivia Rodrigo', 'artist:Travis Scott',
    'artist:Doja Cat', 'artist:Quevedo', 'artist:Morat', 'artist:Lady Gaga',
  ],
];

/**
 * Spotify no longer exposes its Recommendations endpoint to many development
 * mode apps. Build a popular fallback from catalog searches instead, and rotate
 * the artist search group when the user asks for a fresh mix.
 */
export async function fetchPopularSpotifyTracks(
  accessToken: string,
  rotation = 0
): Promise<SpotifyTrackItem[]> {
  const uniqueTracks = new Map<string, SpotifyTrackItem>();
  const firstGroup = ((rotation % POPULAR_ARTIST_SEARCH_GROUPS.length) + POPULAR_ARTIST_SEARCH_GROUPS.length) % POPULAR_ARTIST_SEARCH_GROUPS.length;

  for (let attempt = 0; attempt < POPULAR_ARTIST_SEARCH_GROUPS.length && uniqueTracks.size < 40; attempt += 1) {
    const group = POPULAR_ARTIST_SEARCH_GROUPS[(firstGroup + attempt) % POPULAR_ARTIST_SEARCH_GROUPS.length];
    const results = await Promise.allSettled(
      group.map((query) => searchSpotifyTracks(accessToken, query))
    );

    for (const result of results) {
      if (result.status !== 'fulfilled') continue;
      for (const track of result.value) {
        if (!uniqueTracks.has(track.id)) uniqueTracks.set(track.id, track);
      }
    }
  }

  return [...uniqueTracks.values()]
    .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))
    .slice(0, 40);
}
