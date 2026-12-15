import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  ChevronDown,
  Heart,
  ListMusic,
  Music,
  Pause,
  Play,
  Plus,
  Search,
  Settings2,
  Shuffle,
  SkipBack,
  SkipForward,
  User,
  X,
} from 'lucide-react';
import { AccountAvatarButton } from '../components/AccountAvatarButton';
import { FollowedChannelsModal } from '../components/FollowedChannelsModal';
import { useAuth } from '../context/AuthContext';
import { usePlayer } from '../context/PlayerContext';
import {
  fetchYouTubeArtistMusicPage,
  fetchYouTubePlaylistVideos,
  filterYouTubeMusicSongs,
  searchYouTubeMusic,
  type YouTubePlaylistItem,
  type YouTubeSubscriptionItem,
  type YouTubeVideoItem,
} from '../services/youtubeApi';
import { COLORS } from '../theme/colors';

type YtFilter = 'home' | 'likes' | 'playlists' | 'channels';
type SubTab = 'gustos' | 'mezcla' | 'individual';

interface FollowedArtist {
  id: string;
  name: string;
  avatarUrl: string;
  query: string;
}

const DEFAULT_FOLLOWED_ARTISTS: FollowedArtist[] = [
  {
    id: 'duki',
    name: 'Duki',
    avatarUrl: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=160&auto=format&fit=crop&q=80',
    query: 'Duki',
  },
  {
    id: 'rusher',
    name: 'RUSHER',
    avatarUrl: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=160&auto=format&fit=crop&q=80',
    query: 'Rusherking',
  },
  {
    id: 'tiago-pzk',
    name: 'Tiago PZK',
    avatarUrl: 'https://images.unsplash.com/photo-1492562080023-ab3db95bfbce?w=160&auto=format&fit=crop&q=80',
    query: 'Tiago PZK',
  },
  {
    id: 'lit-killah',
    name: 'LIT killah',
    avatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=160&auto=format&fit=crop&q=80',
    query: 'LIT killah',
  },
  {
    id: 'maria-becerra',
    name: 'Maria Becerra',
    avatarUrl: 'https://images.unsplash.com/photo-1517841905240-472988babdf9?w=160&auto=format&fit=crop&q=80',
    query: 'Maria Becerra',
  },
  {
    id: 'milo-j',
    name: 'Milo J',
    avatarUrl: 'https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?w=160&auto=format&fit=crop&q=80',
    query: 'Milo J',
  },
  {
    id: 'bizarrap',
    name: 'Bizarrap',
    avatarUrl: 'https://images.unsplash.com/photo-1522075469751-3a6694fb2f61?w=160&auto=format&fit=crop&q=80',
    query: 'Bizarrap',
  },
];

interface GustosTrack {
  id: string;
  title: string;
  artist: string;
  thumbnailUrl: string;
  videoId: string;
}

const DEFAULT_GUSTOS_TRACKS: GustosTrack[] = [
  {
    id: 'fmk-antistress',
    title: 'FMK - ANTISTRESS (Official Visualizer)',
    artist: 'FMKVEVO',
    thumbnailUrl: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?w=180&auto=format&fit=crop&q=80',
    videoId: '8f0gI_9jLdQ',
  },
  {
    id: 'myke-una-na-mas',
    title: 'Myke Towers - UNA NA MÁS (Official Video)',
    artist: 'Myke Towers',
    thumbnailUrl: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=180&auto=format&fit=crop&q=80',
    videoId: 'j8T4z31vB6A',
  },
  {
    id: 'duki-trap',
    title: 'DUKI, JuicyNise, mhtresuno - Trap',
    artist: 'Duki',
    thumbnailUrl: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=180&auto=format&fit=crop&q=80',
    videoId: 'bM5M09R1z80',
  },
  {
    id: 'daddy-yankee-postal',
    title: 'La Postal | Written In The Dancehall',
    artist: 'Daddy Yankee',
    thumbnailUrl: 'https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?w=180&auto=format&fit=crop&q=80',
    videoId: 'u2R2N7bY_G8',
  },
  {
    id: 'bad-bunny-ketu',
    title: 'BAD BUNNY - KETU TeCRÉ (Video Oficial)',
    artist: 'Bad Bunny',
    thumbnailUrl: 'https://images.unsplash.com/photo-1487180144351-b8472da7d491?w=180&auto=format&fit=crop&q=80',
    videoId: 'BqKx6h3kM9M',
  },
  {
    id: 'tiago-trueno-salimo',
    title: 'Tiago PZK, Trueno - Salimo de Noche',
    artist: 'Tiago PZK',
    thumbnailUrl: 'https://images.unsplash.com/photo-1459749411175-04bf5292ceea?w=180&auto=format&fit=crop&q=80',
    videoId: 'kJQP7kiw5Fk',
  },
  {
    id: 'lit-maria-oscuridad',
    title: 'LIT killah, Maria Becerra - En La Oscuridad',
    artist: 'LIT killah',
    thumbnailUrl: 'https://images.unsplash.com/photo-1465847899084-d164df4dedc6?w=180&auto=format&fit=crop&q=80',
    videoId: 'b1r3C0v7tM4',
  },
  {
    id: 'bizarrap-peso-pluma',
    title: 'Bizarrap & Peso Pluma - Music Sessions #55',
    artist: 'Bizarrap',
    thumbnailUrl: 'https://images.unsplash.com/photo-1511379938547-c1f69419868d?w=180&auto=format&fit=crop&q=80',
    videoId: 'b8vYd8yC7pM',
  },
  {
    id: 'milo-j-rara-vez',
    title: 'Milo J - Rara Vez (Prod. Taiu)',
    artist: 'Milo J',
    thumbnailUrl: 'https://images.unsplash.com/photo-1508700115892-45ecd05ae2ad?w=180&auto=format&fit=crop&q=80',
    videoId: 'kE3jZ8VqY0A',
  },
  {
    id: 'rauw-diluvio',
    title: 'Rauw Alejandro - Diluvio (Visualizer)',
    artist: 'Rauw Alejandro',
    thumbnailUrl: 'https://images.unsplash.com/photo-1501386761578-eac5c94b800a?w=180&auto=format&fit=crop&q=80',
    videoId: 'p7F1r8KqZ6M',
  },
];

interface ActivePlayerMedia {
  id: string;
  title: string;
  subtitle: string;
  embedUrl: string;
  url: string;
  autoPlay?: boolean;
}

const DEFAULT_INITIAL_MEDIA: ActivePlayerMedia = {
  id: '5qap5aO4i9A',
  title: 'Lofi Hip Hop Radio — Beats para relajarse',
  subtitle: 'YouTube',
  embedUrl: 'https://www.youtube.com/embed/5qap5aO4i9A',
  url: 'https://www.youtube.com/watch?v=5qap5aO4i9A',
  autoPlay: false,
};

function buildPlayableEmbedUrl(embedUrl: string, autoPlay: boolean): string {
  const baseNormalized = embedUrl.replace(
    'https://www.youtube-nocookie.com/',
    'https://www.youtube.com/'
  );
  const [basePath, rawQuery = ''] = baseNormalized.split('?');
  const params = new URLSearchParams(rawQuery);
  params.set('playsinline', '1');
  params.set('rel', '0');
  params.set('enablejsapi', '1');
  if (typeof window !== 'undefined') {
    params.set('origin', window.location.origin);
  }
  if (autoPlay) {
    params.set('autoplay', '1');
  } else {
    params.delete('autoplay');
  }
  return `${basePath}?${params.toString()}`;
}

function videosToMediaQueue(videos: YouTubeVideoItem[]): ActivePlayerMedia[] {
  return videos.map((v) => ({
    id: v.id,
    title: v.title,
    subtitle: v.channelTitle,
    embedUrl: v.embedUrl,
    url: v.url,
  }));
}

export function YouTubeMusicScreen() {
  const {
    googleAccessToken,
    youtubeLikedVideos,
    youtubePlaylists,
    orderedYouTubeSubscriptions,
    hiddenYouTubeChannelIds,
    youtubeLoading,
    getValidGoogleAccessToken,
    refreshYouTubeMix,
    signInWithGoogle,
  } = useAuth();

  const {
    addOnlineBookmark,
    pauseForExternalPlayback,
  } = usePlayer();

  const visibleSubscriptions = useMemo(() => {
    const hidden = new Set(hiddenYouTubeChannelIds);
    return orderedYouTubeSubscriptions.filter((ch) => !hidden.has(ch.id));
  }, [hiddenYouTubeChannelIds, orderedYouTubeSubscriptions]);

  // UI Navigation states
  const [activeFilter, setActiveFilter] = useState<YtFilter>('home');
  const [subTab, setSubTab] = useState<SubTab>('gustos');
  const [showPlaylistsAccordion, setShowPlaylistsAccordion] = useState(false);
  const [showSearchInput, setShowSearchInput] = useState(false);
  const [autoAdvance, setAutoAdvance] = useState(true);

  // Search & input states
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<YouTubeVideoItem[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [busyInner, setBusyInner] = useState(false);

  // Playlists & Artists
  const [selectedPlaylist, setSelectedPlaylist] = useState<YouTubePlaylistItem | null>(null);
  const [playlistVideos, setPlaylistVideos] = useState<YouTubeVideoItem[]>([]);
  const [showChannelsModal, setShowChannelsModal] = useState(false);
  const [selectedArtistQuery, setSelectedArtistQuery] = useState<string | null>(null);

  // Modal for bookmarks
  const [urlInput, setUrlInput] = useState('');
  const [titleInput, setTitleInput] = useState('');
  const [bookmarkError, setBookmarkError] = useState<string | null>(null);
  const [showSaveLinkModal, setShowSaveLinkModal] = useState(false);

  // Player state - initialized with Lofi live stream matching Screenshot 1
  const [activeMedia, setActiveMedia] = useState<ActivePlayerMedia | null>(DEFAULT_INITIAL_MEDIA);
  const [isYoutubePlaying, setIsYoutubePlaying] = useState(false);
  const [gustosTracks, setGustosTracks] = useState<GustosTrack[]>(DEFAULT_GUSTOS_TRACKS);

  // Playback queue
  const [ytQueue, setYtQueue] = useState<ActivePlayerMedia[]>([]);
  const [ytQueueIndex, setYtQueueIndex] = useState(-1);
  const [ytQueueSource, setYtQueueSource] = useState<'mix' | 'other'>('other');
  const [playNonce, setPlayNonce] = useState(0);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const ytQueueRef = useRef(ytQueue);
  const ytQueueIndexRef = useRef(ytQueueIndex);
  const ytQueueSourceRef = useRef(ytQueueSource);
  const activeMediaRef = useRef(activeMedia);
  const playNonceRef = useRef(playNonce);
  const endedKeyRef = useRef<string | null>(null);
  const autoAdvanceRef = useRef(autoAdvance);

  ytQueueRef.current = ytQueue;
  ytQueueIndexRef.current = ytQueueIndex;
  ytQueueSourceRef.current = ytQueueSource;
  activeMediaRef.current = activeMedia;
  playNonceRef.current = playNonce;
  autoAdvanceRef.current = autoAdvance;

  const sendYouTubeCommand = useCallback((command: 'playVideo' | 'pauseVideo') => {
    iframeRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: 'command', func: command, args: [] }),
      '*'
    );
  }, []);

  useEffect(() => {
    const onPauseYt = () => {
      sendYouTubeCommand('pauseVideo');
      setIsYoutubePlaying(false);
    };
    window.addEventListener('pause-youtube-player', onPauseYt);
    return () => window.removeEventListener('pause-youtube-player', onPauseYt);
  }, [sendYouTubeCommand]);

  const playFromQueue = useCallback(
    (items: ActivePlayerMedia[], index: number, source: 'mix' | 'other' = 'other') => {
      if (items.length === 0) return;
      const safeIndex = Math.max(0, Math.min(index, items.length - 1));
      pauseForExternalPlayback();
      endedKeyRef.current = null;
      setYtQueue(items);
      setYtQueueIndex(safeIndex);
      setYtQueueSource(source);
      setActiveMedia({ ...items[safeIndex], autoPlay: true });
      setIsYoutubePlaying(true);
      setPlayNonce((n) => n + 1);
    },
    [pauseForExternalPlayback]
  );

  const playNextYoutube = useCallback(async () => {
    if (!autoAdvanceRef.current) return;
    const q = ytQueueRef.current;
    const idx = ytQueueIndexRef.current;
    if (q.length === 0) return;

    if (ytQueueSourceRef.current === 'mix' && idx >= q.length - 1) {
      const fresh = await refreshYouTubeMix(q.map((item) => item.id)).catch(() => []);
      if (fresh.length > 0) {
        const nextQueue = videosToMediaQueue(fresh);
        playFromQueue(nextQueue, 0, 'mix');
        return;
      }
    }

    const nextIdx = (idx + 1) % q.length;
    playFromQueue(q, nextIdx, ytQueueSourceRef.current);
  }, [playFromQueue, refreshYouTubeMix]);

  const playPrevYoutube = useCallback(() => {
    const q = ytQueueRef.current;
    const idx = ytQueueIndexRef.current;
    if (q.length === 0) return;
    const prevIdx = (idx - 1 + q.length) % q.length;
    playFromQueue(q, prevIdx, ytQueueSourceRef.current);
  }, [playFromQueue]);

  useEffect(() => {
    const onWindowMessage = (ev: MessageEvent) => {
      if (
        !ev.origin ||
        (!ev.origin.includes('youtube.com') && !ev.origin.includes('youtube-nocookie.com'))
      ) {
        return;
      }
      if (typeof ev.data !== 'string') return;
      try {
        const d = JSON.parse(ev.data) as {
          event?: string;
          info?: number | { playerState?: number };
        };
        const playerState =
          d.event === 'onStateChange'
            ? (d.info as number)
            : d.event === 'infoDelivery' && typeof d.info === 'object' && d.info
              ? d.info.playerState
              : null;
        if (playerState === 1) setIsYoutubePlaying(true);
        if (playerState === 2 || playerState === 0) setIsYoutubePlaying(false);
        if (d.event === 'onStateChange' && d.info === 0) {
          const cur = activeMediaRef.current;
          if (!cur) return;
          const key = `${cur.id}-${playNonceRef.current}`;
          if (endedKeyRef.current === key) return;
          endedKeyRef.current = key;
          void playNextYoutube();
        }
      } catch {
        // ignore non-JSON
      }
    };
    window.addEventListener('message', onWindowMessage);
    return () => window.removeEventListener('message', onWindowMessage);
  }, [playNextYoutube]);

  const registerIframe = () => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*');
    win.postMessage(
      JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onStateChange'] }),
      '*'
    );
  };

  const handleSearch = async () => {
    const q = searchQuery.trim();
    if (!q) return;
    setSearchError(null);
    const token = await getValidGoogleAccessToken();
    if (!token) {
      setSearchError('Inicia sesión con Google para buscar directamente canciones.');
      return;
    }
    setBusyInner(true);
    try {
      const raw = await searchYouTubeMusic(token, q, 20);
      const filtered = await filterYouTubeMusicSongs(token, raw, null);
      setSearchResults(filtered.length > 0 ? filtered : raw);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Error al buscar en YouTube.');
    } finally {
      setBusyInner(false);
    }
  };

  const handleOpenPlaylist = async (pl: YouTubePlaylistItem) => {
    setSelectedPlaylist(pl);
    setPlaylistVideos([]);
    const token = await getValidGoogleAccessToken();
    if (!token) return;
    setBusyInner(true);
    try {
      const vids = await fetchYouTubePlaylistVideos(token, pl.id);
      setPlaylistVideos(vids);
    } finally {
      setBusyInner(false);
    }
  };

  const handleArtistPress = async (artist: FollowedArtist | YouTubeSubscriptionItem) => {
    const artistName = 'title' in artist ? artist.title : artist.name;
    const token = await getValidGoogleAccessToken();
    if (!token) {
      // Unauthenticated: filter or search local tracks and show active media
      setSelectedArtistQuery(artistName);
      setSubTab('individual');
      return;
    }
    setBusyInner(true);
    setSearchError(null);
    try {
      if ('uploadsPlaylistId' in artist && artist.uploadsPlaylistId) {
        const page = await fetchYouTubeArtistMusicPage(token, artist.uploadsPlaylistId);
        if (page.videos.length > 0) {
          setSearchResults(page.videos);
          setActiveFilter('home');
          return;
        }
      }
      const candidates = await searchYouTubeMusic(token, artistName, 20);
      const filtered = await filterYouTubeMusicSongs(token, candidates, null);
      setSearchResults(filtered.length > 0 ? filtered : candidates);
      setActiveFilter('home');
    } catch {
      setSearchError(`No se pudieron cargar canciones de ${artistName}.`);
    } finally {
      setBusyInner(false);
    }
  };

  const handleShuffleGustos = () => {
    const shuffled = [...gustosTracks].sort(() => Math.random() - 0.5);
    setGustosTracks(shuffled);
    const queueItems: ActivePlayerMedia[] = shuffled.map((track) => ({
      id: track.videoId,
      title: track.title,
      subtitle: track.artist,
      embedUrl: `https://www.youtube.com/embed/${track.videoId}`,
      url: `https://www.youtube.com/watch?v=${track.videoId}`,
    }));
    playFromQueue(queueItems, 0, 'mix');
  };

  const handlePlayGustosTrack = (_track: GustosTrack, index: number) => {
    void _track;
    const queueItems: ActivePlayerMedia[] = gustosTracks.map((t) => ({
      id: t.videoId,
      title: t.title,
      subtitle: t.artist,
      embedUrl: `https://www.youtube.com/embed/${t.videoId}`,
      url: `https://www.youtube.com/watch?v=${t.videoId}`,
    }));
    playFromQueue(queueItems, index, 'mix');
  };

  const handleSaveBookmark = () => {
    setBookmarkError(null);
    const res = addOnlineBookmark(urlInput, titleInput);
    if (!res.ok || !res.item) {
      setBookmarkError(res.error || 'URL inválida');
      return;
    }
    setUrlInput('');
    setTitleInput('');
    playFromQueue(
      [
        {
          id: res.item.id,
          title: res.item.title,
          subtitle: 'Enlace guardado',
          embedUrl: res.item.embedUrl,
          url: res.item.url,
        },
      ],
      0
    );
  };

  const iframeSrc = activeMedia
    ? buildPlayableEmbedUrl(activeMedia.embedUrl, Boolean(activeMedia.autoPlay))
    : '';

  // Main filter tabs configuration
  const filterTabs: { id: YtFilter; label: string }[] = [
    { id: 'home', label: 'Inicio' },
    {
      id: 'likes',
      label: `Me gusta (${googleAccessToken ? youtubeLikedVideos.length : 24})`,
    },
    {
      id: 'playlists',
      label: `Playlists (${googleAccessToken ? youtubePlaylists.length : 7})`,
    },
    {
      id: 'channels',
      label: `Canales (${googleAccessToken ? visibleSubscriptions.length : 22})`,
    },
  ];

  return (
    <div className="screen-scroll" style={{ paddingBottom: 150 }}>
      {/* 1. Header: Red YouTube circle + Jhyanx + Search icon + Account avatar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '14px 20px 10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: 17,
              backgroundColor: '#FF0000',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 4px 14px rgba(255, 0, 0, 0.4)',
              flexShrink: 0,
            }}
          >
            <Play size={16} color="#FFFFFF" fill="#FFFFFF" style={{ marginLeft: 2 }} />
          </div>
          <h1
            style={{
              color: '#FFFFFF',
              fontSize: 23,
              fontWeight: 800,
              letterSpacing: -0.4,
              margin: 0,
            }}
          >
            Jhyanx
          </h1>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            onClick={() => setShowSearchInput((prev) => !prev)}
            style={{
              width: 38,
              height: 38,
              borderRadius: 19,
              backgroundColor: 'rgba(255, 255, 255, 0.08)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'rgba(255, 255, 255, 0.85)',
              transition: 'background-color 0.2s',
            }}
            title="Buscar en YouTube"
          >
            <Search size={18} />
          </button>
          <AccountAvatarButton />
        </div>
      </div>

      {/* Search Bar (Collapsible when toggled via search circle) */}
      {showSearchInput ? (
        <div style={{ padding: '0 20px 12px' }}>
          <div
            className="search-box"
            style={{
              borderColor: 'rgba(255, 0, 0, 0.45)',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <Search size={16} color={COLORS.textMuted} style={{ flexShrink: 0 }} />
            <input
              className="search-input"
              placeholder="Buscar música, artistas o canciones..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSearch();
              }}
              autoFocus
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSearchResults(null);
                }}
                style={{ padding: 4 }}
              >
                <X size={16} color={COLORS.textMuted} />
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => void handleSearch()}
              style={{
                background: '#FF0000',
                color: '#FFF',
                padding: '6px 14px',
                borderRadius: 10,
                fontSize: 12.5,
                fontWeight: 700,
                flexShrink: 0,
              }}
            >
              Buscar
            </button>
          </div>
        </div>
      ) : null}

      {/* 2. Horizontal Filter Pills Bar (Inicio [white solid], Me gusta, Playlists, Canales) */}
      <div className="filter-row-scroll" style={{ padding: '2px 20px 14px' }}>
        {filterTabs.map((tab) => {
          const isActive = activeFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveFilter(tab.id);
                setSearchResults(null);
                setSelectedPlaylist(null);
              }}
              style={{
                flexShrink: 0,
                borderRadius: 9999,
                padding: isActive ? '8px 18px' : '8px 16px',
                fontSize: 13.5,
                fontWeight: isActive ? 700 : 500,
                backgroundColor: isActive ? '#FFFFFF' : 'rgba(255, 255, 255, 0.08)',
                color: isActive ? '#05050A' : '#E0E0E6',
                border: isActive ? 'none' : '1px solid rgba(255, 255, 255, 0.08)',
                boxShadow: isActive ? '0 2px 8px rgba(0,0,0,0.3)' : 'none',
                transition: 'all 0.18s ease',
                whiteSpace: 'nowrap',
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* 3. MAIN CONTENT: Switch based on activeFilter */}
      {activeFilter === 'home' && !searchResults && !selectedPlaylist ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* A. Tus Playlists Accordion Header */}
          <div style={{ padding: '0 20px' }}>
            <div
              role="button"
              tabIndex={0}
              onClick={() => setShowPlaylistsAccordion((prev) => !prev)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                cursor: 'pointer',
                userSelect: 'none',
                padding: '2px 0',
              }}
            >
              <h2 style={{ fontSize: 18, fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
                Tus Playlists
              </h2>
              <ChevronDown
                size={20}
                color="#8E8E93"
                style={{
                  transform: showPlaylistsAccordion ? 'rotate(180deg)' : 'none',
                  transition: 'transform 0.22s ease',
                }}
              />
            </div>

            {/* Accordion Content (when expanded) */}
            {showPlaylistsAccordion ? (
              <div style={{ marginTop: 12 }}>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
                    gap: 10,
                  }}
                >
                  {(googleAccessToken && youtubePlaylists.length > 0
                    ? youtubePlaylists
                    : [
                        { id: 'pl-1', title: 'Éxitos Argentina 2026', itemCount: 32 },
                        { id: 'pl-2', title: 'Urbano Latino Mix', itemCount: 45 },
                        { id: 'pl-3', title: 'Trap Argentino Puro', itemCount: 28 },
                        { id: 'pl-4', title: 'Reggaeton Hits', itemCount: 50 },
                      ]
                  ).map((pl) => (
                    <div
                      key={pl.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        if ('thumbnailUrl' in pl) {
                          void handleOpenPlaylist(pl as YouTubePlaylistItem);
                        } else {
                          handleShuffleGustos();
                        }
                      }}
                      style={{
                        background: 'rgba(255, 255, 255, 0.04)',
                        border: '1px solid rgba(255, 255, 255, 0.08)',
                        borderRadius: 14,
                        padding: '12px 10px',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <div
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: 10,
                          backgroundColor: 'rgba(255, 0, 0, 0.15)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          marginBottom: 8,
                        }}
                      >
                        <ListMusic size={18} color="#FF3B5C" />
                      </div>
                      <div
                        style={{
                          fontSize: 13,
                          fontWeight: 700,
                          color: '#FFFFFF',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {pl.title}
                      </div>
                      <div style={{ fontSize: 11, color: '#8E8E93', marginTop: 2 }}>
                        {pl.itemCount} canciones
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {/* B. Artistas que sigues: Horizontal circular avatars */}
          <div style={{ padding: '0 20px' }}>
            <h2 style={{ fontSize: 18, fontWeight: 800, color: '#FFFFFF', margin: '0 0 12px' }}>
              Artistas que sigues
            </h2>
            <div
              className="filter-row-scroll"
              style={{
                display: 'flex',
                gap: 16,
                paddingBottom: 4,
                overflowX: 'auto',
              }}
            >
              {(visibleSubscriptions.length > 0
                ? visibleSubscriptions
                : DEFAULT_FOLLOWED_ARTISTS
              ).map((artist) => {
                const name = 'title' in artist ? artist.title : artist.name;
                const avatar =
                  'thumbnailUrl' in artist ? artist.thumbnailUrl : artist.avatarUrl;
                return (
                  <div
                    key={artist.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => void handleArtistPress(artist)}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      flexShrink: 0,
                      cursor: 'pointer',
                      width: 70,
                    }}
                  >
                    <div
                      style={{
                        width: 66,
                        height: 66,
                        borderRadius: 33,
                        overflow: 'hidden',
                        border: '2px solid rgba(255, 255, 255, 0.12)',
                        backgroundColor: '#1b1e33',
                        boxShadow: '0 4px 12px rgba(0,0,0,0.4)',
                      }}
                    >
                      <img
                        src={avatar}
                        alt={name}
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    </div>
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        color: '#FFFFFF',
                        marginTop: 7,
                        textAlign: 'center',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        width: '100%',
                      }}
                    >
                      {name}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* C. Active Player Card with `⇄ Auto`, `↗ YT`, `✕` buttons */}
          {activeMedia ? (
            <div style={{ padding: '0 20px' }}>
              <div
                style={{
                  background: 'rgba(18, 19, 29, 0.85)',
                  backdropFilter: 'blur(16px)',
                  borderRadius: 20,
                  padding: 12,
                  border: '1px solid rgba(255, 46, 92, 0.22)',
                  boxShadow: '0 10px 30px rgba(0,0,0,0.5), 0 0 20px rgba(255, 46, 92, 0.1)',
                }}
              >
                {/* Header row inside player card */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    marginBottom: 10,
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        fontSize: 14,
                        fontWeight: 700,
                        color: '#FFFFFF',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {activeMedia.title}
                    </div>
                    <div style={{ color: '#8E8E93', fontSize: 11.5, marginTop: 1 }}>
                      {activeMedia.subtitle || 'YouTube'}
                    </div>
                  </div>

                  {/* Actions: ⇄ Auto | ↗ YT | ✕ */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    <button
                      type="button"
                      onClick={() => setAutoAdvance((prev) => !prev)}
                      style={{
                        background: autoAdvance
                          ? 'rgba(34, 197, 94, 0.18)'
                          : 'rgba(255, 255, 255, 0.06)',
                        border: autoAdvance
                          ? '1px solid rgba(34, 197, 94, 0.45)'
                          : '1px solid rgba(255, 255, 255, 0.1)',
                        color: autoAdvance ? '#22c55e' : '#8E8E93',
                        padding: '4px 10px',
                        borderRadius: 9999,
                        fontSize: 11.5,
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 3,
                        cursor: 'pointer',
                      }}
                      title="Auto avanzar al terminar"
                    >
                      ⇄ Auto
                    </button>

                    <a
                      href={activeMedia.url}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        background: 'rgba(255, 46, 92, 0.22)',
                        border: '1px solid rgba(255, 46, 92, 0.45)',
                        color: '#FF3B5C',
                        padding: '4px 10px',
                        borderRadius: 9999,
                        fontSize: 11.5,
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 3,
                        textDecoration: 'none',
                      }}
                      title="Abrir en YouTube"
                    >
                      ↗ YT
                    </a>

                    <button
                      type="button"
                      onClick={() => {
                        sendYouTubeCommand('pauseVideo');
                        setIsYoutubePlaying(false);
                        setActiveMedia(null);
                      }}
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: 14,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#8E8E93',
                        cursor: 'pointer',
                      }}
                      title="Cerrar reproductor"
                    >
                      <X size={16} />
                    </button>
                  </div>
                </div>

                <div
                      style={{
                        position: 'relative',
                        width: '100%',
                        aspectRatio: '16/9',
                        borderRadius: 14,
                        overflow: 'hidden',
                        background: '#000000',
                      }}
                    >
                      <iframe
                        key={`${activeMedia.id}-${playNonce}`}
                        ref={iframeRef}
                        src={iframeSrc}
                        title={activeMedia.title}
                        onLoad={registerIframe}
                        style={{ width: '100%', height: '100%', border: 'none' }}
                        allow="autoplay; accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                        allowFullScreen
                      />
                    </div>

                    {/* Quick controls bar if queue has items */}
                    {ytQueue.length > 1 ? (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 16,
                          marginTop: 10,
                          paddingTop: 4,
                        }}
                      >
                        <button
                          type="button"
                          onClick={playPrevYoutube}
                          style={{ color: '#E0E0E6', padding: 6 }}
                          title="Anterior"
                        >
                          <SkipBack size={18} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (isYoutubePlaying) {
                              sendYouTubeCommand('pauseVideo');
                              setIsYoutubePlaying(false);
                            } else {
                              pauseForExternalPlayback();
                              sendYouTubeCommand('playVideo');
                              setIsYoutubePlaying(true);
                            }
                          }}
                          style={{
                            width: 38,
                            height: 38,
                            borderRadius: 19,
                            backgroundColor: '#FF0000',
                            color: '#FFFFFF',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {isYoutubePlaying ? (
                            <Pause size={18} />
                          ) : (
                            <Play size={18} fill="#FFF" style={{ marginLeft: 2 }} />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => void playNextYoutube()}
                          style={{ color: '#E0E0E6', padding: 6 }}
                          title="Siguiente"
                        >
                          <SkipForward size={18} />
                        </button>
                      </div>
                    ) : null}
              </div>
            </div>
          ) : null}

          {/* D. Sub-tabs Bar: Tus gustos | Mezcla de artistas | Artista individual */}
          <div style={{ padding: '0 20px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <button
                type="button"
                onClick={() => setSubTab('gustos')}
                style={{
                  padding: '6px 16px',
                  borderRadius: 9999,
                  fontSize: 12.5,
                  fontWeight: subTab === 'gustos' ? 700 : 500,
                  backgroundColor:
                    subTab === 'gustos' ? 'rgba(255, 46, 92, 0.25)' : 'transparent',
                  color: subTab === 'gustos' ? '#FF3B5C' : '#8E8E93',
                  border:
                    subTab === 'gustos'
                      ? '1px solid rgba(255, 46, 92, 0.5)'
                      : '1px solid transparent',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                Tus gustos
              </button>

              <button
                type="button"
                onClick={() => setSubTab('mezcla')}
                style={{
                  padding: '6px 14px',
                  borderRadius: 9999,
                  fontSize: 12.5,
                  fontWeight: subTab === 'mezcla' ? 700 : 500,
                  backgroundColor:
                    subTab === 'mezcla' ? 'rgba(255, 46, 92, 0.25)' : 'transparent',
                  color: subTab === 'mezcla' ? '#FF3B5C' : '#8E8E93',
                  border:
                    subTab === 'mezcla'
                      ? '1px solid rgba(255, 46, 92, 0.5)'
                      : '1px solid transparent',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                Mezcla de artistas
              </button>

              <button
                type="button"
                onClick={() => setSubTab('individual')}
                style={{
                  padding: '6px 14px',
                  borderRadius: 9999,
                  fontSize: 12.5,
                  fontWeight: subTab === 'individual' ? 700 : 500,
                  backgroundColor:
                    subTab === 'individual' ? 'rgba(255, 46, 92, 0.25)' : 'transparent',
                  color: subTab === 'individual' ? '#FF3B5C' : '#8E8E93',
                  border:
                    subTab === 'individual'
                      ? '1px solid rgba(255, 46, 92, 0.5)'
                      : '1px solid transparent',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                Artista individual
              </button>
            </div>
          </div>

          {/* E. Section Content: Para ti • Según tus gustos */}
          {subTab === 'gustos' ? (
            <div style={{ padding: '0 20px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 12,
                }}
              >
                <div>
                  <h3
                    style={{
                      fontSize: 17.5,
                      fontWeight: 800,
                      color: '#FFFFFF',
                      margin: 0,
                    }}
                  >
                    Para ti • Según tus gustos
                  </h3>
                  <p style={{ fontSize: 12, color: '#8E8E93', margin: '3px 0 0' }}>
                    {gustosTracks.length} canciones • Se remezcla al terminar
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleShuffleGustos}
                  style={{
                    backgroundColor: '#FFFFFF',
                    color: '#05050A',
                    padding: '6px 14px',
                    borderRadius: 9999,
                    fontSize: 12,
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    border: 'none',
                    cursor: 'pointer',
                    boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
                  }}
                >
                  <Shuffle size={13} color="#05050A" />
                  Mezclar
                </button>
              </div>

              {/* List of track cards */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                {gustosTracks.map((song, idx) => (
                  <div
                    key={song.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => handlePlayGustosTrack(song, idx)}
                    style={{
                      background: 'rgba(255, 255, 255, 0.03)',
                      border: '1px solid rgba(255, 255, 255, 0.07)',
                      borderRadius: 16,
                      padding: '9px 12px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      cursor: 'pointer',
                      transition: 'border-color 0.18s, background-color 0.18s',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 12,
                        minWidth: 0,
                        flex: 1,
                      }}
                    >
                      <img
                        src={song.thumbnailUrl}
                        alt=""
                        style={{
                          width: 48,
                          height: 48,
                          borderRadius: 10,
                          objectFit: 'cover',
                          flexShrink: 0,
                        }}
                      />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            fontSize: 13.5,
                            fontWeight: 700,
                            color: '#FFFFFF',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {song.title}
                        </div>
                        <div
                          style={{
                            fontSize: 11.5,
                            color: '#8E8E93',
                            marginTop: 2,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {song.artist}
                        </div>
                      </div>
                    </div>

                    <div
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 16,
                        border: '1px solid rgba(255, 255, 255, 0.22)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'rgba(255, 255, 255, 0.85)',
                        flexShrink: 0,
                      }}
                    >
                      <Play size={13} fill="rgba(255,255,255,0.85)" style={{ marginLeft: 2 }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* SubTab: Mezcla de artistas */}
          {subTab === 'mezcla' ? (
            <div style={{ padding: '0 20px' }}>
              <div style={{ marginBottom: 12 }}>
                <h3 style={{ fontSize: 17.5, fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
                  Mezcla de tus artistas favoritos
                </h3>
                <p style={{ fontSize: 12, color: '#8E8E93', margin: '3px 0 0' }}>
                  Canciones combinadas de Duki, RUSHER, Tiago PZK, LIT killah y más
                </p>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                {gustosTracks.slice(0, 7).map((song, idx) => (
                  <div
                    key={`mezcla-${song.id}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => handlePlayGustosTrack(song, idx)}
                    style={{
                      background: 'rgba(255, 255, 255, 0.03)',
                      border: '1px solid rgba(255, 255, 255, 0.07)',
                      borderRadius: 16,
                      padding: '9px 12px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
                      <img
                        src={song.thumbnailUrl}
                        alt=""
                        style={{ width: 48, height: 48, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }}
                      />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 700, color: '#FFFFFF', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {song.title}
                        </div>
                        <div style={{ fontSize: 11.5, color: '#8E8E93', marginTop: 2 }}>
                          {song.artist}
                        </div>
                      </div>
                    </div>
                    <div
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 16,
                        border: '1px solid rgba(255, 255, 255, 0.22)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'rgba(255, 255, 255, 0.85)',
                        flexShrink: 0,
                      }}
                    >
                      <Play size={13} fill="rgba(255,255,255,0.85)" style={{ marginLeft: 2 }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* SubTab: Artista individual */}
          {subTab === 'individual' ? (
            <div style={{ padding: '0 20px' }}>
              <div style={{ marginBottom: 12 }}>
                <h3 style={{ fontSize: 17.5, fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
                  Artista: {selectedArtistQuery || 'Duki'}
                </h3>
                <p style={{ fontSize: 12, color: '#8E8E93', margin: '3px 0 0' }}>
                  Canciones destacadas de este artista
                </p>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                {gustosTracks
                  .filter((t) =>
                    selectedArtistQuery
                      ? t.artist.toLowerCase().includes(selectedArtistQuery.toLowerCase()) ||
                        t.title.toLowerCase().includes(selectedArtistQuery.toLowerCase())
                      : true
                  )
                  .map((song, idx) => (
                    <div
                      key={`artist-ind-${song.id}`}
                      role="button"
                      tabIndex={0}
                      onClick={() => handlePlayGustosTrack(song, idx)}
                      style={{
                        background: 'rgba(255, 255, 255, 0.03)',
                        border: '1px solid rgba(255, 255, 255, 0.07)',
                        borderRadius: 16,
                        padding: '9px 12px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
                        <img
                          src={song.thumbnailUrl}
                          alt=""
                          style={{ width: 48, height: 48, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }}
                        />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: 13.5, fontWeight: 700, color: '#FFFFFF', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {song.title}
                          </div>
                          <div style={{ fontSize: 11.5, color: '#8E8E93', marginTop: 2 }}>
                            {song.artist}
                          </div>
                        </div>
                      </div>
                      <div
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: 16,
                          border: '1px solid rgba(255, 255, 255, 0.22)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: 'rgba(255, 255, 255, 0.85)',
                          flexShrink: 0,
                        }}
                      >
                        <Play size={13} fill="rgba(255,255,255,0.85)" style={{ marginLeft: 2 }} />
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* 4. OTHER MAIN TABS / SEARCH RESULTS / PLAYLIST DETAILS */}
      <div style={{ padding: '0 20px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        {searchError ? (
          <div
            style={{
              padding: '10px 14px',
              borderRadius: 12,
              background: 'rgba(255, 59, 92, 0.14)',
              border: `1px solid ${COLORS.red}`,
              color: COLORS.red,
              fontSize: 13,
            }}
          >
            {searchError}
          </div>
        ) : null}

        {busyInner || youtubeLoading ? (
          <div style={{ color: COLORS.red, fontSize: 13, fontWeight: 700 }}>
            Cargando música de YouTube...
          </div>
        ) : null}

        {/* Search Results */}
        {searchResults ? (
          <div
            style={{
              background: COLORS.surface,
              borderRadius: 18,
              padding: 14,
              border: `1px solid ${COLORS.border}`,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <span style={{ fontWeight: 800, fontSize: 15 }}>
                Resultados ({searchResults.length})
              </span>
              <button
                type="button"
                onClick={() => setSearchResults(null)}
                style={{ color: COLORS.textMuted, fontSize: 12.5 }}
              >
                Cerrar
              </button>
            </div>
            {searchResults.map((v, idx) => (
              <button
                key={v.id}
                type="button"
                className="track-row"
                onClick={() => playFromQueue(videosToMediaQueue(searchResults), idx)}
              >
                {v.thumbnailUrl ? (
                  <img
                    src={v.thumbnailUrl}
                    alt=""
                    style={{ width: 52, height: 38, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }}
                  />
                ) : null}
                <div className="track-meta">
                  <div className="track-title">{v.title}</div>
                  <div className="track-artist">{v.channelTitle}</div>
                </div>
                <Play size={16} color={COLORS.red} />
              </button>
            ))}
          </div>
        ) : null}

        {/* Selected Playlist Videos */}
        {selectedPlaylist ? (
          <div
            style={{
              background: COLORS.surface,
              borderRadius: 18,
              padding: 14,
              border: `1px solid ${COLORS.border}`,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <span style={{ fontWeight: 800, fontSize: 15 }}>{selectedPlaylist.title}</span>
              <button
                type="button"
                onClick={() => setSelectedPlaylist(null)}
                style={{ color: COLORS.cyan, fontSize: 12.5, fontWeight: 700 }}
              >
                Cerrar
              </button>
            </div>
            {playlistVideos.map((v, idx) => (
              <button
                key={`${v.id}-${idx}`}
                type="button"
                className="track-row"
                onClick={() => playFromQueue(videosToMediaQueue(playlistVideos), idx)}
              >
                {v.thumbnailUrl ? (
                  <img
                    src={v.thumbnailUrl}
                    alt=""
                    style={{ width: 52, height: 38, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }}
                  />
                ) : null}
                <div className="track-meta">
                  <div className="track-title">{v.title}</div>
                  <div className="track-artist">{v.channelTitle}</div>
                </div>
              </button>
            ))}
          </div>
        ) : null}

        {/* Tab: Me gusta */}
        {activeFilter === 'likes' ? (
          <div
            style={{
              background: COLORS.surface,
              borderRadius: 18,
              padding: 14,
              border: `1px solid ${COLORS.border}`,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: 15, marginBottom: 10 }}>
              <Heart size={16} color={COLORS.magenta} />
              Videos con Me gusta ({googleAccessToken ? youtubeLikedVideos.length : 24})
            </div>
            {!googleAccessToken ? (
              <div>
                <p style={{ color: COLORS.textSecondary, fontSize: 13, margin: '0 0 12px', lineHeight: 1.5 }}>
                  Conecta tu cuenta Google para sincronizar tus canciones con "Me gusta" de YouTube.
                </p>
                <button
                  type="button"
                  onClick={() => void signInWithGoogle()}
                  style={{
                    padding: '8px 16px',
                    borderRadius: 10,
                    backgroundColor: '#FFFFFF',
                    color: '#05050A',
                    fontWeight: 700,
                    fontSize: 13,
                  }}
                >
                  Iniciar sesión con Google
                </button>
              </div>
            ) : youtubeLikedVideos.length === 0 ? (
              <p style={{ color: COLORS.textMuted, fontSize: 13, margin: 0 }}>
                No tienes videos con Me gusta registrados en tu cuenta de YouTube.
              </p>
            ) : (
              <div style={{ maxHeight: 420, overflowY: 'auto' }}>
                {youtubeLikedVideos.map((v, idx) => (
                  <button
                    key={v.id}
                    type="button"
                    className="track-row"
                    onClick={() => playFromQueue(videosToMediaQueue(youtubeLikedVideos), idx)}
                  >
                    {v.thumbnailUrl ? (
                      <img
                        src={v.thumbnailUrl}
                        alt=""
                        style={{ width: 52, height: 38, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }}
                      />
                    ) : null}
                    <div className="track-meta">
                      <div className="track-title">{v.title}</div>
                      <div className="track-artist">{v.channelTitle}</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {/* Tab: Playlists */}
        {activeFilter === 'playlists' ? (
          <div
            style={{
              background: COLORS.surface,
              borderRadius: 18,
              padding: 14,
              border: `1px solid ${COLORS.border}`,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: 15, marginBottom: 10 }}>
              <ListMusic size={16} color={COLORS.cyan} />
              Tus Playlists de YouTube ({googleAccessToken ? youtubePlaylists.length : 7})
            </div>
            {!googleAccessToken ? (
              <div>
                <p style={{ color: COLORS.textSecondary, fontSize: 13, margin: '0 0 12px', lineHeight: 1.5 }}>
                  Conecta tu cuenta Google para cargar tus playlists creadas en YouTube.
                </p>
                <button
                  type="button"
                  onClick={() => void signInWithGoogle()}
                  style={{
                    padding: '8px 16px',
                    borderRadius: 10,
                    backgroundColor: '#FFFFFF',
                    color: '#05050A',
                    fontWeight: 700,
                    fontSize: 13,
                  }}
                >
                  Iniciar sesión con Google
                </button>
              </div>
            ) : youtubePlaylists.length === 0 ? (
              <p style={{ color: COLORS.textMuted, fontSize: 13, margin: 0 }}>
                No se encontraron playlists en tu cuenta.
              </p>
            ) : (
              youtubePlaylists.map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  className="track-row"
                  onClick={() => void handleOpenPlaylist(pl)}
                >
                  {pl.thumbnailUrl ? (
                    <img
                      src={pl.thumbnailUrl}
                      alt=""
                      style={{ width: 52, height: 38, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }}
                    />
                  ) : (
                    <Music size={20} color={COLORS.cyan} />
                  )}
                  <div className="track-meta">
                    <div className="track-title">{pl.title}</div>
                    <div className="track-artist">{pl.itemCount} elementos</div>
                  </div>
                </button>
              ))
            )}
          </div>
        ) : null}

        {/* Tab: Canales */}
        {activeFilter === 'channels' ? (
          <div
            style={{
              background: COLORS.surface,
              borderRadius: 18,
              padding: 14,
              border: `1px solid ${COLORS.border}`,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: 15 }}>
                <User size={16} color={COLORS.cyan} />
                Canales que sigues ({googleAccessToken ? visibleSubscriptions.length : 22})
              </div>
              {orderedYouTubeSubscriptions.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setShowChannelsModal(true)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    fontSize: 12,
                    fontWeight: 700,
                    color: COLORS.cyan,
                  }}
                >
                  <Settings2 size={14} />
                  Gestionar
                </button>
              ) : null}
            </div>

            {visibleSubscriptions.length > 0 ? (
              <div style={{ maxHeight: 420, overflowY: 'auto' }}>
                {visibleSubscriptions.map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    className="track-row"
                    onClick={() => void handleArtistPress(sub)}
                  >
                    {sub.thumbnailUrl ? (
                      <img
                        src={sub.thumbnailUrl}
                        alt=""
                        style={{ width: 42, height: 42, borderRadius: 21, objectFit: 'cover', flexShrink: 0 }}
                      />
                    ) : (
                      <User size={22} color={COLORS.textMuted} />
                    )}
                    <div className="track-meta">
                      <div className="track-title">{sub.title}</div>
                      <div className="track-artist">
                        {sub.isMusicChannel ? 'Artista musical' : 'Canal de YouTube'}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {DEFAULT_FOLLOWED_ARTISTS.map((artist) => (
                  <button
                    key={artist.id}
                    type="button"
                    className="track-row"
                    onClick={() => void handleArtistPress(artist)}
                  >
                    <img
                      src={artist.avatarUrl}
                      alt={artist.name}
                      style={{ width: 42, height: 42, borderRadius: 21, objectFit: 'cover', flexShrink: 0 }}
                    />
                    <div className="track-meta">
                      <div className="track-title">{artist.name}</div>
                      <div className="track-artist">Artista musical</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </div>

      <FollowedChannelsModal
        visible={showChannelsModal}
        onClose={() => setShowChannelsModal(false)}
      />

      {/* Save YouTube Link Modal */}
      {showSaveLinkModal ? (
        <div className="modal-backdrop" onClick={() => setShowSaveLinkModal(false)}>
          <div
            className="modal-card"
            style={{ borderColor: `${COLORS.red}66` }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 17, fontWeight: 800 }}>
                <Bookmark size={18} color={COLORS.red} />
                Guardar enlace de YouTube
              </div>
              <button
                type="button"
                onClick={() => setShowSaveLinkModal(false)}
                className="track-icon-btn"
                style={{ width: 32, height: 32 }}
              >
                <X size={18} color={COLORS.textMuted} />
              </button>
            </div>

            <p style={{ color: COLORS.textSecondary, fontSize: 13, margin: '2px 0 6px', lineHeight: 1.4 }}>
              Pega cualquier enlace de video o playlist de YouTube para reproducirlo y guardarlo en tu colección.
            </p>

            {bookmarkError ? (
              <div style={{ color: COLORS.red, fontSize: 12.5 }}>{bookmarkError}</div>
            ) : null}

            <input
              className="modal-input"
              placeholder="https://www.youtube.com/watch?v=... o playlist"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              autoFocus
            />

            <input
              className="modal-input"
              placeholder="Título personalizado (opcional)"
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
            />

            <div className="modal-actions" style={{ marginTop: 6 }}>
              <button
                type="button"
                onClick={() => setShowSaveLinkModal(false)}
                style={{ padding: '9px 14px', color: COLORS.textSecondary, fontWeight: 600 }}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  handleSaveBookmark();
                  setShowSaveLinkModal(false);
                }}
                style={{
                  background: COLORS.red,
                  color: '#FFF',
                  padding: '9px 18px',
                  borderRadius: 12,
                  fontWeight: 800,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <Plus size={16} />
                Guardar y Reproducir
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
