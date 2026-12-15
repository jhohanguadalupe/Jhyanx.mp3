import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ACCENT_THEMES,
  applyAccentCssVariables,
  DEFAULT_APP_PREFS,
  lerpHexColor,
  type AccentMode,
  type AccentThemeId,
  type AppPreferences,
} from '../constants/themes';
import { requestGooglePopupToken } from '../services/googleAuth';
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

const STORAGE_KEYS = {
  AUTH_CONFIG: '@jhyanx/web_auth_config_v1',
  APP_PREFS_PREFIX: '@jhyanx/app_prefs_',
  YOUTUBE_ACCOUNT_CACHE_PREFIX: '@jhyanx/youtube_account_cache_v1_',
  YOUTUBE_MIX_CACHE_PREFIX: '@jhyanx/youtube_mix_cache_v1_',
  HIDDEN_YOUTUBE_CHANNELS_PREFIX: 'pulsebeat.youtube.hiddenChannels.v1.',
  YOUTUBE_CHANNEL_ORDER_PREFIX: 'pulsebeat.youtube.channelOrder.v1.',
};

const DEFAULT_WEB_CLIENT_ID =
  import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID ||
  '697423680053-o5hdgsb472b2rihsnms5jsp99tl65vqi.apps.googleusercontent.com';

export type { AccentMode, AccentThemeId, AppPreferences };

interface StoredAuthConfig {
  googleWebClientId: string;
  googleProfile: GoogleUserProfile | null;
}

interface AuthContextValue {
  googleWebClientId: string;
  googleAccessToken: string | null;
  googleProfile: GoogleUserProfile | null;
  youtubeLikedVideos: YouTubeVideoItem[];
  youtubeRecommended: YouTubeVideoItem[];
  youtubePlaylists: YouTubePlaylistItem[];
  youtubeSubscriptions: YouTubeSubscriptionItem[];
  orderedYouTubeSubscriptions: YouTubeSubscriptionItem[];
  hiddenYouTubeChannelIds: string[];
  youtubeChannelOrder: string[];
  setYouTubeChannelHidden: (channelId: string, hidden: boolean) => void;
  setYouTubeChannelOrder: (order: string[]) => void;
  youtubeLoading: boolean;
  youtubeMixLoading: boolean;
  youtubeError: string | null;
  saveGoogleWebClientId: (clientId: string) => void;
  signInWithGoogle: () => Promise<void>;
  refreshYouTubePreferences: () => Promise<void>;
  refreshYouTubeMix: (excludeIds?: string[]) => Promise<YouTubeVideoItem[]>;
  getValidGoogleAccessToken: () => Promise<string | null>;
  signOutGoogle: () => void;
  setYoutubeError: (msg: string | null) => void;
  appPrefs: AppPreferences;
  accentColor: string;
  secondaryAccentColor: string;
  displayName: string;
  updateAppPrefs: (patch: Partial<AppPreferences>) => void;
  isAccountModalOpen: boolean;
  openAccountModal: () => void;
  closeAccountModal: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [googleWebClientId, setGoogleWebClientId] = useState<string>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.AUTH_CONFIG);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredAuthConfig>;
        if (parsed.googleWebClientId) return parsed.googleWebClientId;
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_WEB_CLIENT_ID;
  });

  const [googleAccessToken, setGoogleAccessToken] = useState<string | null>(null);
  const [googleProfile, setGoogleProfile] = useState<GoogleUserProfile | null>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.AUTH_CONFIG);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredAuthConfig>;
        return parsed.googleProfile || null;
      }
    } catch {
      // ignore
    }
    return null;
  });

  const tokenExpiresAtRef = useRef<number>(0);
  const [youtubeLikedVideos, setYoutubeLikedVideos] = useState<YouTubeVideoItem[]>([]);
  const [youtubeRecommended, setYoutubeRecommended] = useState<YouTubeVideoItem[]>([]);
  const [youtubePlaylists, setYoutubePlaylists] = useState<YouTubePlaylistItem[]>([]);
  const [youtubeSubscriptions, setYoutubeSubscriptions] = useState<YouTubeSubscriptionItem[]>([]);
  const [hiddenYouTubeChannelIds, setHiddenYouTubeChannelIds] = useState<string[]>([]);
  const [youtubeChannelOrder, setYoutubeChannelOrder] = useState<string[]>([]);
  const [youtubeLoading, setYoutubeLoading] = useState(false);
  const [youtubeMixLoading, setYoutubeMixLoading] = useState(false);
  const [youtubeError, setYoutubeError] = useState<string | null>(null);
  const recentMixIdsRef = useRef<string[]>([]);

  const [appPrefs, setAppPrefs] = useState<AppPreferences>(DEFAULT_APP_PREFS);
  const loopPhaseRef = useRef(0);
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);

  const profileKey = googleProfile?.id || 'guest';

  // Load app preferences per profile
  useEffect(() => {
    try {
      const raw = localStorage.getItem(`${STORAGE_KEYS.APP_PREFS_PREFIX}${profileKey}`);
      if (raw) {
        setAppPrefs({ ...DEFAULT_APP_PREFS, ...JSON.parse(raw) });
      } else {
        setAppPrefs(DEFAULT_APP_PREFS);
      }
    } catch {
      setAppPrefs(DEFAULT_APP_PREFS);
    }
  }, [profileKey]);

  // Load hidden channels per profile
  useEffect(() => {
    try {
      const raw = localStorage.getItem(
        `${STORAGE_KEYS.HIDDEN_YOUTUBE_CHANNELS_PREFIX}${profileKey}`
      );
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setHiddenYouTubeChannelIds(parsed.filter((id): id is string => typeof id === 'string'));
          return;
        }
      }
    } catch {
      // ignore
    }
    setHiddenYouTubeChannelIds([]);
  }, [profileKey]);

  // Load YouTube channel order per profile
  useEffect(() => {
    try {
      const raw = localStorage.getItem(
        `${STORAGE_KEYS.YOUTUBE_CHANNEL_ORDER_PREFIX}${profileKey}`
      );
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setYoutubeChannelOrder(parsed.filter((id): id is string => typeof id === 'string'));
          return;
        }
      }
    } catch {
      // ignore
    }
    setYoutubeChannelOrder([]);
  }, [profileKey]);

  // Load cached YouTube data if profile exists
  useEffect(() => {
    if (!googleProfile?.id) return;
    try {
      const cachedRaw = localStorage.getItem(
        `${STORAGE_KEYS.YOUTUBE_ACCOUNT_CACHE_PREFIX}${googleProfile.id}`
      );
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw) as {
          likedVideos?: YouTubeVideoItem[];
          playlists?: YouTubePlaylistItem[];
          subscriptions?: YouTubeSubscriptionItem[];
        };
        if (Array.isArray(cached.likedVideos)) setYoutubeLikedVideos(cached.likedVideos);
        if (Array.isArray(cached.playlists)) setYoutubePlaylists(cached.playlists);
        if (Array.isArray(cached.subscriptions)) setYoutubeSubscriptions(cached.subscriptions);
      }
      const mixRaw = localStorage.getItem(
        `${STORAGE_KEYS.YOUTUBE_MIX_CACHE_PREFIX}${googleProfile.id}`
      );
      if (mixRaw) {
        const parsedMix = JSON.parse(mixRaw);
        if (Array.isArray(parsedMix)) setYoutubeRecommended(parsedMix);
      }
    } catch {
      // ignore
    }
  }, [googleProfile?.id]);

  // Smooth loop across all 8 signature colors via CSS variables (zero React re-renders)
  useEffect(() => {
    if (appPrefs.accentMode !== 'loop') {
      const idx = ACCENT_THEMES.findIndex((t) => t.id === appPrefs.accentId);
      const safeIdx = idx >= 0 ? idx : 0;
      const nextIdx = (safeIdx + 1) % ACCENT_THEMES.length;
      applyAccentCssVariables(ACCENT_THEMES[safeIdx].color, ACCENT_THEMES[nextIdx].color);
      return;
    }

    const total = ACCENT_THEMES.length;
    const syncStep = () => {
      const phase = loopPhaseRef.current;
      const idxA = Math.floor(phase) % total;
      const idxB = (idxA + 1) % total;
      const idxC = (idxA + 2) % total;
      const t = phase - Math.floor(phase);
      const primary = lerpHexColor(ACCENT_THEMES[idxA].color, ACCENT_THEMES[idxB].color, t);
      const secondary = lerpHexColor(ACCENT_THEMES[idxB].color, ACCENT_THEMES[idxC].color, t);
      applyAccentCssVariables(primary, secondary);
    };

    syncStep();
    const interval = window.setInterval(() => {
      loopPhaseRef.current = (loopPhaseRef.current + 0.088) % total;
      syncStep();
    }, 400);
    return () => window.clearInterval(interval);
  }, [appPrefs.accentId, appPrefs.accentMode]);

  const persistAuthMeta = useCallback(
    (clientId: string, profile: GoogleUserProfile | null) => {
      try {
        localStorage.setItem(
          STORAGE_KEYS.AUTH_CONFIG,
          JSON.stringify({ googleWebClientId: clientId, googleProfile: profile })
        );
      } catch {
        // ignore
      }
    },
    []
  );

  const setYouTubeChannelHidden = useCallback(
    (channelId: string, hidden: boolean) => {
      setHiddenYouTubeChannelIds((prev) => {
        const next = hidden
          ? Array.from(new Set([...prev, channelId]))
          : prev.filter((id) => id !== channelId);
        try {
          localStorage.setItem(
            `${STORAGE_KEYS.HIDDEN_YOUTUBE_CHANNELS_PREFIX}${profileKey}`,
            JSON.stringify(next)
          );
        } catch {
          // ignore
        }
        return next;
      });
    },
    [profileKey]
  );

  const setYouTubeChannelOrder = useCallback(
    (order: string[]) => {
      const deduped = Array.from(new Set(order));
      setYoutubeChannelOrder(deduped);
      try {
        localStorage.setItem(
          `${STORAGE_KEYS.YOUTUBE_CHANNEL_ORDER_PREFIX}${profileKey}`,
          JSON.stringify(deduped)
        );
      } catch {
        // ignore
      }
    },
    [profileKey]
  );

  const saveGoogleWebClientId = useCallback(
    (clientId: string) => {
      const clean = clientId.trim();
      setGoogleWebClientId(clean);
      persistAuthMeta(clean, googleProfile);
    },
    [googleProfile, persistAuthMeta]
  );

  const loadYouTubeWithToken = useCallback(
    async (token: string) => {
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
        persistAuthMeta(googleWebClientId, prof);

        try {
          localStorage.setItem(
            `${STORAGE_KEYS.YOUTUBE_ACCOUNT_CACHE_PREFIX}${prof.id}`,
            JSON.stringify({ profile: prof, likedVideos: likes, playlists: pls, subscriptions: subs })
          );
        } catch {
          // ignore
        }

        setYoutubeMixLoading(true);
        fetchPersonalizedYouTubeMix(token, likes, subs, pls, [])
          .then((mix) => {
            setYoutubeRecommended(mix);
            recentMixIdsRef.current = mix.map((m) => m.id).slice(0, 80);
            try {
              localStorage.setItem(
                `${STORAGE_KEYS.YOUTUBE_MIX_CACHE_PREFIX}${prof.id}`,
                JSON.stringify(mix)
              );
            } catch {
              // ignore
            }
          })
          .catch(() => {})
          .finally(() => setYoutubeMixLoading(false));
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg === 'SESSION_EXPIRED') {
          setGoogleAccessToken(null);
          setYoutubeError('Tu sesión de Google expiró. Vuelve a iniciar sesión.');
        } else {
          setYoutubeError(msg || 'No se pudieron cargar tus datos de YouTube.');
        }
      } finally {
        setYoutubeLoading(false);
      }
    },
    [googleWebClientId, persistAuthMeta]
  );

  const signInWithGoogle = useCallback(async () => {
    setYoutubeError(null);
    try {
      const result = await requestGooglePopupToken(googleWebClientId, 'select_account');
      tokenExpiresAtRef.current = Date.now() + result.expiresIn * 1000;
      setGoogleAccessToken(result.accessToken);
      await loadYouTubeWithToken(result.accessToken);
    } catch (err) {
      setYoutubeError(err instanceof Error ? err.message : 'No se pudo iniciar sesión con Google.');
    }
  }, [googleWebClientId, loadYouTubeWithToken]);

  const getValidGoogleAccessToken = useCallback(async () => {
    if (googleAccessToken && tokenExpiresAtRef.current - Date.now() > 60_000) {
      return googleAccessToken;
    }
    if (!googleWebClientId || !googleProfile?.email) return googleAccessToken;
    try {
      const refreshed = await requestGooglePopupToken(
        googleWebClientId,
        'none',
        googleProfile.email
      );
      tokenExpiresAtRef.current = Date.now() + refreshed.expiresIn * 1000;
      setGoogleAccessToken(refreshed.accessToken);
      return refreshed.accessToken;
    } catch {
      return googleAccessToken;
    }
  }, [googleAccessToken, googleProfile?.email, googleWebClientId]);

  const refreshYouTubePreferences = useCallback(async () => {
    const token = await getValidGoogleAccessToken();
    if (!token) {
      setYoutubeError('Inicia sesión con Google para sincronizar YouTube.');
      return;
    }
    await loadYouTubeWithToken(token);
  }, [getValidGoogleAccessToken, loadYouTubeWithToken]);

  const refreshYouTubeMix = useCallback(
    async (excludeIds: string[] = []): Promise<YouTubeVideoItem[]> => {
      const activeToken = await getValidGoogleAccessToken();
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
          combinedExcludes
        );
        if (mix.length > 0) {
          setYoutubeRecommended(mix);
          recentMixIdsRef.current = Array.from(
            new Set([...mix.map((m) => m.id), ...recentMixIdsRef.current])
          ).slice(0, 90);
          if (googleProfile?.id) {
            try {
              localStorage.setItem(
                `${STORAGE_KEYS.YOUTUBE_MIX_CACHE_PREFIX}${googleProfile.id}`,
                JSON.stringify(mix)
              );
            } catch {
              // ignore
            }
          }
        }
        return mix;
      } catch {
        return [];
      } finally {
        setYoutubeMixLoading(false);
      }
    },
    [
      getValidGoogleAccessToken,
      googleProfile?.id,
      youtubeLikedVideos,
      youtubePlaylists,
      youtubeSubscriptions,
    ]
  );

  const signOutGoogle = useCallback(() => {
    tokenExpiresAtRef.current = 0;
    recentMixIdsRef.current = [];
    setGoogleAccessToken(null);
    setGoogleProfile(null);
    setYoutubeLikedVideos([]);
    setYoutubeRecommended([]);
    setYoutubePlaylists([]);
    setYoutubeSubscriptions([]);
    setYoutubeError(null);
    persistAuthMeta(googleWebClientId, null);
  }, [googleWebClientId, persistAuthMeta]);

  const updateAppPrefs = useCallback(
    (patch: Partial<AppPreferences>) => {
      setAppPrefs((prev) => {
        const next = { ...prev, ...patch };
        try {
          localStorage.setItem(
            `${STORAGE_KEYS.APP_PREFS_PREFIX}${profileKey}`,
            JSON.stringify(next)
          );
        } catch {
          // ignore
        }
        return next;
      });
    },
    [profileKey]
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

    return {
      accentColor: ACCENT_THEMES[0].color,
      secondaryAccentColor: ACCENT_THEMES[1].color,
    };
  }, [appPrefs.accentId, appPrefs.accentMode]);

  const orderedYouTubeSubscriptions = useMemo(() => {
    if (youtubeChannelOrder.length === 0) return youtubeSubscriptions;
    const orderIndex = new Map(youtubeChannelOrder.map((id, idx) => [id, idx]));
    return [...youtubeSubscriptions].sort((a, b) => {
      const idxA = orderIndex.get(a.id);
      const idxB = orderIndex.get(b.id);
      if (idxA !== undefined && idxB !== undefined) return idxA - idxB;
      if (idxA !== undefined) return -1;
      if (idxB !== undefined) return 1;
      return 0;
    });
  }, [youtubeChannelOrder, youtubeSubscriptions]);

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

  const value = useMemo<AuthContextValue>(
    () => ({
      googleWebClientId,
      googleAccessToken,
      googleProfile,
      youtubeLikedVideos,
      youtubeRecommended,
      youtubePlaylists,
      youtubeSubscriptions,
      orderedYouTubeSubscriptions,
      hiddenYouTubeChannelIds,
      youtubeChannelOrder,
      setYouTubeChannelHidden,
      setYouTubeChannelOrder,
      youtubeLoading,
      youtubeMixLoading,
      youtubeError,
      saveGoogleWebClientId,
      signInWithGoogle,
      refreshYouTubePreferences,
      refreshYouTubeMix,
      getValidGoogleAccessToken,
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
    }),
    [
      accentColor,
      appPrefs,
      closeAccountModal,
      displayName,
      getValidGoogleAccessToken,
      googleAccessToken,
      googleProfile,
      googleWebClientId,
      hiddenYouTubeChannelIds,
      isAccountModalOpen,
      openAccountModal,
      orderedYouTubeSubscriptions,
      refreshYouTubeMix,
      refreshYouTubePreferences,
      saveGoogleWebClientId,
      secondaryAccentColor,
      setYouTubeChannelHidden,
      setYouTubeChannelOrder,
      signInWithGoogle,
      signOutGoogle,
      updateAppPrefs,
      youtubeChannelOrder,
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
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider');
  return ctx;
}
