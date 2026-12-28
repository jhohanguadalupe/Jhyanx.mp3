import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File } from 'expo-file-system';
import {
  Asset,
  AssetField,
  MediaType,
  Query,
  getPermissionsAsync,
  requestPermissionsAsync,
} from 'expo-media-library';
import {
  setAudioModeAsync,
  useAudioPlaylist,
  useAudioPlaylistStatus,
} from 'expo-audio';
import { DeviceEventEmitter, Platform } from 'react-native';
import { IS_TV_EDITION } from '../config/tvMode';
import { EQUALIZER_PRESETS } from '../constants/equalizer';
import {
  createListeningSessionId,
  LISTENING_PLAY_THRESHOLD_MS,
  upsertListeningSession,
  type ListeningSessionRecord,
} from '../services/listeningStats';
import type {
  EqualizerPresetId,
  EqualizerState,
  OnlineBookmark,
  Playlist,
  RepeatMode,
  SleepTimerMode,
  Track,
} from '../types/music';
import {
  getGradientForSeed,
  parseAudioFilename,
  parseOnlineMusicUrl,
} from '../utils/formatters';
import { extractAudioMetadata, isArtworkUriAvailable } from '../utils/audioMetadata';

const STORAGE_KEYS = {
  IMPORTED_TRACKS: '@pulsebeat/imported_tracks_v1',
  PLAYLISTS: '@pulsebeat/playlists_v1',
  FAVORITES: '@pulsebeat/favorites_v1',
  LYRICS: '@pulsebeat/lyrics_v1',
  EQUALIZER: '@pulsebeat/equalizer_v1',
  ONLINE_BOOKMARKS: '@pulsebeat/online_bookmarks_v1',
  RECENT_IDS: '@pulsebeat/recent_ids_v1',
  DEVICE_TRACKS: '@pulsebeat/device_tracks_cache_v1',
  DEVICE_TRACKS_SCAN_TIME: '@pulsebeat/device_tracks_scan_time_v1',
};

// A recent local index is reused at launch instead of rescanning thousands of
// MediaStore rows while the user is trying to start playback. The Library
// refresh action still performs an immediate full scan at any time.
const DEVICE_TRACKS_CACHE_MAX_AGE_MS = 6 * 60 * 60 * 1000;
const NATIVE_QUEUE_WINDOW_SIZE = 16;

function nativeQueueMatchesTracks(
  tracks: Track[],
  baseIndex: number,
  nativeTrackCount: number,
  preparedTrackIds: string[] | null
): boolean {
  if (!preparedTrackIds || preparedTrackIds.length !== nativeTrackCount) return false;
  return preparedTrackIds.every(
    (trackId, localIndex) => tracks[baseIndex + localIndex]?.id === trackId
  );
}

const DEFAULT_BOOKMARKS: OnlineBookmark[] = [
  {
    id: 'yt-lofi-demo',
    platform: 'youtube',
    title: 'Lofi Hip Hop Radio — Beats para relajarse',
    url: 'https://www.youtube.com/watch?v=jfKfPfyJRdk',
    embedUrl:
      'https://www.youtube.com/embed/jfKfPfyJRdk?playsinline=1&rel=0&enablejsapi=1&origin=https://com.pulsebeat.personalplayer',
    deepLinkUrl: 'https://www.youtube.com/watch?v=jfKfPfyJRdk',
    addedAt: 1,
  },
];

interface PlayerContextValue {
  // Library
  deviceTracks: Track[];
  importedTracks: Track[];
  allTracks: Track[];
  isScanning: boolean;
  permissionStatus: string;
  scanError: string | null;
  scanDeviceAudio: (promptPermission?: boolean) => Promise<void>;
  importFolderAudio: () => Promise<{ imported: number; totalFound: number; canceled?: boolean }>;
  importAudioFiles: () => Promise<number>;
  addDirectAudioUrl: (url: string, title?: string, artist?: string) => Promise<boolean>;
  deleteTrack: (track: Track) => Promise<void>;
  prefetchTrackMetadata: (tracks: Track[]) => Promise<void>;

  // Playback
  currentTrack: Track | null;
  queue: Track[];
  queueIndex: number;
  isPlaying: boolean;
  isBuffering: boolean;
  duration: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  playbackRate: number;
  volume: number;
  playTrack: (track: Track, newQueue?: Track[]) => Promise<void>;
  togglePlayPause: () => void;
  playNext: () => Promise<void>;
  playPrevious: () => Promise<void>;
  seekTo: (seconds: number) => Promise<void>;
  toggleShuffle: () => void;
  cycleRepeatMode: () => void;
  setPlaybackRate: (rate: number) => void;
  setVolume: (vol: number) => void;
  pauseForExternalPlayback: () => void;

  // Queue helpers
  addToQueue: (track: Track) => void;
  playNextInQueue: (track: Track) => void;
  removeFromQueue: (index: number) => void;
  clearQueue: () => void;

  // Favorites & Recents
  favoriteIds: string[];
  recentIds: string[];
  isFavorite: (trackId: string) => boolean;
  toggleFavorite: (trackId: string) => void;

  // Playlists
  playlists: Playlist[];
  createPlaylist: (name: string) => Playlist | null;
  renamePlaylist: (playlistId: string, newName: string) => void;
  deletePlaylist: (playlistId: string) => void;
  addTrackToPlaylist: (playlistId: string, trackId: string) => void;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => void;

  // Lyrics
  lyricsMap: Record<string, string>;
  getLyricsForTrack: (trackId: string) => string;
  setTrackLyrics: (trackId: string, rawLyrics: string) => void;

  // Equalizer
  eqState: EqualizerState;
  setEqEnabled: (enabled: boolean) => void;
  selectEqPreset: (presetId: EqualizerPresetId) => void;
  updateEqBand: (index: number, value: number) => void;

  // Sleep Timer
  sleepTimerMode: SleepTimerMode;
  sleepSecondsLeft: number;
  setSleepTimerMinutes: (minutes: number) => void;
  setSleepTimerEndOfTrack: () => void;
  cancelSleepTimer: () => void;

  // Online Hub (YouTube)
  onlineBookmarks: OnlineBookmark[];
  addOnlineBookmark: (
    rawUrl: string,
    customTitle?: string
  ) => { ok: boolean; error?: string; item?: OnlineBookmark };
  removeOnlineBookmark: (id: string) => void;
}

interface PlaybackProgressContextValue {
  currentTime: number;
  duration: number;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);
const PlaybackProgressContext = createContext<PlaybackProgressContextValue | null>(null);

function TvBookmarksPlayerProvider({ children }: { children: React.ReactNode }) {
  const [onlineBookmarks, setOnlineBookmarks] = useState<OnlineBookmark[]>(DEFAULT_BOOKMARKS);
  const loadedRef = useRef(false);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(STORAGE_KEYS.ONLINE_BOOKMARKS)
      .then((raw) => {
        if (!active || !raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) setOnlineBookmarks(parsed);
      })
      .catch(() => {})
      .finally(() => {
        loadedRef.current = true;
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!loadedRef.current) return;
    AsyncStorage.setItem(STORAGE_KEYS.ONLINE_BOOKMARKS, JSON.stringify(onlineBookmarks)).catch(() => {});
  }, [onlineBookmarks]);

  const addOnlineBookmark = useCallback(
    (
      rawUrl: string,
      customTitle?: string
    ): { ok: boolean; error?: string; item?: OnlineBookmark } => {
      const parsed = parseOnlineMusicUrl(rawUrl);
      if (!parsed) {
        return {
          ok: false,
          error:
            'Enlace no reconocido. Pega un enlace válido de YouTube (youtube.com / youtu.be).',
        };
      }
      const item: OnlineBookmark = {
        id: `online-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        platform: parsed.platform,
        title: customTitle?.trim() || parsed.defaultTitle,
        url: rawUrl.trim(),
        embedUrl: parsed.embedUrl,
        deepLinkUrl: parsed.deepLinkUrl,
        addedAt: Date.now(),
      };
      setOnlineBookmarks((prev) => [item, ...prev]);
      return { ok: true, item };
    },
    []
  );

  const removeOnlineBookmark = useCallback((id: string) => {
    setOnlineBookmarks((prev) => prev.filter((b) => b.id !== id));
  }, []);

  const noopAsync = useCallback(async () => {}, []);
  const value = useMemo<PlayerContextValue>(
    () => ({
      deviceTracks: [],
      importedTracks: [],
      allTracks: [],
      isScanning: false,
      permissionStatus: 'granted',
      scanError: null,
      scanDeviceAudio: noopAsync,
      importAudioFiles: async () => 0,
      importFolderAudio: async () => ({ imported: 0, totalFound: 0 }),
      addDirectAudioUrl: async () => false,
      deleteTrack: noopAsync,
      prefetchTrackMetadata: noopAsync,
      queue: [],
      queueIndex: -1,
      currentTrack: null,
      isPlaying: false,
      isBuffering: false,
      duration: 0,
      shuffle: false,
      repeatMode: 'all',
      playbackRate: 1,
      volume: 1,
      playTrack: noopAsync,
      togglePlayPause: noopAsync,
      playNext: noopAsync,
      playPrevious: noopAsync,
      seekTo: noopAsync,
      toggleShuffle: () => {},
      cycleRepeatMode: () => {},
      setPlaybackRate: () => {},
      setVolume: () => {},
      pauseForExternalPlayback: noopAsync,
      addToQueue: () => {},
      playNextInQueue: () => {},
      removeFromQueue: () => {},
      clearQueue: () => {},
      favoriteIds: [],
      recentIds: [],
      isFavorite: () => false,
      toggleFavorite: () => {},
      playlists: [],
      createPlaylist: () => ({ id: '', name: '', trackIds: [], createdAt: 0 }),
      renamePlaylist: () => {},
      deletePlaylist: () => {},
      addTrackToPlaylist: () => {},
      removeTrackFromPlaylist: () => {},
      lyricsMap: {},
      getLyricsForTrack: () => '',
      setTrackLyrics: () => {},
      eqState: { enabled: false, preset: 'normal', bands: [0, 0, 0, 0, 0] },
      setEqEnabled: () => {},
      selectEqPreset: () => {},
      updateEqBand: () => {},
      sleepTimerMode: 'off',
      sleepSecondsLeft: 0,
      setSleepTimerMinutes: () => {},
      setSleepTimerEndOfTrack: () => {},
      cancelSleepTimer: () => {},
      onlineBookmarks,
      addOnlineBookmark,
      removeOnlineBookmark,
    }),
    [addOnlineBookmark, noopAsync, onlineBookmarks, removeOnlineBookmark]
  );

  const progressValue = useMemo<PlaybackProgressContextValue>(
    () => ({ currentTime: 0, duration: 0 }),
    []
  );

  return (
    <PlayerContext.Provider value={value}>
      <PlaybackProgressContext.Provider value={progressValue}>
        {children}
      </PlaybackProgressContext.Provider>
    </PlayerContext.Provider>
  );
}

export function PlayerProvider({ children }: { children: React.ReactNode }) {
  if (IS_TV_EDITION || Platform.isTV) {
    return <TvBookmarksPlayerProvider>{children}</TvBookmarksPlayerProvider>;
  }
  return <FullPlayerProvider>{children}</FullPlayerProvider>;
}

function FullPlayerProvider({ children }: { children: React.ReactNode }) {
  const player = useAudioPlaylist({
    sources: [],
    updateInterval: 250,
    loop: 'none',
  });
  const status = useAudioPlaylistStatus(player);
  const playbackStatusRef = useRef(status);
  useEffect(() => {
    playbackStatusRef.current = status;
  }, [status]);

  const [deviceTracks, setDeviceTracks] = useState<Track[]>([]);
  const [importedTracks, setImportedTracks] = useState<Track[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [permissionStatus, setPermissionStatus] = useState<string>('undetermined');
  const [scanError, setScanError] = useState<string | null>(null);

  const [queue, setQueue] = useState<Track[]>([]);
  const [queueIndex, setQueueIndex] = useState<number>(-1);
  // Keep navigation in sync with rapid taps before React has rendered the
  // previous state update. The native media session can send several skips
  // in quick succession.
  const queueIndexRef = useRef(-1);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('all');
  const [playbackRate, setPlaybackRateState] = useState(1.0);
  const [volume, setVolumeState] = useState(1.0);

  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [lyricsMap, setLyricsMap] = useState<Record<string, string>>({});
  const [eqState, setEqState] = useState<EqualizerState>({
    enabled: true,
    preset: 'normal',
    bands: [0, 0, 0, 0, 0],
  });
  const [onlineBookmarks, setOnlineBookmarks] = useState<OnlineBookmark[]>(DEFAULT_BOOKMARKS);
  const [storageReady, setStorageReady] = useState(false);

  const [sleepTimerMode, setSleepTimerMode] = useState<SleepTimerMode>('off');
  const [sleepSecondsLeft, setSleepSecondsLeft] = useState<number>(0);

  const isStorageLoadedRef = useRef(false);
  const deviceLibraryScanSucceededRef = useRef(false);
  const deviceTracksCacheLoadedRef = useRef(false);
  const deviceTracksLastScanAtRef = useRef(0);
  const finishHandledRef = useRef(false);
  const finishedTrackKeyRef = useRef<string | null>(null);
  const attemptedMetadataIdsRef = useRef<Set<string>>(new Set());
  const resolvedTrackUrisRef = useRef<Map<string, string>>(new Map());
  const resolvingTrackUrisRef = useRef<Map<string, Promise<string>>>(new Map());
  // The native player only holds a moving window of tracks. Keep the full
  // logical queue in React so tapping a song never requires resolving every
  // asset before playback can begin.
  const preparedQueueTrackIdsRef = useRef<string[] | null>(null);
  const nativeQueueBaseIndexRef = useRef(0);
  const nativeQueueTrackCountRef = useRef(0);
  const trackStartGenerationRef = useRef(0);
  const nativeQueueRevisionRef = useRef(0);
  const nativePrefetchActiveRef = useRef(false);
  const pendingNativePrefetchTracksRef = useRef<Track[] | null>(null);
  const lockScreenControlsActiveRef = useRef(false);
  const lastLockScreenPayloadKeyRef = useRef<string | null>(null);
  const queueRef = useRef<Track[]>(queue);
  const currentTimeRef = useRef(0);
  const sleepTimerModeRef = useRef<SleepTimerMode>(sleepTimerMode);
  const suppressSleepEndOnManualSkipRef = useRef(false);
  const localListeningSessionRef = useRef<ListeningSessionRecord | null>(null);
  const localListeningPositionRef = useRef<{ trackId: string; seconds: number } | null>(null);
  const currentTrack = queueIndex >= 0 && queueIndex < queue.length ? queue[queueIndex] : null;

  useEffect(() => {
    queueIndexRef.current = queueIndex;
  }, [queueIndex]);

  useEffect(() => {
    queueRef.current = queue;
    currentTimeRef.current = status.currentTime;
    sleepTimerModeRef.current = sleepTimerMode;
  }, [queue, sleepTimerMode, status.currentTime]);

  const resolveTrackUri = useCallback(async (track: Track) => {
    const cachedUri = resolvedTrackUrisRef.current.get(track.id);
    if (cachedUri) return cachedUri;

    // MediaLibrary already provides a playable content:// URI for each audio
    // asset. Use it directly so tapping a local song does not wait for another
    // native asset lookup (which can take several seconds on slower phones).
    if (/^(content|file|https?):\/\//i.test(track.uri)) {
      resolvedTrackUrisRef.current.set(track.id, track.uri);
      return track.uri;
    }

    const pending = resolvingTrackUrisRef.current.get(track.id);
    if (pending) return pending;

    const request = (async () => {
      if (track.mediaAssetId) {
        try {
          const resolved = await new Asset(track.mediaAssetId).getUri();
          if (resolved) {
            resolvedTrackUrisRef.current.set(track.id, resolved);
            return resolved;
          }
        } catch {
          // Fall back to the URI already stored in the library.
        }
      }
      resolvedTrackUrisRef.current.set(track.id, track.uri);
      return track.uri;
    })();
    resolvingTrackUrisRef.current.set(track.id, request);
    try {
      return await request;
    } finally {
      if (resolvingTrackUrisRef.current.get(track.id) === request) {
        resolvingTrackUrisRef.current.delete(track.id);
      }
    }
  }, []);

  useEffect(() => {
    // Repeat-all is handled against the full logical queue. The native player
    // only holds a window, so looping its window would repeat the wrong songs.
    player.loop = repeatMode === 'one' ? 'single' : 'none';
  }, [player, repeatMode]);

  const enrichTracksMetadata = useCallback(async (tracksToCheck: Track[]) => {
    const staleArtworkIds = new Set(
      tracksToCheck
        .filter((track) => track.artworkUri && !isArtworkUriAvailable(track.artworkUri))
        .map((track) => track.id)
    );
    const pending = tracksToCheck.filter(
      (t) =>
        t.source !== 'url' &&
        (!t.artworkUri || staleArtworkIds.has(t.id)) &&
        !attemptedMetadataIdsRef.current.has(t.id)
    );
    if (staleArtworkIds.size > 0) {
      const clearMissingArtwork = (list: Track[]) =>
        list.map((track) =>
          staleArtworkIds.has(track.id) ? { ...track, artworkUri: undefined } : track
        );
      setImportedTracks(clearMissingArtwork);
      setDeviceTracks(clearMissingArtwork);
      setQueue(clearMissingArtwork);
    }
    if (pending.length === 0) return;

    for (const t of pending) {
      attemptedMetadataIdsRef.current.add(t.id);
    }

    // Read small batches without blocking ExoPlayer, and flush once per batch of
    // 4 so LibraryScreen does not re-sort the full catalog every two rows.
    const BATCH_SIZE = 4;
    for (let i = 0; i < pending.length; i += BATCH_SIZE) {
      const batch = pending.slice(i, i + BATCH_SIZE);
      const updates = new Map<
        string,
        { artworkUri?: string; title?: string; artist?: string; album?: string }
      >();

      await Promise.all(
        batch.map(async (track) => {
          try {
            const targetUri = await resolveTrackUri(track);
            if (!targetUri) return;
            const meta = await extractAudioMetadata(targetUri, track.id);
            if (meta.artworkUri || meta.title || meta.artist || meta.album) {
              updates.set(track.id, meta);
            }
          } catch {
            // Skip unreadable track metadata
          }
        })
      );

      if (updates.size > 0) {
        const applyPatch = (list: Track[]) =>
          list.map((t) => {
            const patch = updates.get(t.id);
            if (!patch) return t;
            return {
              ...t,
              artworkUri: patch.artworkUri || t.artworkUri,
              title: patch.title && patch.title.length > 0 ? patch.title : t.title,
              artist:
                patch.artist && patch.artist.length > 0 ? patch.artist : t.artist,
              album: patch.album && patch.album.length > 0 ? patch.album : t.album,
            };
          });

        setImportedTracks((prev) => applyPatch(prev));
        setDeviceTracks((prev) => applyPatch(prev));
        setQueue((prev) => applyPatch(prev));
      }
    }
  }, [resolveTrackUri]);

  const prefetchTrackMetadata = useCallback(
    (tracksToWarm: Track[]) => {
      return enrichTracksMetadata(tracksToWarm);
    },
    [enrichTracksMetadata]
  );

  // Configure background audio mode once at startup
  useEffect(() => {
    setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'doNotMix',
    }).catch(() => {
      // Safe fallback on web or unsupported environments
    });
  }, []);

  // Count media-time progress rather than wall time. This excludes pauses and
  // buffering, while keeping a single listen session across tab changes/pauses.
  useEffect(() => {
    const track = currentTrack;
    if (!track) {
      const pending = localListeningSessionRef.current;
      localListeningSessionRef.current = null;
      localListeningPositionRef.current = null;
      if (pending) void upsertListeningSession(pending);
      return;
    }

    let record = localListeningSessionRef.current;
    if (!record || record.trackId !== track.id) {
      if (record) void upsertListeningSession(record);
      const now = Date.now();
      record = {
        id: createListeningSessionId('local'),
        source: 'local',
        trackId: track.id,
        title: track.title,
        artist: track.artist,
        imageUri: track.artworkUri,
        listenedMs: 0,
        startedAt: now,
        updatedAt: now,
      };
      localListeningSessionRef.current = record;
      localListeningPositionRef.current = null;
    } else {
      record.title = track.title;
      record.artist = track.artist;
      record.imageUri = track.artworkUri || record.imageUri;
    }

    const timer = setInterval(() => {
      const active = localListeningSessionRef.current;
      if (!active || active.trackId !== track.id) return;
      const liveStatus = playbackStatusRef.current;
      const position = liveStatus.currentTime;
      const previous = localListeningPositionRef.current;
      const now = Date.now();

      // A completed short track can repeat without changing currentTrack.
      // Start a fresh record when the player wraps back to the beginning.
      if (
        (active.completed || active.playCounted) &&
        previous?.trackId === track.id &&
        position + 2 < previous.seconds
      ) {
        const replay: ListeningSessionRecord = {
          id: createListeningSessionId('local'),
          source: 'local',
          trackId: track.id,
          title: track.title,
          artist: track.artist,
          imageUri: track.artworkUri,
          listenedMs: 0,
          durationMs: liveStatus.duration > 0 ? Math.round(liveStatus.duration * 1000) : undefined,
          startedAt: now,
          updatedAt: now,
        };
        localListeningSessionRef.current = replay;
        localListeningPositionRef.current = { trackId: track.id, seconds: position };
        void upsertListeningSession(replay);
        return;
      }

      if (liveStatus.duration > 0) active.durationMs = Math.round(liveStatus.duration * 1000);
      if (liveStatus.playing && !liveStatus.isBuffering && Number.isFinite(position)) {
        if (previous?.trackId === track.id) {
          const deltaSeconds = position - previous.seconds;
          if (deltaSeconds > 0 && deltaSeconds <= 1.5) {
            active.listenedMs += Math.round(deltaSeconds * 1000);
          }
        }
        if (active.listenedMs >= LISTENING_PLAY_THRESHOLD_MS) active.playCounted = true;
      }
      localListeningPositionRef.current = { trackId: track.id, seconds: position };
      active.updatedAt = now;
      void upsertListeningSession(active);
    }, 1000);

    return () => {
      clearInterval(timer);
      if (localListeningSessionRef.current?.id === record.id) void upsertListeningSession(record);
    };
  }, [currentTrack?.artworkUri, currentTrack?.artist, currentTrack?.id, currentTrack?.title]);

  useEffect(() => {
    if (!status.didJustFinish || !currentTrack) return;
    const session = localListeningSessionRef.current;
    if (!session || session.trackId !== currentTrack.id || session.completed) return;
    session.completed = true;
    if (status.duration > 0) session.durationMs = Math.round(status.duration * 1000);
    if (
      session.durationMs && session.durationMs < LISTENING_PLAY_THRESHOLD_MS &&
      session.listenedMs >= session.durationMs * 0.5
    ) session.playCounted = true;
    session.updatedAt = Date.now();
    void upsertListeningSession(session);
  }, [currentTrack?.id, status.didJustFinish, status.duration]);

  const syncLockScreenMetadata = useCallback(
    (track: Track, allowActivate: boolean) => {
      if (Platform.OS === 'web' || Constants.appOwnership === 'expo') return;
      const payloadKey = `${track.title}|${track.artist}|${track.album}|${track.artworkUri ?? ''}`;

      try {
        if (!lockScreenControlsActiveRef.current) {
          if (!allowActivate) return;
          player.setActiveForLockScreen?.(
            true,
            {
              title: track.title,
              artist: track.artist,
              albumTitle: track.album,
              artworkUrl: track.artworkUri,
            },
            { showNextTrack: true, showPreviousTrack: true }
          );
          lockScreenControlsActiveRef.current = true;
          lastLockScreenPayloadKeyRef.current = payloadKey;
          return;
        }

        if (lastLockScreenPayloadKeyRef.current === payloadKey) return;
        player.updateLockScreenMetadata?.({
          title: track.title,
          artist: track.artist,
          albumTitle: track.album,
          artworkUrl: track.artworkUri,
        });
        lastLockScreenPayloadKeyRef.current = payloadKey;
      } catch {
        lockScreenControlsActiveRef.current = false;
        lastLockScreenPayloadKeyRef.current = null;
        // Lock screen API is only active in native builds with MediaSession.
      }
    },
    [player]
  );

  const prefetchNativeQueue = useCallback((tracks: Track[]) => {
    // Do not tie look-ahead loading to an individual track-start request.
    // A rapid skip should not cancel the queue fill and strand playback at a
    // four-item batch boundary.
    pendingNativePrefetchTracksRef.current = tracks;
    if (nativePrefetchActiveRef.current) return;

    nativePrefetchActiveRef.current = true;
    void (async () => {
      try {
        while (pendingNativePrefetchTracksRef.current) {
          const sourceTracks = pendingNativePrefetchTracksRef.current;
          pendingNativePrefetchTracksRef.current = null;
          const revision = nativeQueueRevisionRef.current;
          const baseIndex = nativeQueueBaseIndexRef.current;
          const targetAnchor = Math.max(baseIndex, queueIndexRef.current);
          const windowEnd = Math.min(
            sourceTracks.length,
            targetAnchor + NATIVE_QUEUE_WINDOW_SIZE
          );

          while (
            revision === nativeQueueRevisionRef.current &&
            baseIndex === nativeQueueBaseIndexRef.current
          ) {
            const batchStart = baseIndex + nativeQueueTrackCountRef.current;
            if (batchStart >= windowEnd) break;
            const batchEnd = Math.min(batchStart + 4, windowEnd);
            const resolved = await Promise.all(
              sourceTracks.slice(batchStart, batchEnd).map(async (track) => ({
                id: track.id,
                uri: await resolveTrackUri(track),
                name: track.title,
              }))
            );
            if (
              revision !== nativeQueueRevisionRef.current ||
              baseIndex !== nativeQueueBaseIndexRef.current
            ) break;

            // The active start path may have inserted the immediate next item
            // while these URIs were resolving. Append only the still-missing
            // suffix so the native timeline remains contiguous and duplicate-free.
            const currentStart = baseIndex + nativeQueueTrackCountRef.current;
            const appendFrom = Math.max(0, currentStart - batchStart);
            const append = resolved.slice(appendFrom);
            append.forEach(({ uri, name }) => player.add({ uri, name }));
            preparedQueueTrackIdsRef.current?.push(...append.map(({ id }) => id));
            nativeQueueTrackCountRef.current += append.length;
            await new Promise<void>((resolve) => setTimeout(resolve, 35));
          }
        }
      } catch {
        // Preserve playback; another queue navigation can resume look-ahead.
      } finally {
        nativePrefetchActiveRef.current = false;
      }
    })();
  }, [player, resolveTrackUri]);

  useEffect(() => {
    const subscription = player.addListener('trackChanged', ({ currentIndex }) => {
      if (currentIndex < 0) return;
      const logicalIndex = nativeQueueBaseIndexRef.current + currentIndex;
      const activeQueue = queueRef.current;
      if (logicalIndex < 0 || logicalIndex >= activeQueue.length) return;

      if (
        sleepTimerModeRef.current === 'end_of_track' &&
        !suppressSleepEndOnManualSkipRef.current
      ) {
        player.pause();
        setSleepTimerMode('off');
        setSleepSecondsLeft(0);
      }

      queueIndexRef.current = logicalIndex;
      setQueueIndex((index) => (index === logicalIndex ? index : logicalIndex));

      const changedTrack = activeQueue[logicalIndex];
      if (changedTrack) {
        setRecentIds((prev) =>
          prev[0] === changedTrack.id
            ? prev
            : [changedTrack.id, ...prev.filter((id) => id !== changedTrack.id)].slice(0, 30)
        );
        void enrichTracksMetadata(activeQueue.slice(logicalIndex, logicalIndex + 3));
      }

      const loadedTail =
        nativeQueueBaseIndexRef.current + nativeQueueTrackCountRef.current;
      if (loadedTail < activeQueue.length && loadedTail - logicalIndex <= 6) {
        prefetchNativeQueue(activeQueue);
      }
    });
    return () => subscription.remove();
  }, [enrichTracksMetadata, player, prefetchNativeQueue]);

  // Load persisted data from AsyncStorage
  useEffect(() => {
    let mounted = true;
    async function loadPersisted() {
      try {
        const [
          rawImported,
          rawPlaylists,
          rawFavorites,
          rawLyrics,
          rawEq,
          rawBookmarks,
          rawRecents,
          rawDeviceTracks,
          rawDeviceScanTime,
        ] = await Promise.all([
          AsyncStorage.getItem(STORAGE_KEYS.IMPORTED_TRACKS),
          AsyncStorage.getItem(STORAGE_KEYS.PLAYLISTS),
          AsyncStorage.getItem(STORAGE_KEYS.FAVORITES),
          AsyncStorage.getItem(STORAGE_KEYS.LYRICS),
          AsyncStorage.getItem(STORAGE_KEYS.EQUALIZER),
          AsyncStorage.getItem(STORAGE_KEYS.ONLINE_BOOKMARKS),
          AsyncStorage.getItem(STORAGE_KEYS.RECENT_IDS),
          AsyncStorage.getItem(STORAGE_KEYS.DEVICE_TRACKS),
          AsyncStorage.getItem(STORAGE_KEYS.DEVICE_TRACKS_SCAN_TIME),
        ]);

        if (!mounted) return;
        if (rawImported) {
          const parsed: Track[] = JSON.parse(rawImported);
          setImportedTracks(parsed);
        }
        if (rawPlaylists) setPlaylists(JSON.parse(rawPlaylists));
        if (rawFavorites) setFavoriteIds(JSON.parse(rawFavorites));
        if (rawLyrics) setLyricsMap(JSON.parse(rawLyrics));
        if (rawEq) setEqState(JSON.parse(rawEq));
        if (rawBookmarks) {
          const savedBookmarks = JSON.parse(rawBookmarks) as OnlineBookmark[];
          setOnlineBookmarks(savedBookmarks.filter((bookmark) => bookmark.platform === 'youtube'));
        }
        if (rawRecents) setRecentIds(JSON.parse(rawRecents));
        const parsedScanTime = Number(rawDeviceScanTime);
        deviceTracksLastScanAtRef.current = Number.isFinite(parsedScanTime)
          ? parsedScanTime
          : 0;
        if (rawDeviceTracks && !deviceLibraryScanSucceededRef.current) {
          const cachedTracks: unknown = JSON.parse(rawDeviceTracks);
          if (Array.isArray(cachedTracks)) {
            const validTracks = cachedTracks.filter(
              (track): track is Track =>
                Boolean(track) &&
                typeof track.id === 'string' &&
                typeof track.uri === 'string' &&
                typeof track.title === 'string' &&
                typeof track.artist === 'string' &&
                track.source === 'device'
            );
            setDeviceTracks(validTracks);
            deviceTracksCacheLoadedRef.current = true;
          }
        }
      } catch {
        // Ignore corrupted storage entries
      } finally {
        if (mounted) {
          isStorageLoadedRef.current = true;
          setStorageReady(true);
        }
      }
    }
    loadPersisted();
    return () => {
      mounted = false;
    };
  }, []);

  // Reuse the last indexed device library immediately on next launch. The
  // permission-backed scan still refreshes it in the background, so new or
  // removed songs are reflected without delaying the first render.
  useEffect(() => {
    if (!isStorageLoadedRef.current) return;
    const timer = setTimeout(() => {
      const serialized = JSON.stringify(deviceTracks);
      void AsyncStorage.setItem(STORAGE_KEYS.DEVICE_TRACKS, serialized).catch(() => {});
    }, 900);
    return () => clearTimeout(timer);
  }, [deviceTracks, storageReady]);

  // Persist updates after initial load
  useEffect(() => {
    if (!isStorageLoadedRef.current) return;
    AsyncStorage.setItem(STORAGE_KEYS.IMPORTED_TRACKS, JSON.stringify(importedTracks)).catch(
      () => {}
    );
  }, [importedTracks, storageReady]);

  useEffect(() => {
    if (!isStorageLoadedRef.current) return;
    AsyncStorage.setItem(STORAGE_KEYS.PLAYLISTS, JSON.stringify(playlists)).catch(() => {});
  }, [playlists, storageReady]);

  useEffect(() => {
    if (!isStorageLoadedRef.current) return;
    AsyncStorage.setItem(STORAGE_KEYS.FAVORITES, JSON.stringify(favoriteIds)).catch(() => {});
  }, [favoriteIds, storageReady]);

  useEffect(() => {
    if (!isStorageLoadedRef.current) return;
    AsyncStorage.setItem(STORAGE_KEYS.LYRICS, JSON.stringify(lyricsMap)).catch(() => {});
  }, [lyricsMap, storageReady]);

  useEffect(() => {
    if (!isStorageLoadedRef.current) return;
    AsyncStorage.setItem(STORAGE_KEYS.EQUALIZER, JSON.stringify(eqState)).catch(() => {});
  }, [eqState, storageReady]);

  // The slider and preset state must drive the same native audio session used
  // by the local playlist. Expo Audio does not expose an EQ API, so the Android
  // build adds this method to its existing AudioPlaylist instance.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const nativePlaylist = player as typeof player & {
      setEqualizer?: (enabled: boolean, bandsDb: number[]) => boolean;
    };
    if (typeof nativePlaylist.setEqualizer !== 'function') return;
    try {
      nativePlaylist.setEqualizer(eqState.enabled, [...eqState.bands]);
    } catch {
      // Keep playback running if an Android device does not expose AudioEffect.
    }
  }, [currentTrack?.id, eqState.bands, eqState.enabled, player, status.isLoaded]);

  useEffect(() => {
    if (!isStorageLoadedRef.current) return;
    AsyncStorage.setItem(STORAGE_KEYS.ONLINE_BOOKMARKS, JSON.stringify(onlineBookmarks)).catch(
      () => {}
    );
  }, [onlineBookmarks, storageReady]);

  useEffect(() => {
    if (!isStorageLoadedRef.current) return;
    AsyncStorage.setItem(STORAGE_KEYS.RECENT_IDS, JSON.stringify(recentIds)).catch(() => {});
  }, [recentIds, storageReady]);

  const scanDeviceAudio = useCallback(async (promptPermission = true) => {
    if (Platform.OS === 'web') {
      setPermissionStatus('unavailable');
      return;
    }

    if (Constants.appOwnership === 'expo') {
      setPermissionStatus('expo-go-restricted');
      if (promptPermission) {
        setScanError(
          'En Expo Go usa "Importar MP3" para dar permiso a tu carpeta y cargar tus canciones. El escaneo global automático funciona en el APK compilado.'
        );
      }
      return;
    }

    setIsScanning(true);
    setScanError(null);
    try {
      const currentPerm = await getPermissionsAsync(false, ['audio']);
      let statusValue = currentPerm.status;

      if (statusValue !== 'granted' && promptPermission) {
        const requested = await requestPermissionsAsync(false, ['audio']);
        statusValue = requested.status;
      }

      setPermissionStatus(statusValue);

      if (statusValue !== 'granted') {
        setIsScanning(false);
        return;
      }

      const PAGE_SIZE = 500;
      const MAX_SCAN_TRACKS = 5000;
      const allItems = [];
      const seenAssetIds = new Set<string>();
      let offset = 0;

      while (offset < MAX_SCAN_TRACKS) {
        const batch = await new Query()
          .eq(AssetField.MEDIA_TYPE, MediaType.AUDIO)
          .orderBy({ key: AssetField.MODIFICATION_TIME, ascending: false })
          .limit(PAGE_SIZE)
          .offset(offset)
          .exeForMetadata();

        if (!batch || batch.length === 0) break;

        for (const item of batch) {
          if (!seenAssetIds.has(item.id)) {
            seenAssetIds.add(item.id);
            allItems.push(item);
          }
        }

        if (batch.length < PAGE_SIZE) break;
        offset += batch.length;
      }

      const mapped: Track[] = allItems.map((item) => {
        const filename = item.filename || 'Audio sin nombre';
        const { title, artist } = parseAudioFilename(filename);
        const rawDuration = item.duration ?? 0;
        const durationSeconds =
          Platform.OS === 'android' && rawDuration > 0
            ? rawDuration / 1000
            : rawDuration;
        const rawModified = item.modificationTime ?? item.creationTime ?? 0;
        return {
          id: `device-${item.id}`,
          title,
          artist,
          album: 'Biblioteca del teléfono',
          // On Android the MediaLibrary asset ID is already its content:// URI.
          // Passing it straight to expo-audio avoids a second native lookup on tap.
          uri: item.id,
          mediaAssetId: item.id,
          duration: durationSeconds,
          gradientColors: getGradientForSeed(`${title}-${item.id}`),
          source: 'device',
          addedAt: rawModified > 0 ? rawModified : Date.now(),
        };
      });

      mapped.sort((a, b) => b.addedAt - a.addedAt);
      deviceLibraryScanSucceededRef.current = true;
      deviceTracksLastScanAtRef.current = Date.now();
      void AsyncStorage.setItem(
        STORAGE_KEYS.DEVICE_TRACKS_SCAN_TIME,
        String(deviceTracksLastScanAtRef.current)
      ).catch(() => {});
      setDeviceTracks(mapped);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const isExpoGoManifestLimit =
        msg.includes('AndroidManifest') || msg.includes('AUDIO permission');

      if (isExpoGoManifestLimit) {
        setPermissionStatus('expo-go-restricted');
        if (promptPermission) {
          setScanError(
            'Expo Go no incluye permiso de escaneo automático. Usa "Importar MP3" para cargar tus canciones aquí; en tu APK propio sí funcionará el escaneo automático.'
          );
        }
      } else {
        setScanError(
          msg || 'No se pudo leer la biblioteca de audio del dispositivo.'
        );
      }
    } finally {
      setIsScanning(false);
    }
  }, []);

  // Restore the persisted index first. If it is fresh, avoid a full MediaStore
  // scan on every launch; that storage work can contend with local playback.
  // The user's refresh button always requests a new scan immediately.
  useEffect(() => {
    if (
      !storageReady ||
      Platform.OS === 'web' ||
      Constants.appOwnership === 'expo'
    ) {
      return;
    }

    let active = true;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const permission = await getPermissionsAsync(false, ['audio']);
          if (!active) return;
          setPermissionStatus(permission.status);
          const cacheIsFresh =
            deviceTracksCacheLoadedRef.current &&
            deviceTracksLastScanAtRef.current > 0 &&
            Date.now() - deviceTracksLastScanAtRef.current <
              DEVICE_TRACKS_CACHE_MAX_AGE_MS;
          if (permission.status === 'granted' && cacheIsFresh) return;
          await scanDeviceAudio(permission.status !== 'granted');
        } catch {
          if (active) await scanDeviceAudio(true);
        }
      })();
    }, 300);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [scanDeviceAudio, storageReady]);

  const allTracks = useMemo(() => {
    const seen = new Set<string>();
    const combined: Track[] = [];
    for (const t of [...importedTracks, ...deviceTracks]) {
      if (!seen.has(t.id)) {
        seen.add(t.id);
        combined.push(t);
      }
    }
    return combined;
  }, [importedTracks, deviceTracks]);

  const importFolderAudio = useCallback(async (): Promise<{
    imported: number;
    totalFound: number;
    canceled?: boolean;
  }> => {
    const AUDIO_EXT_REGEX = /\.(mp3|m4a|flac|wav|ogg|aac|opus|wma|3gp|amr)$/i;
    const MAX_FILES = 1500;
    const MAX_DEPTH = 4;

    const extractFilename = (entry: File): string => {
      try {
        const decoded = decodeURIComponent(entry.uri);
        const segment = decoded.split('/').filter(Boolean).pop();
        if (segment) return segment;
      } catch {
        // Fallback to File.name
      }
      return entry.name || 'Audio';
    };

    const collectAudio = (
      dir: Directory,
      depth: number,
      acc: { uri: string; filename: string; modifiedAt: number }[]
    ) => {
      if (acc.length >= MAX_FILES) return;
      let entries: (Directory | File)[] = [];
      try {
        entries = dir.list();
      } catch {
        return;
      }

      for (const entry of entries) {
        if (acc.length >= MAX_FILES) break;
        if (entry instanceof Directory) {
          const folderName = entry.name || '';
          if (
            depth < MAX_DEPTH &&
            !folderName.startsWith('.') &&
            folderName !== 'Android'
          ) {
            collectAudio(entry, depth + 1, acc);
          }
        } else {
          const filename = extractFilename(entry);
          if (AUDIO_EXT_REGEX.test(filename)) {
            let modifiedAt = Date.now();
            try {
              if (typeof entry.lastModified === 'number' && entry.lastModified > 0) {
                modifiedAt = entry.lastModified;
              }
            } catch {
              // Keep Date.now() fallback on restricted SAF URIs
            }
            acc.push({ uri: entry.uri, filename, modifiedAt });
          }
        }
      }
    };

    let selectedDir: Directory;
    try {
      selectedDir = await Directory.pickDirectoryAsync();
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (msg.includes('cancel') || msg.includes('picker')) {
        return { imported: 0, totalFound: 0, canceled: true };
      }
      throw err;
    }

    setIsScanning(true);
    try {
      const found: { uri: string; filename: string; modifiedAt: number }[] = [];
      collectAudio(selectedDir, 0, found);

      const folderLabel = (() => {
        try {
          const decoded = decodeURIComponent(selectedDir.uri);
          const part = decoded.split('/').filter(Boolean).pop() || '';
          const clean = part.split(':').pop();
          return clean || 'Carpeta del celular';
        } catch {
          return 'Carpeta del celular';
        }
      })();

      const existingUris = new Set(importedTracks.map((t) => t.uri));
      const newItems = found.filter((item) => !existingUris.has(item.uri));

      const added: Track[] = newItems.map((item, idx) => {
        const { title, artist } = parseAudioFilename(item.filename);
        const id = `dir-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`;
        return {
          id,
          title,
          artist,
          album: folderLabel,
          uri: item.uri,
          duration: 0,
          gradientColors: getGradientForSeed(title + item.uri),
          source: 'imported',
          addedAt: item.modifiedAt,
        };
      });

      if (added.length > 0) {
        setImportedTracks((prev) => [...added, ...prev]);
      }

      return { imported: added.length, totalFound: found.length, canceled: false };
    } finally {
      setIsScanning(false);
    }
  }, [importedTracks]);

  const importAudioFiles = useCallback(async (): Promise<number> => {
    const result = await DocumentPicker.getDocumentAsync({
      type: ['audio/*'],
      multiple: true,
      copyToCacheDirectory: true,
    });

    if (result.canceled || !result.assets?.length) {
      return 0;
    }

    const added: Track[] = result.assets.map((asset, idx) => {
      const { title, artist } = parseAudioFilename(asset.name || `Audio ${idx + 1}`);
      const id = `imp-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`;
      return {
        id,
        title,
        artist,
        album: 'Importadas',
        uri: asset.uri,
        duration: 0,
        gradientColors: getGradientForSeed(title + asset.uri),
        source: 'imported',
        addedAt: Date.now(),
      };
    });

    setImportedTracks((prev) => [...added, ...prev]);
    return added.length;
  }, []);

  const addDirectAudioUrl = useCallback(
    async (url: string, title?: string, artist?: string): Promise<boolean> => {
      const cleanUrl = url.trim();
      if (!/^https?:\/\/.+/i.test(cleanUrl)) {
        return false;
      }
      const cleanTitle = title?.trim() || 'Stream de Audio';
      const cleanArtist = artist?.trim() || 'Audio Online';
      const newTrack: Track = {
        id: `url-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: cleanTitle,
        artist: cleanArtist,
        album: 'Enlace directo',
        uri: cleanUrl,
        duration: 0,
        gradientColors: getGradientForSeed(cleanTitle + cleanUrl),
        source: 'url',
        addedAt: Date.now(),
      };
      setImportedTracks((prev) => [newTrack, ...prev]);
      return true;
    },
    []
  );

  const deleteTrack = useCallback(async (track: Track) => {
    // Device tracks are real media-library assets. Imported files and URLs are
    // only removed from this app's library; their original source is untouched.
    if (track.source === 'device' && track.mediaAssetId) {
      await new Asset(track.mediaAssetId).delete();
      setDeviceTracks((prev) => prev.filter((t) => t.id !== track.id));
    } else {
      setImportedTracks((prev) => prev.filter((t) => t.id !== track.id));
    }

    setFavoriteIds((prev) => prev.filter((id) => id !== track.id));
    setRecentIds((prev) => prev.filter((id) => id !== track.id));
    setLyricsMap((prev) => {
      const next = { ...prev };
      delete next[track.id];
      return next;
    });
    setPlaylists((prev) =>
      prev.map((playlist) => ({
        ...playlist,
        trackIds: playlist.trackIds.filter((id) => id !== track.id),
      }))
    );

    const currentIndex = queueIndexRef.current >= 0 ? queueIndexRef.current : queueIndex;
    setQueue((prev) => {
      const removedIndices: number[] = [];
      prev.forEach((queuedTrack, index) => {
        if (queuedTrack.id === track.id) removedIndices.push(index);
      });
      if (removedIndices.length === 0) return prev;

      const nextQueue = prev.filter((queuedTrack) => queuedTrack.id !== track.id);
      trackStartGenerationRef.current += 1;
      nativeQueueRevisionRef.current += 1;

      // Remove duplicate queue entries from the native timeline in reverse
      // order so each index remains valid while the native player shifts items.
      for (const index of [...removedIndices].sort((a, b) => b - a)) {
        const localIndex = index - nativeQueueBaseIndexRef.current;
        if (localIndex >= 0 && localIndex < nativeQueueTrackCountRef.current) {
          player.remove(localIndex);
          nativeQueueTrackCountRef.current -= 1;
          preparedQueueTrackIdsRef.current?.splice(localIndex, 1);
        } else if (index < nativeQueueBaseIndexRef.current) {
          nativeQueueBaseIndexRef.current -= 1;
        }
      }

      queueRef.current = nextQueue;
      if (currentIndex >= 0) {
        const removedBeforeCurrent = removedIndices.filter((index) => index < currentIndex).length;
        const nextCurrentIndex = Math.min(
          Math.max(0, currentIndex - removedBeforeCurrent),
          Math.max(0, nextQueue.length - 1)
        );
        if (removedIndices.includes(currentIndex)) {
          player.pause();
        }
        if (nextQueue.length === 0) {
          setQueueIndex(-1);
          queueIndexRef.current = -1;
          player.pause();
          player.clearLockScreenControls?.();
          lockScreenControlsActiveRef.current = false;
          lastLockScreenPayloadKeyRef.current = null;
        } else {
          queueIndexRef.current = nextCurrentIndex;
          setQueueIndex(nextCurrentIndex);
        }
      }
      prefetchNativeQueue(nextQueue);
      return nextQueue;
    });
  }, [player, prefetchNativeQueue, queueIndex]);

  const startTrackInternal = useCallback(
    async (tracks: Track[], targetIndex: number) => {
      const track = tracks[targetIndex];
      if (!track) return;
      finishedTrackKeyRef.current = null;
      const generation = ++trackStartGenerationRef.current;

      try {
        DeviceEventEmitter.emit('pause-youtube-player');
        const localIndex = targetIndex - nativeQueueBaseIndexRef.current;
        const alreadyLoaded =
          nativeQueueMatchesTracks(
            tracks,
            nativeQueueBaseIndexRef.current,
            nativeQueueTrackCountRef.current,
            preparedQueueTrackIdsRef.current
          ) &&
          localIndex >= 0 &&
          localIndex < NATIVE_QUEUE_WINDOW_SIZE &&
          localIndex < nativeQueueTrackCountRef.current &&
          preparedQueueTrackIdsRef.current?.[localIndex] === track.id;

        if (alreadyLoaded) {
          // Keep the existing native source and jump within the loaded window.
        } else {
          player.pause();
          // Expo Audio rebuilds its MediaSession when the native timeline is
          // cleared. Detach it first so stale notification indices cannot be
          // applied to the replacement one-item timeline.
          if (lockScreenControlsActiveRef.current) {
            player.clearLockScreenControls?.();
            lockScreenControlsActiveRef.current = false;
            lastLockScreenPayloadKeyRef.current = null;
          }
          preparedQueueTrackIdsRef.current = null;
          nativeQueueBaseIndexRef.current = targetIndex;
          nativeQueueTrackCountRef.current = 0;
          nativeQueueRevisionRef.current += 1;
          player.clear();
          const uri = await resolveTrackUri(track);
          if (generation !== trackStartGenerationRef.current) return;
          player.add({ uri, name: track.title });
          preparedQueueTrackIdsRef.current = [track.id];
          nativeQueueTrackCountRef.current = 1;
        }

        // The lock-screen next action is backed by Media3's current timeline.
        // Keep at least the next logical item in that timeline before exposing
        // (or navigating with) the media-session controls. This prevents a
        // fast notification skip from requesting index 1 while Media3 still
        // reports a one-item queue during a window rebuild.
        const nextTrack = tracks[targetIndex + 1];
        if (nextTrack) {
          const nextLocalIndex = targetIndex + 1 - nativeQueueBaseIndexRef.current;
          const nextAlreadyLoaded =
            nextLocalIndex >= 0 &&
            nextLocalIndex < nativeQueueTrackCountRef.current &&
            preparedQueueTrackIdsRef.current?.[nextLocalIndex] === nextTrack.id;
          if (!nextAlreadyLoaded && nextLocalIndex === nativeQueueTrackCountRef.current) {
            const nextUri = await resolveTrackUri(nextTrack);
            if (generation !== trackStartGenerationRef.current) return;
            player.add({ uri: nextUri, name: nextTrack.title });
            preparedQueueTrackIdsRef.current?.push(nextTrack.id);
            nativeQueueTrackCountRef.current += 1;
          }
        }

        player.loop = repeatMode === 'one' ? 'single' : 'none';
        player.volume = volume;
        player.playbackRate = playbackRate;
        suppressSleepEndOnManualSkipRef.current = true;
        player.skipTo(alreadyLoaded ? localIndex : 0);
        setTimeout(() => {
          suppressSleepEndOnManualSkipRef.current = false;
        }, 120);
        syncLockScreenMetadata(track, true);

        player.play();

        // Read metadata for the selected item only after audio begins. Other
        // covers are warmed as their rows become visible in LibraryScreen,
        // avoiding a burst of background file reads during lock-screen playback.
        setTimeout(() => {
          if (generation === trackStartGenerationRef.current) {
            void enrichTracksMetadata([track]);
          }
        }, 700);

        setRecentIds((prev) => [track.id, ...prev.filter((id) => id !== track.id)].slice(0, 30));

        // Continue filling the native window even if the user skips again.
        // Otherwise each rapid skip cancels the previous look-ahead and can
        // leave the notification with an incomplete timeline at a batch edge.
        prefetchNativeQueue(tracks);
      } catch (err) {
        setScanError(
          err instanceof Error
            ? `No se pudo reproducir la pista: ${err.message}`
            : 'No se pudo reproducir esta pista.'
        );
      }
    },
    [enrichTracksMetadata, player, playbackRate, prefetchNativeQueue, repeatMode, resolveTrackUri, syncLockScreenMetadata, volume]
  );

  // Keep the system media card in sync when queue navigation changes tracks or
  // cover artwork finishes extracting after playback begins.
  useEffect(() => {
    if (!currentTrack) return;
    syncLockScreenMetadata(currentTrack, false);
  }, [currentTrack, syncLockScreenMetadata]);

  const playTrack = useCallback(
    async (track: Track, newQueue?: Track[]) => {
      const activeQueue = newQueue && newQueue.length > 0 ? newQueue : queue.length > 0 ? queue : [track];
      let targetIdx = activeQueue.findIndex((t) => t.id === track.id);
      let finalQueue = activeQueue;

      if (targetIdx === -1) {
        finalQueue = [track, ...activeQueue];
        targetIdx = 0;
      }

      // Invalidate any look-ahead batch built from the previous logical queue.
      nativeQueueRevisionRef.current += 1;
      queueRef.current = finalQueue;
      setQueue(finalQueue);
      queueIndexRef.current = targetIdx;
      setQueueIndex(targetIdx);
      await startTrackInternal(finalQueue, targetIdx);
    },
    [queue, startTrackInternal]
  );

  const togglePlayPause = useCallback(() => {
    if (!currentTrack) return;
    if (status.playing) {
      player.pause();
    } else {
      finishHandledRef.current = false;
      player.play();
    }
  }, [currentTrack, player, status.playing]);

  const playNext = useCallback(async () => {
    if (queue.length === 0) return;

    const currentIndex = queueIndexRef.current >= 0 ? queueIndexRef.current : queueIndex;
    let nextIndex = currentIndex + 1;
    if (shuffle && queue.length > 1) {
      let randomIdx = currentIndex;
      while (randomIdx === currentIndex) {
        randomIdx = Math.floor(Math.random() * queue.length);
      }
      nextIndex = randomIdx;
    } else if (nextIndex >= queue.length) {
      if (repeatMode === 'all') {
        nextIndex = 0;
      } else {
        player.pause();
        await player.seekTo(0);
        return;
      }
    }

    queueIndexRef.current = nextIndex;
    setQueueIndex(nextIndex);
    await startTrackInternal(queue, nextIndex);
  }, [player, queue, queueIndex, repeatMode, shuffle, startTrackInternal]);

  const playPrevious = useCallback(async () => {
    if (queue.length === 0) return;
    if (currentTimeRef.current > 3) {
      await player.seekTo(0);
      return;
    }

    const currentIndex = queueIndexRef.current >= 0 ? queueIndexRef.current : queueIndex;
    let prevIndex = currentIndex - 1;
    if (prevIndex < 0) {
      prevIndex = repeatMode === 'all' ? queue.length - 1 : 0;
    }
    queueIndexRef.current = prevIndex;
    setQueueIndex(prevIndex);
    await startTrackInternal(queue, prevIndex);
  }, [player, queue, queueIndex, repeatMode, startTrackInternal]);

  const seekTo = useCallback(
    async (seconds: number) => {
      finishHandledRef.current = false;
      const clamped = Math.max(0, seconds);
      await player.seekTo(clamped);
    },
    [player]
  );

  const toggleShuffle = useCallback(() => {
    setShuffle((prev) => !prev);
  }, []);

  const cycleRepeatMode = useCallback(() => {
    setRepeatMode((prev) => {
      if (prev === 'off') return 'all';
      if (prev === 'all') return 'one';
      return 'off';
    });
  }, []);

  const setPlaybackRate = useCallback(
    (rate: number) => {
      setPlaybackRateState(rate);
      player.playbackRate = rate;
    },
    [player]
  );

  const setVolume = useCallback(
    (vol: number) => {
      const clamped = Math.max(0, Math.min(1, vol));
      setVolumeState(clamped);
      player.volume = clamped;
    },
    [player]
  );

  const pauseForExternalPlayback = useCallback(() => {
    if (status.playing) {
      player.pause();
    }
    if (lockScreenControlsActiveRef.current) {
      try {
        player.clearLockScreenControls?.();
      } catch {
        // Lock screen API is only active in native builds.
      }
      lockScreenControlsActiveRef.current = false;
      lastLockScreenPayloadKeyRef.current = null;
    }
  }, [player, status.playing]);

  // Handle track completion cleanly (including web HTML5 audio and Android end-of-queue wrap)
  useEffect(() => {
    const nearTrackEnd =
      status.duration > 1 &&
      !status.playing &&
      status.isLoaded &&
      status.currentTime >= status.duration - 0.25;
    const atLastQueueTrack =
      queueRef.current.length > 0 &&
      queueIndexRef.current >= queueRef.current.length - 1;
    const reachedEnd =
      status.didJustFinish ||
      (Platform.OS === 'web' && nearTrackEnd) ||
      (Platform.OS !== 'web' && nearTrackEnd && atLastQueueTrack);

    if (!reachedEnd) {
      finishHandledRef.current = false;
      finishedTrackKeyRef.current = null;
      return;
    }

    const activeKey = currentTrack ? `${currentTrack.id}:${queueIndex}` : null;
    if (
      finishHandledRef.current ||
      !currentTrack ||
      (activeKey && finishedTrackKeyRef.current === activeKey)
    ) {
      return;
    }

    finishHandledRef.current = true;
    finishedTrackKeyRef.current = activeKey;

    if (sleepTimerMode === 'end_of_track') {
      player.pause();
      player.seekTo(0).catch(() => {});
      setSleepTimerMode('off');
      setSleepSecondsLeft(0);
      return;
    }

    if (repeatMode === 'one') {
      player
        .seekTo(0)
        .then(() => {
          finishHandledRef.current = false;
          finishedTrackKeyRef.current = null;
          player.play();
        })
        .catch(() => {});
      return;
    }

    playNext();
  }, [
    currentTrack,
    playNext,
    player,
    queueIndex,
    repeatMode,
    sleepTimerMode,
    status.currentTime,
    status.didJustFinish,
    status.duration,
    status.playing,
  ]);

  // Sleep timer countdown
  useEffect(() => {
    if (sleepTimerMode !== 'minutes' || sleepSecondsLeft <= 0) return;

    const timer = setInterval(() => {
      setSleepSecondsLeft((prev) => {
        if (prev <= 1) {
          player.pause();
          setSleepTimerMode('off');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [player, sleepSecondsLeft, sleepTimerMode]);

  const setSleepTimerMinutes = useCallback((minutes: number) => {
    setSleepTimerMode('minutes');
    setSleepSecondsLeft(Math.max(1, Math.round(minutes * 60)));
  }, []);

  const setSleepTimerEndOfTrack = useCallback(() => {
    setSleepTimerMode('end_of_track');
    setSleepSecondsLeft(0);
  }, []);

  const cancelSleepTimer = useCallback(() => {
    setSleepTimerMode('off');
    setSleepSecondsLeft(0);
  }, []);

  // Queue operations
  const addToQueue = useCallback(
    (track: Track) => {
      const activeQueue = queueRef.current;
      if (activeQueue.length === 0) {
        playTrack(track, [track]);
        return;
      }
      trackStartGenerationRef.current += 1;
      nativeQueueRevisionRef.current += 1;
      const nextQueue = [...activeQueue, track];
      queueRef.current = nextQueue;
      setQueue(nextQueue);
      prefetchNativeQueue(nextQueue);
    },
    [playTrack, prefetchNativeQueue]
  );

  const playNextInQueue = useCallback(
    (track: Track) => {
      const activeQueue = queueRef.current;
      const currentIndex = queueIndexRef.current >= 0 ? queueIndexRef.current : queueIndex;
      if (activeQueue.length === 0 || currentIndex < 0) {
        playTrack(track, [track]);
        return;
      }
      const insertionIndex = Math.min(currentIndex + 1, activeQueue.length);
      const nextQueue = [...activeQueue];
      nextQueue.splice(insertionIndex, 0, track);

      // The lock-screen buttons navigate the native queue directly. Insert
      // this item there too, otherwise Android can play the old next song while
      // React displays the new logical queue.
      const nativeBaseIndex = nativeQueueBaseIndexRef.current;
      const nativeInsertIndex = insertionIndex - nativeBaseIndex;
      const nativeQueueAligned = nativeQueueMatchesTracks(
        activeQueue,
        nativeBaseIndex,
        nativeQueueTrackCountRef.current,
        preparedQueueTrackIdsRef.current
      );

      trackStartGenerationRef.current += 1;
      nativeQueueRevisionRef.current += 1;
      if (
        nativeQueueAligned &&
        nativeInsertIndex >= 0 &&
        nativeInsertIndex <= nativeQueueTrackCountRef.current
      ) {
        const uri = resolvedTrackUrisRef.current.get(track.id) ?? track.uri;
        player.insert({ uri, name: track.title }, nativeInsertIndex);
        preparedQueueTrackIdsRef.current?.splice(nativeInsertIndex, 0, track.id);
        nativeQueueTrackCountRef.current += 1;
      }

      queueRef.current = nextQueue;
      setQueue(nextQueue);
      prefetchNativeQueue(nextQueue);
    },
    [playTrack, player, prefetchNativeQueue, queueIndex]
  );

  const removeFromQueue = useCallback(
    (index: number) => {
      const currentIndex = queueIndexRef.current >= 0 ? queueIndexRef.current : queueIndex;
      setQueue((prev) => {
        if (index < 0 || index >= prev.length) return prev;
        const copy = [...prev];
        copy.splice(index, 1);
        trackStartGenerationRef.current += 1;
        nativeQueueRevisionRef.current += 1;
        const localIndex = index - nativeQueueBaseIndexRef.current;
        if (localIndex >= 0 && localIndex < nativeQueueTrackCountRef.current) {
          player.remove(localIndex);
          nativeQueueTrackCountRef.current -= 1;
          preparedQueueTrackIdsRef.current?.splice(localIndex, 1);
        } else if (index < nativeQueueBaseIndexRef.current) {
          nativeQueueBaseIndexRef.current -= 1;
        }
        queueRef.current = copy;
        if (index < currentIndex) {
          queueIndexRef.current = Math.max(0, currentIndex - 1);
          setQueueIndex(queueIndexRef.current);
          prefetchNativeQueue(copy);
        } else if (index === currentIndex) {
          if (copy.length === 0) {
            setQueueIndex(-1);
            queueIndexRef.current = -1;
            player.pause();
            player.clearLockScreenControls?.();
            lockScreenControlsActiveRef.current = false;
            lastLockScreenPayloadKeyRef.current = null;
          } else {
            const clampedIdx = Math.min(index, copy.length - 1);
            setQueueIndex(clampedIdx);
            queueIndexRef.current = clampedIdx;
            startTrackInternal(copy, clampedIdx);
          }
        } else {
          prefetchNativeQueue(copy);
        }
        return copy;
      });
    },
    [player, prefetchNativeQueue, queueIndex, startTrackInternal]
  );

  const clearQueue = useCallback(() => {
    nativeQueueRevisionRef.current += 1;
    pendingNativePrefetchTracksRef.current = null;
    if (currentTrack) {
      const resumeAfterQueueReset = status.playing;
      setQueue([currentTrack]);
      setQueueIndex(0);
      queueIndexRef.current = 0;
      const generation = ++trackStartGenerationRef.current;
      resolveTrackUri(currentTrack).then((uri) => {
        if (generation !== trackStartGenerationRef.current) return;
        if (lockScreenControlsActiveRef.current) {
          player.clearLockScreenControls?.();
          lockScreenControlsActiveRef.current = false;
          lastLockScreenPayloadKeyRef.current = null;
        }
        player.clear();
        player.add({ uri, name: currentTrack.title });
        preparedQueueTrackIdsRef.current = [currentTrack.id];
        nativeQueueBaseIndexRef.current = 0;
        nativeQueueTrackCountRef.current = 1;
        player.skipTo(0);
        syncLockScreenMetadata(currentTrack, true);
        if (resumeAfterQueueReset) player.play();
      });
    } else {
      setQueue([]);
      setQueueIndex(-1);
      queueIndexRef.current = -1;
      trackStartGenerationRef.current += 1;
      preparedQueueTrackIdsRef.current = null;
      nativeQueueBaseIndexRef.current = 0;
      nativeQueueTrackCountRef.current = 0;
      player.clear();
      player.clearLockScreenControls?.();
      lockScreenControlsActiveRef.current = false;
      lastLockScreenPayloadKeyRef.current = null;
    }
  }, [currentTrack, player, resolveTrackUri, status.playing, syncLockScreenMetadata]);

  // Favorites
  const isFavorite = useCallback(
    (trackId: string) => favoriteIds.includes(trackId),
    [favoriteIds]
  );

  const toggleFavorite = useCallback((trackId: string) => {
    setFavoriteIds((prev) =>
      prev.includes(trackId) ? prev.filter((id) => id !== trackId) : [trackId, ...prev]
    );
  }, []);

  // Playlists
  const createPlaylist = useCallback((name: string): Playlist | null => {
    const clean = name.trim();
    if (!clean) return null;
    const created: Playlist = {
      id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: clean,
      trackIds: [],
      createdAt: Date.now(),
    };
    setPlaylists((prev) => [created, ...prev]);
    return created;
  }, []);

  const renamePlaylist = useCallback((playlistId: string, newName: string) => {
    const clean = newName.trim();
    if (!clean) return;
    setPlaylists((prev) =>
      prev.map((pl) => (pl.id === playlistId ? { ...pl, name: clean } : pl))
    );
  }, []);

  const deletePlaylist = useCallback((playlistId: string) => {
    setPlaylists((prev) => prev.filter((pl) => pl.id !== playlistId));
  }, []);

  const addTrackToPlaylist = useCallback((playlistId: string, trackId: string) => {
    setPlaylists((prev) =>
      prev.map((pl) =>
        pl.id === playlistId && !pl.trackIds.includes(trackId)
          ? { ...pl, trackIds: [...pl.trackIds, trackId] }
          : pl
      )
    );
  }, []);

  const removeTrackFromPlaylist = useCallback((playlistId: string, trackId: string) => {
    setPlaylists((prev) =>
      prev.map((pl) =>
        pl.id === playlistId
          ? { ...pl, trackIds: pl.trackIds.filter((id) => id !== trackId) }
          : pl
      )
    );
  }, []);

  // Lyrics
  const getLyricsForTrack = useCallback(
    (trackId: string) => lyricsMap[trackId] ?? '',
    [lyricsMap]
  );

  const setTrackLyrics = useCallback((trackId: string, rawLyrics: string) => {
    setLyricsMap((prev) => ({ ...prev, [trackId]: rawLyrics }));
  }, []);

  // Equalizer
  const setEqEnabled = useCallback((enabled: boolean) => {
    setEqState((prev) => ({ ...prev, enabled }));
  }, []);

  const selectEqPreset = useCallback((presetId: EqualizerPresetId) => {
    const found = EQUALIZER_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setEqState({
      enabled: true,
      preset: presetId,
      bands: [...found.bands],
    });
  }, []);

  const updateEqBand = useCallback((index: number, value: number) => {
    setEqState((prev) => {
      const nextBands: [number, number, number, number, number] = [...prev.bands];
      nextBands[index] = Math.max(-12, Math.min(12, Math.round(value)));
      return {
        enabled: true,
        preset: 'custom',
        bands: nextBands,
      };
    });
  }, []);

  // Online Hub bookmarks
  const addOnlineBookmark = useCallback(
    (
      rawUrl: string,
      customTitle?: string
    ): { ok: boolean; error?: string; item?: OnlineBookmark } => {
      const parsed = parseOnlineMusicUrl(rawUrl);
      if (!parsed) {
        return {
          ok: false,
          error:
            'Enlace no reconocido. Pega un enlace válido de YouTube (youtube.com / youtu.be).',
        };
      }
      const item: OnlineBookmark = {
        id: `online-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        platform: parsed.platform,
        title: customTitle?.trim() || parsed.defaultTitle,
        url: rawUrl.trim(),
        embedUrl: parsed.embedUrl,
        deepLinkUrl: parsed.deepLinkUrl,
        addedAt: Date.now(),
      };
      setOnlineBookmarks((prev) => [item, ...prev]);
      return { ok: true, item };
    },
    []
  );

  const removeOnlineBookmark = useCallback((id: string) => {
    setOnlineBookmarks((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const effectiveDuration =
    status.duration > 0 ? status.duration : currentTrack?.duration ?? 0;

  const progressValue = useMemo<PlaybackProgressContextValue>(
    () => ({
      currentTime: status.currentTime,
      duration: effectiveDuration,
    }),
    [effectiveDuration, status.currentTime]
  );

  const value = useMemo<PlayerContextValue>(
    () => ({
      deviceTracks,
      importedTracks,
      allTracks,
      isScanning,
      permissionStatus,
      scanError,
      scanDeviceAudio,
      importFolderAudio,
      importAudioFiles,
      addDirectAudioUrl,
      deleteTrack,
      prefetchTrackMetadata,

      currentTrack,
      queue,
      queueIndex,
      isPlaying: status.playing,
      isBuffering: status.isBuffering,
      duration: effectiveDuration,
      shuffle,
      repeatMode,
      playbackRate,
      volume,
      playTrack,
      togglePlayPause,
      playNext,
      playPrevious,
      seekTo,
      toggleShuffle,
      cycleRepeatMode,
      setPlaybackRate,
      setVolume,
      pauseForExternalPlayback,

      addToQueue,
      playNextInQueue,
      removeFromQueue,
      clearQueue,

      favoriteIds,
      recentIds,
      isFavorite,
      toggleFavorite,

      playlists,
      createPlaylist,
      renamePlaylist,
      deletePlaylist,
      addTrackToPlaylist,
      removeTrackFromPlaylist,

      lyricsMap,
      getLyricsForTrack,
      setTrackLyrics,

      eqState,
      setEqEnabled,
      selectEqPreset,
      updateEqBand,

      sleepTimerMode,
      sleepSecondsLeft,
      setSleepTimerMinutes,
      setSleepTimerEndOfTrack,
      cancelSleepTimer,

      onlineBookmarks,
      addOnlineBookmark,
      removeOnlineBookmark,
    }),
    [
      addDirectAudioUrl,
      addOnlineBookmark,
      addToQueue,
      addTrackToPlaylist,
      allTracks,
      cancelSleepTimer,
      clearQueue,
      createPlaylist,
      currentTrack,
      cycleRepeatMode,
      deletePlaylist,
      deleteTrack,
      deviceTracks,
      effectiveDuration,
      eqState,
      favoriteIds,
      getLyricsForTrack,
      importAudioFiles,
      importFolderAudio,
      importedTracks,
      isFavorite,
      isScanning,
      lyricsMap,
      onlineBookmarks,
      pauseForExternalPlayback,
      permissionStatus,
      playNext,
      playNextInQueue,
      playPrevious,
      playTrack,
      playbackRate,
      playlists,
      prefetchTrackMetadata,
      queue,
      queueIndex,
      recentIds,
      removeFromQueue,
      removeOnlineBookmark,
      removeTrackFromPlaylist,
      renamePlaylist,
      repeatMode,
      scanDeviceAudio,
      scanError,
      seekTo,
      selectEqPreset,
      setEqEnabled,
      setPlaybackRate,
      setSleepTimerEndOfTrack,
      setSleepTimerMinutes,
      setTrackLyrics,
      setVolume,
      shuffle,
      sleepSecondsLeft,
      sleepTimerMode,
      status.isBuffering,
      status.playing,
      toggleFavorite,
      togglePlayPause,
      toggleShuffle,
      updateEqBand,
      volume,
    ]
  );

  return (
    <PlayerContext.Provider value={value}>
      <PlaybackProgressContext.Provider value={progressValue}>
        {children}
      </PlaybackProgressContext.Provider>
    </PlayerContext.Provider>
  );
}

export function usePlayer() {
  const ctx = useContext(PlayerContext);
  if (!ctx) {
    throw new Error('usePlayer debe usarse dentro de PlayerProvider');
  }
  return ctx;
}

export function usePlaybackProgress() {
  const ctx = useContext(PlaybackProgressContext);
  if (!ctx) {
    throw new Error('usePlaybackProgress debe usarse dentro de PlayerProvider');
  }
  return ctx;
}
