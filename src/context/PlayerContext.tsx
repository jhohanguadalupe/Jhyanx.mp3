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
import { EQUALIZER_PRESETS } from '../constants/equalizer';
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
import { extractAudioMetadata } from '../utils/audioMetadata';

const STORAGE_KEYS = {
  IMPORTED_TRACKS: '@pulsebeat/imported_tracks_v1',
  PLAYLISTS: '@pulsebeat/playlists_v1',
  FAVORITES: '@pulsebeat/favorites_v1',
  LYRICS: '@pulsebeat/lyrics_v1',
  EQUALIZER: '@pulsebeat/equalizer_v1',
  ONLINE_BOOKMARKS: '@pulsebeat/online_bookmarks_v1',
  RECENT_IDS: '@pulsebeat/recent_ids_v1',
  DEVICE_TRACKS: '@pulsebeat/device_tracks_cache_v1',
};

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

  // Playback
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

const PlayerContext = createContext<PlayerContextValue | null>(null);

export function PlayerProvider({ children }: { children: React.ReactNode }) {
  const player = useAudioPlaylist({
    sources: [],
    updateInterval: 250,
    loop: 'none',
  });
  const status = useAudioPlaylistStatus(player);

  const [deviceTracks, setDeviceTracks] = useState<Track[]>([]);
  const [importedTracks, setImportedTracks] = useState<Track[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [permissionStatus, setPermissionStatus] = useState<string>('undetermined');
  const [scanError, setScanError] = useState<string | null>(null);

  const [queue, setQueue] = useState<Track[]>([]);
  const [queueIndex, setQueueIndex] = useState<number>(-1);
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
  const currentTrack = queueIndex >= 0 && queueIndex < queue.length ? queue[queueIndex] : null;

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
    const subscription = player.addListener('trackChanged', ({ currentIndex }) => {
      if (currentIndex < 0) return;
      const logicalIndex = nativeQueueBaseIndexRef.current + currentIndex;
      setQueueIndex((index) => (index === logicalIndex ? index : logicalIndex));
    });
    return () => subscription.remove();
  }, [player]);

  useEffect(() => {
    // Repeat-all is handled against the full logical queue. The native player
    // only holds a window, so looping its window would repeat the wrong songs.
    player.loop = repeatMode === 'one' ? 'single' : 'none';
  }, [player, repeatMode]);

  const enrichTracksMetadata = useCallback(async (tracksToCheck: Track[]) => {
    const pending = tracksToCheck.filter(
      (t) =>
        t.source !== 'url' &&
        !t.artworkUri &&
        !attemptedMetadataIdsRef.current.has(t.id)
    );
    if (pending.length === 0) return;

    for (const t of pending) {
      attemptedMetadataIdsRef.current.add(t.id);
    }

    const BATCH_SIZE = 3;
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
        ] = await Promise.all([
          AsyncStorage.getItem(STORAGE_KEYS.IMPORTED_TRACKS),
          AsyncStorage.getItem(STORAGE_KEYS.PLAYLISTS),
          AsyncStorage.getItem(STORAGE_KEYS.FAVORITES),
          AsyncStorage.getItem(STORAGE_KEYS.LYRICS),
          AsyncStorage.getItem(STORAGE_KEYS.EQUALIZER),
          AsyncStorage.getItem(STORAGE_KEYS.ONLINE_BOOKMARKS),
          AsyncStorage.getItem(STORAGE_KEYS.RECENT_IDS),
          AsyncStorage.getItem(STORAGE_KEYS.DEVICE_TRACKS),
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

  // Auto-prompt for audio permission on launch in native APK builds
  useEffect(() => {
    const shouldPromptOnLaunch =
      Platform.OS !== 'web' && Constants.appOwnership !== 'expo';
    scanDeviceAudio(shouldPromptOnLaunch);
  }, [scanDeviceAudio]);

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

    setQueue((prev) => {
      const index = prev.findIndex((queuedTrack) => queuedTrack.id === track.id);
      if (index < 0) return prev;
      trackStartGenerationRef.current += 1;
      const localIndex = index - nativeQueueBaseIndexRef.current;
      if (localIndex >= 0 && localIndex < nativeQueueTrackCountRef.current) {
        player.remove(localIndex);
        nativeQueueTrackCountRef.current -= 1;
        preparedQueueTrackIdsRef.current?.splice(localIndex, 1);
      } else if (index < nativeQueueBaseIndexRef.current) {
        nativeQueueBaseIndexRef.current -= 1;
      }
      if (index === queueIndex) {
        player.pause();
        if (prev.length === 1) player.clearLockScreenControls?.();
        setQueueIndex(-1);
      } else if (index < queueIndex) {
        setQueueIndex((current) => Math.max(0, current - 1));
      }
      return prev.filter((queuedTrack) => queuedTrack.id !== track.id);
    });
  }, [player, queueIndex]);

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
          localIndex >= 0 &&
          localIndex < nativeQueueTrackCountRef.current &&
          preparedQueueTrackIdsRef.current?.[localIndex] === track.id;

        if (alreadyLoaded) {
          // Keep the existing native source and jump within the loaded window.
        } else {
          player.pause();
          preparedQueueTrackIdsRef.current = null;
          nativeQueueBaseIndexRef.current = targetIndex;
          nativeQueueTrackCountRef.current = 0;
          player.clear();
          const uri = await resolveTrackUri(track);
          if (generation !== trackStartGenerationRef.current) return;
          player.add({ uri, name: track.title });
          preparedQueueTrackIdsRef.current = [track.id];
          nativeQueueTrackCountRef.current = 1;
        }

        player.loop = repeatMode === 'one' ? 'single' : 'none';
        player.volume = volume;
        player.playbackRate = playbackRate;
        player.skipTo(alreadyLoaded ? localIndex : 0);

        if (Platform.OS !== 'web' && Constants.appOwnership !== 'expo') {
          try {
            player.setActiveForLockScreen?.(
              true,
              {
                title: track.title,
                artist: track.artist,
                albumTitle: track.album,
                artworkUrl: track.artworkUri,
              },
              {
                showNextTrack: true,
                showPreviousTrack: true,
              }
            );
          } catch {
            // Lock screen API is only active in native builds with MediaSession
          }
        }

        player.play();

        // Artwork/tag extraction can read up to 2 MB per file. Start it only
        // after audio has begun and only for the selected song, never dozens
        // of tracks during app startup or a folder import.
        setTimeout(() => {
          if (generation === trackStartGenerationRef.current) {
            void enrichTracksMetadata([track]);
          }
        }, 700);

        setRecentIds((prev) => [track.id, ...prev.filter((id) => id !== track.id)].slice(0, 30));

        const nativeStartIndex = nativeQueueBaseIndexRef.current;
        const nextUnloadedIndex = nativeStartIndex + nativeQueueTrackCountRef.current;
        const windowEnd = Math.min(tracks.length, nativeStartIndex + 16);
        if (nextUnloadedIndex < windowEnd) {
          // Resolve and append a bounded look-ahead after audio has started.
          // Small batches and short yields keep weaker phones responsive.
          void (async () => {
            for (let start = nextUnloadedIndex; start < windowEnd; start += 4) {
              if (generation !== trackStartGenerationRef.current) return;
              const batch = tracks.slice(start, Math.min(start + 4, windowEnd));
              try {
                const sources = await Promise.all(
                  batch.map(async (item) => ({
                    id: item.id,
                    uri: await resolveTrackUri(item),
                    name: item.title,
                  }))
                );
                if (generation !== trackStartGenerationRef.current) return;
                sources.forEach(({ uri, name }) => player.add({ uri, name }));
                preparedQueueTrackIdsRef.current?.push(...sources.map(({ id }) => id));
                nativeQueueTrackCountRef.current += sources.length;
              } catch {
                // Keep current playback available if a later asset cannot resolve.
                return;
              }
              await new Promise<void>((resolve) => setTimeout(resolve, 35));
            }
          })();
        }
      } catch (err) {
        setScanError(
          err instanceof Error
            ? `No se pudo reproducir la pista: ${err.message}`
            : 'No se pudo reproducir esta pista.'
        );
      }
    },
    [enrichTracksMetadata, player, playbackRate, repeatMode, resolveTrackUri, volume]
  );

  // Keep the system media card in sync when queue navigation changes tracks.
  useEffect(() => {
    if (!currentTrack || Platform.OS === 'web' || Constants.appOwnership === 'expo') {
      return;
    }

    try {
      player.updateLockScreenMetadata?.({
        title: currentTrack.title,
        artist: currentTrack.artist,
        albumTitle: currentTrack.album,
        artworkUrl: currentTrack.artworkUri,
      });
    } catch {
      // Lock screen metadata is only available in native builds.
    }
  }, [currentTrack, player]);

  const playTrack = useCallback(
    async (track: Track, newQueue?: Track[]) => {
      const activeQueue = newQueue && newQueue.length > 0 ? newQueue : queue.length > 0 ? queue : [track];
      let targetIdx = activeQueue.findIndex((t) => t.id === track.id);
      let finalQueue = activeQueue;

      if (targetIdx === -1) {
        finalQueue = [track, ...activeQueue];
        targetIdx = 0;
      }

      setQueue(finalQueue);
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

    let nextIndex = queueIndex + 1;
    if (shuffle && queue.length > 1) {
      let randomIdx = queueIndex;
      while (randomIdx === queueIndex) {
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

    setQueueIndex(nextIndex);
    await startTrackInternal(queue, nextIndex);
  }, [player, queue, queueIndex, repeatMode, shuffle, startTrackInternal]);

  const playPrevious = useCallback(async () => {
    if (queue.length === 0) return;
    if (status.currentTime > 3) {
      await player.seekTo(0);
      return;
    }

    let prevIndex = queueIndex - 1;
    if (prevIndex < 0) {
      prevIndex = repeatMode === 'all' ? queue.length - 1 : 0;
    }
    setQueueIndex(prevIndex);
    await startTrackInternal(queue, prevIndex);
  }, [player, queue, queueIndex, repeatMode, startTrackInternal, status.currentTime]);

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
  }, [player, status.playing]);

  // Handle track completion cleanly (including web HTML5 audio end edge cases)
  useEffect(() => {
    const reachedEnd =
      status.didJustFinish ||
      (Platform.OS === 'web' &&
        status.duration > 1 &&
        !status.playing &&
        status.currentTime >= status.duration - 0.15);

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
      if (queue.length === 0) {
        playTrack(track, [track]);
        return;
      }
      trackStartGenerationRef.current += 1;
      setQueue((prev) => [...prev, track]);
    },
    [playTrack, queue.length]
  );

  const playNextInQueue = useCallback(
    (track: Track) => {
      if (queue.length === 0 || queueIndex < 0) {
        playTrack(track, [track]);
        return;
      }
      setQueue((prev) => {
        const next = [...prev];
        next.splice(queueIndex + 1, 0, track);
        trackStartGenerationRef.current += 1;
        return next;
      });
    },
    [playTrack, queue.length, queueIndex]
  );

  const removeFromQueue = useCallback(
    (index: number) => {
      setQueue((prev) => {
        if (index < 0 || index >= prev.length) return prev;
        const copy = [...prev];
        copy.splice(index, 1);
        trackStartGenerationRef.current += 1;
        const localIndex = index - nativeQueueBaseIndexRef.current;
        if (localIndex >= 0 && localIndex < nativeQueueTrackCountRef.current) {
          player.remove(localIndex);
          nativeQueueTrackCountRef.current -= 1;
          preparedQueueTrackIdsRef.current?.splice(localIndex, 1);
        } else if (index < nativeQueueBaseIndexRef.current) {
          nativeQueueBaseIndexRef.current -= 1;
        }
        if (index < queueIndex) {
          setQueueIndex((qi) => Math.max(0, qi - 1));
        } else if (index === queueIndex) {
          if (copy.length === 0) {
            setQueueIndex(-1);
            player.pause();
          } else {
            const clampedIdx = Math.min(index, copy.length - 1);
            setQueueIndex(clampedIdx);
            startTrackInternal(copy, clampedIdx);
          }
        }
        return copy;
      });
    },
    [player, queueIndex, startTrackInternal]
  );

  const clearQueue = useCallback(() => {
    if (currentTrack) {
      const resumeAfterQueueReset = status.playing;
      setQueue([currentTrack]);
      setQueueIndex(0);
      const generation = ++trackStartGenerationRef.current;
      resolveTrackUri(currentTrack).then((uri) => {
        if (generation !== trackStartGenerationRef.current) return;
        player.clear();
        player.add({ uri, name: currentTrack.title });
        preparedQueueTrackIdsRef.current = [currentTrack.id];
        nativeQueueBaseIndexRef.current = 0;
        nativeQueueTrackCountRef.current = 1;
        player.skipTo(0);
        player.updateLockScreenMetadata?.({
          title: currentTrack.title,
          artist: currentTrack.artist,
          albumTitle: currentTrack.album,
          artworkUrl: currentTrack.artworkUri,
        });
        if (resumeAfterQueueReset) player.play();
      });
    } else {
      setQueue([]);
      setQueueIndex(-1);
      trackStartGenerationRef.current += 1;
      preparedQueueTrackIdsRef.current = null;
      nativeQueueBaseIndexRef.current = 0;
      nativeQueueTrackCountRef.current = 0;
      player.clear();
      player.clearLockScreenControls?.();
    }
  }, [currentTrack, player, resolveTrackUri, status.playing]);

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

  const value: PlayerContextValue = {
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

    currentTrack,
    queue,
    queueIndex,
    isPlaying: status.playing,
    isBuffering: status.isBuffering,
    currentTime: status.currentTime,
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
  };

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}

export function usePlayer() {
  const ctx = useContext(PlayerContext);
  if (!ctx) {
    throw new Error('usePlayer debe usarse dentro de PlayerProvider');
  }
  return ctx;
}
