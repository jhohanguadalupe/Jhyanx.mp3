import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { EQUALIZER_PRESETS } from '../constants/equalizer';
import type {
  EqualizerPresetId,
  EqualizerState,
  MusicPermissionStatus,
  OnlineBookmark,
  Playlist,
  RepeatMode,
  SleepTimerMode,
  Track,
} from '../types/music';
import {
  buildTracksInBatches,
  extractFolderNameFromPath,
  parseAudioMetadata,
} from '../utils/audioId3';
import { parseAudioFilename, parseOnlineMusicUrl } from '../utils/formatters';
import {
  canUseNativeDirectoryPicker,
  clearStoredLibraryDb,
  collectAudioFilesFromDirectory,
  isAudioFile,
  loadLibraryMeta,
  loadRawStoredRecordsFromDb,
  recordsToTracks,
  removeStoredTrackFromDb,
  replaceStoredTracksInDb,
  saveLibraryMeta,
  saveStoredTracksToDb,
  updateStoredTrackDurationInDb,
  updateStoredTrackMetadataInDb,
  type DirectoryHandleLike,
  type ScannableAudioInput,
  type ScanProgress,
  type StoredTrackRecord,
} from '../utils/musicStorage';

const STORAGE_KEYS = {
  PLAYLISTS: '@pulsebeat/playlists_v1',
  FAVORITES: '@pulsebeat/favorites_v1',
  LYRICS: '@pulsebeat/lyrics_v1',
  EQUALIZER: '@pulsebeat/equalizer_v1',
  ONLINE_BOOKMARKS: '@pulsebeat/online_bookmarks_v1',
  RECENT_IDS: '@pulsebeat/recent_ids_v1',
  PLAYBACK_STATE: '@pulsebeat/playback_state_v1',
};

const META_KEYS = {
  DIR_HANDLE: 'music_dir_handle',
  FOLDER_NAME: 'music_folder_name',
  PARSER_VERSION: 'metadata_parser_version',
  EXCLUDED_PATHS: 'excluded_relative_paths',
};

const CURRENT_PARSER_VERSION = 2;

const EQ_FREQUENCIES = [60, 230, 910, 3600, 14000] as const;

interface PersistedPlaybackState {
  queueIds: string[];
  queueIndex: number;
  currentTime: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
}

const DEFAULT_BOOKMARKS: OnlineBookmark[] = [
  {
    id: 'yt-lofi-demo',
    platform: 'youtube',
    title: 'Lofi Hip Hop Radio — Beats para relajarse',
    url: 'https://www.youtube.com/watch?v=5qap5aO4i9A',
    embedUrl: `https://www.youtube.com/embed/5qap5aO4i9A?playsinline=1&rel=0&enablejsapi=1`,
    deepLinkUrl: 'https://www.youtube.com/watch?v=5qap5aO4i9A',
    addedAt: 1,
  },
];

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeStorage(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

export type { ScannableAudioInput, ScanProgress };

interface PlayerContextValue {
  allTracks: Track[];
  isScanning: boolean;
  scanProgress: ScanProgress | null;
  permissionStatus: MusicPermissionStatus;
  libraryFolderName: string | null;
  scanNotice: string | null;
  clearScanNotice: () => void;
  clearPlaybackError: () => void;
  canUseDirectoryHandle: boolean;
  requestDirectoryAccess: () => Promise<'granted' | 'cancelled' | 'fallback'>;
  rescanLibrary: () => Promise<'granted' | 'fallback'>;
  scanAudioFiles: (input: ScannableAudioInput, replaceExisting?: boolean) => Promise<number>;
  updateTrackMetadata: (
    trackId: string,
    updates: { title: string; artist: string; album: string }
  ) => Promise<void>;
  deleteTrack: (track: Track) => void;
  excludedCount: number;
  restoreExcludedTracks: () => Promise<void>;
  clearLibrary: () => Promise<void>;

  currentTrack: Track | null;
  queue: Track[];
  queueIndex: number;
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  playbackRate: number;
  volume: number;
  playbackError: string | null;
  playTrack: (
    track: Track,
    newQueue?: Track[],
    options?: { enableShuffle?: boolean }
  ) => void;
  playQueueIndex: (index: number) => void;
  togglePlayPause: () => void;
  playNext: () => void;
  playPrevious: () => void;
  seekTo: (seconds: number) => void;
  toggleShuffle: () => void;
  cycleRepeatMode: () => void;
  setPlaybackRate: (rate: number) => void;
  setVolume: (vol: number) => void;
  pauseForExternalPlayback: () => void;

  addToQueue: (track: Track) => void;
  playNextInQueue: (track: Track) => void;
  removeFromQueue: (index: number) => void;
  clearQueue: () => void;

  favoriteIds: string[];
  recentIds: string[];
  isFavorite: (trackId: string) => boolean;
  toggleFavorite: (trackId: string) => void;

  playlists: Playlist[];
  createPlaylist: (name: string) => Playlist | null;
  deletePlaylist: (playlistId: string) => void;
  addTrackToPlaylist: (playlistId: string, trackId: string) => void;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => void;

  lyricsMap: Record<string, string>;
  getLyricsForTrack: (trackId: string) => string;
  setTrackLyrics: (trackId: string, rawLyrics: string) => void;

  eqState: EqualizerState;
  setEqEnabled: (enabled: boolean) => void;
  selectEqPreset: (presetId: EqualizerPresetId) => void;
  updateEqBand: (index: number, value: number) => void;

  sleepTimerMode: SleepTimerMode;
  sleepSecondsLeft: number;
  setSleepTimerMinutes: (minutes: number) => void;
  setSleepTimerEndOfTrack: () => void;
  cancelSleepTimer: () => void;

  onlineBookmarks: OnlineBookmark[];
  addOnlineBookmark: (
    rawUrl: string,
    customTitle?: string
  ) => { ok: boolean; error?: string; item?: OnlineBookmark };
  removeOnlineBookmark: (id: string) => void;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

export function PlayerProvider({ children }: { children: React.ReactNode }) {
  const [deviceTracks, setDeviceTracks] = useState<Track[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [permissionStatus, setPermissionStatus] = useState<MusicPermissionStatus>('checking');
  const [libraryFolderName, setLibraryFolderName] = useState<string | null>(null);
  const [scanNotice, setScanNotice] = useState<string | null>(null);

  const [queue, setQueue] = useState<Track[]>([]);
  const [queueIndex, setQueueIndex] = useState<number>(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('all');
  const [playbackRate, setPlaybackRateState] = useState(1.0);
  const [volume, setVolumeState] = useState(1.0);
  const [playbackError, setPlaybackError] = useState<string | null>(null);

  const [favoriteIds, setFavoriteIds] = useState<string[]>(() =>
    readStorage<string[]>(STORAGE_KEYS.FAVORITES, [])
  );
  const [recentIds, setRecentIds] = useState<string[]>(() =>
    readStorage<string[]>(STORAGE_KEYS.RECENT_IDS, [])
  );
  const [playlists, setPlaylists] = useState<Playlist[]>(() =>
    readStorage<Playlist[]>(STORAGE_KEYS.PLAYLISTS, [])
  );
  const [lyricsMap, setLyricsMap] = useState<Record<string, string>>(() =>
    readStorage<Record<string, string>>(STORAGE_KEYS.LYRICS, {})
  );
  const [eqState, setEqState] = useState<EqualizerState>(() =>
    readStorage<EqualizerState>(STORAGE_KEYS.EQUALIZER, {
      enabled: true,
      preset: 'normal',
      bands: [0, 0, 0, 0, 0],
    })
  );
  const [onlineBookmarks, setOnlineBookmarks] = useState<OnlineBookmark[]>(() => {
    const saved = readStorage<OnlineBookmark[]>(STORAGE_KEYS.ONLINE_BOOKMARKS, DEFAULT_BOOKMARKS);
    const list = saved.length > 0 ? saved : DEFAULT_BOOKMARKS;
    return list.map((b) => {
      if (b.url.includes('jfKfPfyJRdk')) {
        return {
          ...b,
          url: 'https://www.youtube.com/watch?v=5qap5aO4i9A',
          embedUrl: 'https://www.youtube.com/embed/5qap5aO4i9A?playsinline=1&rel=0&enablejsapi=1',
          deepLinkUrl: 'https://www.youtube.com/watch?v=5qap5aO4i9A',
        };
      }
      return b;
    });
  });

  const [sleepTimerMode, setSleepTimerMode] = useState<SleepTimerMode>('off');
  const [sleepSecondsLeft, setSleepSecondsLeft] = useState<number>(0);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const eqFiltersRef = useRef<BiquadFilterNode[]>([]);
  const mediaSourceAttachedRef = useRef(false);
  const dirHandleRef = useRef<DirectoryHandleLike | null>(null);
  const excludedPathsRef = useRef<string[]>([]);
  const [excludedCount, setExcludedCount] = useState(0);
  const hasUserStartedPlaybackRef = useRef(false);
  const lastSavedPlaybackTimeRef = useRef(0);

  const deviceTracksRef = useRef(deviceTracks);
  const queueRef = useRef(queue);
  const queueIndexRef = useRef(queueIndex);
  const shuffleRef = useRef(shuffle);
  const repeatModeRef = useRef(repeatMode);
  const sleepTimerModeRef = useRef(sleepTimerMode);

  deviceTracksRef.current = deviceTracks;
  queueRef.current = queue;
  queueIndexRef.current = queueIndex;
  shuffleRef.current = shuffle;
  repeatModeRef.current = repeatMode;
  sleepTimerModeRef.current = sleepTimerMode;

  const canUseDirectoryHandle = useMemo(() => canUseNativeDirectoryPicker(), []);

  const allTracks = useMemo(() => {
    const seen = new Set<string>();
    const list: Track[] = [];
    for (const t of deviceTracks) {
      if (!seen.has(t.id)) {
        seen.add(t.id);
        list.push(t);
      }
    }
    return list;
  }, [deviceTracks]);

  const currentTrack =
    queueIndex >= 0 && queueIndex < queue.length ? queue[queueIndex] : null;

  useEffect(() => writeStorage(STORAGE_KEYS.PLAYLISTS, playlists), [playlists]);
  useEffect(() => writeStorage(STORAGE_KEYS.FAVORITES, favoriteIds), [favoriteIds]);
  useEffect(() => writeStorage(STORAGE_KEYS.LYRICS, lyricsMap), [lyricsMap]);
  useEffect(() => writeStorage(STORAGE_KEYS.EQUALIZER, eqState), [eqState]);
  useEffect(
    () => writeStorage(STORAGE_KEYS.ONLINE_BOOKMARKS, onlineBookmarks),
    [onlineBookmarks]
  );
  useEffect(() => writeStorage(STORAGE_KEYS.RECENT_IDS, recentIds), [recentIds]);

  const persistPlaybackSnapshot = useCallback(
    (
      nextQueue: Track[],
      nextIndex: number,
      nextTime: number,
      nextShuffle: boolean,
      nextRepeat: RepeatMode
    ) => {
      const payload: PersistedPlaybackState = {
        queueIds: nextQueue.map((t) => t.id),
        queueIndex: nextIndex,
        currentTime: Math.max(0, Math.floor(nextTime)),
        shuffle: nextShuffle,
        repeatMode: nextRepeat,
      };
      writeStorage(STORAGE_KEYS.PLAYBACK_STATE, payload);
    },
    []
  );

  useEffect(() => {
    persistPlaybackSnapshot(queue, queueIndex, currentTime, shuffle, repeatMode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, queueIndex, shuffle, repeatMode, persistPlaybackSnapshot]);

  const applyReplacedLibrary = useCallback(
    async (
      finalTracks: Track[],
      finalRecords: StoredTrackRecord[],
      folderName: string | null
    ) => {
      const prevTracks = deviceTracksRef.current;
      const activeAudioSrc = audioRef.current?.src || '';
      const activeTrack =
        queueIndexRef.current >= 0 && queueIndexRef.current < queueRef.current.length
          ? queueRef.current[queueIndexRef.current]
          : null;

      // Preserve the live playing URI if the currently playing track is in the rescanned set
      const syncedTracks = finalTracks.map((tr) => {
        if (activeTrack && tr.id === activeTrack.id && activeTrack.uri) {
          return { ...tr, uri: activeTrack.uri };
        }
        return tr;
      });
      const syncedMap = new Map(syncedTracks.map((t) => [t.id, t]));

      const activeProtectedUris = new Set<string>();
      if (activeAudioSrc) activeProtectedUris.add(activeAudioSrc);
      if (activeTrack?.uri) activeProtectedUris.add(activeTrack.uri);
      if (activeTrack?.artworkUri) activeProtectedUris.add(activeTrack.artworkUri);

      for (const tr of syncedTracks) {
        activeProtectedUris.add(tr.uri);
        if (tr.artworkUri) activeProtectedUris.add(tr.artworkUri);
      }

      deviceTracksRef.current = syncedTracks;
      setDeviceTracks(syncedTracks);

      // Update queue entries safely without killing active playback
      setQueue((prevQ) =>
        prevQ.map((qTrack, idx) => {
          const updated = syncedMap.get(qTrack.id);
          if (!updated) return qTrack;
          if (idx === queueIndexRef.current) {
            return { ...updated, uri: qTrack.uri };
          }
          return updated;
        })
      );

      // Prune orphaned recent IDs
      const validIds = new Set(syncedTracks.map((t) => t.id));
      setRecentIds((prev) => prev.filter((id) => validIds.has(id)));

      // Revoke stale blob URLs no longer referenced
      for (const oldTrack of prevTracks) {
        if (oldTrack.uri.startsWith('blob:') && !activeProtectedUris.has(oldTrack.uri)) {
          URL.revokeObjectURL(oldTrack.uri);
        }
        if (
          oldTrack.artworkUri?.startsWith('blob:') &&
          !activeProtectedUris.has(oldTrack.artworkUri)
        ) {
          URL.revokeObjectURL(oldTrack.artworkUri);
        }
      }

      await replaceStoredTracksInDb(finalRecords);
      if (folderName) {
        setLibraryFolderName(folderName);
        await saveLibraryMeta(META_KEYS.FOLDER_NAME, folderName);
      }
    },
    []
  );

  const syncTracksFromDirectory = useCallback(
    async (handle: DirectoryHandleLike) => {
      setIsScanning(true);
      setScanProgress(null);
      try {
        const rawEntries = await collectAudioFilesFromDirectory(handle);
        const excludedSet = new Set(excludedPathsRef.current);
        const entries =
          excludedSet.size > 0
            ? rawEntries.filter((entry) => !excludedSet.has(entry.relativePath))
            : rawEntries;
        if (entries.length > 0) {
          setScanProgress({ done: 0, total: entries.length });
        }
        const built = await buildTracksInBatches(
          entries,
          handle.name || 'Música',
          5,
          (done, total) => setScanProgress({ done, total })
        );

        const dedupedTracks: Track[] = [];
        const dedupedRecords: StoredTrackRecord[] = [];
        const seen = new Set<string>();
        for (const item of built) {
          if (!seen.has(item.track.id)) {
            seen.add(item.track.id);
            dedupedTracks.push(item.track);
            dedupedRecords.push(item.record);
          } else {
            if (item.track.uri.startsWith('blob:')) URL.revokeObjectURL(item.track.uri);
            if (item.track.artworkUri?.startsWith('blob:')) {
              URL.revokeObjectURL(item.track.artworkUri);
            }
          }
        }

        await applyReplacedLibrary(dedupedTracks, dedupedRecords, handle.name || 'Música');
        setPermissionStatus('granted');
        setScanNotice(
          dedupedTracks.length > 0
            ? `${dedupedTracks.length} canciones de música sincronizadas desde "${handle.name}".`
            : `No se encontraron archivos de música en "${handle.name}".`
        );
        return dedupedTracks.length;
      } finally {
        setIsScanning(false);
        setScanProgress(null);
      }
    },
    [applyReplacedLibrary]
  );

  // Load saved local tracks & check directory permission on startup
  useEffect(() => {
    let cancelled = false;

    async function hydrateLibrary() {
      const [rawRecords, savedHandle, savedFolder, parserVersion, savedExcluded] =
        await Promise.all([
          loadRawStoredRecordsFromDb(),
          loadLibraryMeta<DirectoryHandleLike>(META_KEYS.DIR_HANDLE),
          loadLibraryMeta<string>(META_KEYS.FOLDER_NAME),
          loadLibraryMeta<number>(META_KEYS.PARSER_VERSION),
          loadLibraryMeta<string[]>(META_KEYS.EXCLUDED_PATHS),
        ]);
      if (cancelled) return;

      if (Array.isArray(savedExcluded)) {
        const cleanExcluded = savedExcluded.filter((p): p is string => typeof p === 'string');
        excludedPathsRef.current = cleanExcluded;
        setExcludedCount(cleanExcluded.length);
      }

      let workingRecords = rawRecords;
      if (rawRecords.length > 0 && parserVersion !== CURRENT_PARSER_VERSION) {
        const healedRecords: StoredTrackRecord[] = [];
        for (const rec of rawRecords) {
          const tags = await parseAudioMetadata(rec.audioBlob);
          if (tags.artworkUri) URL.revokeObjectURL(tags.artworkUri);
          const filename = rec.relativePath.split('/').pop() || rec.title;
          const fallback = parseAudioFilename(filename);
          healedRecords.push({
            ...rec,
            title: tags.title || fallback.title,
            artist: tags.artist || fallback.artist,
            album:
              tags.album ||
              extractFolderNameFromPath(rec.relativePath, savedFolder || 'Música del dispositivo'),
            artworkBlob: rec.artworkBlob || tags.artworkBlob,
          });
        }
        if (cancelled) return;
        workingRecords = healedRecords;
        await saveStoredTracksToDb(healedRecords);
        await saveLibraryMeta(META_KEYS.PARSER_VERSION, CURRENT_PARSER_VERSION);
      } else if (parserVersion !== CURRENT_PARSER_VERSION) {
        await saveLibraryMeta(META_KEYS.PARSER_VERSION, CURRENT_PARSER_VERSION);
      }

      const cachedTracks = recordsToTracks(workingRecords);
      if (cancelled) {
        for (const tr of cachedTracks) {
          if (tr.uri.startsWith('blob:')) URL.revokeObjectURL(tr.uri);
          if (tr.artworkUri?.startsWith('blob:')) URL.revokeObjectURL(tr.artworkUri);
        }
        return;
      }

      if (savedFolder) {
        setLibraryFolderName(savedFolder);
      }

      if (cachedTracks.length > 0) {
        deviceTracksRef.current = cachedTracks;
        setDeviceTracks(cachedTracks);

        if (!hasUserStartedPlaybackRef.current) {
          const savedPlayback = readStorage<PersistedPlaybackState | null>(
            STORAGE_KEYS.PLAYBACK_STATE,
            null
          );
          if (savedPlayback) {
            if (typeof savedPlayback.shuffle === 'boolean') {
              setShuffle(savedPlayback.shuffle);
              shuffleRef.current = savedPlayback.shuffle;
            }
            if (savedPlayback.repeatMode) {
              setRepeatMode(savedPlayback.repeatMode);
              repeatModeRef.current = savedPlayback.repeatMode;
            }
            if (Array.isArray(savedPlayback.queueIds) && savedPlayback.queueIds.length > 0) {
              const trackById = new Map(cachedTracks.map((t) => [t.id, t]));
              const restoredQueue = savedPlayback.queueIds
                .map((id) => trackById.get(id))
                .filter((t): t is Track => Boolean(t));
              if (restoredQueue.length > 0) {
                const safeIdx = Math.max(
                  0,
                  Math.min(savedPlayback.queueIndex || 0, restoredQueue.length - 1)
                );
                const target = restoredQueue[safeIdx];
                setQueue(restoredQueue);
                queueRef.current = restoredQueue;
                setQueueIndex(safeIdx);
                queueIndexRef.current = safeIdx;
                if (target && audioRef.current) {
                  const audio = audioRef.current;
                  const resumeAt = Math.max(0, savedPlayback.currentTime || 0);
                  audio.src = target.uri;
                  audio.load();
                  setDuration(target.duration || 0);
                  setCurrentTime(resumeAt);
                  const applySavedTime = () => {
                    if (
                      resumeAt > 0 &&
                      Number.isFinite(audio.duration) &&
                      resumeAt < audio.duration
                    ) {
                      audio.currentTime = resumeAt;
                      setCurrentTime(resumeAt);
                    }
                    audio.removeEventListener('loadedmetadata', applySavedTime);
                  };
                  audio.addEventListener('loadedmetadata', applySavedTime);
                }
              }
            }
          }
        }
      }

      if (savedHandle) {
        dirHandleRef.current = savedHandle;
        try {
          const perm = await savedHandle.queryPermission?.({ mode: 'read' });
          if (cancelled) return;
          if (perm === 'granted') {
            setPermissionStatus('granted');
            void syncTracksFromDirectory(savedHandle);
            return;
          }
          if (perm === 'denied') {
            setPermissionStatus('denied');
            return;
          }
          setPermissionStatus(cachedTracks.length > 0 ? 'reauth' : 'prompt');
          return;
        } catch {
          // If handle check fails, fall back to cached tracks if available
        }
      }

      setPermissionStatus(cachedTracks.length > 0 ? 'granted' : 'prompt');
    }

    void hydrateLibrary();
    return () => {
      cancelled = true;
    };
  }, [syncTracksFromDirectory]);

  const syncEqFilters = useCallback((state: EqualizerState) => {
    eqFiltersRef.current.forEach((filter, idx) => {
      filter.gain.value = state.enabled ? state.bands[idx] ?? 0 : 0;
    });
  }, []);

  const ensureAudioGraph = useCallback(
    (audioEl: HTMLAudioElement, isLocalBlob: boolean) => {
      if (!isLocalBlob || mediaSourceAttachedRef.current) return;
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = audioCtxRef.current || new AudioCtx();
        audioCtxRef.current = ctx;
        if (ctx.state === 'suspended') {
          void ctx.resume();
        }
        const source = ctx.createMediaElementSource(audioEl);
        const filters = EQ_FREQUENCIES.map((freq, idx) => {
          const filter = ctx.createBiquadFilter();
          filter.type =
            idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
          filter.frequency.value = freq;
          filter.Q.value = 1.0;
          filter.gain.value = eqState.enabled ? eqState.bands[idx] ?? 0 : 0;
          return filter;
        });

        source.connect(filters[0]);
        for (let i = 0; i < filters.length - 1; i += 1) {
          filters[i].connect(filters[i + 1]);
        }
        filters[filters.length - 1].connect(ctx.destination);
        eqFiltersRef.current = filters;
        mediaSourceAttachedRef.current = true;
      } catch {
        // Fallback to standard HTMLAudioElement output
      }
    },
    [eqState.bands, eqState.enabled]
  );

  useEffect(() => {
    syncEqFilters(eqState);
  }, [eqState, syncEqFilters]);

  const startTrackAtIndex = useCallback(
    (tracks: Track[], idx: number) => {
      const target = tracks[idx];
      const audio = audioRef.current;
      if (!target || !audio) return;

      setPlaybackError(null);
      setIsBuffering(true);
      setCurrentTime(0);
      setDuration(target.duration || 0);

      const isLocalBlob = target.uri.startsWith('blob:');
      if (isLocalBlob) {
        ensureAudioGraph(audio, true);
      }
      if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume();
      }

      window.dispatchEvent(new CustomEvent('pause-youtube-player'));
      audio.src = target.uri;
      audio.volume = volume;
      audio.playbackRate = playbackRate;
      audio.load();
      audio
        .play()
        .then(() => {
          setIsPlaying(true);
          setIsBuffering(false);
        })
        .catch(() => {
          setIsPlaying(false);
          setIsBuffering(false);
          setPlaybackError('No se pudo iniciar la reproducción de esta pista.');
        });

      setRecentIds((prev) =>
        [target.id, ...prev.filter((id) => id !== target.id)].slice(0, 30)
      );
    },
    [ensureAudioGraph, playbackRate, volume]
  );

  const playNext = useCallback(() => {
    const q = queueRef.current;
    if (q.length === 0) return;

    const currentIdx = queueIndexRef.current;
    let nextIdx = currentIdx + 1;

    if (shuffleRef.current && q.length > 1) {
      let rand = currentIdx;
      while (rand === currentIdx) {
        rand = Math.floor(Math.random() * q.length);
      }
      nextIdx = rand;
    } else if (nextIdx >= q.length) {
      if (repeatModeRef.current === 'all') {
        nextIdx = 0;
      } else {
        const audio = audioRef.current;
        if (audio) {
          audio.pause();
          audio.currentTime = 0;
        }
        setIsPlaying(false);
        return;
      }
    }

    setQueueIndex(nextIdx);
    queueIndexRef.current = nextIdx;
    startTrackAtIndex(q, nextIdx);
  }, [startTrackAtIndex]);

  const playPrevious = useCallback(() => {
    const q = queueRef.current;
    const audio = audioRef.current;
    if (q.length === 0 || !audio) return;

    if (audio.currentTime > 3) {
      audio.currentTime = 0;
      setCurrentTime(0);
      return;
    }

    let prevIdx = queueIndexRef.current - 1;
    if (prevIdx < 0) {
      prevIdx = repeatModeRef.current === 'all' ? q.length - 1 : 0;
    }
    setQueueIndex(prevIdx);
    queueIndexRef.current = prevIdx;
    startTrackAtIndex(q, prevIdx);
  }, [startTrackAtIndex]);

  // Initialize single shared HTMLAudioElement
  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'metadata';
    audioRef.current = audio;

    const onTimeUpdate = () => {
      const t = audio.currentTime || 0;
      setCurrentTime(t);
      if (Math.abs(t - lastSavedPlaybackTimeRef.current) >= 2) {
        lastSavedPlaybackTimeRef.current = t;
        persistPlaybackSnapshot(
          queueRef.current,
          queueIndexRef.current,
          t,
          shuffleRef.current,
          repeatModeRef.current
        );
      }
    };
    const onDurationChange = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        const resolved = Math.round(audio.duration);
        setDuration(audio.duration);
        const q = queueRef.current;
        const idx = queueIndexRef.current;
        const active = idx >= 0 && idx < q.length ? q[idx] : null;
        if (active && (!active.duration || active.duration <= 0)) {
          const nextTracks = deviceTracksRef.current.map((tr) =>
            tr.id === active.id ? { ...tr, duration: resolved } : tr
          );
          deviceTracksRef.current = nextTracks;
          setDeviceTracks(nextTracks);
          setQueue((prev) =>
            prev.map((tr) => (tr.id === active.id ? { ...tr, duration: resolved } : tr))
          );
          void updateStoredTrackDurationInDb(active.id, resolved);
        }
      }
    };
    const onPlay = () => {
      hasUserStartedPlaybackRef.current = true;
      setIsPlaying(true);
      setIsBuffering(false);
    };
    const onPause = () => {
      setIsPlaying(false);
      persistPlaybackSnapshot(
        queueRef.current,
        queueIndexRef.current,
        audio.currentTime || 0,
        shuffleRef.current,
        repeatModeRef.current
      );
    };
    const onWaiting = () => setIsBuffering(true);
    const onCanPlay = () => setIsBuffering(false);
    const onError = () => {
      setIsPlaying(false);
      setIsBuffering(false);
      setPlaybackError('No se pudo reproducir este archivo de audio.');
    };
    const onEnded = () => {
      if (sleepTimerModeRef.current === 'end_of_track') {
        audio.pause();
        audio.currentTime = 0;
        setIsPlaying(false);
        setSleepTimerMode('off');
        setSleepSecondsLeft(0);
        return;
      }
      if (repeatModeRef.current === 'one') {
        audio.currentTime = 0;
        void audio.play();
        return;
      }
      playNext();
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('durationchange', onDurationChange);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('canplay', onCanPlay);
    audio.addEventListener('error', onError);
    audio.addEventListener('ended', onEnded);

    return () => {
      audio.pause();
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('durationchange', onDurationChange);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('canplay', onCanPlay);
      audio.removeEventListener('error', onError);
      audio.removeEventListener('ended', onEnded);
      audio.src = '';
    };
  }, [persistPlaybackSnapshot, playNext]);

  // Sleep timer countdown
  useEffect(() => {
    if (sleepTimerMode !== 'minutes') return;
    if (sleepSecondsLeft <= 0) {
      audioRef.current?.pause();
      setIsPlaying(false);
      setSleepTimerMode('off');
      return;
    }
    const timer = window.setTimeout(() => {
      setSleepSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [sleepSecondsLeft, sleepTimerMode]);

  const requestDirectoryAccess = useCallback(async (): Promise<
    'granted' | 'cancelled' | 'fallback'
  > => {
    if (!canUseDirectoryHandle) {
      return 'fallback';
    }

    try {
      if (dirHandleRef.current && permissionStatus === 'reauth') {
        const perm = await dirHandleRef.current.requestPermission?.({ mode: 'read' });
        if (perm === 'granted') {
          await syncTracksFromDirectory(dirHandleRef.current);
          return 'granted';
        }
      }

      const picker = (
        window as unknown as {
          showDirectoryPicker: (opts?: {
            mode?: 'read' | 'readwrite';
            startIn?: string;
          }) => Promise<DirectoryHandleLike>;
        }
      ).showDirectoryPicker;

      const handle = await picker({ mode: 'read', startIn: 'music' });
      const prevHandleName = dirHandleRef.current?.name;
      dirHandleRef.current = handle;
      if (prevHandleName && prevHandleName !== handle.name) {
        excludedPathsRef.current = [];
        setExcludedCount(0);
        await saveLibraryMeta(META_KEYS.EXCLUDED_PATHS, []);
      }
      await saveLibraryMeta(META_KEYS.DIR_HANDLE, handle);
      await syncTracksFromDirectory(handle);
      return 'granted';
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'AbortError') {
        return 'cancelled';
      }
      if (name === 'NotAllowedError') {
        setPermissionStatus('denied');
        return 'cancelled';
      }
      return 'fallback';
    }
  }, [canUseDirectoryHandle, permissionStatus, syncTracksFromDirectory]);

  const rescanLibrary = useCallback(async (): Promise<'granted' | 'fallback'> => {
    const handle = dirHandleRef.current;
    if (!handle || !canUseDirectoryHandle) {
      return 'fallback';
    }
    try {
      const currentPerm = await handle.queryPermission?.({ mode: 'read' });
      if (currentPerm === 'granted') {
        await syncTracksFromDirectory(handle);
        return 'granted';
      }
      const reqPerm = await handle.requestPermission?.({ mode: 'read' });
      if (reqPerm === 'granted') {
        await syncTracksFromDirectory(handle);
        return 'granted';
      }
      setPermissionStatus('reauth');
      return 'fallback';
    } catch {
      return 'fallback';
    }
  }, [canUseDirectoryHandle, syncTracksFromDirectory]);

  const scanAudioFiles = useCallback(
    async (input: ScannableAudioInput, replaceExisting = false): Promise<number> => {
      const normalizedEntries: { file: File; relativePath?: string }[] = Array.isArray(input)
        ? input
            .map((item) => ('file' in item ? item : { file: item }))
            .filter((entry) => isAudioFile(entry.file))
        : Array.from(input)
            .filter(isAudioFile)
            .map((file) => ({ file }));

      if (normalizedEntries.length === 0) {
        setScanNotice('No se encontraron archivos MP3 o de audio en esa ubicación.');
        return 0;
      }

      const firstItem = normalizedEntries[0];
      const firstRel =
        firstItem.relativePath ||
        (firstItem.file as File & { webkitRelativePath?: string }).webkitRelativePath ||
        '';
      const rootFolder = firstRel.includes('/') ? firstRel.split('/')[0] : null;

      setIsScanning(true);
      setScanProgress({ done: 0, total: normalizedEntries.length });
      try {
        const built = await buildTracksInBatches(
          normalizedEntries,
          rootFolder || 'Música del dispositivo',
          5,
          (done, total) => setScanProgress({ done, total })
        );

        if (replaceExisting) {
          const uniqueMap = new Map<string, { track: Track; record: StoredTrackRecord }>();
          for (const item of built) {
            if (!uniqueMap.has(item.track.id)) {
              uniqueMap.set(item.track.id, item);
            } else {
              if (item.track.uri.startsWith('blob:')) URL.revokeObjectURL(item.track.uri);
              if (item.track.artworkUri?.startsWith('blob:')) {
                URL.revokeObjectURL(item.track.artworkUri);
              }
            }
          }
          const finalTracks = Array.from(uniqueMap.values()).map((v) => v.track);
          const finalRecords = Array.from(uniqueMap.values()).map((v) => v.record);

          excludedPathsRef.current = [];
          setExcludedCount(0);
          await saveLibraryMeta(META_KEYS.EXCLUDED_PATHS, []);
          await applyReplacedLibrary(finalTracks, finalRecords, rootFolder);
          setPermissionStatus('granted');
          setScanNotice(`${finalTracks.length} canciones listas en tu biblioteca.`);
          return finalTracks.length;
        }

        // Synchronous deduplication against current deviceTracksRef BEFORE saving to IndexedDB
        const existingIds = new Set(deviceTracksRef.current.map((t) => t.id));
        const freshTracks: Track[] = [];
        const recordsToSave: StoredTrackRecord[] = [];

        for (const item of built) {
          if (!existingIds.has(item.track.id)) {
            existingIds.add(item.track.id);
            freshTracks.push(item.track);
            recordsToSave.push(item.record);
          } else {
            if (item.track.uri.startsWith('blob:')) URL.revokeObjectURL(item.track.uri);
            if (item.track.artworkUri?.startsWith('blob:')) {
              URL.revokeObjectURL(item.track.artworkUri);
            }
          }
        }

        if (freshTracks.length > 0) {
          const merged = [...freshTracks, ...deviceTracksRef.current];
          deviceTracksRef.current = merged;
          setDeviceTracks(merged);
          await saveStoredTracksToDb(recordsToSave);
        }

        if (rootFolder && !libraryFolderName) {
          setLibraryFolderName(rootFolder);
          await saveLibraryMeta(META_KEYS.FOLDER_NAME, rootFolder);
        }
        setPermissionStatus('granted');
        setScanNotice(
          freshTracks.length > 0
            ? `${freshTracks.length} ${freshTracks.length === 1 ? 'canción nueva agregada' : 'canciones nuevas agregadas'}.`
            : 'Todas las canciones de esa selección ya estaban en tu biblioteca.'
        );
        return freshTracks.length;
      } finally {
        setIsScanning(false);
        setScanProgress(null);
      }
    },
    [applyReplacedLibrary, libraryFolderName]
  );

  const updateTrackMetadata = useCallback(
    async (trackId: string, updates: { title: string; artist: string; album: string }) => {
      const cleanTitle = updates.title.trim() || 'Pista sin título';
      const cleanArtist = updates.artist.trim() || 'Artista desconocido';
      const cleanAlbum = updates.album.trim() || 'Música del dispositivo';
      const payload = { title: cleanTitle, artist: cleanArtist, album: cleanAlbum };

      const nextList = deviceTracksRef.current.map((t) =>
        t.id === trackId ? { ...t, ...payload } : t
      );
      deviceTracksRef.current = nextList;
      setDeviceTracks(nextList);
      setQueue((prev) => prev.map((t) => (t.id === trackId ? { ...t, ...payload } : t)));
      await updateStoredTrackMetadataInDb(trackId, payload);
    },
    []
  );

  const deleteTrack = useCallback((track: Track) => {
    if (track.uri.startsWith('blob:')) {
      URL.revokeObjectURL(track.uri);
    }
    if (track.artworkUri?.startsWith('blob:')) {
      URL.revokeObjectURL(track.artworkUri);
    }
    if (track.relativePath && !excludedPathsRef.current.includes(track.relativePath)) {
      const nextExcluded = [...excludedPathsRef.current, track.relativePath];
      excludedPathsRef.current = nextExcluded;
      setExcludedCount(nextExcluded.length);
      void saveLibraryMeta(META_KEYS.EXCLUDED_PATHS, nextExcluded);
    }
    void removeStoredTrackFromDb(track.id);
    const nextList = deviceTracksRef.current.filter((t) => t.id !== track.id);
    deviceTracksRef.current = nextList;
    setDeviceTracks(nextList);
    setFavoriteIds((prev) => prev.filter((id) => id !== track.id));
    setRecentIds((prev) => prev.filter((id) => id !== track.id));
    setLyricsMap((prev) => {
      const next = { ...prev };
      delete next[track.id];
      return next;
    });
    setPlaylists((prev) =>
      prev.map((pl) => ({
        ...pl,
        trackIds: pl.trackIds.filter((id) => id !== track.id),
      }))
    );
    setQueue((prev) => {
      const idx = prev.findIndex((t) => t.id === track.id);
      if (idx < 0) return prev;
      if (idx === queueIndexRef.current) {
        audioRef.current?.pause();
        setIsPlaying(false);
        setQueueIndex(-1);
        queueIndexRef.current = -1;
      } else if (idx < queueIndexRef.current) {
        const nextIdx = Math.max(0, queueIndexRef.current - 1);
        setQueueIndex(nextIdx);
        queueIndexRef.current = nextIdx;
      }
      return prev.filter((t) => t.id !== track.id);
    });
  }, []);

  const restoreExcludedTracks = useCallback(async () => {
    excludedPathsRef.current = [];
    setExcludedCount(0);
    await saveLibraryMeta(META_KEYS.EXCLUDED_PATHS, []);
    await rescanLibrary();
  }, [rescanLibrary]);

  const clearLibrary = useCallback(async () => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.src = '';
    }
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setQueue([]);
    queueRef.current = [];
    setQueueIndex(-1);
    queueIndexRef.current = -1;

    for (const tr of deviceTracksRef.current) {
      if (tr.uri.startsWith('blob:')) URL.revokeObjectURL(tr.uri);
      if (tr.artworkUri?.startsWith('blob:')) URL.revokeObjectURL(tr.artworkUri);
    }

    excludedPathsRef.current = [];
    setExcludedCount(0);
    deviceTracksRef.current = [];
    setDeviceTracks([]);
    setRecentIds([]);
    setLibraryFolderName(null);
    dirHandleRef.current = null;
    setPermissionStatus('prompt');
    setScanNotice(null);
    writeStorage(STORAGE_KEYS.PLAYBACK_STATE, null);
    await clearStoredLibraryDb();
  }, []);

  const playTrack = useCallback(
    (track: Track, newQueue?: Track[], options?: { enableShuffle?: boolean }) => {
      hasUserStartedPlaybackRef.current = true;
      if (typeof options?.enableShuffle === 'boolean') {
        setShuffle(options.enableShuffle);
        shuffleRef.current = options.enableShuffle;
      }
      const activeQueue =
        newQueue && newQueue.length > 0
          ? newQueue
          : queueRef.current.length > 0
            ? queueRef.current
            : [track];
      let targetIdx = activeQueue.findIndex((t) => t.id === track.id);
      let finalQueue = activeQueue;
      if (targetIdx === -1) {
        finalQueue = [track, ...activeQueue];
        targetIdx = 0;
      }
      setQueue(finalQueue);
      queueRef.current = finalQueue;
      setQueueIndex(targetIdx);
      queueIndexRef.current = targetIdx;
      startTrackAtIndex(finalQueue, targetIdx);
    },
    [startTrackAtIndex]
  );

  const playQueueIndex = useCallback(
    (index: number) => {
      const q = queueRef.current;
      if (index < 0 || index >= q.length) return;
      hasUserStartedPlaybackRef.current = true;
      setQueueIndex(index);
      queueIndexRef.current = index;
      startTrackAtIndex(q, index);
    },
    [startTrackAtIndex]
  );

  const togglePlayPause = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    if (audio.paused) {
      window.dispatchEvent(new CustomEvent('pause-youtube-player'));
      if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume();
      }
      void audio.play();
    } else {
      audio.pause();
    }
  }, [currentTrack]);

  const seekTo = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const clamped = Math.max(0, seconds);
    audio.currentTime = clamped;
    setCurrentTime(clamped);
  }, []);

  // Wire browser Media Session API for keyboard media keys & lockscreen notifications
  const prevMediaSessionTrackIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;

    if (currentTrack) {
      if (prevMediaSessionTrackIdRef.current !== currentTrack.id) {
        ms.metadata = null;
        prevMediaSessionTrackIdRef.current = currentTrack.id;
      }
      ms.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album,
        artwork: currentTrack.artworkUri
          ? [{ src: currentTrack.artworkUri, sizes: '512x512' }]
          : [{ src: '/icon.png', sizes: '512x512', type: 'image/png' }],
      });
      ms.playbackState = isPlaying ? 'playing' : 'paused';
    } else {
      prevMediaSessionTrackIdRef.current = null;
      ms.metadata = null;
      ms.playbackState = 'none';
    }

    try {
      ms.setActionHandler('play', () => togglePlayPause());
      ms.setActionHandler('pause', () => togglePlayPause());
      ms.setActionHandler('previoustrack', () => playPrevious());
      ms.setActionHandler('nexttrack', () => playNext());
      ms.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') {
          seekTo(details.seekTime);
        }
      });
    } catch {
      // Ignore unsupported media session actions
    }
  }, [currentTrack, isPlaying, playNext, playPrevious, seekTo, togglePlayPause]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    if (
      currentTrack &&
      typeof ms.setPositionState === 'function' &&
      Number.isFinite(duration) &&
      duration > 0
    ) {
      try {
        ms.setPositionState({
          duration,
          playbackRate,
          position: Math.min(Math.max(0, currentTime), duration),
        });
      } catch {
        // Ignore invalid position states
      }
    }
  }, [currentTrack, currentTime, duration, playbackRate]);

  const toggleShuffle = useCallback(() => setShuffle((prev) => !prev), []);

  const cycleRepeatMode = useCallback(() => {
    setRepeatMode((prev) => (prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'));
  }, []);

  const setPlaybackRate = useCallback((rate: number) => {
    setPlaybackRateState(rate);
    if (audioRef.current) {
      audioRef.current.playbackRate = rate;
    }
  }, []);

  const setVolume = useCallback((vol: number) => {
    const clamped = Math.max(0, Math.min(1, vol));
    setVolumeState(clamped);
    if (audioRef.current) {
      audioRef.current.volume = clamped;
    }
  }, []);

  const pauseForExternalPlayback = useCallback(() => {
    audioRef.current?.pause();
  }, []);

  const addToQueue = useCallback((track: Track) => {
    setQueue((prev) => {
      if (prev.length === 0) {
        setQueueIndex(0);
        queueIndexRef.current = 0;
      }
      return [...prev, track];
    });
  }, []);

  const playNextInQueue = useCallback((track: Track) => {
    setQueue((prev) => {
      if (prev.length === 0 || queueIndexRef.current < 0) {
        setQueueIndex(0);
        queueIndexRef.current = 0;
        return [track];
      }
      const next = [...prev];
      next.splice(queueIndexRef.current + 1, 0, track);
      return next;
    });
  }, []);

  const removeFromQueue = useCallback((index: number) => {
    setQueue((prev) => {
      if (index < 0 || index >= prev.length) return prev;
      const next = prev.filter((_, i) => i !== index);
      if (index === queueIndexRef.current) {
        audioRef.current?.pause();
        setIsPlaying(false);
        setQueueIndex(-1);
        queueIndexRef.current = -1;
      } else if (index < queueIndexRef.current) {
        const nextIdx = Math.max(0, queueIndexRef.current - 1);
        setQueueIndex(nextIdx);
        queueIndexRef.current = nextIdx;
      }
      return next;
    });
  }, []);

  const clearQueue = useCallback(() => {
    audioRef.current?.pause();
    setIsPlaying(false);
    setQueue([]);
    queueRef.current = [];
    setQueueIndex(-1);
    queueIndexRef.current = -1;
  }, []);

  const isFavorite = useCallback(
    (trackId: string) => favoriteIds.includes(trackId),
    [favoriteIds]
  );

  const toggleFavorite = useCallback((trackId: string) => {
    setFavoriteIds((prev) =>
      prev.includes(trackId) ? prev.filter((id) => id !== trackId) : [trackId, ...prev]
    );
  }, []);

  const createPlaylist = useCallback((name: string): Playlist | null => {
    const clean = name.trim();
    if (!clean) return null;
    const pl: Playlist = {
      id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: clean,
      trackIds: [],
      createdAt: Date.now(),
    };
    setPlaylists((prev) => [pl, ...prev]);
    return pl;
  }, []);

  const deletePlaylist = useCallback((playlistId: string) => {
    setPlaylists((prev) => prev.filter((p) => p.id !== playlistId));
  }, []);

  const addTrackToPlaylist = useCallback((playlistId: string, trackId: string) => {
    setPlaylists((prev) =>
      prev.map((p) =>
        p.id === playlistId && !p.trackIds.includes(trackId)
          ? { ...p, trackIds: [...p.trackIds, trackId] }
          : p
      )
    );
  }, []);

  const removeTrackFromPlaylist = useCallback((playlistId: string, trackId: string) => {
    setPlaylists((prev) =>
      prev.map((p) =>
        p.id === playlistId
          ? { ...p, trackIds: p.trackIds.filter((id) => id !== trackId) }
          : p
      )
    );
  }, []);

  const getLyricsForTrack = useCallback(
    (trackId: string) => lyricsMap[trackId] || '',
    [lyricsMap]
  );

  const setTrackLyrics = useCallback((trackId: string, rawLyrics: string) => {
    setLyricsMap((prev) => ({ ...prev, [trackId]: rawLyrics }));
  }, []);

  const setEqEnabled = useCallback((enabled: boolean) => {
    setEqState((prev) => ({ ...prev, enabled }));
  }, []);

  const selectEqPreset = useCallback((presetId: EqualizerPresetId) => {
    const found = EQUALIZER_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setEqState((prev) => ({
      ...prev,
      enabled: true,
      preset: found.id,
      bands: [...found.bands] as [number, number, number, number, number],
    }));
  }, []);

  const updateEqBand = useCallback((index: number, value: number) => {
    setEqState((prev) => {
      const nextBands = [...prev.bands] as [number, number, number, number, number];
      nextBands[index] = value;
      return { ...prev, enabled: true, preset: 'custom', bands: nextBands };
    });
  }, []);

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

  const addOnlineBookmark = useCallback(
    (
      rawUrl: string,
      customTitle?: string
    ): { ok: boolean; error?: string; item?: OnlineBookmark } => {
      const parsed = parseOnlineMusicUrl(rawUrl);
      if (!parsed) {
        return {
          ok: false,
          error: 'Pega un enlace válido de YouTube (watch, youtu.be, shorts o playlist).',
        };
      }
      const item: OnlineBookmark = {
        id: `yt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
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

  const clearScanNotice = useCallback(() => setScanNotice(null), []);
  const clearPlaybackError = useCallback(() => setPlaybackError(null), []);

  const value = useMemo<PlayerContextValue>(
    () => ({
      allTracks,
      isScanning,
      scanProgress,
      permissionStatus,
      libraryFolderName,
      scanNotice,
      clearScanNotice,
      clearPlaybackError,
      canUseDirectoryHandle,
      requestDirectoryAccess,
      rescanLibrary,
      scanAudioFiles,
      updateTrackMetadata,
      deleteTrack,
      excludedCount,
      restoreExcludedTracks,
      clearLibrary,
      currentTrack,
      queue,
      queueIndex,
      isPlaying,
      isBuffering,
      currentTime,
      duration,
      shuffle,
      repeatMode,
      playbackRate,
      volume,
      playbackError,
      playTrack,
      playQueueIndex,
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
      addOnlineBookmark,
      addToQueue,
      addTrackToPlaylist,
      allTracks,
      canUseDirectoryHandle,
      cancelSleepTimer,
      clearLibrary,
      clearPlaybackError,
      clearQueue,
      clearScanNotice,
      createPlaylist,
      currentTime,
      currentTrack,
      cycleRepeatMode,
      deletePlaylist,
      deleteTrack,
      duration,
      eqState,
      excludedCount,
      favoriteIds,
      getLyricsForTrack,
      isBuffering,
      isFavorite,
      isPlaying,
      isScanning,
      libraryFolderName,
      lyricsMap,
      onlineBookmarks,
      pauseForExternalPlayback,
      permissionStatus,
      playNext,
      playNextInQueue,
      playPrevious,
      playQueueIndex,
      playTrack,
      playbackError,
      playbackRate,
      playlists,
      queue,
      queueIndex,
      recentIds,
      removeFromQueue,
      removeOnlineBookmark,
      removeTrackFromPlaylist,
      repeatMode,
      requestDirectoryAccess,
      rescanLibrary,
      restoreExcludedTracks,
      scanAudioFiles,
      scanNotice,
      scanProgress,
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
      toggleFavorite,
      togglePlayPause,
      toggleShuffle,
      updateEqBand,
      updateTrackMetadata,
      volume,
    ]
  );

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}

export function usePlayer() {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer debe usarse dentro de PlayerProvider');
  return ctx;
}
