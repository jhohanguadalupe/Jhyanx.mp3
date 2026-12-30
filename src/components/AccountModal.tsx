import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  DeviceEventEmitter,
  Image,
  Linking,
  Modal,
  NativeModules,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import Slider from '@react-native-community/slider';
import { ACCENT_THEMES, useAuth } from '../context/AuthContext';
import { usePlayer } from '../context/PlayerContext';
import { COLORS } from '../theme/colors';
import { GoogleSignInButton } from './OAuthButtons';
import { TvQrLoginPanel } from './TvQrLoginPanel';
import { ListeningSummaryModal } from './ListeningSummaryModal';
import { IS_TV_EDITION } from '../config/tvMode';
import type { ListeningSource } from '../services/listeningStats';
import {
  clampInterfaceScale,
  getInterfaceScale,
  INTERFACE_SCALE_MAX,
  INTERFACE_SCALE_MIN,
  INTERFACE_SIZE_PRESETS,
} from '../utils/interfaceScale';

const SPEED_OPTIONS = [0.75, 1.0, 1.25, 1.5];
const PERSONAL_PAGE_URL = 'https://jhohanguadalupe.pages.dev/';
const INTERFACE_SIZE_OPTIONS = [
  { id: 'small', label: 'Pequeño', scale: INTERFACE_SIZE_PRESETS.small },
  { id: 'medium', label: 'Mediano', scale: INTERFACE_SIZE_PRESETS.medium },
  { id: 'large', label: 'Grande', scale: INTERFACE_SIZE_PRESETS.large },
] as const;

export function AccountModal() {
  const { width: windowWidth } = useWindowDimensions();
  const isTvOnly = IS_TV_EDITION || Platform.isTV;
  const isDesktopWeb = (Platform.OS === 'web' && windowWidth >= 1000) || isTvOnly;
  const {
    googleWebClientId,
    googleAndroidClientId,
    googleAccessToken,
    googleProfile,
    youtubePlaylists,
    youtubeLikedVideos,
    youtubeSubscriptions,
    hiddenYouTubeChannelIds,
    hiddenYouTubePlaylistIds,
    youtubeError,
    saveOAuthClientIds,
    refreshYouTubePreferences,
    signOutGoogle,

    appPrefs,
    accentColor,
    secondaryAccentColor,
    displayName,
    updateAppPrefs,

    isAccountModalOpen,
    closeAccountModal,
    openFollowedChannels,
    redirectUriPreview,
  } = useAuth();

  const {
    allTracks,
    favoriteIds,
    playlists,
    lyricsMap,
    onlineBookmarks,
    isScanning,
    scanDeviceAudio,
    importFolderAudio,
    importAudioFiles,
    setPlaybackRate,
  } = usePlayer();

  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [draftGoogleWeb, setDraftGoogleWeb] = useState(googleWebClientId);
  const [draftGoogleAndroid, setDraftGoogleAndroid] = useState(googleAndroidClientId);
  const [draftName, setDraftName] = useState(appPrefs.customDisplayName || displayName);
  const [showDeveloperKeys, setShowDeveloperKeys] = useState(false);
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showWebsiteToast, setShowWebsiteToast] = useState(false);
  const [summarySource, setSummarySource] = useState<ListeningSource | null>(null);
  const [interfaceScaleDraft, setInterfaceScaleDraft] = useState(() => getInterfaceScale(appPrefs));

  useEffect(() => {
    if (isAccountModalOpen) {
      setDraftGoogleWeb(googleWebClientId);
      setDraftGoogleAndroid(googleAndroidClientId);
      setDraftName(appPrefs.customDisplayName || displayName);
      setInterfaceScaleDraft(getInterfaceScale(appPrefs));
      setInlineNotice(null);
    }
  }, [
    appPrefs.customDisplayName,
    appPrefs.interfaceScale,
    appPrefs.interfaceSize,
    displayName,
    googleAndroidClientId,
    googleWebClientId,
    isAccountModalOpen,
  ]);

  useEffect(() => {
    if (!isAccountModalOpen) {
      setShowWebsiteToast(false);
      return;
    }

    setShowWebsiteToast(true);
    const timer = setTimeout(() => setShowWebsiteToast(false), 6500);
    return () => clearTimeout(timer);
  }, [isAccountModalOpen]);

  const openDeveloperKeys = () => {
    setShowDeveloperKeys(true);
    setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 120);
  };

  const handleSaveName = async () => {
    const nextName = draftName.trim();
    await updateAppPrefs({
      customDisplayName: nextName,
      ...(nextName !== displayName ? { showGreeting: true } : {}),
    });
    setInlineNotice('Tu nombre personalizado fue actualizado.');
  };

  const openPersonalPage = () => {
    Linking.openURL(PERSONAL_PAGE_URL).catch(() => {});
  };

  const showTemporaryNotice = (message: string) => {
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    setInlineNotice(message);
    noticeTimerRef.current = setTimeout(() => {
      setInlineNotice((current) => (current === message ? null : current));
      noticeTimerRef.current = null;
    }, 5000);
  };

  const copyWebsiteLink = async (url: string, successMessage: string) => {
    try {
      const copied = await Clipboard.setStringAsync(url);
      showTemporaryNotice(copied ? successMessage : 'No se pudo copiar el enlace.');
    } catch {
      showTemporaryNotice('No se pudo copiar el enlace.');
    }
  };

  const openPlayerWebPage = () => {
    const targetUrl = 'https://jhyanxmp3.pages.dev/';
    if (Platform.OS === 'android') {
      const braveTab = NativeModules.BraveTabModule;
      if (braveTab && typeof braveTab.openUrl === 'function') {
        void braveTab.openUrl(targetUrl).catch(() => {
          void Linking.openURL(targetUrl).catch(() => {});
        });
        return;
      }
    }
    Linking.openURL(targetUrl).catch(() => {});
  };

  const commitInterfaceScale = (rawScale: number) => {
    const scale = Math.round(clampInterfaceScale(rawScale) * 100) / 100;
    const preset = INTERFACE_SIZE_OPTIONS.find(
      (option) => Math.abs(option.scale - scale) < 0.015
    );
    setInterfaceScaleDraft(scale);
    void updateAppPrefs({
      interfaceScale: scale,
      ...(preset ? { interfaceSize: preset.id } : {}),
    });
  };

  const stepInterfaceScale = (delta: number) => {
    commitInterfaceScale(interfaceScaleDraft + delta);
  };

  const handleSaveKeys = async () => {
    await saveOAuthClientIds({
      googleWebClientId: draftGoogleWeb,
      googleAndroidClientId: draftGoogleAndroid,
    });
    if (Platform.OS === 'web' && !draftGoogleWeb.trim() && draftGoogleAndroid.trim()) {
      setInlineNotice(
        'Ojo: estás en navegador PC. Pega tu ID en el campo "Google Web Client ID (PC)".'
      );
      return;
    }
    setInlineNotice('Client IDs guardados. Ahora toca "Iniciar sesión con Google" arriba.');
    setTimeout(() => {
      scrollRef.current?.scrollTo({ y: 0, animated: true });
    }, 120);
  };

  const handleImportMp3Folder = async () => {
    if (Platform.OS === 'web') {
      await handleImportLooseMp3Files();
      return;
    }
    try {
      const { imported, totalFound, canceled } = await importFolderAudio();
      if (canceled) return;
      if (totalFound === 0) {
        setInlineNotice('No se encontraron audios MP3/M4A/FLAC en esa carpeta.');
        Alert.alert(
          'Sin audios encontrados',
          'No se encontraron archivos MP3, M4A, FLAC o WAV en esa carpeta. Prueba con Music o Download.'
        );
      } else if (imported === 0) {
        setInlineNotice(`Las ${totalFound} canciones encontradas ya estaban cargadas.`);
      } else {
        setInlineNotice(`Se importaron ${imported} canción(es) MP3 a tu biblioteca.`);
      }
    } catch {
      Alert.alert(
        'No se pudo abrir la carpeta',
        'Asegúrate de conceder permiso a la carpeta o prueba importar archivos sueltos.'
      );
    }
  };

  const handleImportLooseMp3Files = async () => {
    try {
      const count = await importAudioFiles();
      if (count > 0) {
        setInlineNotice(`Se agregaron ${count} archivo(s) de audio a tu biblioteca.`);
      }
    } catch {
      Alert.alert('Error', 'No se pudieron importar los archivos seleccionados.');
    }
  };

  const handleScanAllDeviceMusic = async () => {
    await scanDeviceAudio(true);
    setInlineNotice('Escaneo de música del dispositivo completado.');
  };

  const handleShareBackup = async () => {
    const payload = {
      app: 'Jhyanx.mp3',
      exportedAt: new Date().toISOString(),
      account: googleProfile?.email || 'local',
      appPrefs,
      favoriteIds,
      playlists,
      onlineBookmarks,
      lyricsCount: Object.keys(lyricsMap).length,
    };
    try {
      await Share.share({
        title: 'Respaldo Jhyanx.mp3',
        message: JSON.stringify(payload, null, 2),
      });
    } catch {
      Alert.alert('Error', 'No se pudo compartir el respaldo.');
    }
  };

  return (
    <>
    <Modal
      visible={isAccountModalOpen}
      transparent
      animationType="slide"
      onRequestClose={closeAccountModal}
    >
      <View style={[styles.backdrop, isDesktopWeb && styles.webBackdrop]}>
        <View style={[styles.sheet, isDesktopWeb && styles.webSheet, { borderColor: accentColor }]}>
          <View style={styles.header}>
            <Text style={styles.headerTitle}>Cuenta y Preferencias</Text>
            <TouchableOpacity onPress={closeAccountModal} style={styles.closeBtn}>
              <Ionicons name="close" size={24} color={COLORS.text} />
            </TouchableOpacity>
          </View>

          {inlineNotice ? (
            <View style={[styles.noticeBanner, { borderColor: accentColor }]}>
              <Ionicons name="checkmark-circle" size={18} color={accentColor} />
              <Text style={styles.noticeText}>{inlineNotice}</Text>
            </View>
          ) : null}

          <ScrollView ref={scrollRef} showsVerticalScrollIndicator={false}>
            {/* Profile Hero */}
            <View style={styles.profileCard}>
              {googleProfile?.picture ? (
                <Image
                  source={{ uri: googleProfile.picture }}
                  style={[styles.avatar, { borderColor: accentColor }]}
                />
              ) : (
                <View style={[styles.avatarFallback, { borderColor: accentColor }]}>
                  <Ionicons name="person" size={28} color={accentColor} />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={styles.profileName}>{displayName}</Text>
                <Text style={styles.profileSub}>
                  {googleProfile?.email ||
                    'Sesión local (inicia con Google para perfil y YouTube)'}
                </Text>
              </View>
            </View>

            <Text style={styles.fieldLabel}>Mi página personal</Text>
            <View style={[styles.websiteRow, styles.personalPageWebsiteRow]}>
              <Ionicons name="globe-outline" size={17} color={COLORS.textMuted} />
              <Text style={styles.websiteRowText}>jhohanguadalupe.pages.dev</Text>
              <View style={styles.websiteActions}>
                <TouchableOpacity
                  style={styles.websiteActionButton}
                  onPress={() => void copyWebsiteLink(PERSONAL_PAGE_URL, 'Enlace de la página copiada.')}
                  accessibilityRole="button"
                  accessibilityLabel="Copiar enlace de mi página personal"
                  activeOpacity={0.7}
                >
                  <Ionicons name="copy-outline" size={15} color={COLORS.textMuted} />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.websiteActionButton}
                  onPress={openPersonalPage}
                  accessibilityRole="link"
                  accessibilityLabel="Abrir mi página personal, jhohanguadalupe.pages.dev"
                  activeOpacity={0.7}
                >
                  <Ionicons name="open-outline" size={15} color={COLORS.textMuted} />
                </TouchableOpacity>
              </View>
            </View>

            <Text style={styles.fieldLabel}>Enlace del reproductor</Text>
            <View style={[styles.websiteRow, styles.playerLinkWebsiteRow]}>
              <Ionicons name="musical-notes-outline" size={17} color={accentColor} />
              <Text style={styles.websiteRowText}>https://jhyanxmp3.pages.dev</Text>
              <View style={styles.websiteActions}>
                <TouchableOpacity
                  style={styles.websiteActionButton}
                  onPress={() => void copyWebsiteLink('https://jhyanxmp3.pages.dev', 'Enlace del reproductor copiado.')}
                  accessibilityRole="button"
                  accessibilityLabel="Copiar enlace del reproductor"
                  activeOpacity={0.7}
                >
                  <Ionicons name="copy-outline" size={15} color={accentColor} />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.websiteActionButton}
                  onPress={openPlayerWebPage}
                  accessibilityRole="link"
                  accessibilityLabel="Abrir enlace del reproductor, https://jhyanxmp3.pages.dev"
                  activeOpacity={0.7}
                >
                  <Ionicons name="open-outline" size={15} color={accentColor} />
                </TouchableOpacity>
              </View>
            </View>

            {/* Google Account Section */}
            <View style={styles.sectionCard}>
              <View style={styles.sectionTitleRow}>
                <Ionicons name="logo-google" size={18} color="#FFFFFF" />
                <Text style={styles.sectionTitle}>Cuenta Google & YouTube</Text>
              </View>

              {googleAccessToken ? (
                <>
                  <Text style={styles.statusGood}>
                    Conectado • {youtubePlaylists.length} playlists •{' '}
                    {youtubeLikedVideos.length} Me gusta
                  </Text>
                  <View style={styles.btnRow}>
                    <TouchableOpacity
                      style={styles.smallBtn}
                      onPress={refreshYouTubePreferences}
                    >
                      <Ionicons name="refresh" size={16} color={accentColor} />
                      <Text style={[styles.smallBtnText, { color: accentColor }]}>
                        Actualizar
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.smallBtn, styles.dangerBtn]}
                      onPress={signOutGoogle}
                    >
                      <Ionicons name="log-out-outline" size={16} color={COLORS.red} />
                      <Text style={[styles.smallBtnText, { color: COLORS.red }]}>
                        Cerrar sesión
                      </Text>
                    </TouchableOpacity>
                  </View>
                </>
              ) : (
                <>
                  <Text style={styles.sectionSub}>
                    Inicia sesión con Google para sincronizar tus preferencias de YouTube y guardar tus resúmenes de escucha.
                  </Text>
                  {youtubeError ? (
                    <Text style={styles.errorText}>{youtubeError}</Text>
                  ) : null}
                  <TvQrLoginPanel size={156} />
                  <GoogleSignInButton />
                </>
              )}
            </View>

            {Platform.OS !== 'web' && !isTvOnly ? (
              <TouchableOpacity
                style={styles.channelManageRow}
                onPress={() => { setSummarySource('local'); closeAccountModal(); }}
                accessibilityRole="button"
                accessibilityLabel="Abrir mi resumen de música local"
              >
                <View style={[styles.channelManageIcon, { backgroundColor: `${accentColor}22` }]}>
                  <Ionicons name="stats-chart-outline" size={17} color={accentColor} />
                </View>
                <View style={styles.channelManageCopy}>
                  <Text style={styles.channelManageTitle}>Mi resumen</Text>
                  <Text style={styles.channelManageSubtitle}>Estadísticas de la música del dispositivo</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              style={styles.channelManageRow}
              onPress={() => { setSummarySource('youtube'); closeAccountModal(); }}
              accessibilityRole="button"
              accessibilityLabel="Abrir mi resumen de YouTube"
            >
              <View style={[styles.channelManageIcon, { backgroundColor: `${accentColor}22` }]}>
                <Ionicons name="logo-youtube" size={17} color={accentColor} />
              </View>
              <View style={styles.channelManageCopy}>
                <Text style={styles.channelManageTitle}>Mi resumen YouTube</Text>
                <Text style={styles.channelManageSubtitle}>Música de YouTube reproducida en la app</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.channelManageRow}
              onPress={() => openFollowedChannels()}
              accessibilityRole="button"
              accessibilityLabel="Administrar artistas y canales que sigues"
            >
              <View style={styles.channelManageIcon}>
                <Ionicons name="people-outline" size={17} color={accentColor} />
              </View>
              <View style={styles.channelManageCopy}>
                <Text style={styles.channelManageTitle}>Canales y artistas</Text>
                <Text style={styles.channelManageSubtitle}>
                  {youtubeSubscriptions.length} seguidos • {hiddenYouTubeChannelIds.length} ocultos
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.channelManageRow}
              onPress={() => openFollowedChannels('playlists')}
              accessibilityRole="button"
              accessibilityLabel="Administrar playlists de YouTube"
            >
              <View style={styles.channelManageIcon}>
                <Ionicons name="musical-notes-outline" size={17} color={accentColor} />
              </View>
              <View style={styles.channelManageCopy}>
                <Text style={styles.channelManageTitle}>Playlists de YouTube</Text>
                <Text style={styles.channelManageSubtitle}>
                  {youtubePlaylists.length} playlists • {hiddenYouTubePlaylistIds.length} ocultas
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
            </TouchableOpacity>

            {/* App Customization */}
            <View style={styles.sectionCard}>
              <View style={styles.sectionTitleRow}>
                <Ionicons name="color-palette" size={18} color={accentColor} />
                <Text style={styles.sectionTitle}>Personalización de la App</Text>
              </View>

              <Text style={styles.fieldLabel}>Estilo de color</Text>
              <View style={styles.modeRow}>
                <TouchableOpacity
                  style={[
                    styles.modeCard,
                    appPrefs.accentMode === 'loop' && {
                      borderColor: accentColor,
                      backgroundColor: 'rgba(255,255,255,0.07)',
                    },
                  ]}
                  onPress={() => updateAppPrefs({ accentMode: 'loop' })}
                >
                  <View style={styles.modeDotsPair}>
                    <View style={[styles.themeDot, { backgroundColor: accentColor }]} />
                    <View
                      style={[
                        styles.themeDot,
                        { backgroundColor: secondaryAccentColor, marginLeft: -4 },
                      ]}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.modeTitle}>Bucle de colores</Text>
                    <Text style={styles.modeSub}>Transición suave</Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.modeCard,
                    appPrefs.accentMode === 'static' && {
                      borderColor: accentColor,
                      backgroundColor: 'rgba(255,255,255,0.07)',
                    },
                  ]}
                  onPress={() => updateAppPrefs({ accentMode: 'static' })}
                >
                  <View style={[styles.themeDot, { backgroundColor: accentColor }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.modeTitle}>Color estático</Text>
                    <Text style={styles.modeSub}>Un color fijo</Text>
                  </View>
                </TouchableOpacity>
              </View>

              {appPrefs.accentMode === 'static' ? (
                <>
                  <Text style={styles.fieldLabel}>Elige tu color estático</Text>
                  <View style={styles.themeRow}>
                    {ACCENT_THEMES.map((theme) => {
                      const selected = appPrefs.accentId === theme.id;
                      return (
                        <TouchableOpacity
                          key={theme.id}
                          style={[
                            styles.themePill,
                            selected && {
                              borderColor: theme.color,
                              backgroundColor: 'rgba(255,255,255,0.08)',
                            },
                          ]}
                          onPress={() =>
                            updateAppPrefs({ accentMode: 'static', accentId: theme.id })
                          }
                        >
                          <View
                            style={[styles.themeDot, { backgroundColor: theme.color }]}
                          />
                          <Text style={styles.themeLabel}>{theme.label}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </>
              ) : null}

              <Text style={styles.fieldLabel}>Cambiar nombre en la app</Text>
              <View style={styles.nameRow}>
                <TextInput
                  style={[styles.input, { flex: 1, marginBottom: 0 }]}
                  placeholder="Tu nombre o apodo..."
                  placeholderTextColor={COLORS.textMuted}
                  value={draftName}
                  onChangeText={setDraftName}
                />
                <TouchableOpacity
                  style={[styles.saveSmallBtn, { backgroundColor: accentColor }]}
                  onPress={handleSaveName}
                >
                  <Text style={styles.saveSmallText}>OK</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.switchRow}>
              <Text style={styles.switchLabel}>Mostrar en pantalla</Text>
                <Switch
                  value={appPrefs.showGreeting}
                  onValueChange={(v) => updateAppPrefs({ showGreeting: v })}
                  trackColor={{ false: COLORS.border, true: 'rgba(0,240,255,0.3)' }}
                  thumbColor={appPrefs.showGreeting ? accentColor : COLORS.textMuted}
                />
              </View>

              <Text style={styles.fieldLabel}>Velocidad por defecto</Text>
              <View style={styles.speedRow}>
                {SPEED_OPTIONS.map((rate) => {
                  const active = Math.abs(appPrefs.defaultPlaybackRate - rate) < 0.01;
                  return (
                    <TouchableOpacity
                      key={rate}
                      style={[
                        styles.speedChip,
                        active && { borderColor: accentColor },
                      ]}
                      onPress={() => {
                        updateAppPrefs({ defaultPlaybackRate: rate });
                        setPlaybackRate(rate);
                      }}
                    >
                      <Text
                        style={[
                          styles.speedText,
                          active && { color: accentColor },
                        ]}
                      >
                        {rate}x
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={styles.fieldLabel}>Tamaño de interfaz</Text>
              <View style={styles.interfaceSizeRow}>
                {INTERFACE_SIZE_OPTIONS.map((option) => {
                  const active = Math.abs(interfaceScaleDraft - option.scale) < 0.015;
                  return (
                    <TouchableOpacity
                      key={option.id}
                      style={[
                        styles.interfaceSizeChip,
                        active && {
                          borderColor: accentColor,
                          backgroundColor: `${accentColor}18`,
                        },
                      ]}
                      onPress={() => {
                        setInterfaceScaleDraft(option.scale);
                        void updateAppPrefs({
                          interfaceSize: option.id,
                          interfaceScale: option.scale,
                        });
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                    >
                      <Text
                        style={[
                          styles.interfaceSizeText,
                          active && { color: accentColor },
                        ]}
                      >
                        {option.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <View style={styles.interfaceScaleHeader}>
                <Text style={styles.interfaceScaleLabel}>Ajuste fino</Text>
                <Text style={[styles.interfaceScaleValue, { color: accentColor }]}>
                  {interfaceScaleDraft.toFixed(2)}×
                </Text>
              </View>
              <View style={styles.interfaceScaleSliderRow}>
                <Text style={styles.interfaceScaleBound}>{INTERFACE_SCALE_MIN.toFixed(2)}×</Text>
                <Slider
                  style={styles.interfaceScaleSlider}
                  minimumValue={INTERFACE_SCALE_MIN}
                  maximumValue={INTERFACE_SCALE_MAX}
                  step={0.02}
                  value={interfaceScaleDraft}
                  minimumTrackTintColor={accentColor}
                  maximumTrackTintColor={COLORS.border}
                  thumbTintColor={accentColor}
                  onValueChange={(value) => setInterfaceScaleDraft(Math.round(clampInterfaceScale(value) * 100) / 100)}
                  onSlidingComplete={commitInterfaceScale}
                  accessibilityLabel="Tamaño de toda la interfaz"
                  accessibilityValue={{
                    min: INTERFACE_SCALE_MIN,
                    max: INTERFACE_SCALE_MAX,
                    now: interfaceScaleDraft,
                    text: `${Math.round(interfaceScaleDraft * 100)} por ciento`,
                  }}
                />
                <Text style={styles.interfaceScaleBound}>{INTERFACE_SCALE_MAX.toFixed(2)}×</Text>
                <View style={styles.interfaceScaleStepGroup}>
                  <TouchableOpacity
                    style={styles.interfaceScaleStepBtn}
                    onPress={() => stepInterfaceScale(-0.02)}
                    disabled={interfaceScaleDraft <= INTERFACE_SCALE_MIN + 0.001}
                    accessibilityRole="button"
                    accessibilityLabel="Reducir tamaño de interfaz"
                  >
                    <Text style={styles.interfaceScaleStepText}>-</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.interfaceScaleStepBtn}
                    onPress={() => stepInterfaceScale(0.02)}
                    disabled={interfaceScaleDraft >= INTERFACE_SCALE_MAX - 0.001}
                    accessibilityRole="button"
                    accessibilityLabel="Aumentar tamaño de interfaz"
                  >
                    <Text style={styles.interfaceScaleStepText}>+</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>

            <View style={[styles.sectionCard, { borderColor: `${accentColor}55` }]}>
              <View style={styles.sectionTitleRow}>
                <Ionicons name="options-outline" size={18} color={accentColor} />
                <Text style={styles.sectionTitle}>Opciones de YouTube</Text>
              </View>

              <View style={styles.switchRow}>
                <Text style={styles.switchLabel}>Reproducir la siguiente canción automáticamente</Text>
                <Switch
                  value={appPrefs.youtubeAutoPlayNext}
                  onValueChange={(value) => void updateAppPrefs({ youtubeAutoPlayNext: value })}
                  trackColor={{ false: COLORS.border, true: `${accentColor}77` }}
                  thumbColor={appPrefs.youtubeAutoPlayNext ? accentColor : COLORS.textMuted}
                />
              </View>

              <TouchableOpacity
                style={[styles.smallBtn, { marginTop: 5, borderColor: `${accentColor}55` }]}
                onPress={() => {
                  closeAccountModal();
                  DeviceEventEmitter.emit('jhyanx-open-current-youtube');
                }}
                accessibilityRole="button"
                accessibilityLabel="Abrir el video actual en YouTube"
              >
                <Ionicons name="open-outline" size={16} color={accentColor} />
                <Text style={[styles.smallBtnText, { color: accentColor }]}>Abrir video actual en YouTube</Text>
              </TouchableOpacity>
            </View>

          </ScrollView>
        </View>
      </View>
    </Modal>
    <ListeningSummaryModal
      visible={summarySource !== null}
      source={summarySource || 'local'}
      onClose={() => setSummarySource(null)}
    />
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.78)',
    justifyContent: 'flex-end',
  },
  webBackdrop: {
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingVertical: 20,
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 24,
    maxHeight: '90%',
    borderTopWidth: 1.5,
  },
  webSheet: {
    width: '100%',
    maxWidth: 760,
    borderRadius: 26,
    borderWidth: 1.5,
    paddingHorizontal: 22,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  headerTitle: {
    color: COLORS.text,
    fontSize: 19,
    fontWeight: '800',
  },
  closeBtn: {
    padding: 4,
  },
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.bgElevated,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 10,
    borderWidth: 1,
  },
  noticeText: {
    flex: 1,
    color: COLORS.text,
    fontSize: 12.5,
    fontWeight: '600',
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.bgElevated,
    borderRadius: 16,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  avatar: {
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 2,
  },
  avatarFallback: {
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 1.5,
    backgroundColor: COLORS.surfaceHighlight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileName: {
    color: COLORS.text,
    fontSize: 17,
    fontWeight: '800',
  },
  profileSub: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    marginTop: 2,
  },
  websiteToast: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 7,
    marginBottom: 9,
    backgroundColor: 'rgba(18, 20, 30, 0.98)',
    borderRadius: 14,
    borderWidth: 1,
  },
  websiteToastText: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
    fontWeight: '600',
  },
  websiteRow: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    marginTop: 8,
    marginBottom: 12,
    backgroundColor: 'rgba(255,255,255,0.035)',
    borderRadius: 12,
  },
  personalPageWebsiteRow: {
    marginTop: 8,
  },
  playerLinkWebsiteRow: {
    marginTop: 8,
  },
  websiteRowText: {
    flex: 1,
    minWidth: 0,
    color: COLORS.textMuted,
    fontSize: 11.5,
  },
  websiteActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  websiteActionButton: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  sectionCard: {
    backgroundColor: COLORS.bgElevated,
    borderRadius: 16,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 8,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  channelManageRow: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 12,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: 'rgba(255,255,255,0.035)',
  },
  channelManageIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: COLORS.cyanSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  channelManageCopy: { flex: 1 },
  channelManageTitle: { color: COLORS.text, fontWeight: '700', fontSize: 12 },
  channelManageSubtitle: { color: COLORS.textMuted, fontSize: 10, marginTop: 3 },
  sectionTitle: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '700',
  },
  sectionSub: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    lineHeight: 18,
  },
  statusGood: {
    color: COLORS.cyan,
    fontSize: 13,
    fontWeight: '600',
  },
  errorText: {
    color: COLORS.red,
    fontSize: 12.5,
  },
  btnRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  smallBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 11,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  dangerBtn: {
    borderColor: 'rgba(255,59,92,0.4)',
  },
  smallBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  fieldLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    marginTop: 4,
  },
  modeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  modeCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  modeDotsPair: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  modeTitle: {
    color: COLORS.text,
    fontSize: 12.5,
    fontWeight: '700',
  },
  modeSub: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginTop: 1,
  },
  themeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  themePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 14,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  themeDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  themeLabel: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: '600',
  },
  nameRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  input: {
    backgroundColor: COLORS.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: COLORS.text,
    fontSize: 13,
    marginBottom: 8,
  },
  saveSmallBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
  },
  saveSmallText: {
    color: '#030303',
    fontWeight: '800',
    fontSize: 13,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  switchLabel: {
    color: COLORS.text,
    fontSize: 13.5,
    fontWeight: '600',
  },
  speedRow: {
    flexDirection: 'row',
    gap: 8,
  },
  speedChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  speedText: {
    color: COLORS.textSecondary,
    fontWeight: '700',
    fontSize: 13,
  },
  interfaceSizeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  interfaceSizeChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  interfaceSizeText: {
    color: COLORS.textSecondary,
    fontWeight: '700',
    fontSize: 12,
  },
  interfaceScaleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  interfaceScaleLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  interfaceScaleValue: {
    fontSize: 12,
    fontWeight: '800',
  },
  interfaceScaleSliderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  interfaceScaleSlider: {
    flex: 1,
    minWidth: 0,
    height: 34,
  },
  interfaceScaleBound: {
    color: COLORS.textMuted,
    fontSize: 9.5,
    fontWeight: '600',
  },
  interfaceScaleStepGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginLeft: 2,
  },
  interfaceScaleStepBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bgElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  interfaceScaleStepText: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '800',
    lineHeight: 18,
  },
  statsLine: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    lineHeight: 19,
  },
  importPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 12,
    paddingVertical: 11,
    marginTop: 2,
  },
  importPrimaryText: {
    color: '#05050A',
    fontWeight: '800',
    fontSize: 13.5,
  },
  backupBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.violet,
    borderRadius: 12,
    paddingVertical: 10,
    marginTop: 4,
  },
  backupText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13.5,
  },
  toggleDevRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 4,
  },
  toggleDevText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  guideNote: {
    color: COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 18,
    marginBottom: 6,
  },
  saveKeysBtn: {
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 4,
  },
  saveKeysText: {
    color: '#030303',
    fontSize: 14,
    fontWeight: '800',
  },
});
