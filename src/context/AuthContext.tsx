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
  fetchSpotifyPlaylists,
  fetchSpotifyProfile,
  fetchSpotifySavedTracks,
  fetchSpotifyTopArtists,
  type SpotifyArtistSummary,
  type SpotifyPlaylistSummary,
  type SpotifyTrackItem,
  type SpotifyUserProfile,
} from '../services/spotifyApi';
import { COLORS } from '../theme/colors';

WebBrowser.maybeCompleteAuthSession();

const STORAGE_KEYS = {
  AUTH_CONFIG: '@jhyanx/auth_config_v2',
  LEGACY_GOOGLE: '@pulsebeat/google_yt_auth_v1',
  APP_PREFS_PREFIX: '@jhyanx/app_prefs_',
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

export interface AppPreferences {
  accentMode: AccentMode;
  accentId: AccentThemeId;
  customDisplayName: string;
  showGreeting: boolean;
  defaultPlaybackRate: number;
}

const DEFAULT_APP_PREFS: AppPreferences = {
  accentMode: 'loop',
  accentId: 'cyan',
  customDisplayName: '',
  showGreeting: true,
  defaultPlaybackRate: 1.0,
};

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
  googleProfile: GoogleUserProfile | null;
  spotifyClientId: string;
  spotifyAccessToken: string | null;
  spotifyProfile: SpotifyUserProfile | null;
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
  youtubeLoading: boolean;
  youtubeMixLoading: boolean;
  youtubeError: string | null;
  refreshYouTubeMix: (excludeIds?: string[]) => Promise<YouTubeVideoItem[]>;
  recordYouTubeSeed: (seed: string) => void;
  setGoogleClientIds: (webId: string, androidId: string) => Promise<void>;
  saveOAuthClientIds: (ids: {
    googleWebClientId: string;
    googleAndroidClientId: string;
    spotifyClientId: string;
  }) => Promise<void>;
  completeGoogleSignIn: (accessToken: string) => Promise<void>;
  refreshYouTubePreferences: () => Promise<void>;
  signOutGoogle: () => Promise<void>;
  setYoutubeError: (msg: string | null) => void;

  // Spotify OAuth & Preferences
  spotifyClientId: string;
  spotifyAccessToken: string | null;
  spotifyProfile: SpotifyUserProfile | null;
  spotifyPlaylists: SpotifyPlaylistSummary[];
  spotifySavedTracks: SpotifyTrackItem[];
  spotifyTopArtists: SpotifyArtistSummary[];
  spotifyLoading: boolean;
  spotifyError: string | null;
  setSpotifyClientId: (clientId: string) => Promise<void>;
  completeSpotifySignIn: (accessToken: string) => Promise<void>;
  refreshSpotifyPreferences: () => Promise<void>;
  signOutSpotify: () => Promise<void>;
  setSpotifyError: (msg: string | null) => void;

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
  const [youtubeLoading, setYoutubeLoading] = useState(false);
  const [youtubeMixLoading, setYoutubeMixLoading] = useState(false);
  const [youtubeError, setYoutubeError] = useState<string | null>(null);
  const youtubeExtraSeedsRef = useRef<string[]>([]);
  const recentMixIdsRef = useRef<string[]>([]);

  const [spotifyClientId, setSpotifyClientIdState] = useState(
    OAUTH_DEFAULTS.spotifyClientId
  );
  const [spotifyAccessToken, setSpotifyAccessToken] = useState<string | null>(null);
  const [spotifyProfile, setSpotifyProfile] = useState<SpotifyUserProfile | null>(null);

  const [spotifyPlaylists, setSpotifyPlaylists] = useState<SpotifyPlaylistSummary[]>([]);
  const [spotifySavedTracks, setSpotifySavedTracks] = useState<SpotifyTrackItem[]>([]);
  const [spotifyTopArtists, setSpotifyTopArtists] = useState<SpotifyArtistSummary[]>([]);
  const [spotifyLoading, setSpotifyLoading] = useState(false);
  const [spotifyError, setSpotifyError] = useState<string | null>(null);

  const [appPrefs, setAppPrefs] = useState<AppPreferences>(DEFAULT_APP_PREFS);
  const [loopPhase, setLoopPhase] = useState(0);
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);

  // Smooth, subtle color loop across all 8 signature colors when accentMode === 'loop'
  useEffect(() => {
    if (appPrefs.accentMode !== 'loop') return;
    const total = ACCENT_THEMES.length;
    const interval = setInterval(() => {
      setLoopPhase((prev) => (prev + 0.022) % total);
    }, 100);
    return () => clearInterval(interval);
  }, [appPrefs.accentMode]);
  const hydratedRef = useRef(false);
  const configRef = useRef<StoredAuthConfig>({
    googleWebClientId: OAUTH_DEFAULTS.googleWebClientId,
    googleAndroidClientId: OAUTH_DEFAULTS.googleAndroidClientId,
    googleAccessToken: null,
    googleProfile: null,
    spotifyClientId: OAUTH_DEFAULTS.spotifyClientId,
    spotifyAccessToken: null,
    spotifyProfile: null,
  });

  useEffect(() => {
    configRef.current = {
      googleWebClientId,
      googleAndroidClientId,
      googleAccessToken,
      googleProfile,
      spotifyClientId,
      spotifyAccessToken,
      spotifyProfile,
    };
  }, [
    googleAccessToken,
    googleAndroidClientId,
    googleProfile,
    googleWebClientId,
    spotifyAccessToken,
    spotifyClientId,
    spotifyProfile,
  ]);

  const redirectUriPreview = useMemo(() => {
    if (Platform.OS === 'web') {
      return typeof window !== 'undefined'
        ? window.location.origin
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
      await AsyncStorage.setItem(STORAGE_KEYS.AUTH_CONFIG, JSON.stringify(next));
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

  // Load app preferences whenever active Google user changes
  useEffect(() => {
    const profileKey = googleProfile?.id || 'guest';
    AsyncStorage.getItem(`${STORAGE_KEYS.APP_PREFS_PREFIX}${profileKey}`)
      .then((raw) => {
        if (raw) {
          setAppPrefs({ ...DEFAULT_APP_PREFS, ...JSON.parse(raw) });
        } else {
          setAppPrefs(DEFAULT_APP_PREFS);
        }
      })
      .catch(() => {});
  }, [googleProfile?.id]);

  const loadYouTubeWithToken = useCallback(
    async (token: string, configSnapshot?: StoredAuthConfig) => {
      setYoutubeLoading(true);
      setYoutubeError(null);
      try {
        const [prof, likes, pls, subs] = await Promise.all([
          fetchGoogleUserProfile(token),
          fetchYouTubeLikedVideos(token),
          fetchYouTubePlaylists(token),
          fetchYouTubeSubscriptions(token),
        ]);
        setGoogleProfile(prof);
        setYoutubeLikedVideos(likes);
        setYoutubePlaylists(pls);
        setYoutubeSubscriptions(subs);

        const base = configSnapshot || buildCurrentConfig();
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
          youtubeExtraSeedsRef.current
        )
          .then((mix) => {
            setYoutubeRecommended(mix);
            recentMixIdsRef.current = mix.map((m) => m.id).slice(0, 80);
          })
          .catch(() => {})
          .finally(() => setYoutubeMixLoading(false));
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg === 'SESSION_EXPIRED') {
          setGoogleAccessToken(null);
          setYoutubeError('Tu sesión de Google expiró. Vuelve a iniciar sesión.');
          const base = configSnapshot || buildCurrentConfig();
          await persistAuthConfig({
            ...base,
            googleAccessToken: null,
          });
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
    [buildCurrentConfig, persistAuthConfig]
  );

  const loadSpotifyWithToken = useCallback(
    async (token: string, configSnapshot?: StoredAuthConfig) => {
      setSpotifyLoading(true);
      setSpotifyError(null);
      try {
        const [prof, pls, saved, artists] = await Promise.all([
          fetchSpotifyProfile(token),
          fetchSpotifyPlaylists(token),
          fetchSpotifySavedTracks(token),
          fetchSpotifyTopArtists(token).catch(() => []),
        ]);
        setSpotifyProfile(prof);
        setSpotifyPlaylists(pls);
        setSpotifySavedTracks(saved);
        setSpotifyTopArtists(artists);

        const base = configSnapshot || buildCurrentConfig();
        await persistAuthConfig({
          ...base,
          spotifyAccessToken: token,
          spotifyProfile: prof,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg === 'SPOTIFY_SESSION_EXPIRED') {
          setSpotifyAccessToken(null);
          setSpotifyError('Tu sesión de Spotify expiró. Vuelve a conectar Spotify.');
          const base = configSnapshot || buildCurrentConfig();
          await persistAuthConfig({
            ...base,
            spotifyAccessToken: null,
          });
        } else {
          setSpotifyError(msg || 'No se pudieron cargar tus preferencias de Spotify.');
        }
      } finally {
        setSpotifyLoading(false);
      }
    },
    [buildCurrentConfig, persistAuthConfig]
  );

  // Hydrate stored config once on mount (including legacy v1 Google data if present)
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    let mounted = true;
    async function hydrate() {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEYS.AUTH_CONFIG);
        if (!mounted) return;

        if (raw) {
          const parsed: StoredAuthConfig = JSON.parse(raw);
          setGoogleWebIdState(
            parsed.googleWebClientId || OAUTH_DEFAULTS.googleWebClientId
          );
          setGoogleAndroidIdState(
            parsed.googleAndroidClientId || OAUTH_DEFAULTS.googleAndroidClientId
          );
          setGoogleAccessToken(parsed.googleAccessToken || null);
          setGoogleProfile(parsed.googleProfile || null);
          setSpotifyClientIdState(
            parsed.spotifyClientId || OAUTH_DEFAULTS.spotifyClientId
          );
          setSpotifyAccessToken(parsed.spotifyAccessToken || null);
          setSpotifyProfile(parsed.spotifyProfile || null);

          if (parsed.googleAccessToken) {
            loadYouTubeWithToken(parsed.googleAccessToken, parsed);
          }
          if (parsed.spotifyAccessToken) {
            loadSpotifyWithToken(parsed.spotifyAccessToken, parsed);
          }
          return;
        }

        // Migrate from v1 YouTube-only storage if present
        const legacyRaw = await AsyncStorage.getItem(STORAGE_KEYS.LEGACY_GOOGLE);
        if (!mounted || !legacyRaw) return;
        const legacy = JSON.parse(legacyRaw);
        const migrated: StoredAuthConfig = {
          googleWebClientId: legacy.webClientId || '',
          googleAndroidClientId: legacy.androidClientId || '',
          googleAccessToken: legacy.accessToken || null,
          googleProfile: legacy.profile || null,
          spotifyClientId: '',
          spotifyAccessToken: null,
          spotifyProfile: null,
        };
        setGoogleWebIdState(migrated.googleWebClientId);
        setGoogleAndroidIdState(migrated.googleAndroidClientId);
        setGoogleAccessToken(migrated.googleAccessToken);
        setGoogleProfile(migrated.googleProfile);
        if (migrated.googleAccessToken) {
          loadYouTubeWithToken(migrated.googleAccessToken, migrated);
        }
      } catch {
        // Ignore storage error
      }
    }
    hydrate();
    return () => {
      mounted = false;
    };
  }, [loadSpotifyWithToken, loadYouTubeWithToken]);

  const saveOAuthClientIds = useCallback(
    async (ids: {
      googleWebClientId: string;
      googleAndroidClientId: string;
      spotifyClientId: string;
    }) => {
      const cleanWeb = ids.googleWebClientId.trim();
      const cleanAndroid = ids.googleAndroidClientId.trim();
      const cleanSpotify = ids.spotifyClientId.trim();
      setGoogleWebIdState(cleanWeb);
      setGoogleAndroidIdState(cleanAndroid);
      setSpotifyClientIdState(cleanSpotify);
      await persistAuthConfig(
        buildCurrentConfig({
          googleWebClientId: cleanWeb,
          googleAndroidClientId: cleanAndroid,
          spotifyClientId: cleanSpotify,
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
    async (token: string) => {
      setGoogleAccessToken(token);
      await loadYouTubeWithToken(token);
    },
    [loadYouTubeWithToken]
  );

  const refreshYouTubePreferences = useCallback(async () => {
    if (!googleAccessToken) return;
    await loadYouTubeWithToken(googleAccessToken);
  }, [googleAccessToken, loadYouTubeWithToken]);

  const refreshYouTubeMix = useCallback(
    async (excludeIds: string[] = []): Promise<YouTubeVideoItem[]> => {
      if (!googleAccessToken) return [];
      setYoutubeMixLoading(true);
      try {
        const combinedExcludes = Array.from(
          new Set([...excludeIds, ...recentMixIdsRef.current])
        ).slice(0, 120);
        const mix = await fetchPersonalizedYouTubeMix(
          googleAccessToken,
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
        }
        return mix;
      } catch {
        return [];
      } finally {
        setYoutubeMixLoading(false);
      }
    },
    [googleAccessToken, youtubeLikedVideos, youtubePlaylists, youtubeSubscriptions]
  );

  const recordYouTubeSeed = useCallback((seed: string) => {
    const clean = seed.trim();
    if (!clean) return;
    youtubeExtraSeedsRef.current = [
      clean,
      ...youtubeExtraSeedsRef.current.filter((s) => s.toLowerCase() !== clean.toLowerCase()),
    ].slice(0, 6);
  }, []);

  const signOutGoogle = useCallback(async () => {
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
        googleProfile: null,
      })
    );
  }, [buildCurrentConfig, persistAuthConfig]);

  const setSpotifyClientId = useCallback(
    async (clientId: string) => {
      const clean = clientId.trim();
      setSpotifyClientIdState(clean);
      await persistAuthConfig(buildCurrentConfig({ spotifyClientId: clean }));
    },
    [buildCurrentConfig, persistAuthConfig]
  );

  const completeSpotifySignIn = useCallback(
    async (token: string) => {
      setSpotifyAccessToken(token);
      await loadSpotifyWithToken(token);
    },
    [loadSpotifyWithToken]
  );

  const refreshSpotifyPreferences = useCallback(async () => {
    if (!spotifyAccessToken) return;
    await loadSpotifyWithToken(spotifyAccessToken);
  }, [loadSpotifyWithToken, spotifyAccessToken]);

  const signOutSpotify = useCallback(async () => {
    setSpotifyAccessToken(null);
    setSpotifyProfile(null);
    setSpotifyPlaylists([]);
    setSpotifySavedTracks([]);
    setSpotifyTopArtists([]);
    setSpotifyError(null);
    await persistAuthConfig(
      buildCurrentConfig({
        spotifyAccessToken: null,
        spotifyProfile: null,
      })
    );
  }, [buildCurrentConfig, persistAuthConfig]);

  const updateAppPrefs = useCallback(
    async (patch: Partial<AppPreferences>) => {
      const profileKey = googleProfile?.id || 'guest';
      setAppPrefs((prev) => {
        const next = { ...prev, ...patch };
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

  const value: AuthContextValue = {
    googleWebClientId,
    googleAndroidClientId,
    googleAccessToken,
    googleProfile,
    youtubeLikedVideos,
    youtubeRecommended,
    youtubePlaylists,
    youtubeSubscriptions,
    youtubeLoading,
    youtubeMixLoading,
    youtubeError,
    setGoogleClientIds,
    saveOAuthClientIds,
    completeGoogleSignIn,
    refreshYouTubePreferences,
    refreshYouTubeMix,
    recordYouTubeSeed,
    signOutGoogle,
    setYoutubeError,

    spotifyClientId,
    spotifyAccessToken,
    spotifyProfile,
    spotifyPlaylists,
    spotifySavedTracks,
    spotifyTopArtists,
    spotifyLoading,
    spotifyError,
    setSpotifyClientId,
    completeSpotifySignIn,
    refreshSpotifyPreferences,
    signOutSpotify,
    setSpotifyError,

    appPrefs,
    accentColor,
    secondaryAccentColor,
    displayName,
    updateAppPrefs,

    isAccountModalOpen,
    openAccountModal: () => setIsAccountModalOpen(true),
    closeAccountModal: () => setIsAccountModalOpen(false),
    redirectUriPreview,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth debe usarse dentro de AuthProvider');
  }
  return ctx;
}
