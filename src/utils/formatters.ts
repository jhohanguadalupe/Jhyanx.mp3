import { NEON_COVER_PALETTES } from '../theme/colors';
import type { OnlinePlatform } from '../types/music';

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '0:00';
  }
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export function getGradientForSeed(seed: string): [string, string] {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  const index = Math.abs(hash) % NEON_COVER_PALETTES.length;
  return NEON_COVER_PALETTES[index];
}

export function parseAudioFilename(filename: string): { title: string; artist: string } {
  const clean = filename.replace(/\.[^/.]+$/, '').replace(/_/g, ' ').trim();
  const separators = [' - ', ' – ', ' — '];
  for (const sep of separators) {
    const parts = clean.split(sep);
    if (parts.length >= 2) {
      const artist = parts[0].trim();
      const title = parts.slice(1).join(sep).trim();
      if (artist && title) {
        return { artist, title };
      }
    }
  }
  return {
    title: clean || 'Pista sin título',
    artist: 'Artista desconocido',
  };
}

export interface ParsedOnlineUrl {
  platform: OnlinePlatform;
  embedUrl: string;
  deepLinkUrl?: string;
  defaultTitle: string;
}

export function parseOnlineMusicUrl(rawUrl: string): ParsedOnlineUrl | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  try {
    const parsed = new URL(normalized);
    const host = parsed.hostname.toLowerCase();

    if (
      host.includes('youtube.com') ||
      host.includes('youtu.be') ||
      host.includes('music.youtube.com')
    ) {
      let videoId = '';
      const listId = parsed.searchParams.get('list') || '';

      if (host.includes('youtu.be')) {
        videoId = parsed.pathname.replace(/^\//, '').split('/')[0] || '';
      } else if (parsed.pathname.startsWith('/shorts/')) {
        videoId = parsed.pathname.replace('/shorts/', '').split('/')[0] || '';
      } else if (parsed.pathname.startsWith('/embed/')) {
        videoId = parsed.pathname.replace('/embed/', '').split('/')[0] || '';
      } else {
        videoId = parsed.searchParams.get('v') || '';
      }

      if (videoId) {
        const listParam = listId ? `&list=${encodeURIComponent(listId)}` : '';
        return {
          platform: 'youtube',
          embedUrl: `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?playsinline=1&rel=0&enablejsapi=1&origin=https://com.pulsebeat.personalplayer${listParam}`,
          deepLinkUrl: normalized,
          defaultTitle: `YouTube (${videoId})`,
        };
      }

      if (listId) {
        return {
          platform: 'youtube',
          embedUrl: `https://www.youtube.com/embed/videoseries?list=${encodeURIComponent(listId)}&playsinline=1&origin=https://com.pulsebeat.personalplayer`,
          deepLinkUrl: normalized,
          defaultTitle: 'Playlist de YouTube',
        };
      }
    }

    if (host.includes('spotify.com')) {
      // e.g. /track/abc, /playlist/xyz, /album/123, /intl-es/track/abc
      const cleanPath = parsed.pathname.replace(/^\/intl-[a-z-]+/, '');
      const segments = cleanPath.split('/').filter(Boolean);
      const validTypes = ['track', 'album', 'playlist', 'artist', 'episode', 'show'];
      if (segments.length >= 2 && validTypes.includes(segments[0])) {
        const [kind, itemId] = segments;
        return {
          platform: 'spotify',
          embedUrl: `https://open.spotify.com/embed/${kind}/${itemId}?utm_source=generator&theme=0`,
          deepLinkUrl: `spotify://${kind}/${itemId}`,
          defaultTitle: `Spotify ${kind}`,
        };
      }
    }
  } catch {
    return null;
  }

  return null;
}
