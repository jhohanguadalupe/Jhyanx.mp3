import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  Animated,
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text as NativeText,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Slider from '@react-native-community/slider';
import { Asset, requestPermissionsAsync } from 'expo-media-library';
import { LinearGradient } from 'expo-linear-gradient';
import ViewShot, { type ViewShotRef } from 'react-native-view-shot';
import { Ionicons } from '@expo/vector-icons';
import { GoogleSignInButton } from './OAuthButtons';
import { InterfaceScaledText as Text } from './InterfaceScale';
import { useAuth } from '../context/AuthContext';
import {
  buildListeningSummary,
  cleanListeningTitle,
  loadListeningSessions,
  mergeListeningSessions,
  normalizeListeningArtist,
  normalizeListeningArtists,
  saveListeningSessions,
  type ListeningSessionRecord,
  type ListeningSource,
} from '../services/listeningStats';
import {
  fetchYouTubeChannelAvatars,
  searchYouTubeArtistChannelAvatar,
} from '../services/youtubeApi';
import {
  readLocalListeningSummary,
  readYouTubeListeningSummary,
} from '../services/youtubeSummarySync';
import { resetAccountListeningSummary, syncAccountListeningSessions } from '../services/accountSync';
import { COLORS, NEON_COVER_PALETTES } from '../theme/colors';

const APP_BRAND_ICON = require('../../assets/icon.png');

type SummaryPeriod = 'month' | 'all';
type SummaryCardFormat = 'portrait' | 'story';
type SummaryTimeFormat = 'minutes' | 'hours';

interface SummaryDesignPreferences {
  customName: string;
  cardFormat: SummaryCardFormat;
  timeFormat: SummaryTimeFormat;
  topPosition: number;
  middlePosition: number;
  bottomPosition: number;
  topTone: number;
  middleTone: number;
  bottomTone: number;
}

const ARTIST_AVATAR_CACHE_KEY = '@jhyanx/summary_artist_avatars_v1';
const SUMMARY_DESIGN_STORAGE_KEY = '@jhyanx/listening/summary_design_v1';
const MONTH_MS = 30 * 24 * 60 * 60 * 1000;
const DEFAULT_SUMMARY_DESIGN: SummaryDesignPreferences = {
  customName: '',
  cardFormat: 'portrait',
  timeFormat: 'minutes',
  // Coral, wine and plum, matching the latest reference image.
  topPosition: 93,
  middlePosition: 96,
  bottomPosition: 82,
  topTone: 55,
  middleTone: 22,
  bottomTone: 25,
};

function hslToHex(hue: number, saturation: number, lightness: number): string {
  const h = ((hue % 360) + 360) % 360;
  const s = Math.min(100, Math.max(0, saturation)) / 100;
  const l = Math.min(100, Math.max(0, lightness)) / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs((h / 60) % 2 - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return `#${[r, g, b].map((component) => Math.round((component + m) * 255).toString(16).padStart(2, '0')).join('')}`;
}

function getPaletteHue(position: number): number {
  if (position <= 10) return 0;
  if (position >= 94) return 340;
  return ((position - 10) / 84) * 340;
}

function getToneLightness(tone: number): number {
  const clampedTone = Math.max(0, Math.min(100, tone));
  return clampedTone <= 50
    ? 4 + (clampedTone / 50) * 46
    : 50 + ((clampedTone - 50) / 50) * 45;
}

function getPaletteColor(position: number, tone: number): string {
  const lightness = getToneLightness(tone);
  if (position <= 10) {
    const whiteMix = 1 - position / 10;
    return hslToHex(0, 100 - whiteMix * 100, lightness + whiteMix * (100 - lightness));
  }
  if (position >= 94) {
    const blackMix = (position - 94) / 6;
    return hslToHex(340, 100, lightness * (1 - blackMix));
  }
  return hslToHex(getPaletteHue(position), 100, lightness);
}

function cleanSummaryTrackTitle(rawTitle: string, artist = ''): string {
  const title = artist ? cleanListeningTitle(rawTitle, artist) : rawTitle.trim();
  return title
    .replace(/\s*[\(\[]\s*(?:official\s*(?:music\s*)?(?:video|lyric\s*video|audio)|video\s*(?:oficial|l[ií]rico)|lyric\s*video|audio\s*oficial)\s*[\)\]]/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim() || rawTitle.trim();
}

async function downloadSummaryBlobInBrowser(imageBlob: Blob, filename: string): Promise<void> {
  if (!imageBlob.size) throw new Error('La imagen del resumen está vacía.');

  const objectUrl = URL.createObjectURL(imageBlob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}

async function inlineRemoteImagesForCanvas(element: HTMLElement): Promise<Record<string, string>> {
  const urls = Array.from(element.querySelectorAll('img'))
    .map((img) => img.currentSrc || img.getAttribute('src') || '')
    .filter((src) => /^https?:\/\//i.test(src));
  const uniqueUrls = Array.from(new Set(urls));
  const resolved: Record<string, string> = {};

  await Promise.all(
    uniqueUrls.map(async (url) => {
      try {
        const response = await fetch(url, {
          mode: 'cors',
          referrerPolicy: 'no-referrer',
          cache: 'no-store',
        });
        if (!response.ok) return;
        const blob = await response.blob();
        const dataUri = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => {
            if (typeof reader.result === 'string') resolve(reader.result);
            else reject(new Error('No se pudo leer la imagen.'));
          };
          reader.onerror = () => reject(new Error('No se pudo convertir la imagen.'));
          reader.readAsDataURL(blob);
        });
        resolved[url] = dataUri;
      } catch {
        // Leave original URL if the host refuses CORS fetch.
      }
    })
  );

  return resolved;
}

async function captureWebSummaryBlob(element: HTMLElement): Promise<Blob> {
  const html2canvas = (await import('html2canvas-pro')).default;
  const inlinedImages = await inlineRemoteImagesForCanvas(element);
  const rect = element.getBoundingClientRect();
  const targetWidth = 2160;
  const renderScale = Math.min(6, Math.max(4, targetWidth / Math.max(rect.width, 1)));
  const canvas = await html2canvas(element, {
    useCORS: true,
    allowTaint: false,
    backgroundColor: '#000000',
    scale: renderScale,
    logging: false,
    onclone: (clonedDoc) => {
      clonedDoc.querySelectorAll('img').forEach((img) => {
        const src = img.getAttribute('src') || '';
        const inlined = inlinedImages[src];
        if (inlined) {
          img.setAttribute('src', inlined);
        }
      });
    },
  });

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
          return;
        }
        reject(new Error('No se pudo generar el PNG de alta calidad.'));
      },
      'image/png',
      1
    );
  });
}

function formatListenedTime(milliseconds: number, format: SummaryTimeFormat): string {
  const minutes = Math.floor(Math.max(0, milliseconds) / 60_000);
  if (format === 'minutes') return minutes.toLocaleString('es-PE');
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (hours === 0) return `${remainingMinutes} ${remainingMinutes === 1 ? 'minuto' : 'minutos'}`;
  if (remainingMinutes === 0) return `${hours} ${hours === 1 ? 'hora' : 'horas'}`;
  return `${hours} ${hours === 1 ? 'hora' : 'horas'} y ${remainingMinutes} ${remainingMinutes === 1 ? 'minuto' : 'minutos'}`;
}

function SummaryImage({
  uri,
  style,
  onError,
}: {
  uri: string;
  style?: any;
  onError?: () => void;
}) {
  if (Platform.OS === 'web') {
    return (
      <img
        src={uri}
        alt=""
        referrerPolicy="no-referrer"
        onError={onError}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          display: 'block',
        }}
      />
    );
  }
  return <Image source={{ uri }} style={style} resizeMode="cover" onError={onError} />;
}

export function ListeningSummaryModal({
  visible,
  source,
  onClose,
}: {
  visible: boolean;
  source: ListeningSource;
  onClose: () => void;
}) {
  const {
    googleProfile,
    displayName,
    accentColor,
    youtubeSubscriptions,
    getValidGoogleAccessToken,
    requestYouTubeSummarySyncAccess,
  } = useAuth();
  const [period, setPeriod] = useState<SummaryPeriod>('all');
  const [summaryNow, setSummaryNow] = useState(0);
  const [sessions, setSessions] = useState<ListeningSessionRecord[]>([]);
  const [artistAvatars, setArtistAvatars] = useState<Record<string, string>>({});
  const [failedImageUris, setFailedImageUris] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [syncMessage, setSyncMessage] = useState('');
  const [imageSaving, setImageSaving] = useState(false);
  const [artistFramePhase, setArtistFramePhase] = useState(0);
  const [design, setDesign] = useState<SummaryDesignPreferences>(DEFAULT_SUMMARY_DESIGN);
  const [designReady, setDesignReady] = useState(false);
  const [openEditor, setOpenEditor] = useState<'colors' | 'format' | null>(null);
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [isCapturing, setIsCapturing] = useState(false);
  const [cardWidth, setCardWidth] = useState(360);
  const [colorPulse] = useState(() => new Animated.Value(0));
  const summaryCardRef = useRef<ViewShotRef>(null);
  const webCaptureRef = useRef<React.ComponentRef<typeof View>>(null);
  const isYouTubeSummary = source === 'youtube';
  const needsYouTubeLogin = isYouTubeSummary && !googleProfile?.id;
  const summary = useMemo(() => {
    const since = period === 'month' && summaryNow > 0 ? summaryNow - MONTH_MS : undefined;
    return buildListeningSummary(sessions, since);
  }, [period, sessions, summaryNow]);
  const primaryTrack = summary.topTrack;
  const palette = useMemo(() => [
    getPaletteColor(design.topPosition, design.topTone),
    getPaletteColor(design.middlePosition, design.middleTone),
    getPaletteColor(design.bottomPosition, design.bottomTone),
  ], [design.bottomPosition, design.bottomTone, design.middlePosition, design.middleTone, design.topPosition, design.topTone]);
  const rimPalette = useMemo(() => [
    getPaletteColor(design.topPosition, Math.max(58, Math.min(72, design.topTone + 22))),
    getPaletteColor(design.middlePosition, Math.max(52, Math.min(68, design.middleTone + 24))),
    getPaletteColor(design.bottomPosition, Math.max(58, Math.min(72, design.bottomTone + 22))),
  ], [design.bottomPosition, design.bottomTone, design.middlePosition, design.middleTone, design.topPosition, design.topTone]);
  const cardAspectRatio = design.cardFormat === 'portrait' ? 3 / 4 : 9 / 16;
  const isCompactCard = design.cardFormat === 'portrait';
  const cardScale = useMemo(() => Math.max(0.66, Math.min(1, cardWidth / 440)), [cardWidth]);
  const sc = useCallback((value: number) => Math.round(value * cardScale * 10) / 10, [cardScale]);
  const captureSize = design.cardFormat === 'portrait'
    ? { width: 1620, height: 2160 }
    : { width: 1620, height: 2880 };
  const displayNameForCard = design.customName.trim() || (displayName === 'Invitado' ? 'Jhyanx' : displayName);
  const topPulseColor = colorPulse.interpolate({
    inputRange: [0, 1, 2, 3, 4],
    outputRange: [palette[0], getPaletteColor(Math.max(0, design.topPosition - 2), design.topTone), palette[0], getPaletteColor(Math.min(100, design.topPosition + 2), design.topTone), palette[0]],
  });
  const middlePulseColor = colorPulse.interpolate({
    inputRange: [0, 1, 2, 3, 4],
    outputRange: [palette[1], getPaletteColor(Math.max(0, design.middlePosition - 2), design.middleTone), palette[1], getPaletteColor(Math.min(100, design.middlePosition + 2), design.middleTone), palette[1]],
  });
  const bottomPulseColor = colorPulse.interpolate({
    inputRange: [0, 1, 2, 3, 4],
    outputRange: [palette[2], getPaletteColor(Math.max(0, design.bottomPosition - 2), design.bottomTone), palette[2], getPaletteColor(Math.min(100, design.bottomPosition + 2), design.bottomTone), palette[2]],
  });
  const artistFrameColors = useMemo(
    () => Array.from(new Set([accentColor, ...NEON_COVER_PALETTES.flat()])),
    [accentColor]
  );
  const markImageFailed = useCallback((uri?: string | null) => {
    if (!uri) return;
    setFailedImageUris((current) => (current[uri] ? current : { ...current, [uri]: true }));
  }, []);
  const pickWorkingImageUri = useCallback((...candidates: Array<string | undefined | null>) => {
    for (const candidate of candidates) {
      if (candidate && !failedImageUris[candidate]) return candidate;
    }
    return undefined;
  }, [failedImageUris]);
  const topArtist = summary.topArtists[0];
  const topArtistImage = topArtist
    ? pickWorkingImageUri(artistAvatars[topArtist.name.toLocaleLowerCase()], topArtist.imageUri, primaryTrack?.imageUri)
    : pickWorkingImageUri(primaryTrack?.imageUri);

  const updateDesign = (patch: Partial<SummaryDesignPreferences>) =>
    setDesign((current) => ({ ...current, ...patch }));

  const saveDesignAndClose = () => {
    setOpenEditor(null);
  };

  const hueSlider = (value: number, onChange: (next: number) => void) => (
    <View style={styles.colorSliderWrap}>
      <LinearGradient
        colors={['#ffffff', '#ff0000', '#ff8000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#8b00ff', '#ff00ff', '#ff0055', '#000000']}
        locations={[0, 0.1, 0.22, 0.34, 0.46, 0.58, 0.7, 0.8, 0.88, 0.94, 1]}
        style={styles.hueTrack}
      />
      <Slider
        minimumValue={0}
        maximumValue={100}
        step={0.5}
        value={value}
        onValueChange={onChange}
        minimumTrackTintColor="transparent"
        maximumTrackTintColor="transparent"
        thumbTintColor="#FFFFFF"
        style={styles.hueSlider}
      />
    </View>
  );

  const toneSlider = (position: number, value: number, onChange: (next: number) => void) => (
    <View style={styles.colorSliderWrap}>
      <LinearGradient
        colors={['#000000', hslToHex(getPaletteHue(position), 100, 50), '#ffffff']}
        locations={[0, 0.5, 1]}
        style={styles.hueTrack}
      />
      <Slider
        minimumValue={0}
        maximumValue={100}
        step={1}
        value={value}
        onValueChange={onChange}
        minimumTrackTintColor="transparent"
        maximumTrackTintColor="transparent"
        thumbTintColor="#FFFFFF"
        style={styles.hueSlider}
      />
    </View>
  );

  const durationText = (milliseconds: number) => formatListenedTime(milliseconds, design.timeFormat);
  const artistListeningText = (milliseconds: number) => {
    const formattedTime = durationText(milliseconds);
    if (design.timeFormat === 'minutes') {
      const minutes = Math.floor(Math.max(0, milliseconds) / 60_000);
      return `${formattedTime} ${minutes === 1 ? 'minuto' : 'minutos'}`;
    }
    return formattedTime;
  };
  const playCountText = (count: number) => `${count} ${count === 1 ? 'vez' : 'veces'}`;

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(SUMMARY_DESIGN_STORAGE_KEY)
      .then((raw) => {
        if (!active) return;
        if (raw) {
          try {
            const saved = JSON.parse(raw) as Partial<SummaryDesignPreferences>;
            setDesign({
              ...DEFAULT_SUMMARY_DESIGN,
              ...saved,
              cardFormat: saved.cardFormat === 'story' ? 'story' : 'portrait',
              timeFormat: saved.timeFormat === 'hours' ? 'hours' : 'minutes',
              topPosition: Number.isFinite(saved.topPosition) ? Math.max(0, Math.min(100, saved.topPosition!)) : DEFAULT_SUMMARY_DESIGN.topPosition,
              middlePosition: Number.isFinite(saved.middlePosition) ? Math.max(0, Math.min(100, saved.middlePosition!)) : DEFAULT_SUMMARY_DESIGN.middlePosition,
              bottomPosition: Number.isFinite(saved.bottomPosition) ? Math.max(0, Math.min(100, saved.bottomPosition!)) : DEFAULT_SUMMARY_DESIGN.bottomPosition,
              topTone: Number.isFinite(saved.topTone) ? Math.max(0, Math.min(100, saved.topTone!)) : DEFAULT_SUMMARY_DESIGN.topTone,
              middleTone: Number.isFinite(saved.middleTone) ? Math.max(0, Math.min(100, saved.middleTone!)) : DEFAULT_SUMMARY_DESIGN.middleTone,
              bottomTone: Number.isFinite(saved.bottomTone) ? Math.max(0, Math.min(100, saved.bottomTone!)) : DEFAULT_SUMMARY_DESIGN.bottomTone,
            });
          } catch {
            setDesign(DEFAULT_SUMMARY_DESIGN);
          }
        }
      })
      .catch(() => {})
      .finally(() => { if (active) setDesignReady(true); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!designReady) return;
    void AsyncStorage.setItem(SUMMARY_DESIGN_STORAGE_KEY, JSON.stringify(design)).catch(() => {});
  }, [design, designReady]);

  useEffect(() => {
    if (!visible) return;
    colorPulse.setValue(0);
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(colorPulse, { toValue: 1, duration: 850, useNativeDriver: false }),
      Animated.timing(colorPulse, { toValue: 2, duration: 850, useNativeDriver: false }),
      Animated.timing(colorPulse, { toValue: 3, duration: 850, useNativeDriver: false }),
      Animated.timing(colorPulse, { toValue: 4, duration: 850, useNativeDriver: false }),
      Animated.timing(colorPulse, { toValue: 0, duration: 850, useNativeDriver: false }),
    ]));
    animation.start();
    return () => animation.stop();
  }, [colorPulse, visible]);

  const loadSummary = useCallback(async () => {
    if (needsYouTubeLogin) {
      setSessions([]);
      setSummaryNow(Date.now());
      setLoading(false);
      return;
    }
    setLoading(true);
    setSyncMessage('');
    try {
      const accountId = googleProfile?.id;
      let storedSessions = await loadListeningSessions(source, isYouTubeSummary ? accountId : undefined);
      if (isYouTubeSummary && accountId) {
        const guestSessions = await loadListeningSessions('youtube', 'guest');
        if (guestSessions.length > 0) {
          storedSessions = mergeListeningSessions(storedSessions, guestSessions);
          await saveListeningSessions('youtube', accountId, storedSessions);
        }
      }
      setSummaryNow(Date.now());
      setSessions(storedSessions);
      if (accountId) {
        const token = await getValidGoogleAccessToken();
        if (token && (isYouTubeSummary || Platform.OS !== 'web')) {
          try {
            storedSessions = await syncAccountListeningSessions(token, accountId, source, storedSessions);
            setSessions(storedSessions);
            setSyncMessage('Sincronizado con tu cuenta de Google');
          } catch (error) {
            setSyncMessage(error instanceof Error ? error.message : 'No se pudo sincronizar ahora.');
          }
        } else if (!token) {
          setSyncMessage('Inicia sesión de nuevo para sincronizar el resumen.');
        } else {
          setSyncMessage('El resumen de música local se sincroniza desde la app.');
        }
      }
    } catch {
      setSessions([]);
      setSyncMessage('No se pudieron cargar las estadísticas guardadas.');
    } finally {
      setLoading(false);
    }
  }, [getValidGoogleAccessToken, googleProfile?.id, isYouTubeSummary, needsYouTubeLogin, source]);

  useEffect(() => {
    if (!visible) return;
    setPeriod('all');
    void loadSummary();
  }, [loadSummary, visible]);

  useEffect(() => {
    if (!visible) return;
    const timer = setInterval(() => {
      setArtistFramePhase((phase) => (phase + 1) % artistFrameColors.length);
    }, 1800);
    return () => clearInterval(timer);
  }, [artistFrameColors.length, visible]);

  const topArtistSignature = JSON.stringify(summary.topArtists.map((artist) => artist.name));
  const topArtistNames = useMemo(() => {
    try {
      const parsed: unknown = JSON.parse(topArtistSignature);
      return Array.isArray(parsed) ? parsed.filter((name): name is string => typeof name === 'string') : [];
    } catch {
      return [];
    }
  }, [topArtistSignature]);
  useEffect(() => {
    if (!visible || needsYouTubeLogin || topArtistNames.length === 0) return;
    let active = true;
    const toNormalizedKey = (value: string) =>
      normalizeListeningArtist(value)
        .toLocaleLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]/g, '');

    const loadAvatars = async () => {
      try {
        const artists = topArtistNames;
        const cacheRaw = await AsyncStorage.getItem(ARTIST_AVATAR_CACHE_KEY);
        let cache: Record<string, string> = {};
        try {
          const parsed: unknown = cacheRaw ? JSON.parse(cacheRaw) : {};
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            cache = parsed as Record<string, string>;
          }
        } catch {
          cache = {};
        }

        const subscriptionAvatars = new Map<string, string>();
        for (const sub of youtubeSubscriptions) {
          if (!sub.thumbnailUrl) continue;
          const subKey = toNormalizedKey(sub.title);
          if (subKey && !subscriptionAvatars.has(subKey)) {
            subscriptionAvatars.set(subKey, sub.thumbnailUrl);
          }
        }

        const token = await getValidGoogleAccessToken().catch(() => null);
        const artistNamesInSession = (session: ListeningSessionRecord) =>
          normalizeListeningArtists(session.artist, session.title).map((name) => name.toLocaleLowerCase());
        const channelIds = token
          ? Array.from(new Set(
              sessions
                .filter((session) => {
                  const names = artistNamesInSession(session);
                  return names.length === 1 && artists.some((artist) => artist.toLocaleLowerCase() === names[0]);
                })
                .map((session) => session.channelId || '')
                .filter(Boolean)
            ))
          : [];
        const channelPhotos: Record<string, string> = token && channelIds.length > 0
          ? await fetchYouTubeChannelAvatars(token, channelIds).catch(() => ({} as Record<string, string>))
          : {};

        const next: Record<string, string> = {};
        for (const artistName of artists) {
          const key = artistName.toLocaleLowerCase();
          const normKey = toNormalizedKey(artistName);
          const matchingSession = sessions.find(
            (session) => {
              const names = artistNamesInSession(session);
              return names.length === 1 && names[0] === key && Boolean(session.channelId);
            }
          );
          let photo = matchingSession?.channelId ? channelPhotos[matchingSession.channelId] : undefined;
          if (!photo && normKey) {
            photo = subscriptionAvatars.get(normKey);
            if (!photo && normKey.length >= 5) {
              for (const [subKey, subPhoto] of subscriptionAvatars.entries()) {
                if (subKey.length >= 5 && (subKey.startsWith(normKey) || normKey.startsWith(subKey))) {
                  photo = subPhoto;
                  break;
                }
              }
            }
          }
          if (!photo) photo = cache[key] || (normKey ? cache[normKey] : undefined);
          if (!photo && token) {
            photo = await searchYouTubeArtistChannelAvatar(token, artistName).catch(() => null) || undefined;
          }
          if (photo) {
            next[key] = photo;
            cache[key] = photo;
            if (normKey) cache[normKey] = photo;
          }
        }
        if (!active) return;
        setArtistAvatars(next);
        await AsyncStorage.setItem(ARTIST_AVATAR_CACHE_KEY, JSON.stringify(cache)).catch(() => {});
      } catch {
        // Local cover art remains available if YouTube cannot resolve the artist photo.
      }
    };
    void loadAvatars();
    return () => { active = false; };
  }, [getValidGoogleAccessToken, needsYouTubeLogin, sessions, topArtistNames, visible, youtubeSubscriptions]);

  const syncWithGoogle = useCallback(async () => {
    const accountId = googleProfile?.id;
    if (!accountId || syncing) return;
    setSyncing(true);
    setSyncMessage('Conectando el resumen a tu cuenta…');
    try {
      if (!isYouTubeSummary && Platform.OS === 'web') {
        setSyncMessage('El resumen de música local se sincroniza desde la app.');
        return;
      }
      const token = await requestYouTubeSummarySyncAccess();
      if (!token) {
        setSyncMessage('No se concedió el permiso de sincronización. Puedes volver a intentarlo.');
        return;
      }
      let latestLocal = await loadListeningSessions(source, isYouTubeSummary ? accountId : undefined);
      try {
        const legacy = isYouTubeSummary
          ? await readYouTubeListeningSummary(token)
          : await readLocalListeningSummary(token);
        latestLocal = mergeListeningSessions(latestLocal, legacy);
      } catch {
        // Keep current records and finish with account sync if Drive import is unavailable.
      }
      const synced = await syncAccountListeningSessions(token, accountId, source, latestLocal);
      setSessions(synced);
      setSyncMessage('Sincronizado con tu cuenta de Google');
    } catch (error) {
      setSyncMessage(error instanceof Error ? error.message : 'No se pudo sincronizar.');
    } finally {
      setSyncing(false);
    }
  }, [googleProfile?.id, isYouTubeSummary, requestYouTubeSummarySyncAccess, source, syncing]);

  const confirmAndResetSummary = useCallback(async () => {
    if (resetting) return;
    setResetting(true);
    setSyncMessage('Reiniciando tu resumen…');
    try {
      const accountId = googleProfile?.id;
      const scopedAccountId = isYouTubeSummary ? accountId : undefined;
      await saveListeningSessions(source, scopedAccountId, []);
      if (accountId && (isYouTubeSummary || Platform.OS !== 'web')) {
        const token = await getValidGoogleAccessToken() || await requestYouTubeSummarySyncAccess();
        if (!token) {
          setSyncMessage('Se reinició en este dispositivo. Inicia sesión para sincronizar el reinicio.');
          setSessions([]);
          setConfirmResetOpen(false);
          return;
        }
        await resetAccountListeningSummary(token, accountId, source, Date.now());
        setSyncMessage('Resumen reiniciado y sincronizado.');
      } else {
        setSyncMessage('Resumen reiniciado en este dispositivo.');
      }
      setSessions([]);
      setConfirmResetOpen(false);
    } catch (error) {
      setSyncMessage(error instanceof Error ? error.message : 'No se pudo reiniciar el resumen.');
    } finally {
      setResetting(false);
    }
  }, [getValidGoogleAccessToken, googleProfile?.id, isYouTubeSummary, requestYouTubeSummarySyncAccess, resetting, source]);

  const saveSummaryImage = useCallback(async () => {
    if ((!summaryCardRef.current && !(Platform.OS === 'web' && webCaptureRef.current)) || imageSaving) return;
    setImageSaving(true);
    setIsCapturing(true);
    if (isEditingName) {
      setDesign((current) => ({ ...current, customName: nameDraft.trim() }));
      setIsEditingName(false);
    }
    try {
      await new Promise<void>((resolve) => setTimeout(resolve, 120));
      if (Platform.OS === 'web') {
        const hostElement = webCaptureRef.current as unknown as HTMLElement | null;
        if (!hostElement) throw new Error('No se encontró la tarjeta para exportar.');
        const imageBlob = await captureWebSummaryBlob(hostElement);
        await downloadSummaryBlobInBrowser(imageBlob, 'mi-resumen-jhyanx.png');
      } else {
        const imageUri = await summaryCardRef.current!.capture();
        const permission = await requestPermissionsAsync(true, ['photo']);
        if (!permission.granted) {
          Alert.alert('Permiso necesario', 'Permite guardar fotos para descargar tu resumen.');
          return;
        }
        await Asset.create(imageUri);
        Alert.alert('Resumen guardado', 'La imagen se guardó en la galería de tu dispositivo.');
      }
    } catch {
      Alert.alert('No se pudo guardar', 'Inténtalo otra vez cuando el resumen termine de cargar.');
    } finally {
      setIsCapturing(false);
      setImageSaving(false);
    }
  }, [imageSaving, isEditingName, nameDraft]);

  const periodLabel = period === 'month' ? 'MI ÚLTIMO MES' : 'TODO EL TIEMPO';
  const headerTitle = isYouTubeSummary ? 'Mi resumen YouTube' : 'Mi resumen';

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalSheet}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>{headerTitle}</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeButton} accessibilityLabel="Cerrar resumen">
              <Ionicons name="close" size={23} color={COLORS.text} />
            </TouchableOpacity>
          </View>

          {needsYouTubeLogin ? (
            <View style={styles.loginPanel}>
              <Ionicons name="logo-youtube" size={34} color={COLORS.red} />
              <Text style={styles.loginTitle}>Conecta tu cuenta de Google</Text>
              <Text style={styles.loginDescription}>
                Inicia sesión para abrir tu resumen de YouTube y sincronizarlo con tu cuenta.
              </Text>
              <GoogleSignInButton />
            </View>
          ) : (
            <>
              <View style={styles.periodRow}>
                {([
                  ['all', 'Todo el tiempo'],
                  ['month', 'Mi último mes'],
                ] as const).map(([value, label]) => (
                  <TouchableOpacity
                    key={value}
                    style={[styles.periodButton, period === value && { borderColor: accentColor, backgroundColor: `${accentColor}1A` }]}
                    onPress={() => setPeriod(value)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: period === value }}
                  >
                    <Text style={[styles.periodText, period === value && { color: accentColor }]}>{label}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              {googleProfile?.id ? (
                <View style={styles.syncRow}>
                  <Text style={[styles.syncText, syncMessage.includes('No se pudo') || syncMessage.includes('no autorizó') ? styles.syncError : null]} numberOfLines={2}>
                    {syncMessage || 'Este resumen se sincroniza con tu cuenta de Google.'}
                  </Text>
                  <TouchableOpacity style={[styles.syncButton, { borderColor: `${accentColor}70` }]} onPress={() => void syncWithGoogle()} disabled={syncing}>
                    {syncing ? <ActivityIndicator size="small" color={accentColor} /> : <Ionicons name="sync-outline" size={16} color={accentColor} />}
                    <Text style={[styles.syncButtonText, { color: accentColor }]}>{syncing ? '…' : 'Sincronizar'}</Text>
                  </TouchableOpacity>
                </View>
              ) : null}

              <ScrollView style={styles.contentScroll} contentContainerStyle={styles.contentScrollInner} showsVerticalScrollIndicator={false}>
                {loading ? (
                  <View style={styles.loadingPanel}>
                    <ActivityIndicator size="large" color={accentColor} />
                    <Text style={styles.loadingText}>Cargando tu resumen…</Text>
                  </View>
                ) : (
                  <View
                    ref={webCaptureRef}
                    style={styles.webCaptureWrap}
                    onLayout={(event) => {
                      const nextWidth = event.nativeEvent.layout.width;
                      if (nextWidth > 0 && Math.abs(nextWidth - cardWidth) > 1) {
                        setCardWidth(nextWidth);
                      }
                    }}
                  >
                    <ViewShot
                      ref={summaryCardRef}
                      style={[
                        styles.summaryCard,
                        { aspectRatio: cardAspectRatio },
                        isCapturing && styles.summaryCardCapturing,
                      ]}
                      options={{ ...captureSize, format: 'png', quality: 1, result: Platform.OS === 'web' ? 'data-uri' : 'tmpfile' }}
                    >
                    <View pointerEvents="none" style={styles.summaryGlowFrameOuter}>
                      <LinearGradient
                        colors={[`${rimPalette[0]}C8`, `${rimPalette[1]}B0`, `${rimPalette[2]}C8`, `${rimPalette[2]}90`]}
                        locations={[0, 0.48, 0.82, 1]}
                        style={StyleSheet.absoluteFill}
                      />
                      <View style={styles.summaryInnerSurface}>
                        <LinearGradient
                          colors={[palette[0], palette[1], palette[2], '#100911']}
                          locations={[0, 0.48, 0.82, 1]}
                          style={StyleSheet.absoluteFill}
                        />
                        {Platform.OS === 'web' ? (
                          <View
                            pointerEvents="none"
                            style={[
                              styles.summaryInnerGlowOverlay,
                              {
                                boxShadow: `inset 0 0 6px ${rimPalette[0]}B0, inset 0 0 18px ${rimPalette[1]}70, inset 0 0 38px ${rimPalette[2]}44`,
                              } as any,
                            ]}
                          />
                        ) : null}
                      </View>
                    </View>
                    <View
                      style={[
                        styles.summaryContent,
                        {
                          paddingHorizontal: sc(isCompactCard ? 16 : 20),
                          paddingTop: sc(isCompactCard ? 13 : 18),
                          paddingBottom: sc(isCompactCard ? 11 : 15),
                        },
                      ]}
                    >
                      <View style={[styles.summaryTopBlock, { gap: sc(isCompactCard ? 2 : 4) }]}>
                        <View style={styles.summaryTopline}>
                          <View style={styles.nameArea}>
                            {isEditingName ? (
                              <>
                                <TextInput
                                  value={nameDraft}
                                  onChangeText={setNameDraft}
                                  placeholder={displayNameForCard}
                                  placeholderTextColor="rgba(255,255,255,0.5)"
                                  style={[styles.nameInput, isCompactCard && styles.portraitNameInput]}
                                  maxLength={28}
                                  autoFocus
                                  returnKeyType="done"
                                  onSubmitEditing={() => { updateDesign({ customName: nameDraft.trim() }); setIsEditingName(false); }}
                                />
                                <TouchableOpacity onPress={() => { updateDesign({ customName: nameDraft.trim() }); setIsEditingName(false); }} accessibilityLabel="Guardar nombre">
                                  <Ionicons name="checkmark-circle" size={20} color={accentColor} />
                                </TouchableOpacity>
                              </>
                            ) : (
                              <>
                                <NativeText
                                  style={[
                                    styles.brandName,
                                    { fontSize: sc(isCompactCard ? 23 : 32) },
                                  ]}
                                  numberOfLines={1}
                                >
                                  {displayNameForCard}
                                </NativeText>
                                {!isCapturing ? (
                                  <TouchableOpacity
                                    onPress={() => { setNameDraft(displayNameForCard); setIsEditingName(true); }}
                                    style={styles.editNameButton}
                                    accessibilityLabel="Editar nombre del resumen"
                                  >
                                    <Ionicons name="pencil" size={13} color="rgba(255,255,255,0.8)" />
                                  </TouchableOpacity>
                                ) : null}
                              </>
                            )}
                          </View>
                          <View
                            style={[
                              styles.summaryBadge,
                              {
                                backgroundColor: `${accentColor}20`,
                                borderColor: `${accentColor}90`,
                                paddingHorizontal: sc(isCompactCard ? 10 : 12),
                                paddingVertical: sc(isCompactCard ? 4.5 : 6),
                              },
                            ]}
                          >
                            <NativeText style={[styles.summaryBadgeText, { color: accentColor, fontSize: sc(isCompactCard ? 10 : 11) }]}>MI RESUMEN</NativeText>
                          </View>
                        </View>
                        <View style={styles.totalTimeBlock}>
                          <NativeText
                            style={[
                              styles.totalTimeValue,
                              {
                                color: accentColor,
                                fontSize: sc(isCompactCard ? 18 : 24),
                                lineHeight: sc(isCompactCard ? 21 : 27),
                              },
                              isCompactCard && { fontWeight: '900' },
                            ]}
                          >
                            {durationText(summary.totalListenedMs)}{design.timeFormat === 'minutes' ? ' MINUTOS' : ''}
                          </NativeText>
                          <NativeText
                            style={[
                              styles.totalTimeLabel,
                              { fontSize: sc(isCompactCard ? 9.5 : 11.5) },
                              isCompactCard && styles.portraitSmallLabel,
                            ]}
                          >
                            {design.timeFormat === 'minutes' ? 'MINUTOS TOTALES ESCUCHADOS' : 'TIEMPO TOTAL ESCUCHADO'}
                          </NativeText>
                        </View>
                      </View>

                      <View style={[styles.divider, { marginVertical: sc(isCompactCard ? 2 : 3) }]} />
                      <View style={styles.featuredBlock}>
                        <NativeText
                          style={[
                            styles.sectionEyebrow,
                            {
                              fontSize: sc(isCompactCard ? 10.5 : 14.5),
                              marginBottom: sc(isCompactCard ? 4 : 7),
                            },
                            isCompactCard && styles.portraitTallEyebrow,
                          ]}
                        >
                          TU ARTISTA MÁS ESCUCHADO
                        </NativeText>
                        <View style={[styles.featuredArtistRow, { gap: sc(isCompactCard ? 11 : 13) }]}>
                          {topArtistImage ? (
                            <View
                              style={[
                                styles.featuredImage,
                                {
                                  width: sc(isCompactCard ? 74 : 94),
                                  height: sc(isCompactCard ? 74 : 94),
                                  borderRadius: sc(isCompactCard ? 13 : 16),
                                  borderColor: `${accentColor}B0`,
                                  overflow: 'hidden',
                                },
                              ]}
                            >
                              <SummaryImage uri={topArtistImage} style={styles.fillImage} onError={() => markImageFailed(topArtistImage)} />
                            </View>
                          ) : (
                            <View
                              style={[
                                styles.featuredImage,
                                styles.imageFallback,
                                {
                                  width: sc(isCompactCard ? 74 : 94),
                                  height: sc(isCompactCard ? 74 : 94),
                                  borderRadius: sc(isCompactCard ? 13 : 16),
                                  borderColor: `${accentColor}B0`,
                                },
                              ]}
                            >
                              <Ionicons name="person" size={sc(isCompactCard ? 26 : 36)} color="#FFFFFF" />
                            </View>
                          )}
                          <View style={styles.featuredCopy}>
                            <NativeText
                              style={[
                                styles.featuredArtistName,
                                { fontSize: sc(isCompactCard ? 20 : 24) },
                                isCompactCard && { fontWeight: '900', marginBottom: 1 },
                              ]}
                              numberOfLines={2}
                            >
                              {topArtist?.name || 'Aún sin datos'}
                            </NativeText>
                            <NativeText
                              style={[
                                styles.featuredMinutes,
                                {
                                  color: accentColor,
                                  fontSize: sc(isCompactCard ? 24 : 28),
                                  lineHeight: sc(isCompactCard ? 27 : 31),
                                },
                                isCompactCard && { fontWeight: '900' },
                              ]}
                            >
                              {durationText(topArtist?.listenedMs || 0)}
                            </NativeText>
                            <NativeText
                              style={[
                                styles.featuredMinutesLabel,
                                { fontSize: sc(isCompactCard ? 9 : 10.5) },
                                isCompactCard && { fontWeight: '700', marginTop: 1, letterSpacing: 0 },
                              ]}
                            >
                              {design.timeFormat === 'minutes' ? 'MINUTOS ESCUCHADOS' : 'TIEMPO ESCUCHADO'}
                            </NativeText>
                          </View>
                        </View>
                      </View>

                      <View style={[styles.divider, { marginVertical: sc(isCompactCard ? 2 : 3) }]} />
                      <View style={[styles.summaryColumns, { gap: sc(isCompactCard ? 8 : 10) }]}>
                        <View style={[styles.summaryColumn, { gap: sc(isCompactCard ? 4 : 6) }]}>
                          <NativeText
                            style={[
                              styles.columnTitle,
                              isCompactCard
                                ? [styles.portraitColumnTitle, { fontSize: sc(9.2), lineHeight: sc(12), minHeight: sc(24), marginBottom: sc(1) }]
                                : { fontSize: sc(12), lineHeight: sc(15), minHeight: sc(30), marginBottom: sc(2) },
                            ]}
                          >
                            TUS 5 ARTISTAS MÁS ESCUCHADOS
                          </NativeText>
                          {summary.topArtists.length > 0 ? summary.topArtists.map((artist, index) => {
                            const image = pickWorkingImageUri(artistAvatars[artist.name.toLocaleLowerCase()], artist.imageUri);
                            return (
                              <View
                                key={`${artist.name}-${index}`}
                                style={[
                                  styles.summaryListRow,
                                  { minHeight: sc(isCompactCard ? 25 : 34), gap: sc(isCompactCard ? 6 : 7) },
                                ]}
                              >
                                <View
                                  style={[
                                    styles.artistAvatarFrame,
                                    {
                                      width: sc(isCompactCard ? 24 : 32),
                                      height: sc(isCompactCard ? 24 : 32),
                                      borderRadius: sc(isCompactCard ? 6 : 7),
                                      borderColor: artistFrameColors[(artistFramePhase + index) % artistFrameColors.length],
                                    },
                                  ]}
                                >
                                  {image ? <SummaryImage uri={image} style={styles.artistAvatarImage} onError={() => markImageFailed(image)} /> : <Ionicons name="person" size={sc(11)} color="#FFFFFF" />}
                                </View>
                                <View style={[styles.summaryInlineTextRow, { gap: sc(isCompactCard ? 4 : 5) }]}>
                                  <NativeText
                                    style={[
                                      styles.summaryListName,
                                      { fontSize: sc(isCompactCard ? 10 : 12), lineHeight: sc(isCompactCard ? 12 : 14) },
                                      isCompactCard && { fontWeight: '700' },
                                    ]}
                                    numberOfLines={1}
                                  >
                                    {artist.name}
                                  </NativeText>
                                  <View style={[styles.summaryInlineMetaBox, isCompactCard && styles.portraitSummaryInlineMetaBox]}>
                                    <NativeText
                                      allowFontScaling={false}
                                      numberOfLines={1}
                                      style={[
                                        styles.summaryListMeta,
                                        styles.summaryInlineMeta,
                                        { fontSize: sc(isCompactCard ? 8.8 : 10), lineHeight: sc(isCompactCard ? 11 : 12.5) },
                                        isCompactCard && styles.portraitSummaryInlineMeta,
                                      ]}
                                    >
                                      {isCompactCard ? `• ${artistListeningText(artist.listenedMs)}` : artistListeningText(artist.listenedMs)}
                                    </NativeText>
                                  </View>
                                </View>
                              </View>
                            );
                          }) : <NativeText style={styles.emptyCardText}>Aún sin datos</NativeText>}
                        </View>
                        <View style={styles.columnDivider} />
                        <View style={[styles.summaryColumn, { gap: sc(isCompactCard ? 4 : 6) }]}>
                          <NativeText
                            style={[
                              styles.columnTitle,
                              isCompactCard
                                ? [styles.portraitColumnTitle, { fontSize: sc(9.2), lineHeight: sc(12), minHeight: sc(24), marginBottom: sc(1) }]
                                : { fontSize: sc(12), lineHeight: sc(15), minHeight: sc(30), marginBottom: sc(2) },
                            ]}
                          >
                            TUS 5 CANCIONES MÁS ESCUCHADAS
                          </NativeText>
                          {summary.topTracks.length > 0 ? summary.topTracks.map((track, index) => {
                            const trackImage = pickWorkingImageUri(track.imageUri);
                            return (
                            <View
                              key={`${track.id}-${index}`}
                              style={[
                                styles.summaryListRow,
                                { minHeight: sc(isCompactCard ? 25 : 34), gap: sc(isCompactCard ? 6 : 7) },
                              ]}
                            >
                              <View
                                style={[
                                  styles.artistAvatarFrame,
                                  {
                                    width: sc(isCompactCard ? 24 : 32),
                                    height: sc(isCompactCard ? 24 : 32),
                                    borderRadius: sc(isCompactCard ? 6 : 7),
                                    borderColor: artistFrameColors[(artistFramePhase + index + 2) % artistFrameColors.length],
                                  },
                                ]}
                              >
                                {trackImage ? <SummaryImage uri={trackImage} style={styles.artistAvatarImage} onError={() => markImageFailed(trackImage)} /> : <Ionicons name="musical-notes" size={sc(11)} color="#FFFFFF" />}
                              </View>
                              <View style={styles.summaryTrackNameWrap}>
                                <View style={[styles.summaryInlineTextRow, { gap: sc(isCompactCard ? 4 : 5) }]}>
                                  <NativeText
                                    style={[
                                      styles.summaryListName,
                                      { fontSize: sc(isCompactCard ? 10 : 12), lineHeight: sc(isCompactCard ? 12 : 14) },
                                      isCompactCard && { fontWeight: '700' },
                                    ]}
                                    numberOfLines={1}
                                  >
                                    {cleanSummaryTrackTitle(track.title, track.artist)}
                                  </NativeText>
                                  <View style={[styles.summaryInlineMetaBox, isCompactCard && styles.portraitSummaryInlineMetaBox]}>
                                    <NativeText
                                      allowFontScaling={false}
                                      numberOfLines={1}
                                      style={[
                                        styles.summaryListMeta,
                                        styles.summaryInlineMeta,
                                        { fontSize: sc(isCompactCard ? 8.8 : 10), lineHeight: sc(isCompactCard ? 11 : 12.5) },
                                        isCompactCard && styles.portraitSummaryInlineMeta,
                                      ]}
                                    >
                                      {isCompactCard ? `• ${playCountText(track.playCount)}` : playCountText(track.playCount)}
                                    </NativeText>
                                  </View>
                                </View>
                                <NativeText
                                  style={[
                                    styles.summaryListMeta,
                                    { fontSize: sc(isCompactCard ? 8.5 : 10), lineHeight: sc(isCompactCard ? 10.5 : 12.5) },
                                  ]}
                                  numberOfLines={1}
                                >
                                  {track.artist}
                                </NativeText>
                              </View>
                            </View>
                            );
                          }) : <NativeText style={styles.emptyCardText}>Aún sin datos</NativeText>}
                        </View>
                      </View>

                      <View style={[styles.divider, { marginVertical: sc(isCompactCard ? 2 : 3) }]} />
                      <View style={styles.featuredBlock}>
                        <NativeText
                          style={[
                            styles.sectionEyebrow,
                            {
                              fontSize: sc(isCompactCard ? 10.5 : 14.5),
                              marginBottom: sc(isCompactCard ? 4 : 7),
                            },
                            isCompactCard && styles.portraitTallEyebrow,
                          ]}
                        >
                          TU CANCIÓN MÁS ESCUCHADA
                        </NativeText>
                        {primaryTrack ? (
                          <View style={[styles.featuredTrackRow, { gap: sc(isCompactCard ? 10 : 13) }]}>
                            {pickWorkingImageUri(primaryTrack.imageUri) ? (
                              <View
                                style={[
                                  styles.trackImage,
                                  {
                                    width: sc(isCompactCard ? 60 : 80),
                                    height: sc(isCompactCard ? 60 : 80),
                                    borderRadius: sc(isCompactCard ? 11 : 14),
                                    borderColor: accentColor,
                                    borderWidth: 1.5,
                                    overflow: 'hidden',
                                  },
                                ]}
                              >
                                <SummaryImage uri={pickWorkingImageUri(primaryTrack.imageUri)!} style={styles.fillImage} onError={() => markImageFailed(pickWorkingImageUri(primaryTrack.imageUri))} />
                              </View>
                            ) : (
                              <View
                                style={[
                                  styles.trackImage,
                                  styles.imageFallback,
                                  {
                                    width: sc(isCompactCard ? 60 : 80),
                                    height: sc(isCompactCard ? 60 : 80),
                                    borderRadius: sc(isCompactCard ? 11 : 14),
                                  },
                                ]}
                              >
                                <Ionicons name={isYouTubeSummary ? 'logo-youtube' : 'musical-notes'} size={sc(24)} color="#FFFFFF" />
                              </View>
                            )}
                            <View style={styles.trackCopy}>
                              <NativeText
                                style={[
                                  styles.trackTitle,
                                  { fontSize: sc(isCompactCard ? 14 : 16.5), lineHeight: sc(isCompactCard ? 17 : 19.5) },
                                  isCompactCard && { fontWeight: '800' },
                                ]}
                                numberOfLines={2}
                              >
                                {cleanSummaryTrackTitle(primaryTrack.title, primaryTrack.artist)}
                              </NativeText>
                              <NativeText
                                style={[
                                  styles.trackArtist,
                                  { fontSize: sc(isCompactCard ? 10.5 : 12.5), marginTop: isCompactCard ? 1 : 2 },
                                ]}
                                numberOfLines={1}
                              >
                                {primaryTrack.artist || (isYouTubeSummary ? 'YouTube' : 'Biblioteca local')}
                              </NativeText>
                              <View
                                style={[
                                  styles.trackRankBadge,
                                  {
                                    backgroundColor: `${accentColor}30`,
                                    paddingHorizontal: sc(isCompactCard ? 8 : 10),
                                    paddingVertical: sc(isCompactCard ? 3.5 : 4),
                                    marginTop: sc(isCompactCard ? 4 : 5),
                                  },
                                ]}
                              >
                                <NativeText style={[styles.trackRankText, { color: accentColor, fontSize: sc(isCompactCard ? 8.5 : 9.5) }]}>CANCIÓN N.º 1</NativeText>
                              </View>
                            </View>
                            <View
                              style={[
                                styles.brandPill,
                                {
                                  backgroundColor: `${accentColor}1E`,
                                  borderColor: `${accentColor}75`,
                                  paddingHorizontal: sc(isCompactCard ? 6.5 : 8),
                                  paddingVertical: sc(isCompactCard ? 3.5 : 4.5),
                                  gap: sc(isCompactCard ? 4 : 5),
                                },
                              ]}
                            >
                              <Image
                                source={APP_BRAND_ICON}
                                style={{
                                  width: sc(isCompactCard ? 12 : 15),
                                  height: sc(isCompactCard ? 12 : 15),
                                  borderRadius: sc(isCompactCard ? 3 : 4),
                                }}
                                resizeMode="cover"
                              />
                              <NativeText style={[styles.brandPillText, { color: accentColor, fontSize: sc(isCompactCard ? 7.2 : 8.5) }]}>JHYANX.MP3</NativeText>
                            </View>
                          </View>
                        ) : <NativeText style={styles.emptyCardText}>Aún no hay canciones escuchadas.</NativeText>}
                      </View>

                      <View style={[styles.footerBlock, isCompactCard && styles.portraitFooterBlock]}>
                        <View style={[styles.divider, { marginVertical: sc(isCompactCard ? 2 : 3) }]} />
                        <NativeText style={[styles.summaryFooter, { fontSize: sc(isCompactCard ? 9 : 10) }]}>TU MÚSICA, TU HISTORIA · JHYANX.MP3</NativeText>
                        <NativeText
                          style={[
                            styles.periodStamp,
                            !isCompactCard && styles.storyPeriodStamp,
                            { fontSize: sc(isCompactCard ? 8.5 : 11.5), marginTop: sc(isCompactCard ? 2 : 4) },
                          ]}
                        >
                          {periodLabel}
                        </NativeText>
                      </View>
                    </View>
                    </ViewShot>
                  </View>
                )}

                {!loading ? (
                  <View style={styles.designEditors}>
                    <TouchableOpacity style={styles.editorHeader} onPress={() => setOpenEditor(openEditor === 'colors' ? null : 'colors')}>
                      <Text style={styles.editorTitle}>EDITAR COLORES</Text>
                      <Ionicons name={openEditor === 'colors' ? 'chevron-up' : 'chevron-down'} size={18} color={accentColor} />
                    </TouchableOpacity>
                    {openEditor === 'colors' ? (
                      <View style={styles.editorPanel}>
                        {([
                          ['Arriba', 'topPosition', 'topTone'],
                          ['Medio', 'middlePosition', 'middleTone'],
                          ['Abajo', 'bottomPosition', 'bottomTone'],
                        ] as const).map(([label, positionKey, toneKey]) => (
                          <View key={positionKey} style={styles.colorPair}>
                            <Text style={styles.controlLabel}>{label} · Color</Text>
                            {hueSlider(design[positionKey], (value) => updateDesign({ [positionKey]: value }))}
                            <Text style={styles.controlLabel}>Contraste · {Math.round(design[toneKey])}%</Text>
                            {toneSlider(
                              design[positionKey],
                              design[toneKey],
                              (value) => updateDesign({ [toneKey]: value }),
                            )}
                          </View>
                        ))}
                        <TouchableOpacity style={[styles.saveEditorButton, { backgroundColor: accentColor }]} onPress={saveDesignAndClose}>
                          <Text style={styles.saveEditorText}>Guardar</Text>
                        </TouchableOpacity>
                      </View>
                    ) : null}

                    <TouchableOpacity style={styles.editorHeader} onPress={() => setOpenEditor(openEditor === 'format' ? null : 'format')}>
                      <Text style={styles.editorTitle}>FORMATO DE TARJETA</Text>
                      <Ionicons name={openEditor === 'format' ? 'chevron-up' : 'chevron-down'} size={18} color={accentColor} />
                    </TouchableOpacity>
                    {openEditor === 'format' ? (
                      <View style={styles.editorPanel}>
                        <View style={styles.formatOptions}>
                          {([
                            ['portrait', '3:4'],
                            ['story', '9:16'],
                          ] as const).map(([format, label]) => (
                            <TouchableOpacity
                              key={format}
                              style={[styles.formatOption, design.cardFormat === format && { borderColor: accentColor, backgroundColor: `${accentColor}20` }]}
                              onPress={() => updateDesign({ cardFormat: format })}
                              accessibilityRole="radio"
                              accessibilityState={{ selected: design.cardFormat === format }}
                            >
                              <Text style={[styles.formatOptionText, design.cardFormat === format && { color: accentColor }]}>{label}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                        <Text style={styles.controlLabel}>Mostrar tiempo como</Text>
                        <View style={styles.formatOptions}>
                          {([
                            ['minutes', 'Minutos'],
                            ['hours', 'Horas y minutos'],
                          ] as const).map(([format, label]) => (
                            <TouchableOpacity
                              key={format}
                              style={[styles.formatOption, design.timeFormat === format && { borderColor: accentColor, backgroundColor: `${accentColor}20` }]}
                              onPress={() => updateDesign({ timeFormat: format })}
                              accessibilityRole="radio"
                              accessibilityState={{ selected: design.timeFormat === format }}
                            >
                              <Text style={[styles.formatOptionText, design.timeFormat === format && { color: accentColor }]}>{label}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                        <TouchableOpacity style={[styles.saveEditorButton, { backgroundColor: accentColor }]} onPress={saveDesignAndClose}>
                          <Text style={styles.saveEditorText}>Guardar</Text>
                        </TouchableOpacity>
                      </View>
                    ) : null}

                  </View>
                ) : null}
              </ScrollView>

              <TouchableOpacity style={[styles.downloadButton, { backgroundColor: accentColor }]} onPress={() => void saveSummaryImage()} disabled={loading || imageSaving || resetting}>
                {imageSaving ? <ActivityIndicator size="small" color="#061015" /> : <Ionicons name="download-outline" size={18} color="#061015" />}
                <Text style={styles.downloadButtonText}>{imageSaving ? 'Guardando…' : 'Descargar imagen'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.resetSummaryButton}
                onPress={() => setConfirmResetOpen(true)}
                disabled={loading || imageSaving || resetting}
                accessibilityRole="button"
                accessibilityLabel="Reiniciar resumen"
              >
                <Ionicons name="refresh-outline" size={16} color={COLORS.red} />
                <Text style={styles.resetSummaryButtonText}>Reiniciar resumen</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>

      {confirmResetOpen ? (
        <View style={styles.confirmOverlay}>
          <View style={styles.confirmCard}>
            <Text style={styles.confirmTitle}>Reiniciar resumen</Text>
            <Text style={styles.confirmMessage}>
              ¿Estás seguro de que quieres reiniciar tu resumen?
            </Text>
            <View style={styles.confirmActions}>
              <TouchableOpacity
                style={styles.confirmNoButton}
                onPress={() => setConfirmResetOpen(false)}
                disabled={resetting}
                accessibilityRole="button"
              >
                <Text style={styles.confirmNoText}>No</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.confirmYesButton}
                onPress={() => void confirmAndResetSummary()}
                disabled={resetting}
                accessibilityRole="button"
              >
                {resetting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.confirmYesText}>Sí</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.82)', justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 24 },
  modalSheet: { flex: 1, maxHeight: '100%', backgroundColor: COLORS.surface, borderRadius: 22, overflow: 'hidden', borderWidth: 1, borderColor: COLORS.border, paddingTop: 16, paddingHorizontal: 14, paddingBottom: 14 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  modalTitle: { color: COLORS.text, fontSize: 18, fontWeight: '800' },
  closeButton: { padding: 5 },
  periodRow: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  periodButton: { flex: 1, minHeight: 38, borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, backgroundColor: COLORS.bgElevated, justifyContent: 'center', alignItems: 'center' },
  periodText: { color: COLORS.textSecondary, fontSize: 12, fontWeight: '700' },
  syncRow: { minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 7 },
  syncText: { flex: 1, color: COLORS.textMuted, fontSize: 10.5, lineHeight: 14 },
  syncError: { color: COLORS.red },
  syncButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 7, borderWidth: 1, borderRadius: 10, backgroundColor: COLORS.bgElevated },
  syncButtonText: { fontSize: 10.5, fontWeight: '700' },
  contentScroll: { flex: 1 },
  contentScrollInner: { alignItems: 'center', paddingBottom: 10 },
  loadingPanel: { minHeight: 220, justifyContent: 'center', alignItems: 'center', gap: 12 },
  loadingText: { color: COLORS.textSecondary, fontSize: 13 },
  webCaptureWrap: { width: '100%', maxWidth: 460 },
  summaryCard: { width: '100%', maxWidth: 460, overflow: 'hidden', backgroundColor: 'transparent', borderRadius: 24 },
  summaryCardCapturing: { backgroundColor: '#000000', borderRadius: 0 },
  summaryGlowFrameOuter: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 24, overflow: 'hidden' },
  summaryInnerSurface: { position: 'absolute', top: 1, left: 1, right: 1, bottom: 1, borderRadius: 23, overflow: 'hidden' },
  summaryInnerGlowOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 23 },
  colorPulseWash: { position: 'absolute', top: 0, left: 0, right: 0, height: '35%' },
  colorPulseWashMiddle: { position: 'absolute', top: '32%', left: 0, right: 0, height: '36%' },
  colorPulseWashBottom: { position: 'absolute', bottom: 0, left: 0, right: 0, height: '35%' },
  summaryContent: { flex: 1, paddingHorizontal: 22, paddingTop: 22, paddingBottom: 18, justifyContent: 'space-between', gap: 0 },
  portraitSummaryContent: { paddingHorizontal: 18, paddingTop: 18, paddingBottom: 14, justifyContent: 'space-between', gap: 0 },
  summaryTopBlock: { gap: 4 },
  summaryTopline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  nameArea: { flexDirection: 'row', alignItems: 'center', flex: 1, gap: 7, minWidth: 0 },
  brandName: { color: '#FFFFFF', fontSize: 35, fontWeight: '900', fontStyle: 'italic', letterSpacing: 0.5, flexShrink: 1, paddingRight: 4, textShadowColor: '#000000', textShadowOffset: { width: 1.5, height: 1.5 }, textShadowRadius: 3 },
  portraitBrandName: { fontSize: 25, fontWeight: '900', fontStyle: 'italic', letterSpacing: 0.4, paddingRight: 4, textShadowColor: '#000000', textShadowOffset: { width: 1.5, height: 1.5 }, textShadowRadius: 3 },
  editNameButton: { padding: 4, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.25)' },
  nameInput: { minWidth: 80, flex: 1, color: '#FFFFFF', fontSize: 18, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)', backgroundColor: 'rgba(0,0,0,0.28)' },
  summaryBadge: { paddingHorizontal: 14, paddingVertical: 7, borderWidth: 1, borderRadius: 20 },
  summaryBadgeText: { fontSize: 12, fontWeight: '700', letterSpacing: 0.4 },
  totalTimeBlock: { marginTop: 2 },
  totalTimeValue: { fontSize: 25.5, lineHeight: 29, fontWeight: '700' },
  totalTimeLabel: { color: 'rgba(255,255,255,0.86)', fontSize: 12.5, fontWeight: '500', letterSpacing: 0.35 },
  portraitTotalTime: { fontSize: 19, lineHeight: 22, fontWeight: '900' },
  portraitSmallLabel: { fontSize: 9.9, fontWeight: '700', letterSpacing: 0.2, marginTop: 1, transform: [{ scaleY: 1.15 }] },
  divider: { height: 1, backgroundColor: 'rgba(255,255,255,0.24)', marginVertical: 4 },
  compactDivider: { marginVertical: 2 },
  portraitDivider: { marginVertical: 2 },
  sectionEyebrow: { color: 'rgba(255,255,255,0.9)', fontSize: 15.5, fontWeight: '500', letterSpacing: 0.55, marginBottom: 9 },
  compactEyebrow: { fontSize: 10, marginBottom: 4, letterSpacing: 0.1 },
  portraitEyebrow: { fontSize: 11, fontWeight: '800', marginBottom: 6, letterSpacing: 0.25 },
  portraitTallEyebrow: { fontSize: 11.5, transform: [{ scaleY: 1.15 }] },
  featuredBlock: { gap: 2 },
  featuredArtistRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  compactFeaturedArtist: { gap: 12 },
  featuredImage: { width: 102, height: 102, borderRadius: 18, borderWidth: 1, backgroundColor: 'rgba(0,0,0,0.35)' },
  compactFeaturedImage: { width: 88, height: 88, borderRadius: 15 },
  fillImage: { width: '100%', height: '100%' },
  imageFallback: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.bgElevated },
  featuredCopy: { flex: 1, justifyContent: 'center' },
  featuredArtistName: { color: '#FFFFFF', fontSize: 26, fontWeight: '700', marginBottom: 2 },
  portraitFeatureName: { fontSize: 22, fontWeight: '900', marginBottom: 1 },
  featuredMinutes: { fontSize: 30, lineHeight: 33, fontWeight: '700' },
  portraitMinutes: { fontSize: 26, lineHeight: 29, fontWeight: '900' },
  featuredMinutesLabel: { color: 'rgba(255,255,255,0.84)', fontSize: 11, fontWeight: '500', marginTop: 2, letterSpacing: 0.3 },
  portraitDurationLabel: { fontSize: 9.5, fontWeight: '700', marginTop: 1, letterSpacing: 0 },
  artistAvatarFrame: { width: 35, height: 35, borderRadius: 8, borderWidth: 1.5, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  artistAvatarImage: { width: '100%', height: '100%', borderRadius: 6 },
  summaryColumns: { flexDirection: 'row', alignItems: 'stretch', gap: 10 },
  compactSummaryColumns: { gap: 8 },
  summaryColumn: { flex: 1, minWidth: 0, gap: 7 },
  columnDivider: { width: 1, backgroundColor: 'rgba(255,255,255,0.22)', marginVertical: 2 },
  columnTitle: { color: 'rgba(255,255,255,0.88)', fontSize: 12.8, lineHeight: 16.5, minHeight: 33, fontWeight: '500', letterSpacing: 0.2, marginBottom: 3 },
  portraitColumnTitle: { fontSize: 9.5, lineHeight: 12.5, minHeight: 15, fontWeight: '800', letterSpacing: 0.15, marginBottom: 2, transform: [{ scaleY: 1.15 }] },
  summaryListRow: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 8 },
  compactSummaryListRow: { minHeight: 26, gap: 6 },
  compactAvatarFrame: { width: 26, height: 26, borderRadius: 6, borderWidth: 1.4 },
  summaryInlineTextRow: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 5 },
  compactInlineTextRow: { gap: 4 },
  summaryListName: { flexShrink: 1, flexGrow: 0, minWidth: 0, color: '#FFFFFF', fontSize: 12.5, lineHeight: 15, fontWeight: '600' },
  portraitSummaryListName: { fontSize: 10.5, lineHeight: 13, fontWeight: '700' },
  summaryListMeta: { color: 'rgba(255,255,255,0.8)', fontSize: 10.5, lineHeight: 13, fontWeight: '400' },
  summaryInlineMetaBox: { flexShrink: 0, flexGrow: 0, paddingRight: 2 },
  portraitSummaryInlineMetaBox: { paddingRight: 1 },
  summaryInlineMeta: { flexShrink: 0, includeFontPadding: false, paddingRight: 2 },
  portraitSummaryInlineMeta: { paddingRight: 1 },
  portraitSummaryMeta: { fontSize: 9.5, lineHeight: 12 },
  summaryTrackNameWrap: { flex: 1, minWidth: 0, gap: 1 },
  emptyCardText: { color: 'rgba(255,255,255,0.72)', fontSize: 11, lineHeight: 14, paddingVertical: 5 },
  featuredTrackRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  compactFeaturedTrack: { gap: 10 },
  trackImage: { width: 86, height: 86, borderRadius: 15, backgroundColor: COLORS.bgElevated },
  portraitTrackImage: { width: 68, height: 68, borderRadius: 12 },
  trackCopy: { flex: 1, alignItems: 'flex-start' },
  topTrackCopy: { flex: 1, minWidth: 0 },
  topTrackArtist: { marginTop: 0, fontSize: 11 },
  trackTitle: { color: '#FFFFFF', fontSize: 17.5, lineHeight: 21, fontWeight: '600' },
  portraitTrackTitle: { fontSize: 15, lineHeight: 18, fontWeight: '800' },
  trackArtist: { color: 'rgba(255,255,255,0.82)', fontSize: 13, fontWeight: '400', marginTop: 2 },
  portraitTrackArtist: { fontSize: 11, marginTop: 1 },
  trackRankBadge: { paddingHorizontal: 11, paddingVertical: 5, borderRadius: 18, marginTop: 7 },
  trackRankText: { fontSize: 10, fontWeight: '700', letterSpacing: 0.3 },
  brandPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-end',
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    flexShrink: 0,
  },
  portraitBrandPill: {
    alignSelf: 'flex-end',
    paddingHorizontal: 7,
    paddingVertical: 4,
    gap: 4,
  },
  brandPillIcon: { width: 16, height: 16, borderRadius: 4 },
  portraitBrandPillIcon: { width: 13, height: 13, borderRadius: 3 },
  brandPillText: { fontSize: 9, fontWeight: '900', letterSpacing: 0.8 },
  portraitBrandPillText: { fontSize: 7.5, letterSpacing: 0.6 },
  footerBlock: { marginTop: 2 },
  portraitFooterBlock: { marginTop: 0 },
  summaryFooter: { color: 'rgba(255,255,255,0.82)', fontSize: 10.5, fontWeight: '500', textAlign: 'center', letterSpacing: 0.45 },
  periodStamp: { color: 'rgba(255,255,255,0.74)', fontSize: 9.5, fontWeight: '800', textAlign: 'center', marginTop: 4, letterSpacing: 1.1 },
  storyPeriodStamp: { color: 'rgba(255,255,255,0.9)', fontSize: 12.5, fontWeight: '500', letterSpacing: 1.4, marginTop: 5 },
  designEditors: { width: '100%', maxWidth: 460, gap: 7, marginTop: 12 },
  editorHeader: { minHeight: 43, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14, borderRadius: 13, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.bgElevated },
  editorTitle: { color: COLORS.text, fontSize: 12, fontWeight: '900', letterSpacing: 0.5 },
  editorPanel: { padding: 12, borderRadius: 14, backgroundColor: COLORS.bgElevated, borderWidth: 1, borderColor: COLORS.border, gap: 8 },
  colorPair: { gap: 2, marginBottom: 3 },
  controlLabel: { color: COLORS.textSecondary, fontSize: 11, fontWeight: '700', marginTop: 3 },
  colorSliderWrap: { height: 30, justifyContent: 'center', marginVertical: 1 },
  hueTrack: { position: 'absolute', left: 10, right: 10, height: 12, borderRadius: 8 },
  hueSlider: { width: '100%', height: 30 },
  toneSlider: { width: '100%', height: 28 },
  portraitNameInput: { fontSize: 15 },
  saveEditorButton: { minHeight: 38, justifyContent: 'center', alignItems: 'center', borderRadius: 11, marginTop: 3 },
  saveEditorText: { color: '#061015', fontWeight: '900', fontSize: 12 },
  formatOptions: { flexDirection: 'row', gap: 7 },
  formatOption: { minHeight: 37, flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 8, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  formatOptionText: { color: COLORS.textSecondary, fontSize: 11, fontWeight: '800' },
  downloadButton: { minHeight: 46, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 7, borderRadius: 14, marginTop: 8 },
  downloadButtonText: { color: '#061015', fontSize: 14, fontWeight: '900' },
  resetSummaryButton: {
    minHeight: 38,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    borderRadius: 12,
    marginTop: 7,
    borderWidth: 1,
    borderColor: 'rgba(255, 79, 109, 0.38)',
    backgroundColor: 'rgba(255, 79, 109, 0.08)',
  },
  resetSummaryButtonText: { color: COLORS.red, fontSize: 12.5, fontWeight: '800' },
  confirmOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 22,
  },
  confirmCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: COLORS.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
    gap: 12,
  },
  confirmTitle: { color: COLORS.text, fontSize: 16, fontWeight: '800', textAlign: 'center' },
  confirmMessage: { color: COLORS.textSecondary, fontSize: 13.5, lineHeight: 19, textAlign: 'center' },
  confirmActions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  confirmNoButton: {
    flex: 1,
    minHeight: 40,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bgElevated,
    justifyContent: 'center',
    alignItems: 'center',
  },
  confirmNoText: { color: COLORS.text, fontSize: 13, fontWeight: '800' },
  confirmYesButton: {
    flex: 1,
    minHeight: 40,
    borderRadius: 12,
    backgroundColor: COLORS.red,
    justifyContent: 'center',
    alignItems: 'center',
  },
  confirmYesText: { color: '#FFFFFF', fontSize: 13, fontWeight: '900' },
  loginPanel: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 20, backgroundColor: COLORS.bgElevated, borderRadius: 18 },
  loginTitle: { color: COLORS.text, fontSize: 19, fontWeight: '800', textAlign: 'center' },
  loginDescription: { color: COLORS.textSecondary, fontSize: 13, lineHeight: 19, textAlign: 'center', marginBottom: 4 },
});
