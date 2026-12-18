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
  loadListeningSessions,
  mergeListeningSessions,
  normalizeListeningArtists,
  saveListeningSessions,
  type ListeningSessionRecord,
  type ListeningSource,
} from '../services/listeningStats';
import {
  fetchYouTubeChannelAvatars,
  searchYouTubeArtistChannelAvatar,
} from '../services/youtubeApi';
import { syncYouTubeListeningSummary } from '../services/youtubeSummarySync';
import { COLORS, NEON_COVER_PALETTES } from '../theme/colors';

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

const DRIVE_SCOPE_GRANTED_PREFIX = '@jhyanx/youtube_summary_drive_scope_v1_';
const ARTIST_AVATAR_CACHE_KEY = '@jhyanx/summary_artist_avatars_v1';
const SUMMARY_DESIGN_STORAGE_KEY = '@jhyanx/listening/summary_design_v1';
const MONTH_MS = 30 * 24 * 60 * 60 * 1000;
const DEFAULT_SUMMARY_DESIGN: SummaryDesignPreferences = {
  customName: '',
  cardFormat: 'story',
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

function formatListenedTime(milliseconds: number, format: SummaryTimeFormat): string {
  const minutes = Math.floor(Math.max(0, milliseconds) / 60_000);
  if (format === 'minutes') return minutes.toLocaleString('es-PE');
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (hours === 0) return `${remainingMinutes} ${remainingMinutes === 1 ? 'minuto' : 'minutos'}`;
  if (remainingMinutes === 0) return `${hours} ${hours === 1 ? 'hora' : 'horas'}`;
  return `${hours} ${hours === 1 ? 'hora' : 'horas'} y ${remainingMinutes} ${remainingMinutes === 1 ? 'minuto' : 'minutos'}`;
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
    getValidGoogleAccessToken,
    requestYouTubeSummarySyncAccess,
  } = useAuth();
  const [period, setPeriod] = useState<SummaryPeriod>('month');
  const [summaryNow, setSummaryNow] = useState(0);
  const [sessions, setSessions] = useState<ListeningSessionRecord[]>([]);
  const [artistAvatars, setArtistAvatars] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState('');
  const [imageSaving, setImageSaving] = useState(false);
  const [artistFramePhase, setArtistFramePhase] = useState(0);
  const [design, setDesign] = useState<SummaryDesignPreferences>(DEFAULT_SUMMARY_DESIGN);
  const [designReady, setDesignReady] = useState(false);
  const [openEditor, setOpenEditor] = useState<'colors' | 'format' | null>(null);
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [isCapturing, setIsCapturing] = useState(false);
  const [colorPulse] = useState(() => new Animated.Value(0));
  const summaryCardRef = useRef<ViewShotRef>(null);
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
  const cardAspectRatio = design.cardFormat === 'portrait' ? 3 / 4 : 9 / 16;
  const isCompactCard = design.cardFormat === 'portrait';
  const captureSize = design.cardFormat === 'portrait'
    ? { width: 1080, height: 1440 }
    : { width: 1080, height: 1920 };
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
  const topArtist = summary.topArtists[0];
  const topArtistImage = topArtist
    ? artistAvatars[topArtist.name.toLocaleLowerCase()] || topArtist.imageUri || primaryTrack?.imageUri
    : primaryTrack?.imageUri;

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
              cardFormat: saved.cardFormat === 'portrait' ? 'portrait' : 'story',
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
      const accountId = isYouTubeSummary ? googleProfile?.id : undefined;
      let storedSessions = await loadListeningSessions(source, accountId);
      if (isYouTubeSummary && accountId) {
        const guestSessions = await loadListeningSessions('youtube', 'guest');
        if (guestSessions.length > 0) {
          storedSessions = mergeListeningSessions(storedSessions, guestSessions);
          await saveListeningSessions('youtube', accountId, storedSessions);
        }
      }
      setSummaryNow(Date.now());
      setSessions(storedSessions);
      if (isYouTubeSummary && accountId) {
        const scopeGranted = await AsyncStorage.getItem(`${DRIVE_SCOPE_GRANTED_PREFIX}${accountId}`);
        if (scopeGranted === '1') {
          const token = await getValidGoogleAccessToken();
          if (token) {
            try {
              const synced = await syncYouTubeListeningSummary(token, storedSessions);
              await saveListeningSessions('youtube', accountId, synced);
              storedSessions = synced;
              setSessions(synced);
              setSyncMessage('Sincronizado con tu cuenta de Google');
            } catch (error) {
              setSyncMessage(error instanceof Error ? error.message : 'No se pudo sincronizar ahora.');
            }
          } else {
            setSyncMessage('Inicia sesión de nuevo para sincronizar el resumen.');
          }
        } else {
          setSyncMessage('Concede acceso una vez para sincronizar este resumen con tu cuenta.');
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
    setPeriod('month');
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
    const loadAvatars = async () => {
      try {
        const token = await getValidGoogleAccessToken();
        if (!token) return;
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

        const artistNamesInSession = (session: ListeningSessionRecord) =>
          normalizeListeningArtists(session.artist, session.title).map((name) => name.toLocaleLowerCase());
        const channelIds = Array.from(new Set(
          sessions
            .filter((session) => {
              const names = artistNamesInSession(session);
              return names.length === 1 && artists.some((artist) => artist.toLocaleLowerCase() === names[0]);
            })
            .map((session) => session.channelId || '')
            .filter(Boolean)
        ));
        const channelPhotos: Record<string, string> = channelIds.length > 0
          ? await fetchYouTubeChannelAvatars(token, channelIds).catch(() => ({} as Record<string, string>))
          : {};
        const next: Record<string, string> = {};
        for (const artistName of artists) {
          const key = artistName.toLocaleLowerCase();
          const matchingSession = sessions.find(
            (session) => {
              const names = artistNamesInSession(session);
              return names.length === 1 && names[0] === key && Boolean(session.channelId);
            }
          );
          const cached = cache[key];
          let photo = matchingSession?.channelId ? channelPhotos[matchingSession.channelId] : undefined;
          if (!photo && cached) photo = cached;
          if (!photo) {
            photo = await searchYouTubeArtistChannelAvatar(token, artistName).catch(() => null) || undefined;
          }
          if (photo) {
            next[key] = photo;
            cache[key] = photo;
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
  }, [getValidGoogleAccessToken, needsYouTubeLogin, sessions, topArtistNames, visible]);

  const syncWithGoogle = useCallback(async () => {
    const accountId = googleProfile?.id;
    if (!accountId || syncing) return;
    setSyncing(true);
    setSyncMessage('Conectando el resumen a tu cuenta…');
    try {
      const token = await requestYouTubeSummarySyncAccess();
      if (!token) {
        setSyncMessage('No se concedió el permiso de sincronización. Puedes volver a intentarlo.');
        return;
      }
      const latestLocal = await loadListeningSessions('youtube', accountId);
      const synced = await syncYouTubeListeningSummary(token, latestLocal);
      await saveListeningSessions('youtube', accountId, synced);
      await AsyncStorage.setItem(`${DRIVE_SCOPE_GRANTED_PREFIX}${accountId}`, '1');
      setSessions(synced);
      setSyncMessage('Sincronizado con tu cuenta de Google');
    } catch (error) {
      setSyncMessage(error instanceof Error ? error.message : 'No se pudo sincronizar.');
    } finally {
      setSyncing(false);
    }
  }, [googleProfile?.id, requestYouTubeSummarySyncAccess, syncing]);

  const saveSummaryImage = useCallback(async () => {
    if (!summaryCardRef.current || imageSaving) return;
    setImageSaving(true);
    setIsCapturing(true);
    if (isEditingName) {
      setDesign((current) => ({ ...current, customName: nameDraft.trim() }));
      setIsEditingName(false);
    }
    try {
      await new Promise<void>((resolve) => setTimeout(resolve, 120));
      const imageUri = await summaryCardRef.current.capture();
      if (Platform.OS === 'web') {
        const anchor = document.createElement('a');
        anchor.href = imageUri;
        anchor.download = 'mi-resumen-jhyanx.png';
        anchor.click();
      } else {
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
                  ['month', 'Mi último mes'],
                  ['all', 'Todo el tiempo'],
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

              {isYouTubeSummary ? (
                <View style={styles.syncRow}>
                  <Text style={[styles.syncText, syncMessage.includes('No se pudo') || syncMessage.includes('no autorizó') ? styles.syncError : null]} numberOfLines={2}>
                    {syncMessage || 'Este resumen se sincroniza con la cuenta conectada.'}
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
                  <ViewShot
                    ref={summaryCardRef}
                    style={[styles.summaryCard, { aspectRatio: cardAspectRatio }]}
                    options={{ ...captureSize, format: 'png', quality: 1, result: Platform.OS === 'web' ? 'data-uri' : 'tmpfile' }}
                  >
                    <LinearGradient
                      colors={[palette[0], palette[1], palette[2], '#100911']}
                      locations={[0, 0.48, 0.82, 1]}
                      style={StyleSheet.absoluteFill}
                    />
                    {!isCapturing ? (
                      <>
                        <Animated.View pointerEvents="none" style={[styles.colorPulseWash, { backgroundColor: topPulseColor, opacity: 0.12 }]} />
                        <Animated.View pointerEvents="none" style={[styles.colorPulseWashMiddle, { backgroundColor: middlePulseColor, opacity: 0.10 }]} />
                        <Animated.View pointerEvents="none" style={[styles.colorPulseWashBottom, { backgroundColor: bottomPulseColor, opacity: 0.12 }]} />
                      </>
                    ) : null}
                    <View style={[styles.summaryContent, isCompactCard && styles.portraitSummaryContent]}>
                      <View style={styles.summaryTopBlock}>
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
                                <NativeText style={[styles.brandName, isCompactCard && styles.portraitBrandName]} numberOfLines={1}>{displayNameForCard}</NativeText>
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
                          <View style={[styles.summaryBadge, { backgroundColor: `${accentColor}20`, borderColor: `${accentColor}90` }]}>
                            <NativeText style={[styles.summaryBadgeText, { color: accentColor }]}>MI RESUMEN</NativeText>
                          </View>
                        </View>
                        <View style={styles.totalTimeBlock}>
                          <NativeText style={[styles.totalTimeValue, { color: accentColor }, isCompactCard && styles.portraitTotalTime]}>
                            {durationText(summary.totalListenedMs)}{design.timeFormat === 'minutes' ? ' MINUTOS' : ''}
                          </NativeText>
                          <NativeText style={[styles.totalTimeLabel, isCompactCard && styles.portraitSmallLabel]}>{design.timeFormat === 'minutes' ? 'MINUTOS TOTALES ESCUCHADOS' : 'TIEMPO TOTAL ESCUCHADO'}</NativeText>
                        </View>
                      </View>

                      <View style={[styles.divider, isCompactCard && styles.portraitDivider]} />
                      <View style={styles.featuredBlock}>
                        <NativeText style={[styles.sectionEyebrow, isCompactCard && styles.portraitEyebrow]}>TU ARTISTA MÁS ESCUCHADO</NativeText>
                        <View style={[styles.featuredArtistRow, isCompactCard && styles.compactFeaturedArtist]}>
                          {topArtistImage ? (
                            <Image source={{ uri: topArtistImage }} style={[styles.featuredImage, isCompactCard && styles.compactFeaturedImage, { borderColor: `${accentColor}B0` }]} resizeMode="cover" />
                          ) : (
                            <View style={[styles.featuredImage, isCompactCard && styles.compactFeaturedImage, styles.imageFallback, { borderColor: `${accentColor}B0` }]}>
                              <Ionicons name="person" size={isCompactCard ? 28 : 38} color="#FFFFFF" />
                            </View>
                          )}
                          <View style={styles.featuredCopy}>
                            <NativeText style={[styles.featuredArtistName, isCompactCard && styles.portraitFeatureName]} numberOfLines={2}>{topArtist?.name || 'Aún sin datos'}</NativeText>
                            <NativeText style={[styles.featuredMinutes, { color: accentColor }, isCompactCard && styles.portraitMinutes]}>{durationText(topArtist?.listenedMs || 0)}</NativeText>
                            <NativeText style={[styles.featuredMinutesLabel, isCompactCard && styles.portraitDurationLabel]}>{design.timeFormat === 'minutes' ? 'MINUTOS ESCUCHADOS' : 'TIEMPO ESCUCHADO'}</NativeText>
                          </View>
                        </View>
                      </View>

                      <View style={[styles.divider, isCompactCard && styles.portraitDivider]} />
                      <View style={[styles.summaryColumns, isCompactCard && styles.compactSummaryColumns]}>
                        <View style={styles.summaryColumn}>
                          <NativeText style={[styles.columnTitle, isCompactCard && styles.portraitColumnTitle]}>TUS 5 ARTISTAS MÁS ESCUCHADOS</NativeText>
                          {summary.topArtists.length > 0 ? summary.topArtists.map((artist, index) => {
                            const image = artistAvatars[artist.name.toLocaleLowerCase()] || artist.imageUri;
                            return (
                              <View key={`${artist.name}-${index}`} style={[styles.summaryListRow, isCompactCard && styles.compactSummaryListRow]}>
                                <View style={[styles.artistAvatarFrame, isCompactCard && styles.compactAvatarFrame, { borderColor: artistFrameColors[(artistFramePhase + index) % artistFrameColors.length] }]}>
                                  {image ? <Image source={{ uri: image }} style={styles.artistAvatarImage} resizeMode="cover" /> : <Ionicons name="person" size={12} color="#FFFFFF" />}
                                </View>
                                <NativeText style={[styles.summaryListName, isCompactCard && styles.portraitSummaryListName]} numberOfLines={1}>{artist.name}</NativeText>
                                <NativeText style={[styles.summaryListMeta, isCompactCard && styles.portraitSummaryMeta]} numberOfLines={1}>{durationText(artist.listenedMs)}{design.timeFormat === 'minutes' ? ' min' : ''}</NativeText>
                              </View>
                            );
                          }) : <NativeText style={styles.emptyCardText}>Aún sin datos</NativeText>}
                        </View>
                        <View style={styles.columnDivider} />
                        <View style={styles.summaryColumn}>
                          <NativeText style={[styles.columnTitle, isCompactCard && styles.portraitColumnTitle]}>TUS 5 CANCIONES MÁS ESCUCHADAS</NativeText>
                          {summary.topTracks.length > 0 ? summary.topTracks.map((track, index) => (
                            <View key={`${track.id}-${index}`} style={[styles.summaryListRow, isCompactCard && styles.compactSummaryListRow]}>
                              <View style={[styles.artistAvatarFrame, isCompactCard && styles.compactAvatarFrame, { borderColor: artistFrameColors[(artistFramePhase + index + 2) % artistFrameColors.length] }]}>
                                {track.imageUri ? <Image source={{ uri: track.imageUri }} style={styles.artistAvatarImage} resizeMode="cover" /> : <Ionicons name="musical-notes" size={12} color="#FFFFFF" />}
                              </View>
                              <View style={styles.summaryTrackNameWrap}>
                                <NativeText style={[styles.summaryListName, isCompactCard && styles.portraitSummaryListName]} numberOfLines={1}>{track.title}</NativeText>
                                <NativeText style={[styles.summaryListMeta, isCompactCard && styles.portraitSummaryMeta]} numberOfLines={1}>{track.artist}</NativeText>
                              </View>
                              <NativeText style={[styles.summaryListMeta, styles.playCountLabel, isCompactCard && styles.portraitSummaryMeta]} numberOfLines={1}>{playCountText(track.playCount)}</NativeText>
                            </View>
                          )) : <NativeText style={styles.emptyCardText}>Aún sin datos</NativeText>}
                        </View>
                      </View>

                      <View style={[styles.divider, isCompactCard && styles.portraitDivider]} />
                      <View style={styles.featuredBlock}>
                        <NativeText style={[styles.sectionEyebrow, isCompactCard && styles.portraitEyebrow]}>TU CANCIÓN MÁS ESCUCHADA</NativeText>
                        {primaryTrack ? (
                          <View style={[styles.featuredTrackRow, isCompactCard && styles.compactFeaturedTrack]}>
                            {primaryTrack.imageUri ? (
                              <Image source={{ uri: primaryTrack.imageUri }} style={[styles.trackImage, isCompactCard && styles.portraitTrackImage, { borderColor: accentColor, borderWidth: 1.5 }]} resizeMode="cover" />
                            ) : (
                              <View style={[styles.trackImage, isCompactCard && styles.portraitTrackImage, styles.imageFallback]}>
                                <Ionicons name={isYouTubeSummary ? 'logo-youtube' : 'musical-notes'} size={28} color="#FFFFFF" />
                              </View>
                            )}
                            <View style={styles.trackCopy}>
                              <NativeText style={[styles.trackTitle, isCompactCard && styles.portraitTrackTitle]} numberOfLines={2}>{primaryTrack.title}</NativeText>
                              <NativeText style={[styles.trackArtist, isCompactCard && styles.portraitTrackArtist]} numberOfLines={1}>{primaryTrack.artist || (isYouTubeSummary ? 'YouTube' : 'Biblioteca local')}</NativeText>
                              <View style={[styles.trackRankBadge, { backgroundColor: `${accentColor}30` }]}>
                                <NativeText style={[styles.trackRankText, { color: accentColor }]}>CANCIÓN N.º 1</NativeText>
                              </View>
                            </View>
                          </View>
                        ) : <NativeText style={styles.emptyCardText}>Aún no hay canciones escuchadas.</NativeText>}
                      </View>

                      <View style={styles.footerBlock}>
                        <View style={[styles.divider, isCompactCard && styles.portraitDivider]} />
                        <NativeText style={styles.summaryFooter}>TU MÚSICA, TU HISTORIA · JHYANX.MP3</NativeText>
                        <NativeText style={styles.periodStamp}>{periodLabel}</NativeText>
                      </View>
                    </View>
                  </ViewShot>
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

              <TouchableOpacity style={[styles.downloadButton, { backgroundColor: accentColor }]} onPress={() => void saveSummaryImage()} disabled={loading || imageSaving}>
                {imageSaving ? <ActivityIndicator size="small" color="#061015" /> : <Ionicons name="download-outline" size={18} color="#061015" />}
                <Text style={styles.downloadButtonText}>{imageSaving ? 'Guardando…' : 'Descargar imagen'}</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>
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
  summaryCard: { width: '100%', maxWidth: 460, overflow: 'hidden', backgroundColor: '#050507', borderRadius: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
  colorPulseWash: { position: 'absolute', top: 0, left: 0, right: 0, height: '35%' },
  colorPulseWashMiddle: { position: 'absolute', top: '32%', left: 0, right: 0, height: '36%' },
  colorPulseWashBottom: { position: 'absolute', bottom: 0, left: 0, right: 0, height: '35%' },
  summaryContent: { flex: 1, paddingHorizontal: 18, paddingVertical: 16, justifyContent: 'space-between' },
  portraitSummaryContent: { paddingHorizontal: 12, paddingVertical: 10 },
  summaryTopBlock: { gap: 5 },
  summaryTopline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  nameArea: { flexDirection: 'row', alignItems: 'center', flex: 1, gap: 7, minWidth: 0 },
  brandName: { color: '#FFFFFF', fontSize: 24, fontWeight: '800', flexShrink: 1, textShadowColor: '#000000', textShadowOffset: { width: 1, height: 1 }, textShadowRadius: 2.5 },
  portraitBrandName: { fontSize: 18 },
  editNameButton: { padding: 4, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.25)' },
  nameInput: { minWidth: 80, flex: 1, color: '#FFFFFF', fontSize: 18, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)', backgroundColor: 'rgba(0,0,0,0.28)' },
  summaryBadge: { paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderRadius: 20 },
  summaryBadgeText: { fontSize: 11, fontWeight: '900', letterSpacing: 0.3, textShadowColor: '#000000', textShadowOffset: { width: 0.5, height: 0.5 }, textShadowRadius: 2.5 },
  totalTimeBlock: { marginTop: 1 },
  totalTimeValue: { fontSize: 19, lineHeight: 22, fontWeight: '900' },
  totalTimeLabel: { color: 'rgba(255,255,255,0.78)', fontSize: 10, fontWeight: '700', letterSpacing: 0.2 },
  portraitTotalTime: { fontSize: 14, lineHeight: 16 },
  portraitSmallLabel: { fontSize: 7.5 },
  divider: { height: 1, backgroundColor: 'rgba(255,255,255,0.28)', marginVertical: 8 },
  compactDivider: { marginVertical: 4 },
  portraitDivider: { marginVertical: 5 },
  sectionEyebrow: { color: 'rgba(255,255,255,0.84)', fontSize: 12, fontWeight: '800', letterSpacing: 0.45, marginBottom: 8 },
  compactEyebrow: { fontSize: 9, marginBottom: 3, letterSpacing: 0.1 },
  portraitEyebrow: { fontSize: 10, marginBottom: 5, letterSpacing: 0.1 },
  featuredBlock: { gap: 3 },
  featuredArtistRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  compactFeaturedArtist: { gap: 8 },
  featuredImage: { width: 78, height: 78, borderRadius: 16, borderWidth: 1, backgroundColor: 'rgba(0,0,0,0.35)' },
  compactFeaturedImage: { width: 62, height: 62, borderRadius: 12 },
  imageFallback: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.bgElevated },
  featuredCopy: { flex: 1, justifyContent: 'center' },
  featuredArtistName: { color: '#FFFFFF', fontSize: 21, fontWeight: '900', marginBottom: 1 },
  portraitFeatureName: { fontSize: 15 },
  featuredMinutes: { fontSize: 23, lineHeight: 26, fontWeight: '900' },
  portraitMinutes: { fontSize: 21, lineHeight: 24 },
  featuredMinutesLabel: { color: 'rgba(255,255,255,0.78)', fontSize: 9, fontWeight: '700', marginTop: 1 },
  portraitDurationLabel: { fontSize: 8, marginTop: 0 },
  artistAvatarFrame: { width: 30, height: 30, borderRadius: 7, borderWidth: 1.5, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  artistAvatarImage: { width: '100%', height: '100%', borderRadius: 5 },
  summaryColumns: { flexDirection: 'row', alignItems: 'stretch', gap: 7 },
  compactSummaryColumns: { gap: 5 },
  summaryColumn: { flex: 1, minWidth: 0, gap: 3 },
  columnDivider: { width: 1, backgroundColor: 'rgba(255,255,255,0.24)', marginVertical: 2 },
  columnTitle: { color: 'rgba(255,255,255,0.82)', fontSize: 8.5, lineHeight: 11, minHeight: 24, fontWeight: '800', letterSpacing: 0.1, marginBottom: 3 },
  portraitColumnTitle: { fontSize: 7, lineHeight: 9, minHeight: 20, marginBottom: 1 },
  summaryListRow: { minHeight: 27, flexDirection: 'row', alignItems: 'center', gap: 4 },
  compactSummaryListRow: { minHeight: 22, gap: 3 },
  compactAvatarFrame: { width: 20, height: 20, borderRadius: 5, borderWidth: 1.2 },
  summaryListName: { flex: 1, minWidth: 0, color: '#FFFFFF', fontSize: 9, lineHeight: 11, fontWeight: '700' },
  portraitSummaryListName: { fontSize: 7.2, lineHeight: 8.5 },
  summaryListMeta: { color: 'rgba(255,255,255,0.78)', fontSize: 7.5, lineHeight: 9 },
  portraitSummaryMeta: { fontSize: 6.4, lineHeight: 7.5 },
  playCountLabel: { maxWidth: 32 },
  summaryTrackNameWrap: { flex: 1, minWidth: 0 },
  emptyCardText: { color: 'rgba(255,255,255,0.72)', fontSize: 8, lineHeight: 10, paddingVertical: 5 },
  featuredTrackRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  compactFeaturedTrack: { gap: 8 },
  trackImage: { width: 66, height: 66, borderRadius: 12, backgroundColor: COLORS.bgElevated },
  portraitTrackImage: { width: 48, height: 48, borderRadius: 9 },
  trackCopy: { flex: 1, alignItems: 'flex-start' },
  topTrackCopy: { flex: 1, minWidth: 0 },
  topTrackArtist: { marginTop: 0, fontSize: 11 },
  trackTitle: { color: '#FFFFFF', fontSize: 14, lineHeight: 17, fontWeight: '800' },
  portraitTrackTitle: { fontSize: 14, lineHeight: 16 },
  trackArtist: { color: 'rgba(255,255,255,0.76)', fontSize: 10, marginTop: 1 },
  portraitTrackArtist: { fontSize: 10, marginTop: 0 },
  trackRankBadge: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 18, marginTop: 4 },
  trackRankText: { fontSize: 8, fontWeight: '900' },
  footerBlock: { marginTop: 'auto' },
  summaryFooter: { color: 'rgba(255,255,255,0.78)', fontSize: 8, fontWeight: '700', textAlign: 'center', letterSpacing: 0.3 },
  periodStamp: { color: 'rgba(255,255,255,0.58)', fontSize: 7, fontWeight: '700', textAlign: 'center', marginTop: 4, letterSpacing: 1 },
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
  loginPanel: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 20, backgroundColor: COLORS.bgElevated, borderRadius: 18 },
  loginTitle: { color: COLORS.text, fontSize: 19, fontWeight: '800', textAlign: 'center' },
  loginDescription: { color: COLORS.textSecondary, fontSize: 13, lineHeight: 19, textAlign: 'center', marginBottom: 4 },
});
