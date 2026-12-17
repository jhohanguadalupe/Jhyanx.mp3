import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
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

const DRIVE_SCOPE_GRANTED_PREFIX = '@jhyanx/youtube_summary_drive_scope_v1_';
const ARTIST_AVATAR_CACHE_KEY = '@jhyanx/summary_artist_avatars_v1';
const MONTH_MS = 30 * 24 * 60 * 60 * 1000;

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
  const summaryCardRef = useRef<ViewShotRef>(null);
  const isYouTubeSummary = source === 'youtube';
  const needsYouTubeLogin = isYouTubeSummary && !googleProfile?.id;
  const summary = useMemo(() => {
    const since = period === 'month' && summaryNow > 0 ? summaryNow - MONTH_MS : undefined;
    return buildListeningSummary(sessions, since);
  }, [period, sessions, summaryNow]);
  const primaryTrack = summary.topTrack;
  const paletteIndex = primaryTrack
    ? Array.from(primaryTrack.id).reduce((sum, char) => sum + char.charCodeAt(0), 0) % NEON_COVER_PALETTES.length
    : 0;
  const palette = NEON_COVER_PALETTES[paletteIndex];
  const artistFrameColors = useMemo(
    () => Array.from(new Set([accentColor, ...NEON_COVER_PALETTES.flat()])),
    [accentColor]
  );
  const topArtist = summary.topArtists[0];
  const topArtistImage = topArtist
    ? artistAvatars[topArtist.name.toLocaleLowerCase()] || topArtist.imageUri || primaryTrack?.imageUri
    : primaryTrack?.imageUri;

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
    try {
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
      setImageSaving(false);
    }
  }, [imageSaving]);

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
                    style={styles.summaryCard}
                    options={{ format: 'png', quality: 1, result: Platform.OS === 'web' ? 'data-uri' : 'tmpfile' }}
                  >
                    {primaryTrack?.imageUri ? (
                      <Image source={{ uri: primaryTrack.imageUri }} blurRadius={34} style={StyleSheet.absoluteFill} resizeMode="cover" />
                    ) : null}
                    <LinearGradient
                      colors={[`${palette[0]}77`, 'rgba(6,6,9,0.92)', `${palette[1]}55`, '#050507']}
                      locations={[0, 0.38, 0.74, 1]}
                      style={StyleSheet.absoluteFill}
                    />
                    <View style={styles.summaryContent}>
                      <View style={styles.summaryTopline}>
                        <Text style={styles.brandName}>{displayName === 'Invitado' ? 'Jhyanx' : displayName}</Text>
                        <View style={[styles.summaryBadge, { backgroundColor: `${accentColor}20`, borderColor: `${accentColor}80` }]}>
                          <Text style={[styles.summaryBadgeText, { color: accentColor }]}>MI RESUMEN</Text>
                        </View>
                      </View>
                      <View style={styles.divider} />

                      <Text style={styles.sectionEyebrow}>TU ARTISTA MÁS ESCUCHADO</Text>
                      <View style={styles.featuredArtistRow}>
                        {topArtistImage ? (
                          <Image source={{ uri: topArtistImage }} style={[styles.featuredImage, { borderColor: `${accentColor}55` }]} />
                        ) : (
                          <View style={[styles.featuredImage, styles.imageFallback, { borderColor: `${accentColor}55` }]}>
                            <Ionicons name="person" size={42} color={accentColor} />
                          </View>
                        )}
                        <View style={styles.featuredCopy}>
                          <Text style={styles.featuredArtistName} numberOfLines={2}>{topArtist?.name || 'Aún sin datos'}</Text>
                          <Text style={[styles.featuredMinutes, { color: accentColor }]}>{formatMinutes(topArtist?.listenedMs || 0)}</Text>
                          <Text style={styles.featuredMinutesLabel}>MINUTOS ESCUCHADOS</Text>
                        </View>
                      </View>

                      <View style={styles.divider} />
                      <Text style={styles.sectionEyebrow}>TUS 5 ARTISTAS MÁS ESCUCHADOS</Text>
                      <View style={styles.topArtistList}>
                        {summary.topArtists.length > 0 ? summary.topArtists.map((artist, index) => (
                          <View key={`${artist.name}-${index}`} style={styles.artistLine}>
                            <View
                              style={[
                                styles.artistAvatarFrame,
                                { borderColor: artistFrameColors[(artistFramePhase + index) % artistFrameColors.length] },
                              ]}
                            >
                              {artistAvatars[artist.name.toLocaleLowerCase()] || artist.imageUri ? (
                                <Image
                                  source={{ uri: artistAvatars[artist.name.toLocaleLowerCase()] || artist.imageUri }}
                                  style={styles.artistAvatarImage}
                                  resizeMode="cover"
                                />
                              ) : (
                                <Ionicons name="person" size={14} color={accentColor} />
                              )}
                            </View>
                            <Text style={styles.artistLineName} numberOfLines={1}>{artist.name}</Text>
                            <Text style={styles.artistLineMinutes}>{formatMinutes(artist.listenedMs)} min</Text>
                          </View>
                        )) : (
                          <Text style={styles.emptyText}>Reproduce música para empezar a crear tu resumen.</Text>
                        )}
                      </View>

                      <View style={styles.divider} />
                      <Text style={styles.sectionEyebrow}>TU CANCIÓN MÁS ESCUCHADA</Text>
                      <View style={styles.featuredTrackRow}>
                        {primaryTrack?.imageUri ? (
                          <Image source={{ uri: primaryTrack.imageUri }} style={styles.trackImage} />
                        ) : (
                          <View style={[styles.trackImage, styles.imageFallback]}>
                            <Ionicons name={isYouTubeSummary ? 'logo-youtube' : 'musical-notes'} size={36} color={accentColor} />
                          </View>
                        )}
                        <View style={styles.trackCopy}>
                          <Text style={styles.trackTitle} numberOfLines={2}>{primaryTrack?.title || 'Aún sin datos'}</Text>
                          <Text style={styles.trackArtist} numberOfLines={1}>{primaryTrack?.artist || (isYouTubeSummary ? 'YouTube' : 'Biblioteca local')}</Text>
                          <View style={[styles.trackRankBadge, { backgroundColor: `${palette[0]}42` }]}>
                            <Text style={[styles.trackRankText, { color: accentColor }]}>CANCIÓN N.º 1</Text>
                          </View>
                        </View>
                      </View>
                      <View style={styles.divider} />
                      <Text style={styles.summaryFooter}>TU MÚSICA, TU HISTORIA · JHYANX.MP3</Text>
                      <Text style={styles.periodStamp}>{periodLabel}</Text>
                    </View>
                  </ViewShot>
                )}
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

function formatMinutes(milliseconds: number): string {
  return Math.floor(milliseconds / 60_000).toLocaleString('es-PE');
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
  summaryCard: { width: '100%', maxWidth: 460, overflow: 'hidden', backgroundColor: '#050507', borderRadius: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  summaryContent: { paddingHorizontal: 18, paddingVertical: 14 },
  summaryTopline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 10 },
  brandName: { color: '#FFFFFF', fontSize: 24, fontWeight: '800', flexShrink: 1 },
  summaryBadge: { paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderRadius: 20 },
  summaryBadgeText: { fontSize: 11, fontWeight: '900', letterSpacing: 0.3, textShadowColor: '#000000', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 1.5 },
  divider: { height: 1, backgroundColor: 'rgba(255,255,255,0.22)', marginVertical: 12 },
  sectionEyebrow: { color: 'rgba(247,248,255,0.78)', fontSize: 14, fontWeight: '800', letterSpacing: 0.2, marginBottom: 11 },
  featuredArtistRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  featuredImage: { width: 100, height: 100, borderRadius: 20, borderWidth: 1, backgroundColor: 'rgba(0,0,0,0.35)' },
  imageFallback: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.bgElevated },
  featuredCopy: { flex: 1, justifyContent: 'center' },
  featuredArtistName: { color: '#FFFFFF', fontSize: 23, fontWeight: '900', marginBottom: 1 },
  featuredMinutes: { fontSize: 28, lineHeight: 32, fontWeight: '900' },
  featuredMinutesLabel: { color: 'rgba(247,248,255,0.70)', fontSize: 11, fontWeight: '700', marginTop: 1 },
  topArtistList: { gap: 6 },
  artistLine: { flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 30 },
  artistAvatarFrame: { width: 30, height: 30, borderRadius: 7, borderWidth: 1.5, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  artistAvatarImage: { width: '100%', height: '100%', borderRadius: 5 },
  artistLineName: { flex: 1, color: '#FFFFFF', fontSize: 16, fontWeight: '600' },
  artistLineMinutes: { color: 'rgba(247,248,255,0.75)', fontSize: 13 },
  emptyText: { color: COLORS.textMuted, fontSize: 13, lineHeight: 19, paddingVertical: 8 },
  featuredTrackRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  trackImage: { width: 94, height: 94, borderRadius: 18, backgroundColor: COLORS.bgElevated },
  trackCopy: { flex: 1, alignItems: 'flex-start' },
  trackTitle: { color: '#FFFFFF', fontSize: 20, lineHeight: 24, fontWeight: '800' },
  trackArtist: { color: 'rgba(247,248,255,0.75)', fontSize: 14, marginTop: 2 },
  trackRankBadge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 18, marginTop: 7 },
  trackRankText: { fontSize: 11, fontWeight: '900' },
  summaryFooter: { color: 'rgba(247,248,255,0.70)', fontSize: 11, fontWeight: '700', textAlign: 'center', letterSpacing: 0.35 },
  periodStamp: { color: 'rgba(247,248,255,0.42)', fontSize: 9, fontWeight: '700', textAlign: 'center', marginTop: 7, letterSpacing: 1.1 },
  downloadButton: { minHeight: 46, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 7, borderRadius: 14, marginTop: 8 },
  downloadButtonText: { color: '#061015', fontSize: 14, fontWeight: '900' },
  loginPanel: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 20, backgroundColor: COLORS.bgElevated, borderRadius: 18 },
  loginTitle: { color: COLORS.text, fontSize: 19, fontWeight: '800', textAlign: 'center' },
  loginDescription: { color: COLORS.textSecondary, fontSize: 13, lineHeight: 19, textAlign: 'center', marginBottom: 4 },
});
