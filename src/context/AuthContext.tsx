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
import * as AuthSession from 'expo-auth-session';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';
import { OAUTH_DEFAULTS } from '../config/oauthDefaults';
import { IS_TV_EDITION } from '../config/tvMode';
import {
  fetchGoogleUserProfile,
  fetchPersonalizedYouTubeMix,
  fetchYouTubeLikedVideos,
  fetchYouTubePlaylists,
  fetchYouTubeSubscriptions,
  type GoogleUserProfile,
  type YouTubePlaylistItem,
  type YouTubeSubscriptionItem,
  type YouTubeVideoItem,
} from '../services/youtubeApi';
import {
  configureNativeGoogleSignIn,
  requestGoogleDriveAppDataAccess,
  refreshNativeGoogleAccessToken,
  signOutNativeGoogle,
} from '../services/googleNativeAuth';
import {
  beginGoogleWebSignIn,
  clearGoogleWebSession,
  consumeGoogleWebAuthRedirect,
  googleWebAuthErrorMessage,
  requestGoogleWebSessionToken,
  requestSilentGoogleWebToken,
  requestWebDriveAppDataAccess,
} from '../services/googleWebAuth';
import {
  loadListeningSessions,
  mergeListeningSessions,
} from '../services/listeningStats';
import {
  readLocalListeningSummary,
  readYouTubeListeningSummary,
} from '../services/youtubeSummarySync';
import {
  readYouTubePreferences,
  type YouTubePlaylistSortMode,
  type YouTubePreferencesSnapshot,
} from '../services/youtubePreferencesSync';
import {
  syncAccountListeningSessions,
  syncAccountAppPreferences,
  syncAccountYouTubePlaylistVisibility,
  syncAccountYouTubePreferences,
} from '../services/accountSync';
import { COLORS } from '../theme/colors';
import { clampInterfaceScale, INTERFACE_SIZE_PRESETS } from '../utils/interfaceScale';

WebBrowser.maybeCompleteAuthSession();

const STORAGE_KEYS = {
  AUTH_CONFIG: '@jhyanx/auth_config_v2',
  LEGACY_GOOGLE: '@pulsebeat/google_yt_auth_v1',
  GOOGLE_REFRESH_TOKEN: '@jhyanx/google_refresh_token_v1',
  APP_PREFS_PREFIX: '@jhyanx/app_prefs_',
  APP_PREFS_REVISION_PREFIX: '@jhyanx/app_prefs_revision_',
  YOUTUBE_TASTE_SEEDS_PREFIX: '@jhyanx/youtube_taste_seeds_',
  YOUTUBE_ACCOUNT_CACHE_PREFIX: '@jhyanx/youtube_account_cache_v1_',
  YOUTUBE_MIX_CACHE_PREFIX: '@jhyanx/youtube_mix_cache_v1_',
  YOUTUBE_MIX_ROUNDS_PREFIX: '@jhyanx/youtube_mix_rounds_v1_',
  HIDDEN_YOUTUBE_CHANNELS_PREFIX: 'pulsebeat.youtube.hiddenChannels.v1.',
  HIDDEN_YOUTUBE_PLAYLISTS_PREFIX: 'pulsebeat.youtube.hiddenPlaylists.v1.',
  YOUTUBE_CHANNEL_ORDER_PREFIX: 'pulsebeat.youtube.channelOrder.v1.',
  YOUTUBE_PREFERENCES_REVISION_PREFIX: '@jhyanx/youtube_preferences_revision_v1_',
  YOUTUBE_PLAYLIST_SORT_MODE_PREFIX: '@jhyanx/youtube_playlist_sort_mode_v1_',
  ACCOUNT_SYNC_DRIVE_IMPORT_PREFIX: '@jhyanx/account_sync_drive_import_v1_',
};

function formatYouTubeLoadError(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  if (message === 'SESSION_EXPIRED') {
    return 'Tu sesión de Google expiró. Vuelve a conectarla para cargar YouTube.';
  }
  if (/quotaExceeded|dailyLimitExceeded|quota/i.test(message)) {
    return 'YouTube alcanzó el límite diario de consultas de la API. La carga se reanudará cuando Google restablezca la cuota.';
  }
  if (/accessNotConfigured|SERVICE_DISABLED/i.test(message)) {
    return 'YouTube Data API v3 no está habilitada para esta cuenta de Google Cloud.';
  }
  if (/insufficientPermissions|insufficient authentication scopes|forbidden/i.test(message)) {
    return 'Google necesita renovar el permiso de lectura de YouTube. Cierra y vuelve a conectar la cuenta.';
  }
  return message || 'No se pudieron cargar tus datos de YouTube. Revisa la conexión e inténtalo de nuevo.';
}

export type AccentThemeId =
  | 'cyan'
  | 'violet'
  | 'magenta'
  | 'emerald'
  | 'gold'
  | 'crimson'
  | 'blue'
  | 'orange';

export const ACCENT_THEMES: { id: AccentThemeId; label: string; color: string }[] = [
  { id: 'cyan', label: 'Cyber Cyan', color: '#00F0FF' },
  { id: 'violet', label: 'Violeta', color: '#A855F7' },
  { id: 'magenta', label: 'Neon Magenta', color: '#FF2E93' },
  { id: 'emerald', label: 'Esmeralda', color: '#22C55E' },
  { id: 'gold', label: 'Dorado', color: '#FACC15' },
  { id: 'crimson', label: 'YT Carmesí', color: '#FF3B5C' },
  { id: 'blue', label: 'Azul Eléctrico', color: '#3B82F6' },
  { id: 'orange', label: 'Naranja Neón', color: '#F97316' },
];

export type AccentMode = 'loop' | 'static';
export type InterfaceSize = 'small' | 'medium' | 'large';

export interface AppPreferences {
  accentMode: AccentMode;
  accentId: AccentThemeId;
  customDisplayName: string;
  showGreeting: boolean;
  showGreetingSet: boolean;
  defaultPlaybackRate: number;
  interfaceSize: InterfaceSize;
  interfaceScale: number;
  youtubeAutoPlayNext: boolean;
  youtubeBackgroundPlayback: boolean;
}

const DEFAULT_APP_PREFS: AppPreferences = {
  accentMode: 'loop',
  accentId: 'cyan',
  customDisplayName: '',
  showGreeting: false,
  showGreetingSet: false,
  defaultPlaybackRate: 1.0,
  interfaceSize: 'medium',
  interfaceScale: INTERFACE_SIZE_PRESETS.medium,
  youtubeAutoPlayNext: true,
  youtubeBackgroundPlayback: false,
};

const LEGACY_YOUTUBE_BACKGROUND_PLAYBACK_KEY = 'pulsebeat.youtube.backgroundPlayback';

function lerpHexColor(hexA: string, hexB: string, t: number): string {
  const a = parseInt(hexA.replace('#', ''), 16);
  const b = parseInt(hexB.replace('#', ''), 16);
  const rA = (a >> 16) & 255;
  const gA = (a >> 8) & 255;
  const bA = a & 255;
  const rB = (b >> 16) & 255;
  const gB = (b >> 8) & 255;
  const bB = b & 255;
  const r = Math.round(rA + (rB - rA) * t);
  const g = Math.round(gA + (gB - gA) * t);
  const bl = Math.round(bA + (bB - bA) * t);
  const toHex = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(bl)}`.toUpperCase();
}

interface StoredAuthConfig {
  googleWebClientId: string;
  googleAndroidClientId: string;
  googleAccessToken: string | null;
  googleTokenExpiresAt?: number | null;
  googleProfile: GoogleUserProfile | null;
}

interface AuthContextValue {
  // Google & YouTube
  googleWebClientId: string;
  googleAndroidClientId: string;
  googleAccessToken: string | null;
  googleProfile: GoogleUserProfile | null;
  youtubeLikedVideos: YouTubeVideoItem[];
  youtubeRecommended: YouTubeVideoItem[];
  youtubePlaylists: YouTubePlaylistItem[];
  youtubeSubscriptions: YouTubeSubscriptionItem[];
  hiddenYouTubeChannelIds: string[];
  hiddenYouTubeChannelsLoaded: boolean;
  hiddenYouTubePlaylistIds: string[];
  hiddenYouTubePlaylistsLoaded: boolean;
  youtubeChannelOrderIds: string[];
  youtubeChannelOrderLoaded: boolean;
  youtubePlaylistSortMode: YouTubePlaylistSortMode;
  setYouTubeChannelHidden: (channelId: string, hidden: boolean) => void;
  setYouTubeChannelsHidden: (channelIds: string[], hidden: boolean) => void;
  setYouTubePlaylistHidden: (playlistId: string, hidden: boolean) => void;
  setYouTubeChannelOrder: (channelIds: string[]) => void;
  setYouTubePlaylistSortMode: (mode: YouTubePlaylistSortMode) => void;
  youtubeLoading: boolean;
  youtubeMixLoading: boolean;
  youtubeError: string | null;
  refreshYouTubeMix: (excludeIds?: string[]) => Promise<YouTubeVideoItem[]>;
  recordYouTubeSeed: (seed: string) => void;
  setGoogleClientIds: (webId: string, androidId: string) => Promise<void>;
  saveOAuthClientIds: (ids: {
    googleWebClientId: string;
    googleAndroidClientId: string;
  }) => Promise<void>;
  completeGoogleSignIn: (
    accessToken: string,
    refreshToken?: string | null,
    expiresIn?: number | null
  ) => Promise<void>;
  getValidGoogleAccessToken: () => Promise<string | null>;
  requestYouTubeSummarySyncAccess: () => Promise<string | null>;
  refreshYouTubePreferences: () => Promise<void>;
  signOutGoogle: () => Promise<void>;
  setYoutubeError: (msg: string | null) => void;

  // App Preferences (scoped per Google user or guest)
  appPrefs: AppPreferences;
  accentColor: string;
  secondaryAccentColor: string;
  displayName: string;
  updateAppPrefs: (patch: Partial<AppPreferences>) => Promise<void>;

  // Modal & Redirect URI
  isAccountModalOpen: boolean;
  openAccountModal: () => void;
  closeAccountModal: () => void;
  isFollowedChannelsOpen: boolean;
  followedChannelsSection: 'channels' | 'playlists';
  openFollowedChannels: (section?: 'channels' | 'playlists') => void;
  closeFollowedChannels: () => void;
  redirectUriPreview: string;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [googleWebClientId, setGoogleWebIdState] = useState(
    OAUTH_DEFAULTS.googleWebClientId
  );
  const [googleAndroidClientId, setGoogleAndroidIdState] = useState(
    OAUTH_DEFAULTS.googleAndroidClientId
  );
  const [googleAccessToken, setGoogleAccessToken] = useState<string | null>(null);
  const [googleProfile, setGoogleProfile] = useState<GoogleUserProfile | null>(null);

  const [youtubeLikedVideos, setYoutubeLikedVideos] = useState<YouTubeVideoItem[]>([]);
  const [youtubeRecommended, setYoutubeRecommended] = useState<YouTubeVideoItem[]>([]);
  const [youtubePlaylists, setYoutubePlaylists] = useState<YouTubePlaylistItem[]>([]);
  const [youtubeSubscriptions, setYoutubeSubscriptions] = useState<YouTubeSubscriptionItem[]>([]);
  const hiddenYouTubeStorageKey = `${STORAGE_KEYS.HIDDEN_YOUTUBE_CHANNELS_PREFIX}${googleProfile?.id || 'guest'}`;
  const hiddenYouTubePlaylistsStorageKey = `${STORAGE_KEYS.HIDDEN_YOUTUBE_PLAYLISTS_PREFIX}${googleProfile?.id || 'guest'}`;
  const youtubeChannelOrderStorageKey = `${STORAGE_KEYS.YOUTUBE_CHANNEL_ORDER_PREFIX}${googleProfile?.id || 'guest'}`;
  const youtubePlaylistSortModeStorageKey = `${STORAGE_KEYS.YOUTUBE_PLAYLIST_SORT_MODE_PREFIX}${googleProfile?.id || 'guest'}`;
  const [storedHiddenYouTubeChannels, setStoredHiddenYouTubeChannels] = useState<{
    storageKey: string;
    ids: string[];
  } | null>(null);
  const hiddenYouTubeChannelIds = storedHiddenYouTubeChannels?.storageKey === hiddenYouTubeStorageKey
    ? storedHiddenYouTubeChannels.ids
    : [];
  const hiddenYouTubeChannelsLoaded = storedHiddenYouTubeChannels?.storageKey === hiddenYouTubeStorageKey;
  const hiddenYouTubeChannelsRef = useRef<{ storageKey: string; ids: string[] } | null>(null);
  const [storedHiddenYouTubePlaylists, setStoredHiddenYouTubePlaylists] = useState<{
    storageKey: string;
    ids: string[];
  } | null>(null);
  const hiddenYouTubePlaylistIds = storedHiddenYouTubePlaylists?.storageKey === hiddenYouTubePlaylistsStorageKey
    ? storedHiddenYouTubePlaylists.ids
    : [];
  const hiddenYouTubePlaylistsLoaded = storedHiddenYouTubePlaylists?.storageKey === hiddenYouTubePlaylistsStorageKey;
  const hiddenYouTubePlaylistsRef = useRef<{ storageKey: string; ids: string[] } | null>(null);
  const [storedYouTubeChannelOrder, setStoredYouTubeChannelOrder] = useState<{
    storageKey: string;
    ids: string[];
  } | null>(null);
  const youtubeChannelOrderIds = storedYouTubeChannelOrder?.storageKey === youtubeChannelOrderStorageKey
    ? storedYouTubeChannelOrder.ids
    : [];
  const youtubeChannelOrderLoaded = storedYouTubeChannelOrder?.storageKey === youtubeChannelOrderStorageKey;
  const youtubeChannelOrderRef = useRef<{ storageKey: string; ids: string[] } | null>(null);
  const [storedYouTubePlaylistSortMode, setStoredYouTubePlaylistSortMode] = useState<{
    storageKey: string;
    mode: YouTubePlaylistSortMode;
  } | null>(null);
  const youtubePlaylistSortMode = storedYouTubePlaylistSortMode?.storageKey === youtubePlaylistSortModeStorageKey
    ? storedYouTubePlaylistSortMode.mode
    : 'modified';
  const youtubePlaylistSortModeLoaded = storedYouTubePlaylistSortMode?.storageKey === youtubePlaylistSortModeStorageKey;
  const youtubePreferenceRevisionStorageKey = `${STORAGE_KEYS.YOUTUBE_PREFERENCES_REVISION_PREFIX}${googleProfile?.id || 'guest'}`;
  const [storedYouTubePreferenceRevision, setStoredYouTubePreferenceRevision] = useState<{
    storageKey: string;
    updatedAt: number;
  } | null>(null);
  const youtubePreferenceRevision = storedYouTubePreferenceRevision?.storageKey === youtubePreferenceRevisionStorageKey
    ? storedYouTubePreferenceRevision
    : null;
  const youtubePreferenceRevisionRef = useRef<{ storageKey: string; updatedAt: number } | null>(null);
  const youtubePreferencesSyncQueueRef = useRef<Promise<void>>(Promise.resolve());
  const playlistVisibilitySyncQueueRef = useRef<Promise<void>>(Promise.resolve());
  const [youtubeLoading, setYoutubeLoading] = useState(false);
  const [youtubeMixLoading, setYoutubeMixLoading] = useState(false);
  const [youtubeError, setYoutubeError] = useState<string | null>(null);
  const youtubeExtraSeedsRef = useRef<string[]>([]);
  const recentMixIdsRef = useRef<string[]>([]);

  const [appPrefs, setAppPrefs] = useState<AppPreferences>(DEFAULT_APP_PREFS);
  const [appPrefsSyncRevision, setAppPrefsSyncRevision] = useState(0);
  const [appPrefsLoadedFor, setAppPrefsLoadedFor] = useState<string | null>(null);
  const appPrefsSyncRevisionRef = useRef(0);
  const appPrefsSyncRunningRef = useRef(false);
  const [loopPhase, setLoopPhase] = useState(0);
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [isFollowedChannelsOpen, setIsFollowedChannelsOpen] = useState(false);
  const [followedChannelsSection, setFollowedChannelsSection] = useState<'channels' | 'playlists'>('channels');

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(hiddenYouTubeStorageKey)
      .then((raw) => {
        if (!active) return;
        let ids: string[] = [];
        try {
          const parsed: unknown = raw ? JSON.parse(raw) : [];
          if (Array.isArray(parsed)) {
            ids = [...new Set(parsed.filter((id): id is string => typeof id === 'string'))];
          }
        } catch {
          ids = [];
        }
        const loaded = { storageKey: hiddenYouTubeStorageKey, ids };
        hiddenYouTubeChannelsRef.current = loaded;
        setStoredHiddenYouTubeChannels(loaded);
      })
      .catch(() => {
        if (active) {
          const loaded = { storageKey: hiddenYouTubeStorageKey, ids: [] };
          hiddenYouTubeChannelsRef.current = loaded;
          setStoredHiddenYouTubeChannels(loaded);
        }
      });
    return () => { active = false; };
  }, [hiddenYouTubeStorageKey]);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(hiddenYouTubePlaylistsStorageKey)
      .then((raw) => {
        if (!active) return;
        let ids: string[] = [];
        try {
          const parsed: unknown = raw ? JSON.parse(raw) : [];
          if (Array.isArray(parsed)) {
            ids = [...new Set(parsed.filter((id): id is string => typeof id === 'string'))];
          }
        } catch {
          ids = [];
        }
        const loaded = { storageKey: hiddenYouTubePlaylistsStorageKey, ids };
        hiddenYouTubePlaylistsRef.current = loaded;
        setStoredHiddenYouTubePlaylists(loaded);
      })
      .catch(() => {
        if (active) {
          const loaded = { storageKey: hiddenYouTubePlaylistsStorageKey, ids: [] };
          hiddenYouTubePlaylistsRef.current = loaded;
          setStoredHiddenYouTubePlaylists(loaded);
        }
      });
    return () => { active = false; };
  }, [hiddenYouTubePlaylistsStorageKey]);

  useEffect(() => {
    let active = true;
    setStoredYouTubeChannelOrder(null);
    AsyncStorage.getItem(youtubeChannelOrderStorageKey)
      .then((raw) => {
        if (!active) return;
        let ids: string[] = [];
        try {
          const parsed: unknown = raw ? JSON.parse(raw) : [];
          if (Array.isArray(parsed)) {
            ids = [...new Set(parsed.filter((id): id is string => typeof id === 'string'))];
          }
        } catch {
          ids = [];
        }
        const loaded = { storageKey: youtubeChannelOrderStorageKey, ids };
        youtubeChannelOrderRef.current = loaded;
        setStoredYouTubeChannelOrder(loaded);
      })
      .catch(() => {
        if (active) {
          const loaded = { storageKey: youtubeChannelOrderStorageKey, ids: [] };
          youtubeChannelOrderRef.current = loaded;
          setStoredYouTubeChannelOrder(loaded);
        }
      });
    return () => { active = false; };
  }, [youtubeChannelOrderStorageKey]);

  useEffect(() => {
    let active = true;
    setStoredYouTubePlaylistSortMode(null);
    AsyncStorage.getItem(youtubePlaylistSortModeStorageKey)
      .then((raw) => {
        if (!active) return;
        setStoredYouTubePlaylistSortMode({
          storageKey: youtubePlaylistSortModeStorageKey,
          mode: raw === 'random' ? 'random' : 'modified',
        });
      })
      .catch(() => {
        if (active) {
          setStoredYouTubePlaylistSortMode({
            storageKey: youtubePlaylistSortModeStorageKey,
            mode: 'modified',
          });
        }
      });
    return () => { active = false; };
  }, [youtubePlaylistSortModeStorageKey]);

  useEffect(() => {
    let active = true;
    youtubePreferenceRevisionRef.current = null;
    AsyncStorage.getItem(youtubePreferenceRevisionStorageKey)
      .then((raw) => {
        if (!active) return;
        const parsed = raw ? Number(raw) : 0;
        const loaded = {
          storageKey: youtubePreferenceRevisionStorageKey,
          updatedAt: Number.isFinite(parsed) && parsed > 0 ? parsed : 0,
        };
        youtubePreferenceRevisionRef.current = loaded;
        setStoredYouTubePreferenceRevision(loaded);
      })
      .catch(() => {
        if (!active) return;
        const loaded = { storageKey: youtubePreferenceRevisionStorageKey, updatedAt: 0 };
        youtubePreferenceRevisionRef.current = loaded;
        setStoredYouTubePreferenceRevision(loaded);
      });
    return () => { active = false; };
  }, [youtubePreferenceRevisionStorageKey]);

  const setYouTubeChannelOrder = useCallback((channelIds: string[]) => {
    const nextIds = [...new Set(channelIds.filter((id) => typeof id === 'string' && id.length > 0))];
    const next = { storageKey: youtubeChannelOrderStorageKey, ids: nextIds };
    const previousUpdatedAt = youtubePreferenceRevisionRef.current?.storageKey === youtubePreferenceRevisionStorageKey
      ? youtubePreferenceRevisionRef.current.updatedAt
      : 0;
    const revision = { storageKey: youtubePreferenceRevisionStorageKey, updatedAt: Math.max(Date.now(), previousUpdatedAt + 1) };
    youtubeChannelOrderRef.current = next;
    youtubePreferenceRevisionRef.current = revision;
    setStoredYouTubeChannelOrder(next);
    setStoredYouTubePreferenceRevision(revision);
    AsyncStorage.multiSet([
      [youtubeChannelOrderStorageKey, JSON.stringify(nextIds)],
      [youtubePreferenceRevisionStorageKey, String(revision.updatedAt)],
    ]).catch(() => {});
  }, [youtubeChannelOrderStorageKey, youtubePreferenceRevisionStorageKey]);

  const setYouTubeChannelsHidden = useCallback((channelIds: string[], hidden: boolean) => {
    const currentIds = hiddenYouTubeChannelsRef.current?.storageKey === hiddenYouTubeStorageKey
      ? hiddenYouTubeChannelsRef.current.ids
      : storedHiddenYouTubeChannels?.storageKey === hiddenYouTubeStorageKey
        ? storedHiddenYouTubeChannels.ids
      : [];
    const channelIdSet = new Set(channelIds);
    const nextIds = hidden
      ? [...new Set([...currentIds, ...channelIds])]
      : currentIds.filter((id) => !channelIdSet.has(id));
    const next = { storageKey: hiddenYouTubeStorageKey, ids: nextIds };
    const previousUpdatedAt = youtubePreferenceRevisionRef.current?.storageKey === youtubePreferenceRevisionStorageKey
      ? youtubePreferenceRevisionRef.current.updatedAt
      : 0;
    const revision = { storageKey: youtubePreferenceRevisionStorageKey, updatedAt: Math.max(Date.now(), previousUpdatedAt + 1) };
    hiddenYouTubeChannelsRef.current = next;
    youtubePreferenceRevisionRef.current = revision;
    setStoredHiddenYouTubeChannels(next);
    setStoredYouTubePreferenceRevision(revision);
    AsyncStorage.multiSet([
      [hiddenYouTubeStorageKey, JSON.stringify(nextIds)],
      [youtubePreferenceRevisionStorageKey, String(revision.updatedAt)],
    ]).catch(() => {});
  }, [hiddenYouTubeStorageKey, storedHiddenYouTubeChannels, youtubePreferenceRevisionStorageKey]);

  const setYouTubeChannelHidden = useCallback((channelId: string, hidden: boolean) => {
    setYouTubeChannelsHidden([channelId], hidden);
  }, [setYouTubeChannelsHidden]);

  const setYouTubePlaylistHidden = useCallback((playlistId: string, hidden: boolean) => {
    if (!playlistId) return;
    const currentIds = hiddenYouTubePlaylistsRef.current?.storageKey === hiddenYouTubePlaylistsStorageKey
      ? hiddenYouTubePlaylistsRef.current.ids
      : storedHiddenYouTubePlaylists?.storageKey === hiddenYouTubePlaylistsStorageKey
        ? storedHiddenYouTubePlaylists.ids
        : [];
    const nextIds = hidden
      ? [...new Set([...currentIds, playlistId])]
      : currentIds.filter((id) => id !== playlistId);
    const next = { storageKey: hiddenYouTubePlaylistsStorageKey, ids: nextIds };
    const previousUpdatedAt = youtubePreferenceRevisionRef.current?.storageKey === youtubePreferenceRevisionStorageKey
      ? youtubePreferenceRevisionRef.current.updatedAt
      : 0;
    const revision = { storageKey: youtubePreferenceRevisionStorageKey, updatedAt: Math.max(Date.now(), previousUpdatedAt + 1) };
    hiddenYouTubePlaylistsRef.current = next;
    youtubePreferenceRevisionRef.current = revision;
    setStoredHiddenYouTubePlaylists(next);
    setStoredYouTubePreferenceRevision(revision);
    AsyncStorage.multiSet([
      [hiddenYouTubePlaylistsStorageKey, JSON.stringify(nextIds)],
      [youtubePreferenceRevisionStorageKey, String(revision.updatedAt)],
    ]).catch(() => {});
    if (googleAccessToken) {
      const mutationRevision = revision.updatedAt;
      const task = playlistVisibilitySyncQueueRef.current
        .catch(() => {})
        .then(async () => {
          try {
            const synced = await syncAccountYouTubePlaylistVisibility(
              googleAccessToken,
              playlistId,
              hidden,
              mutationRevision
            );
            const latestRevision = youtubePreferenceRevisionRef.current;
            if (
              latestRevision?.storageKey !== youtubePreferenceRevisionStorageKey ||
              latestRevision.updatedAt !== mutationRevision
            ) return;
            const syncedHidden = { storageKey: hiddenYouTubePlaylistsStorageKey, ids: synced.hiddenPlaylistIds };
            const syncedRevision = { storageKey: youtubePreferenceRevisionStorageKey, updatedAt: synced.updatedAt };
            hiddenYouTubePlaylistsRef.current = syncedHidden;
            youtubePreferenceRevisionRef.current = syncedRevision;
            setStoredHiddenYouTubePlaylists(syncedHidden);
            setStoredYouTubePreferenceRevision(syncedRevision);
            await AsyncStorage.multiSet([
              [hiddenYouTubePlaylistsStorageKey, JSON.stringify(synced.hiddenPlaylistIds)],
              [youtubePreferenceRevisionStorageKey, String(synced.updatedAt)],
            ]).catch(() => {});
          } catch {
            // Local visibility changes remain saved and the normal sync loop retries later.
          }
        });
      playlistVisibilitySyncQueueRef.current = task.catch(() => {});
    }
  }, [googleAccessToken, hiddenYouTubePlaylistsStorageKey, storedHiddenYouTubePlaylists, youtubePreferenceRevisionStorageKey]);

  const setYouTubePlaylistSortMode = useCallback((mode: YouTubePlaylistSortMode) => {
    const safeMode: YouTubePlaylistSortMode = mode === 'random' ? 'random' : 'modified';
    const previousUpdatedAt = youtubePreferenceRevisionRef.current?.storageKey === youtubePreferenceRevisionStorageKey
      ? youtubePreferenceRevisionRef.current.updatedAt
      : 0;
    const revision = {
      storageKey: youtubePreferenceRevisionStorageKey,
      updatedAt: Math.max(Date.now(), previousUpdatedAt + 1),
    };
    const next = { storageKey: youtubePlaylistSortModeStorageKey, mode: safeMode };
    youtubePreferenceRevisionRef.current = revision;
    setStoredYouTubePlaylistSortMode(next);
    setStoredYouTubePreferenceRevision(revision);
    AsyncStorage.multiSet([
      [youtubePlaylistSortModeStorageKey, safeMode],
      [youtubePreferenceRevisionStorageKey, String(revision.updatedAt)],
    ]).catch(() => {});
  }, [youtubePlaylistSortModeStorageKey, youtubePreferenceRevisionStorageKey]);

  // Smooth, subtle color loop across all 8 signature colors when accentMode === 'loop'
  // Disabled on native Android/TV so the CPU/GPU doesn't re-render the entire track tree every 400ms.
  useEffect(() => {
    if (Platform.OS !== 'web' || IS_TV_EDITION || Platform.isTV) return;
    if (appPrefs.accentMode !== 'loop') return;
    const total = ACCENT_THEMES.length;
    const interval = setInterval(() => {
      setLoopPhase((prev) => (prev + 0.088) % total);
    }, 400);
    return () => clearInterval(interval);
  }, [appPrefs.accentMode]);
  const hydratedRef = useRef(false);
  const configRef = useRef<StoredAuthConfig>({
    googleWebClientId: OAUTH_DEFAULTS.googleWebClientId,
    googleAndroidClientId: OAUTH_DEFAULTS.googleAndroidClientId,
    googleAccessToken: null,
    googleTokenExpiresAt: null,
    googleProfile: null,
  });
  const googleRefreshTokenRef = useRef<string | null>(null);

  useEffect(() => {
    configRef.current = {
      googleWebClientId,
      googleAndroidClientId,
      googleAccessToken,
      googleTokenExpiresAt: configRef.current.googleTokenExpiresAt,
      googleProfile,
    };
  }, [
    googleAccessToken,
    googleAndroidClientId,
    googleProfile,
    googleWebClientId,
  ]);

  useEffect(() => {
    if (Platform.OS === 'android') {
      configureNativeGoogleSignIn(googleWebClientId);
    }
  }, [googleWebClientId]);

  const redirectUriPreview = useMemo(() => {
    if (Platform.OS === 'web') {
      return typeof window !== 'undefined'
        ? new URL('/api/auth/google/callback', window.location.origin).toString()
        : 'http://127.0.0.1:8081';
    }
    return AuthSession.makeRedirectUri({
      scheme: 'jhyanxmp3',
      path: 'oauthredirect',
      native: 'jhyanxmp3://oauthredirect',
    });
  }, []);

  const persistAuthConfig = useCallback(async (next: StoredAuthConfig) => {
    configRef.current = next;
    try {
      // Access tokens are short lived. Keep them in memory on web and let Google
      // restore/renew them; on native TV/Android keep them alongside refresh fallback
      // so the user never has to re-scan the QR code on restart.
      await AsyncStorage.setItem(
        STORAGE_KEYS.AUTH_CONFIG,
        JSON.stringify(
          Platform.OS === 'web'
            ? { ...next, googleAccessToken: null }
            : next
        )
      );
    } catch {
      // Ignore storage error
    }
  }, []);

  const buildCurrentConfig = useCallback(
    (overrides: Partial<StoredAuthConfig> = {}): StoredAuthConfig => ({
      ...configRef.current,
      ...overrides,
    }),
    []
  );

  const getFreshGoogleAccessToken = useCallback(
    async (tokenOverride?: string | null, forceRefresh = false): Promise<string | null> => {
      const snapshot = configRef.current;
      const currentToken = tokenOverride || snapshot.googleAccessToken;
      const refreshToken = googleRefreshTokenRef.current;
      const expiresAt = snapshot.googleTokenExpiresAt || 0;
      if (!forceRefresh && currentToken && expiresAt - Date.now() > 60_000) {
        return currentToken;
      }

      if (Platform.OS === 'web') {
        if (!snapshot.googleWebClientId) return null;
        try {
          let refreshed = await requestGoogleWebSessionToken().catch(() => null);
          if (!refreshed && snapshot.googleProfile) {
            refreshed = await requestSilentGoogleWebToken(
              snapshot.googleWebClientId,
              snapshot.googleProfile.email
            ).catch(() => null);
          }
          if (!refreshed?.accessToken) return null;
          const nextExpiresAt = Date.now() + refreshed.expiresIn * 1000;
          setGoogleAccessToken(refreshed.accessToken);
          await persistAuthConfig({
            ...configRef.current,
            googleAccessToken: refreshed.accessToken,
            googleTokenExpiresAt: nextExpiresAt,
          });
          return refreshed.accessToken;
        } catch {
          // Keep the cached profile and YouTube data. If the Google browser
          // session cannot renew silently, the next explicit sign-in can recover it.
          if (!forceRefresh && currentToken && expiresAt > Date.now()) return currentToken;
          return null;
        }
      }

      if (Platform.OS === 'android') {
        if (refreshToken) {
          try {
            const res = await fetch('https://jhyanxmp3.pages.dev/api/auth/google/tv-pair', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'refresh', tvRefreshToken: refreshToken }),
            });
            if (res.status === 401) {
              googleRefreshTokenRef.current = null;
              await SecureStore.deleteItemAsync(STORAGE_KEYS.GOOGLE_REFRESH_TOKEN).catch(() => {});
              await AsyncStorage.removeItem(STORAGE_KEYS.GOOGLE_REFRESH_TOKEN).catch(() => {});
              setGoogleAccessToken(null);
              await persistAuthConfig({
                ...configRef.current,
                googleAccessToken: null,
                googleTokenExpiresAt: null,
              });
              return null;
            }
            const refreshed = (await res.json().catch(() => ({}))) as {
              accessToken?: string;
              tvRefreshToken?: string;
              expiresIn?: number;
            };
            if (res.ok && refreshed.accessToken) {
              const nextRefresh = refreshed.tvRefreshToken || refreshToken;
              const nextExpiresAt = Date.now() + (Number(refreshed.expiresIn) || 3500) * 1000;
              googleRefreshTokenRef.current = nextRefresh;
              await SecureStore.setItemAsync(STORAGE_KEYS.GOOGLE_REFRESH_TOKEN, nextRefresh).catch(() => {});
              await AsyncStorage.setItem(STORAGE_KEYS.GOOGLE_REFRESH_TOKEN, nextRefresh).catch(() => {});
              setGoogleAccessToken(refreshed.accessToken);
              await persistAuthConfig({
                ...configRef.current,
                googleAccessToken: refreshed.accessToken,
                googleTokenExpiresAt: nextExpiresAt,
              });
              return refreshed.accessToken;
            }
          } catch {
            if (!forceRefresh && currentToken && expiresAt > Date.now()) {
              return currentToken;
            }
          }
        }
        const freshToken = await refreshNativeGoogleAccessToken(
          snapshot.googleWebClientId,
          currentToken
        );
        if (!freshToken) {
          return !forceRefresh && currentToken && expiresAt > Date.now()
            ? currentToken
            : null;
        }
        const nextExpiresAt = Date.now() + 3_500 * 1000;
        setGoogleAccessToken(freshToken);
        await persistAuthConfig({
          ...configRef.current,
          googleAccessToken: freshToken,
          googleTokenExpiresAt: nextExpiresAt,
        });
        return freshToken;
      }

      if (!refreshToken) return currentToken || null;

      const clientId = snapshot.googleWebClientId;
      if (!clientId) return currentToken;

      try {
        const refreshed = await AuthSession.refreshAsync(
          { clientId, refreshToken },
          { tokenEndpoint: 'https://oauth2.googleapis.com/token' }
        );
        const nextRefreshToken = refreshed.refreshToken || refreshToken;
        const nextExpiresAt = refreshed.expiresIn
          ? Date.now() + refreshed.expiresIn * 1000
          : null;
        googleRefreshTokenRef.current = nextRefreshToken;
        await SecureStore.setItemAsync(
          STORAGE_KEYS.GOOGLE_REFRESH_TOKEN,
          nextRefreshToken
        ).catch(() => {});
        setGoogleAccessToken(refreshed.accessToken);
        await persistAuthConfig({
          ...configRef.current,
          googleAccessToken: refreshed.accessToken,
          googleTokenExpiresAt: nextExpiresAt,
        });
        return refreshed.accessToken;
      } catch (err) {
        const refreshErrorCode = (err as { params?: { error?: string } })?.params?.error;
        if (refreshErrorCode === 'invalid_grant') {
          googleRefreshTokenRef.current = null;
          await SecureStore.deleteItemAsync(STORAGE_KEYS.GOOGLE_REFRESH_TOKEN).catch(
            () => {}
          );
          setGoogleAccessToken(null);
          await persistAuthConfig({
            ...configRef.current,
            googleAccessToken: null,
            googleTokenExpiresAt: null,
          });
          return null;
        }
        // Retain a token only while its known expiry is still in the future.
        return currentToken && expiresAt > Date.now() ? currentToken : null;
      }
    },
    [persistAuthConfig]
  );

  const getValidGoogleAccessToken = useCallback(
    () => getFreshGoogleAccessToken(configRef.current.googleAccessToken),
    [getFreshGoogleAccessToken]
  );

  const requestYouTubeSummarySyncAccess = useCallback(async () => {
    if (!googleProfile?.id) return null;
    if (Platform.OS === 'web') {
      const startedRedirect = await beginGoogleWebSignIn(googleWebClientId);
      if (startedRedirect) return null;
      const token = await requestWebDriveAppDataAccess(googleWebClientId, googleProfile.email);
      if (!token) return null;
      const expiresAt = Date.now() + 3_500 * 1000;
      setGoogleAccessToken(token);
      await persistAuthConfig({
        ...configRef.current,
        googleAccessToken: token,
        googleTokenExpiresAt: expiresAt,
      });
      return token;
    }
    const token =
      Platform.OS === 'android'
        ? await requestGoogleDriveAppDataAccess(googleWebClientId)
        : null;
    if (!token) return null;
    const expiresAt = Date.now() + 3_500 * 1000;
    setGoogleAccessToken(token);
    await persistAuthConfig({
      ...configRef.current,
      googleAccessToken: token,
      googleTokenExpiresAt: expiresAt,
    });
    return token;
  }, [googleProfile?.id, googleWebClientId, persistAuthConfig]);

  useEffect(() => {
    const accountId = googleProfile?.id;
    if (
      !accountId ||
      !googleAccessToken ||
      !hiddenYouTubeChannelsLoaded ||
      !hiddenYouTubePlaylistsLoaded ||
      !youtubeChannelOrderLoaded ||
      !youtubePlaylistSortModeLoaded ||
      !youtubePreferenceRevision
    ) return;

    let active = true;
    const revisionAtStart = youtubePreferenceRevision.updatedAt;
    const currentLocalPreferences: YouTubePreferencesSnapshot = {
      hiddenChannelIds: hiddenYouTubeChannelIds,
      hiddenPlaylistIds: hiddenYouTubePlaylistIds,
      channelOrderIds: youtubeChannelOrderIds,
      playlistSortMode: youtubePlaylistSortMode,
      updatedAt: revisionAtStart,
    };
    const sync = () => {
      const task = youtubePreferencesSyncQueueRef.current
        .catch(() => {})
        .then(async () => {
          if (!active) return;
          try {
            const token = await getValidGoogleAccessToken();
            if (!token || !active) return;
            let localPreferences = currentLocalPreferences;
            const migrationKey = `${STORAGE_KEYS.ACCOUNT_SYNC_DRIVE_IMPORT_PREFIX}${accountId}_preferences`;
            const lastDriveAttempt = Number(await AsyncStorage.getItem(migrationKey).catch(() => '0'));
            if (!Number.isFinite(lastDriveAttempt) || Date.now() - lastDriveAttempt > 24 * 60 * 60 * 1000) {
              try {
                const legacy = await readYouTubePreferences(token);
                if (legacy && legacy.updatedAt > localPreferences.updatedAt) localPreferences = legacy;
              } catch {
                // Account sync works even if Drive has not been authorized.
              }
              await AsyncStorage.setItem(migrationKey, String(Date.now())).catch(() => {});
            }
            const synced = await syncAccountYouTubePreferences(token, localPreferences);
            if (!active) return;
            const latestRevision = youtubePreferenceRevisionRef.current;
            if (
              latestRevision?.storageKey !== youtubePreferenceRevisionStorageKey ||
              latestRevision.updatedAt !== revisionAtStart &&
              latestRevision.updatedAt > synced.updatedAt
            ) return;

            const hidden = { storageKey: hiddenYouTubeStorageKey, ids: synced.hiddenChannelIds };
            const hiddenPlaylists = { storageKey: hiddenYouTubePlaylistsStorageKey, ids: synced.hiddenPlaylistIds };
            const ordered = { storageKey: youtubeChannelOrderStorageKey, ids: synced.channelOrderIds };
            const sortMode = {
              storageKey: youtubePlaylistSortModeStorageKey,
              mode: synced.playlistSortMode,
            };
            hiddenYouTubeChannelsRef.current = hidden;
            hiddenYouTubePlaylistsRef.current = hiddenPlaylists;
            youtubeChannelOrderRef.current = ordered;
            setStoredHiddenYouTubeChannels(hidden);
            setStoredHiddenYouTubePlaylists(hiddenPlaylists);
            setStoredYouTubeChannelOrder(ordered);
            setStoredYouTubePlaylistSortMode(sortMode);
            const revision = {
              storageKey: youtubePreferenceRevisionStorageKey,
              updatedAt: synced.updatedAt,
            };
            youtubePreferenceRevisionRef.current = revision;
            setStoredYouTubePreferenceRevision(revision);
            await AsyncStorage.multiSet([
              [hiddenYouTubeStorageKey, JSON.stringify(synced.hiddenChannelIds)],
              [hiddenYouTubePlaylistsStorageKey, JSON.stringify(synced.hiddenPlaylistIds)],
              [youtubeChannelOrderStorageKey, JSON.stringify(synced.channelOrderIds)],
              [youtubePlaylistSortModeStorageKey, synced.playlistSortMode],
              [youtubePreferenceRevisionStorageKey, String(synced.updatedAt)],
            ]).catch(() => {});
          } catch {
            // Keep the device's current YouTube preferences available offline.
          }
        });
      youtubePreferencesSyncQueueRef.current = task.catch(() => {});
    };

    const initialTimer = setTimeout(sync, 350);
    const timer = setInterval(sync, Platform.OS !== 'web' ? 300_000 : 15_000);
    const syncWhenVisible = () => {
      if (Platform.OS === 'web' && typeof document !== 'undefined' && document.visibilityState === 'visible') sync();
    };
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', syncWhenVisible);
    }
    return () => {
      active = false;
      clearTimeout(initialTimer);
      clearInterval(timer);
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', syncWhenVisible);
      }
    };
  }, [
    getValidGoogleAccessToken,
    googleAccessToken,
    googleProfile?.id,
    hiddenYouTubeChannelIds,
    hiddenYouTubeChannelsLoaded,
    hiddenYouTubeStorageKey,
    hiddenYouTubePlaylistIds,
    hiddenYouTubePlaylistsLoaded,
    hiddenYouTubePlaylistsStorageKey,
    youtubeChannelOrderIds,
    youtubeChannelOrderLoaded,
    youtubeChannelOrderStorageKey,
    youtubePlaylistSortMode,
    youtubePlaylistSortModeLoaded,
    youtubePlaylistSortModeStorageKey,
    youtubePreferenceRevision,
    youtubePreferenceRevisionStorageKey,
  ]);

  const listeningSummaryAutoSyncRef = useRef<{
    accountId: string;
    running: boolean;
    lastErrorAt: number;
  } | null>(null);

  useEffect(() => {
    const accountId = googleProfile?.id;
    if (!accountId) {
      listeningSummaryAutoSyncRef.current = null;
      return;
    }
    if (!googleAccessToken) return;
    if (listeningSummaryAutoSyncRef.current?.accountId !== accountId) {
      listeningSummaryAutoSyncRef.current = {
        accountId,
        running: false,
        lastErrorAt: 0,
      };
    }
    const syncState = listeningSummaryAutoSyncRef.current;
    if (!syncState) return;
    let active = true;

    const runSync = async () => {
      if (!active || syncState.running) return;
      syncState.running = true;
      try {
        const token = await getValidGoogleAccessToken();
        if (!token || !active) return;

        if (Platform.OS !== 'web' && !IS_TV_EDITION && !Platform.isTV) {
          let localSessions = await loadListeningSessions('local');
          const importKey = `${STORAGE_KEYS.ACCOUNT_SYNC_DRIVE_IMPORT_PREFIX}${accountId}_local`;
          const lastImport = Number(await AsyncStorage.getItem(importKey).catch(() => '0'));
          if (!Number.isFinite(lastImport) || Date.now() - lastImport > 24 * 60 * 60 * 1000) {
            try {
              localSessions = mergeListeningSessions(localSessions, await readLocalListeningSummary(token));
            } catch {
              // Local account sync does not depend on Drive authorization.
            }
            await AsyncStorage.setItem(importKey, String(Date.now())).catch(() => {});
          }
          await syncAccountListeningSessions(token, accountId, 'local', localSessions);
          if (!active) return;
        }

        let youtubeSessions = await loadListeningSessions('youtube', accountId);
        const guestSessions = await loadListeningSessions('youtube', 'guest');
        if (guestSessions.length > 0) youtubeSessions = mergeListeningSessions(youtubeSessions, guestSessions);
        const youtubeImportKey = `${STORAGE_KEYS.ACCOUNT_SYNC_DRIVE_IMPORT_PREFIX}${accountId}_youtube`;
        const lastYouTubeImport = Number(await AsyncStorage.getItem(youtubeImportKey).catch(() => '0'));
        if (!Number.isFinite(lastYouTubeImport) || Date.now() - lastYouTubeImport > 24 * 60 * 60 * 1000) {
          try {
            youtubeSessions = mergeListeningSessions(youtubeSessions, await readYouTubeListeningSummary(token));
          } catch {
            // Keep the new account sync independent of the optional Drive scope.
          }
          await AsyncStorage.setItem(youtubeImportKey, String(Date.now())).catch(() => {});
        }
        await syncAccountListeningSessions(token, accountId, 'youtube', youtubeSessions);
      } catch {
        syncState.lastErrorAt = Date.now();
      } finally {
        syncState.running = false;
      }
    };

    void runSync();
    const timer = setInterval(() => void runSync(), Platform.OS !== 'web' ? 300_000 : 60_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [getValidGoogleAccessToken, googleAccessToken, googleProfile?.id]);

  // Load app preferences whenever active Google user changes
  useEffect(() => {
    const profileKey = googleProfile?.id || 'guest';
    const prefsKey = `${STORAGE_KEYS.APP_PREFS_PREFIX}${profileKey}`;
    const revisionKey = `${STORAGE_KEYS.APP_PREFS_REVISION_PREFIX}${profileKey}`;
    Promise.all([
      AsyncStorage.getItem(prefsKey),
      AsyncStorage.getItem(LEGACY_YOUTUBE_BACKGROUND_PLAYBACK_KEY),
      AsyncStorage.getItem(revisionKey),
    ])
      .then(([raw, legacyBackgroundPlayback, rawRevision]) => {
        const savedPrefs = raw ? JSON.parse(raw) as Partial<AppPreferences> : {};
        const savedCustomName = typeof savedPrefs.customDisplayName === 'string'
          ? savedPrefs.customDisplayName.trim()
          : '';
        const savedRevision = Number(rawRevision);
        const revision = Number.isFinite(savedRevision) && savedRevision > 0
          ? savedRevision
          : raw ? Date.now() : 0;
        const legacyScale =
          savedPrefs.interfaceSize === 'small'
            ? INTERFACE_SIZE_PRESETS.small
            : savedPrefs.interfaceSize === 'large'
              ? INTERFACE_SIZE_PRESETS.large
              : INTERFACE_SIZE_PRESETS.medium;
        setAppPrefs({
          ...DEFAULT_APP_PREFS,
          ...savedPrefs,
          showGreeting: savedPrefs.showGreetingSet === true
            ? savedPrefs.showGreeting === true
            : Boolean(googleProfile?.id) || Boolean(savedCustomName && savedPrefs.showGreeting === true),
          showGreetingSet: savedPrefs.showGreetingSet === true,
          youtubeBackgroundPlayback:
            typeof savedPrefs.youtubeBackgroundPlayback === 'boolean'
              ? savedPrefs.youtubeBackgroundPlayback
              : legacyBackgroundPlayback === '1',
          interfaceScale:
            typeof savedPrefs.interfaceScale === 'number' && Number.isFinite(savedPrefs.interfaceScale)
              ? clampInterfaceScale(savedPrefs.interfaceScale)
              : legacyScale,
        });
        appPrefsSyncRevisionRef.current = revision;
        setAppPrefsSyncRevision(revision);
        setAppPrefsLoadedFor(profileKey);
        if (raw && !rawRevision) AsyncStorage.setItem(revisionKey, String(revision)).catch(() => {});
      })
      .catch(() => {
        appPrefsSyncRevisionRef.current = 0;
        setAppPrefsSyncRevision(0);
        setAppPrefsLoadedFor(profileKey);
      });
  }, [googleProfile?.id]);

  useEffect(() => {
    const accountId = googleProfile?.id;
    if (Platform.OS === 'web' || !accountId || !googleAccessToken || appPrefsLoadedFor !== accountId) return;
    let active = true;
    const profileKey = accountId;
    const prefsKey = `${STORAGE_KEYS.APP_PREFS_PREFIX}${profileKey}`;
    const revisionKey = `${STORAGE_KEYS.APP_PREFS_REVISION_PREFIX}${profileKey}`;
    const sync = async () => {
      if (!active || appPrefsSyncRunningRef.current) return;
      appPrefsSyncRunningRef.current = true;
      const revisionAtStart = appPrefsSyncRevisionRef.current;
      const prefsAtStart = appPrefs;
      try {
        const token = await getValidGoogleAccessToken();
        if (!token || !active) return;
        const synced = await syncAccountAppPreferences(
          token,
          prefsAtStart as unknown as Record<string, unknown>,
          revisionAtStart
        );
        if (!active || !synced) return;
        if (appPrefsSyncRevisionRef.current !== revisionAtStart &&
            appPrefsSyncRevisionRef.current > synced.updatedAt) return;
        const syncedGreetingWasSet = synced.values.showGreetingSet === true;
        const next = {
          ...DEFAULT_APP_PREFS,
          ...synced.values,
          showGreeting: syncedGreetingWasSet
            ? synced.values.showGreeting === true
            : true,
          showGreetingSet: syncedGreetingWasSet,
        } as AppPreferences;
        const serializedCurrent = JSON.stringify(appPrefs);
        const serializedNext = JSON.stringify(next);
        if (serializedCurrent !== serializedNext) {
          setAppPrefs(next);
          await AsyncStorage.setItem(prefsKey, serializedNext).catch(() => {});
        }
        if (synced.updatedAt !== appPrefsSyncRevisionRef.current) {
          appPrefsSyncRevisionRef.current = synced.updatedAt;
          setAppPrefsSyncRevision(synced.updatedAt);
          await AsyncStorage.setItem(revisionKey, String(synced.updatedAt)).catch(() => {});
        }
      } catch {
        // Local preferences remain usable when Google or the network is unavailable.
      } finally {
        appPrefsSyncRunningRef.current = false;
      }
    };
    void sync();
    const timer = setInterval(() => void sync(), 300_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [appPrefs, appPrefsLoadedFor, appPrefsSyncRevision, getValidGoogleAccessToken, googleAccessToken, googleProfile?.id]);

  const loadYouTubeWithToken = useCallback(
    async (
      token: string,
      configSnapshot?: StoredAuthConfig,
      refreshTokenWasUpdated = false
    ) => {
      setYoutubeLoading(true);
      setYoutubeError(null);
      try {
        let activeToken = await getFreshGoogleAccessToken(token);
        if (!activeToken) throw new Error('SESSION_EXPIRED');
        const fetchAccount = async (accessToken: string) => {
          const prof = await fetchGoogleUserProfile(accessToken);
          let cachedSubscriptions: YouTubeSubscriptionItem[] = [];
          try {
            const cachedRaw = await AsyncStorage.getItem(
              `${STORAGE_KEYS.YOUTUBE_ACCOUNT_CACHE_PREFIX}${prof.id}`
            );
            const cached = cachedRaw ? JSON.parse(cachedRaw) : null;
            if (Array.isArray(cached?.subscriptions)) {
              cachedSubscriptions = cached.subscriptions;
            }
          } catch {
            cachedSubscriptions = [];
          }
          const [likes, pls, fetchedSubscriptions] = await Promise.all([
            fetchYouTubeLikedVideos(accessToken),
            fetchYouTubePlaylists(accessToken),
            fetchYouTubeSubscriptions(accessToken),
          ]);
          const cachedSubscriptionByChannel = new Map(
            cachedSubscriptions.map((subscription) => [subscription.channelId, subscription])
          );
          const subs = fetchedSubscriptions.map((subscription) => {
            const cachedSubscription = cachedSubscriptionByChannel.get(subscription.channelId);
            return cachedSubscription
              ? {
                  ...subscription,
                  isMusicChannel: subscription.isMusicChannel ?? cachedSubscription.isMusicChannel,
                  uploadsPlaylistId: subscription.uploadsPlaylistId || cachedSubscription.uploadsPlaylistId,
                }
              : subscription;
          });
          return [prof, likes, pls, subs] as const;
        };
        let accountData: Awaited<ReturnType<typeof fetchAccount>>;
        try {
          accountData = await fetchAccount(activeToken);
        } catch (err) {
          if (!(err instanceof Error) || err.message !== 'SESSION_EXPIRED') {
            throw err;
          }
          activeToken = await getFreshGoogleAccessToken(activeToken, true);
          if (!activeToken) throw err;
          accountData = await fetchAccount(activeToken);
        }
        const [prof, likes, pls, subs] = accountData;
        const previousProfileId =
          (configSnapshot || configRef.current).googleProfile?.id;
        if (
          previousProfileId &&
          previousProfileId !== prof.id &&
          !refreshTokenWasUpdated
        ) {
          googleRefreshTokenRef.current = null;
          if (Platform.OS !== 'web') {
            await SecureStore.deleteItemAsync(
              STORAGE_KEYS.GOOGLE_REFRESH_TOKEN
            ).catch(() => {});
          }
        }
        token = activeToken;
        setGoogleProfile(prof);
        setYoutubeLikedVideos(likes);
        setYoutubePlaylists(pls);
        setYoutubeSubscriptions(subs);
        AsyncStorage.setItem(
          `${STORAGE_KEYS.YOUTUBE_ACCOUNT_CACHE_PREFIX}${prof.id}`,
          JSON.stringify({ profile: prof, likedVideos: likes, playlists: pls, subscriptions: subs })
        ).catch(() => {});

        // The YouTube Data API does not expose watch history. Retain artists
        // the user searched for or played inside this app so their taste mix
        // can still personalize beyond followed channels across reloads.
        try {
          const savedSeeds = await AsyncStorage.getItem(
            `${STORAGE_KEYS.YOUTUBE_TASTE_SEEDS_PREFIX}${prof.id}`
          );
          youtubeExtraSeedsRef.current = savedSeeds
            ? Array.from(
                new Set(
                  (JSON.parse(savedSeeds) as string[])
                    .filter((seed) => typeof seed === 'string' && seed.trim())
                    .map((seed) => seed.trim())
                )
              ).slice(0, 12)
            : [];
        } catch {
          youtubeExtraSeedsRef.current = [];
        }

        const base = {
          ...(configSnapshot || buildCurrentConfig()),
          googleTokenExpiresAt: configRef.current.googleTokenExpiresAt,
        };
        await persistAuthConfig({
          ...base,
          googleAccessToken: token,
          googleProfile: prof,
        });

        const mixCacheKey = `${STORAGE_KEYS.YOUTUBE_MIX_CACHE_PREFIX}${prof.id}`;
        const roundsStorageKey = `${STORAGE_KEYS.YOUTUBE_MIX_ROUNDS_PREFIX}${prof.id}`;
        let persistedRounds: string[][] = [];
        try {
          const rawRounds = await AsyncStorage.getItem(roundsStorageKey);
          const parsedRounds: unknown = rawRounds ? JSON.parse(rawRounds) : [];
          if (Array.isArray(parsedRounds)) {
            persistedRounds = parsedRounds
              .filter((r): r is string[] => Array.isArray(r))
              .slice(0, 2);
          }
        } catch {
          persistedRounds = [];
        }
        const initialExcludes = Array.from(new Set(persistedRounds.flat())).slice(0, 200);
        recentMixIdsRef.current = initialExcludes;

        if (IS_TV_EDITION || Platform.isTV || Platform.OS === 'web') {
          const cachedMixRaw = await AsyncStorage.getItem(mixCacheKey).catch(() => null);
          if (cachedMixRaw) {
            try {
              const cachedMix = JSON.parse(cachedMixRaw);
              if (Array.isArray(cachedMix) && cachedMix.length > 0) {
                setYoutubeRecommended(cachedMix);
                setYoutubeMixLoading(false);
                return;
              }
            } catch {
              // Fall through to build a fresh mix if the cached mix is invalid.
            }
          }
        }

        setYoutubeMixLoading(true);
        fetchPersonalizedYouTubeMix(
          token,
          likes,
          subs,
          pls,
          youtubeExtraSeedsRef.current,
          initialExcludes
        )
          .then((mix) => {
            setYoutubeRecommended(mix);
            const nextRounds = [mix.map((m) => m.id), ...persistedRounds].slice(0, 2);
            recentMixIdsRef.current = Array.from(new Set(nextRounds.flat())).slice(0, 200);
            AsyncStorage.setItem(roundsStorageKey, JSON.stringify(nextRounds)).catch(() => {});
            AsyncStorage.setItem(mixCacheKey, JSON.stringify(mix)).catch(() => {});
          })
          .catch(() => {})
          .finally(() => setYoutubeMixLoading(false));
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg === 'SESSION_EXPIRED') {
          if (googleRefreshTokenRef.current) {
            setYoutubeError(
              'No se pudo renovar la sesión de Google. Revisa tu conexión o vuelve a conectar la cuenta.'
            );
          } else {
            setGoogleAccessToken(null);
            setYoutubeError('Tu sesión de Google expiró. Vuelve a iniciar sesión.');
            const base = configSnapshot || buildCurrentConfig();
            await persistAuthConfig({
              ...base,
              googleAccessToken: null,
            });
          }
        } else {
          setYoutubeError(formatYouTubeLoadError(err));
        }
      } finally {
        setYoutubeLoading(false);
      }
    },
    [buildCurrentConfig, getFreshGoogleAccessToken, persistAuthConfig]
  );

  // Hydrate stored config once on mount (including legacy v1 Google data if present)
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    let mounted = true;
    async function hydrate() {
      try {
        const webAuthRedirect = Platform.OS === 'web'
          ? consumeGoogleWebAuthRedirect()
          : { status: 'none' as const };
        if (webAuthRedirect.status === 'error') {
          setYoutubeError(googleWebAuthErrorMessage(webAuthRedirect.error));
        }
        if (Platform.OS !== 'web') {
          try {
            googleRefreshTokenRef.current =
              (await SecureStore.getItemAsync(STORAGE_KEYS.GOOGLE_REFRESH_TOKEN).catch(() => null)) ||
              (await AsyncStorage.getItem(STORAGE_KEYS.GOOGLE_REFRESH_TOKEN).catch(() => null));
          } catch {
            // Keep the existing access-token login working if secure storage is unavailable.
          }
        }
        const raw = await AsyncStorage.getItem(STORAGE_KEYS.AUTH_CONFIG);
        if (!mounted) return;

        if (raw) {
          const parsed: StoredAuthConfig = JSON.parse(raw);
          const savedWebClientId =
            parsed.googleWebClientId || OAUTH_DEFAULTS.googleWebClientId;
          if (Platform.OS === 'android') {
            configureNativeGoogleSignIn(savedWebClientId);
          }
          configRef.current = {
            googleWebClientId: savedWebClientId,
            googleAndroidClientId: parsed.googleAndroidClientId || OAUTH_DEFAULTS.googleAndroidClientId,
            googleAccessToken: parsed.googleAccessToken || null,
            googleTokenExpiresAt: parsed.googleTokenExpiresAt || null,
            googleProfile: parsed.googleProfile || null,
          };
          setGoogleWebIdState(
            parsed.googleWebClientId || OAUTH_DEFAULTS.googleWebClientId
          );
          setGoogleAndroidIdState(
            parsed.googleAndroidClientId || OAUTH_DEFAULTS.googleAndroidClientId
          );
          setGoogleAccessToken(parsed.googleAccessToken || null);
          setGoogleProfile(parsed.googleProfile || null);
          if (parsed.googleProfile?.id) {
            try {
              const cachedRaw = await AsyncStorage.getItem(
                `${STORAGE_KEYS.YOUTUBE_ACCOUNT_CACHE_PREFIX}${parsed.googleProfile.id}`
              );
              if (!mounted) return;
              if (cachedRaw) {
                const cached = JSON.parse(cachedRaw) as {
                  profile?: GoogleUserProfile;
                  likedVideos?: YouTubeVideoItem[];
                  playlists?: YouTubePlaylistItem[];
                  subscriptions?: YouTubeSubscriptionItem[];
                };
                setGoogleProfile(cached.profile || parsed.googleProfile);
                if (Array.isArray(cached.likedVideos)) setYoutubeLikedVideos(cached.likedVideos);
                // Show the last known playlists while the authenticated refresh
                // runs. A successful response replaces this list; if YouTube
                // temporarily rejects requests, the page stays usable offline.
                if (Array.isArray(cached.playlists)) setYoutubePlaylists(cached.playlists);
                if (Array.isArray(cached.subscriptions)) setYoutubeSubscriptions(cached.subscriptions);
                const cachedMixRaw = await AsyncStorage.getItem(
                  `${STORAGE_KEYS.YOUTUBE_MIX_CACHE_PREFIX}${parsed.googleProfile.id}`
                );
                if (!mounted) return;
                if (cachedMixRaw) {
                  const cachedMix: unknown = JSON.parse(cachedMixRaw);
                  if (Array.isArray(cachedMix)) setYoutubeRecommended(cachedMix as YouTubeVideoItem[]);
                }
              }
            } catch {
              // Ignore an invalid cache and load current data from YouTube below.
            }
          }
          const savedGoogleToken = Platform.OS === 'web'
            ? await getFreshGoogleAccessToken(null, webAuthRedirect.status === 'success')
            : parsed.googleAccessToken || (await getFreshGoogleAccessToken(null));
          if (savedGoogleToken) {
            setGoogleAccessToken(savedGoogleToken);
            loadYouTubeWithToken(savedGoogleToken, parsed);
          } else if (parsed.googleProfile) {
            // Keep the profile and cached YouTube data visible, but do not mark
            // an expired bearer token as an active session.
            setGoogleAccessToken(null);
            setYoutubeError('Google necesita volver a autorizar el acceso a YouTube. Inicia sesión para renovar la sesión.');
            await persistAuthConfig({
              ...configRef.current,
              googleAccessToken: null,
            });
          }
          // Discard old Spotify credentials during migration; the app no longer uses Spotify.
          if ('spotifyAccessToken' in parsed || 'spotifyClientId' in parsed) {
            await persistAuthConfig(configRef.current);
          }
          return;
        }

        // Migrate from v1 YouTube-only storage if present
        const legacyRaw = await AsyncStorage.getItem(STORAGE_KEYS.LEGACY_GOOGLE);
        if (!mounted) return;
        if (!legacyRaw) {
          if (Platform.OS === 'web') {
            const token = await getFreshGoogleAccessToken(null, true);
            if (token) {
              await loadYouTubeWithToken(token);
            } else if (webAuthRedirect.status === 'success') {
              setYoutubeError('Google terminó el acceso, pero no se pudo renovar la sesión web. Revisa la configuración OAuth de Cloudflare.');
            }
          }
          return;
        }
        const legacy = JSON.parse(legacyRaw);
        const migrated: StoredAuthConfig = {
          googleWebClientId: legacy.webClientId || '',
          googleAndroidClientId: legacy.androidClientId || '',
          googleAccessToken: legacy.accessToken || null,
          googleTokenExpiresAt: null,
          googleProfile: legacy.profile || null,
        };
        configRef.current = { ...configRef.current, ...migrated };
        setGoogleWebIdState(migrated.googleWebClientId);
        setGoogleAndroidIdState(migrated.googleAndroidClientId);
        setGoogleAccessToken(migrated.googleAccessToken);
        setGoogleProfile(migrated.googleProfile);
        const migratedToken = Platform.OS === 'web'
          ? await getFreshGoogleAccessToken(null, webAuthRedirect.status === 'success') || migrated.googleAccessToken
          : migrated.googleAccessToken;
        if (migratedToken) {
          loadYouTubeWithToken(migratedToken, migrated);
        }
      } catch {
        // Ignore storage error
      }
    }
    hydrate();
    return () => {
      mounted = false;
    };
  }, [getFreshGoogleAccessToken, loadYouTubeWithToken, persistAuthConfig]);

  const saveOAuthClientIds = useCallback(
    async (ids: {
      googleWebClientId: string;
      googleAndroidClientId: string;
    }) => {
      const cleanWeb = ids.googleWebClientId.trim();
      const cleanAndroid = ids.googleAndroidClientId.trim();
      setGoogleWebIdState(cleanWeb);
      setGoogleAndroidIdState(cleanAndroid);
      await persistAuthConfig(
        buildCurrentConfig({
          googleWebClientId: cleanWeb,
          googleAndroidClientId: cleanAndroid,
        })
      );
    },
    [buildCurrentConfig, persistAuthConfig]
  );

  const setGoogleClientIds = useCallback(
    async (webId: string, androidId: string) => {
      const cleanWeb = webId.trim();
      const cleanAndroid = androidId.trim();
      setGoogleWebIdState(cleanWeb);
      setGoogleAndroidIdState(cleanAndroid);
      await persistAuthConfig(
        buildCurrentConfig({
          googleWebClientId: cleanWeb,
          googleAndroidClientId: cleanAndroid,
        })
      );
    },
    [buildCurrentConfig, persistAuthConfig]
  );

  const completeGoogleSignIn = useCallback(
    async (
      token: string,
      refreshToken?: string | null,
      expiresIn?: number | null
    ) => {
      if (refreshToken && Platform.OS !== 'web') {
        googleRefreshTokenRef.current = refreshToken;
        await AsyncStorage.setItem(STORAGE_KEYS.GOOGLE_REFRESH_TOKEN, refreshToken).catch(() => {});
        try {
          await SecureStore.setItemAsync(
            STORAGE_KEYS.GOOGLE_REFRESH_TOKEN,
            refreshToken
          );
        } catch {
          // A successful sign-in should still work if encrypted storage is unavailable.
        }
      }
      const nextConfig = buildCurrentConfig({
        googleAccessToken: token,
        googleTokenExpiresAt: expiresIn ? Date.now() + expiresIn * 1000 : null,
      });
      setGoogleAccessToken(token);
      await persistAuthConfig(nextConfig);
      await loadYouTubeWithToken(token, nextConfig, Boolean(refreshToken));
    },
    [buildCurrentConfig, loadYouTubeWithToken, persistAuthConfig]
  );

  const refreshYouTubePreferences = useCallback(async () => {
    const token = await getFreshGoogleAccessToken(configRef.current.googleAccessToken);
    if (!token) {
      setYoutubeError('No se pudo renovar la sesión de Google. Inicia sesión de nuevo para sincronizar YouTube.');
      return;
    }
    await loadYouTubeWithToken(token);
  }, [getFreshGoogleAccessToken, loadYouTubeWithToken]);

  const refreshYouTubeMix = useCallback(
    async (excludeIds: string[] = []): Promise<YouTubeVideoItem[]> => {
      const activeToken = await getFreshGoogleAccessToken(googleAccessToken);
      if (!activeToken) return [];
      setYoutubeMixLoading(true);
      try {
        const roundsStorageKey = googleProfile?.id
          ? `${STORAGE_KEYS.YOUTUBE_MIX_ROUNDS_PREFIX}${googleProfile.id}`
          : null;
        let persistedRounds: string[][] = [];
        if (roundsStorageKey) {
          try {
            const rawRounds = await AsyncStorage.getItem(roundsStorageKey);
            const parsedRounds: unknown = rawRounds ? JSON.parse(rawRounds) : [];
            if (Array.isArray(parsedRounds)) {
              persistedRounds = parsedRounds
                .filter((r): r is string[] => Array.isArray(r))
                .slice(0, 2);
            }
          } catch {
            persistedRounds = [];
          }
        }
        const combinedExcludes = Array.from(
          new Set([...excludeIds, ...persistedRounds.flat(), ...recentMixIdsRef.current])
        ).slice(0, 220);
        const mix = await fetchPersonalizedYouTubeMix(
          activeToken,
          youtubeLikedVideos,
          youtubeSubscriptions,
          youtubePlaylists,
          youtubeExtraSeedsRef.current,
          combinedExcludes
        );
        if (mix.length > 0) {
          setYoutubeRecommended(mix);
          const nextRounds = [mix.map((m) => m.id), ...persistedRounds].slice(0, 2);
          recentMixIdsRef.current = Array.from(new Set(nextRounds.flat())).slice(0, 200);
          if (roundsStorageKey) {
            AsyncStorage.setItem(roundsStorageKey, JSON.stringify(nextRounds)).catch(() => {});
          }
          if (googleProfile?.id) {
            AsyncStorage.setItem(
              `${STORAGE_KEYS.YOUTUBE_MIX_CACHE_PREFIX}${googleProfile.id}`,
              JSON.stringify(mix)
            ).catch(() => {});
          }
        }
        return mix;
      } catch {
        return [];
      } finally {
        setYoutubeMixLoading(false);
      }
    },
    [getFreshGoogleAccessToken, googleAccessToken, googleProfile?.id, youtubeLikedVideos, youtubePlaylists, youtubeSubscriptions]
  );

  const recordYouTubeSeed = useCallback((seed: string) => {
    const clean = seed.trim();
    if (!clean) return;
    youtubeExtraSeedsRef.current = [
      clean,
      ...youtubeExtraSeedsRef.current.filter((s) => s.toLowerCase() !== clean.toLowerCase()),
    ].slice(0, 12);
    if (googleProfile?.id) {
      AsyncStorage.setItem(
        `${STORAGE_KEYS.YOUTUBE_TASTE_SEEDS_PREFIX}${googleProfile.id}`,
        JSON.stringify(youtubeExtraSeedsRef.current)
      ).catch(() => {});
    }
  }, [googleProfile?.id]);

  const signOutGoogle = useCallback(async () => {
    googleRefreshTokenRef.current = null;
    youtubeExtraSeedsRef.current = [];
    recentMixIdsRef.current = [];
    if (Platform.OS === 'web') {
      await clearGoogleWebSession();
    }
    if (Platform.OS !== 'web') {
      await SecureStore.deleteItemAsync(STORAGE_KEYS.GOOGLE_REFRESH_TOKEN).catch(() => {});
      await AsyncStorage.removeItem(STORAGE_KEYS.GOOGLE_REFRESH_TOKEN).catch(() => {});
    }
    if (Platform.OS === 'android') {
      await signOutNativeGoogle();
    }
    setGoogleAccessToken(null);
    setGoogleProfile(null);
    setYoutubeLikedVideos([]);
    setYoutubeRecommended([]);
    setYoutubePlaylists([]);
    setYoutubeSubscriptions([]);
    setYoutubeError(null);
    await persistAuthConfig(
      buildCurrentConfig({
        googleAccessToken: null,
        googleTokenExpiresAt: null,
        googleProfile: null,
      })
    );
  }, [buildCurrentConfig, persistAuthConfig]);

  const updateAppPrefs = useCallback(
    async (patch: Partial<AppPreferences>) => {
      const profileKey = googleProfile?.id || 'guest';
      const revisionKey = `${STORAGE_KEYS.APP_PREFS_REVISION_PREFIX}${profileKey}`;
      const nextRevision = Math.max(Date.now(), appPrefsSyncRevisionRef.current + 1);
      appPrefsSyncRevisionRef.current = nextRevision;
      setAppPrefsSyncRevision(nextRevision);
      await AsyncStorage.setItem(revisionKey, String(nextRevision)).catch(() => {});
      const safePatch =
        typeof patch.interfaceScale === 'number' || typeof patch.showGreeting === 'boolean'
          ? {
              ...patch,
              ...(typeof patch.interfaceScale === 'number'
                ? { interfaceScale: clampInterfaceScale(patch.interfaceScale) }
                : {}),
              ...(typeof patch.showGreeting === 'boolean' ? { showGreetingSet: true } : {}),
            }
          : patch;
      setAppPrefs((prev) => {
        const next = { ...prev, ...safePatch };
        AsyncStorage.setItem(
          `${STORAGE_KEYS.APP_PREFS_PREFIX}${profileKey}`,
          JSON.stringify(next)
        ).catch(() => {});
        return next;
      });
    },
    [googleProfile?.id]
  );

  const { accentColor, secondaryAccentColor } = useMemo(() => {
    if (appPrefs.accentMode === 'static') {
      const idx = ACCENT_THEMES.findIndex((t) => t.id === appPrefs.accentId);
      const safeIdx = idx >= 0 ? idx : 0;
      const nextIdx = (safeIdx + 1) % ACCENT_THEMES.length;
      return {
        accentColor: ACCENT_THEMES[safeIdx].color,
        secondaryAccentColor: ACCENT_THEMES[nextIdx].color,
      };
    }

    const total = ACCENT_THEMES.length;
    const idxA = Math.floor(loopPhase) % total;
    const idxB = (idxA + 1) % total;
    const idxC = (idxA + 2) % total;
    const t = loopPhase - Math.floor(loopPhase);
    return {
      accentColor: lerpHexColor(ACCENT_THEMES[idxA].color, ACCENT_THEMES[idxB].color, t),
      secondaryAccentColor: lerpHexColor(
        ACCENT_THEMES[idxB].color,
        ACCENT_THEMES[idxC].color,
        t
      ),
    };
  }, [appPrefs.accentId, appPrefs.accentMode, loopPhase]);

  const displayName = useMemo(() => {
    if (appPrefs.customDisplayName.trim()) {
      return appPrefs.customDisplayName.trim();
    }
    if (googleProfile?.name) {
      return googleProfile.name.trim().split(/\s+/)[0] || 'Invitado';
    }
    return 'Invitado';
  }, [appPrefs.customDisplayName, googleProfile?.name]);

  const openAccountModal = useCallback(() => setIsAccountModalOpen(true), []);
  const closeAccountModal = useCallback(() => setIsAccountModalOpen(false), []);
  const openFollowedChannels = useCallback((section: 'channels' | 'playlists' = 'channels') => {
    setFollowedChannelsSection(section);
    setIsFollowedChannelsOpen(true);
  }, []);
  const closeFollowedChannels = useCallback(() => setIsFollowedChannelsOpen(false), []);

  const value = useMemo<AuthContextValue>(
    () => ({
      googleWebClientId,
      googleAndroidClientId,
      googleAccessToken,
      googleProfile,
      youtubeLikedVideos,
      youtubeRecommended,
      youtubePlaylists,
      youtubeSubscriptions,
      hiddenYouTubeChannelIds,
      hiddenYouTubeChannelsLoaded,
      hiddenYouTubePlaylistIds,
      hiddenYouTubePlaylistsLoaded,
      youtubeChannelOrderIds,
      youtubeChannelOrderLoaded,
      youtubePlaylistSortMode,
      setYouTubeChannelHidden,
      setYouTubeChannelsHidden,
      setYouTubePlaylistHidden,
      setYouTubeChannelOrder,
      setYouTubePlaylistSortMode,
      youtubeLoading,
      youtubeMixLoading,
      youtubeError,
      getValidGoogleAccessToken,
      requestYouTubeSummarySyncAccess,
      setGoogleClientIds,
      saveOAuthClientIds,
      completeGoogleSignIn,
      refreshYouTubePreferences,
      refreshYouTubeMix,
      recordYouTubeSeed,
      signOutGoogle,
      setYoutubeError,

      appPrefs,
      accentColor,
      secondaryAccentColor,
      displayName,
      updateAppPrefs,

      isAccountModalOpen,
      openAccountModal,
      closeAccountModal,
      isFollowedChannelsOpen,
      followedChannelsSection,
      openFollowedChannels,
      closeFollowedChannels,
      redirectUriPreview,
    }),
    [
      accentColor,
      appPrefs,
      closeAccountModal,
      closeFollowedChannels,
      completeGoogleSignIn,
      displayName,
      getValidGoogleAccessToken,
      requestYouTubeSummarySyncAccess,
      googleAccessToken,
      googleAndroidClientId,
      googleProfile,
      googleWebClientId,
      hiddenYouTubeChannelIds,
      hiddenYouTubeChannelsLoaded,
      hiddenYouTubePlaylistIds,
      hiddenYouTubePlaylistsLoaded,
      youtubeChannelOrderIds,
      youtubeChannelOrderLoaded,
      youtubePlaylistSortMode,
      isAccountModalOpen,
      isFollowedChannelsOpen,
      followedChannelsSection,
      openAccountModal,
      openFollowedChannels,
      recordYouTubeSeed,
      redirectUriPreview,
      refreshYouTubeMix,
      refreshYouTubePreferences,
      saveOAuthClientIds,
      secondaryAccentColor,
      setGoogleClientIds,
      setYouTubeChannelHidden,
      setYouTubeChannelsHidden,
      setYouTubePlaylistHidden,
      setYouTubeChannelOrder,
      setYouTubePlaylistSortMode,
      signOutGoogle,
      updateAppPrefs,
      youtubeError,
      youtubeLikedVideos,
      youtubeLoading,
      youtubeMixLoading,
      youtubePlaylists,
      youtubeRecommended,
      youtubeSubscriptions,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth debe usarse dentro de AuthProvider');
  }
  return ctx;
}
