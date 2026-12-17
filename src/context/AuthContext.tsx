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
  clearGoogleWebSession,
  consumeGoogleWebAuthRedirect,
  googleWebAuthErrorMessage,
  requestGoogleWebSessionToken,
  requestSilentGoogleWebToken,
} from '../services/googleWebAuth';
import { COLORS } from '../theme/colors';
import { clampInterfaceScale, INTERFACE_SIZE_PRESETS } from '../utils/interfaceScale';

WebBrowser.maybeCompleteAuthSession();

const STORAGE_KEYS = {
  AUTH_CONFIG: '@jhyanx/auth_config_v2',
  LEGACY_GOOGLE: '@pulsebeat/google_yt_auth_v1',
  GOOGLE_REFRESH_TOKEN: '@jhyanx/google_refresh_token_v1',
  APP_PREFS_PREFIX: '@jhyanx/app_prefs_',
  YOUTUBE_TASTE_SEEDS_PREFIX: '@jhyanx/youtube_taste_seeds_',
  YOUTUBE_ACCOUNT_CACHE_PREFIX: '@jhyanx/youtube_account_cache_v1_',
  YOUTUBE_MIX_CACHE_PREFIX: '@jhyanx/youtube_mix_cache_v1_',
  HIDDEN_YOUTUBE_CHANNELS_PREFIX: 'pulsebeat.youtube.hiddenChannels.v1.',
  YOUTUBE_CHANNEL_ORDER_PREFIX: 'pulsebeat.youtube.channelOrder.v1.',
};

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
  showGreeting: true,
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
  youtubeChannelOrderIds: string[];
  youtubeChannelOrderLoaded: boolean;
  setYouTubeChannelHidden: (channelId: string, hidden: boolean) => void;
  setYouTubeChannelsHidden: (channelIds: string[], hidden: boolean) => void;
  setYouTubeChannelOrder: (channelIds: string[]) => void;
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
  openFollowedChannels: () => void;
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
  const youtubeChannelOrderStorageKey = `${STORAGE_KEYS.YOUTUBE_CHANNEL_ORDER_PREFIX}${googleProfile?.id || 'guest'}`;
  const [storedHiddenYouTubeChannels, setStoredHiddenYouTubeChannels] = useState<{
    storageKey: string;
    ids: string[];
  } | null>(null);
  const hiddenYouTubeChannelIds = storedHiddenYouTubeChannels?.storageKey === hiddenYouTubeStorageKey
    ? storedHiddenYouTubeChannels.ids
    : [];
  const hiddenYouTubeChannelsLoaded = storedHiddenYouTubeChannels?.storageKey === hiddenYouTubeStorageKey;
  const hiddenYouTubeChannelsRef = useRef<{ storageKey: string; ids: string[] } | null>(null);
  const [storedYouTubeChannelOrder, setStoredYouTubeChannelOrder] = useState<{
    storageKey: string;
    ids: string[];
  } | null>(null);
  const youtubeChannelOrderIds = storedYouTubeChannelOrder?.storageKey === youtubeChannelOrderStorageKey
    ? storedYouTubeChannelOrder.ids
    : [];
  const youtubeChannelOrderLoaded = storedYouTubeChannelOrder?.storageKey === youtubeChannelOrderStorageKey;
  const youtubeChannelOrderRef = useRef<{ storageKey: string; ids: string[] } | null>(null);
  const [youtubeLoading, setYoutubeLoading] = useState(false);
  const [youtubeMixLoading, setYoutubeMixLoading] = useState(false);
  const [youtubeError, setYoutubeError] = useState<string | null>(null);
  const youtubeExtraSeedsRef = useRef<string[]>([]);
  const recentMixIdsRef = useRef<string[]>([]);

  const [appPrefs, setAppPrefs] = useState<AppPreferences>(DEFAULT_APP_PREFS);
  const [loopPhase, setLoopPhase] = useState(0);
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [isFollowedChannelsOpen, setIsFollowedChannelsOpen] = useState(false);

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

  const setYouTubeChannelOrder = useCallback((channelIds: string[]) => {
    const nextIds = [...new Set(channelIds.filter((id) => typeof id === 'string' && id.length > 0))];
    const next = { storageKey: youtubeChannelOrderStorageKey, ids: nextIds };
    youtubeChannelOrderRef.current = next;
    setStoredYouTubeChannelOrder(next);
    AsyncStorage.setItem(youtubeChannelOrderStorageKey, JSON.stringify(nextIds)).catch(() => {});
  }, [youtubeChannelOrderStorageKey]);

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
    hiddenYouTubeChannelsRef.current = next;
    setStoredHiddenYouTubeChannels(next);
    AsyncStorage.setItem(hiddenYouTubeStorageKey, JSON.stringify(nextIds)).catch(() => {});
  }, [hiddenYouTubeStorageKey, storedHiddenYouTubeChannels]);

  const setYouTubeChannelHidden = useCallback((channelId: string, hidden: boolean) => {
    setYouTubeChannelsHidden([channelId], hidden);
  }, [setYouTubeChannelsHidden]);

  // Smooth, subtle color loop across all 8 signature colors when accentMode === 'loop'
  useEffect(() => {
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
      // Access tokens are short lived. Keep them in memory and let Google
      // restore/renew them; never leave bearer tokens in browser localStorage.
      await AsyncStorage.setItem(
        STORAGE_KEYS.AUTH_CONFIG,
        JSON.stringify({ ...next, googleAccessToken: null })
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
    if (Platform.OS !== 'android' || !googleProfile?.id) return null;
    const token = await requestGoogleDriveAppDataAccess(googleWebClientId);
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

  // Load app preferences whenever active Google user changes
  useEffect(() => {
    const profileKey = googleProfile?.id || 'guest';
    Promise.all([
      AsyncStorage.getItem(`${STORAGE_KEYS.APP_PREFS_PREFIX}${profileKey}`),
      AsyncStorage.getItem(LEGACY_YOUTUBE_BACKGROUND_PLAYBACK_KEY),
    ])
      .then(([raw, legacyBackgroundPlayback]) => {
        const savedPrefs = raw ? JSON.parse(raw) as Partial<AppPreferences> : {};
        const legacyScale =
          savedPrefs.interfaceSize === 'small'
            ? INTERFACE_SIZE_PRESETS.small
            : savedPrefs.interfaceSize === 'large'
              ? INTERFACE_SIZE_PRESETS.large
              : INTERFACE_SIZE_PRESETS.medium;
        setAppPrefs({
          ...DEFAULT_APP_PREFS,
          ...savedPrefs,
          youtubeBackgroundPlayback:
            typeof savedPrefs.youtubeBackgroundPlayback === 'boolean'
              ? savedPrefs.youtubeBackgroundPlayback
              : legacyBackgroundPlayback === '1',
          interfaceScale:
            typeof savedPrefs.interfaceScale === 'number' && Number.isFinite(savedPrefs.interfaceScale)
              ? clampInterfaceScale(savedPrefs.interfaceScale)
              : legacyScale,
        });
      })
      .catch(() => {});
  }, [googleProfile?.id]);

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
        const fetchAccount = (accessToken: string) =>
          Promise.all([
            fetchGoogleUserProfile(accessToken),
            fetchYouTubeLikedVideos(accessToken),
            fetchYouTubePlaylists(accessToken),
            fetchYouTubeSubscriptions(accessToken),
          ]);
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

        // The YouTube Data API does not expose watch history. On the web,
        // retain artists the user searched for or played inside this site so
        // their taste mix can still personalize beyond followed channels.
        if (Platform.OS === 'web') {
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

        setYoutubeMixLoading(true);
        fetchPersonalizedYouTubeMix(
          token,
          likes,
          subs,
          pls,
          youtubeExtraSeedsRef.current,
          []
        )
          .then((mix) => {
            setYoutubeRecommended(mix);
            recentMixIdsRef.current = mix.map((m) => m.id).slice(0, 80);
            AsyncStorage.setItem(
              `${STORAGE_KEYS.YOUTUBE_MIX_CACHE_PREFIX}${prof.id}`,
              JSON.stringify(mix)
            ).catch(() => {});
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
          setYoutubeError(
            msg ||
              'No se pudieron cargar tus datos de YouTube. Verifica YouTube Data API v3.'
          );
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
            googleRefreshTokenRef.current = await SecureStore.getItemAsync(
              STORAGE_KEYS.GOOGLE_REFRESH_TOKEN
            );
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
        const combinedExcludes = Array.from(
          new Set([...excludeIds, ...recentMixIdsRef.current])
        ).slice(0, 120);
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
          recentMixIdsRef.current = Array.from(
            new Set([...mix.map((m) => m.id), ...recentMixIdsRef.current])
          ).slice(0, 90);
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
    ].slice(0, Platform.OS === 'web' ? 12 : 6);
    if (Platform.OS === 'web' && googleProfile?.id) {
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
      const safePatch =
        typeof patch.interfaceScale === 'number'
          ? { ...patch, interfaceScale: clampInterfaceScale(patch.interfaceScale) }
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
      return googleProfile.name.split(' ')[0];
    }
    return 'Invitado';
  }, [appPrefs.customDisplayName, googleProfile?.name]);

  const openAccountModal = useCallback(() => setIsAccountModalOpen(true), []);
  const closeAccountModal = useCallback(() => setIsAccountModalOpen(false), []);
  const openFollowedChannels = useCallback(() => setIsFollowedChannelsOpen(true), []);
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
      youtubeChannelOrderIds,
      youtubeChannelOrderLoaded,
      setYouTubeChannelHidden,
      setYouTubeChannelsHidden,
      setYouTubeChannelOrder,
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
      youtubeChannelOrderIds,
      youtubeChannelOrderLoaded,
      isAccountModalOpen,
      isFollowedChannelsOpen,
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
      setYouTubeChannelOrder,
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
