import React, { useEffect, useState } from 'react';
import {
  Image,
  Linking,
  NativeModules,
  PermissionsAndroid,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { AccountModal } from './src/components/AccountModal';
import { FollowedChannelsModal } from './src/components/FollowedChannelsModal';
import { AppBackdrop } from './src/components/AppBackdrop';
import { MiniPlayer } from './src/components/MiniPlayer';
import { NowPlayingModal } from './src/components/NowPlayingModal';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { PlayerProvider, usePlayer } from './src/context/PlayerContext';
import { LibraryScreen } from './src/screens/LibraryScreen';
import { PlaylistsScreen } from './src/screens/PlaylistsScreen';
import { YouTubeMusicScreen } from './src/screens/YouTubeMusicScreen';
import { COLORS } from './src/theme/colors';
import type { MainTab } from './src/types/music';
import { IS_TV_EDITION } from './src/config/tvMode';
import { getInterfaceScale } from './src/utils/interfaceScale';

const APP_BRAND_ICON = require('./assets/icon.png');

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice?: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

function MainShell() {
  const { accentColor, appPrefs } = useAuth();
  const { setPlaybackRate } = usePlayer();
  const interfaceSizeScale = getInterfaceScale(appPrefs);
  const { width: windowWidth } = useWindowDimensions();

  const isWeb = Platform.OS === 'web';
  const isTvOnly = IS_TV_EDITION || Platform.isTV;
  const isWebPhone = isWeb && windowWidth < 768;
  const [activeTab, setActiveTab] = useState<MainTab>(isWeb || isTvOnly ? 'youtube' : 'library');
  const [playlistsSectionKey, setPlaylistsSectionKey] = useState<'playlists' | 'queue'>('playlists');
  const [playlistsRenderKey, setPlaylistsRenderKey] = useState(0);
  const [showFullPlayer, setShowFullPlayer] = useState(false);
  const [showBraveBgBanner, setShowBraveBgBanner] = useState(false);
  const braveBannerHandledRef = React.useRef(false);
  const [showWebInstallBanner, setShowWebInstallBanner] = useState(false);
  const [webInstallGuide, setWebInstallGuide] = useState(false);
  const deferredInstallPromptRef = React.useRef<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    if (!isWeb || typeof window === 'undefined') return;
    const win = window as Window & { navigator?: Navigator & { standalone?: boolean } };
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
    const isStandalone =
      Boolean(win.matchMedia?.('(display-mode: standalone)').matches) ||
      Boolean(win.matchMedia?.('(display-mode: fullscreen)').matches) ||
      Boolean(win.navigator?.standalone);
    if (!isStandalone && isWebPhone) {
      setShowWebInstallBanner(true);
    }

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      deferredInstallPromptRef.current = event as BeforeInstallPromptEvent;
      if (!isStandalone && isWebPhone) {
        setShowWebInstallBanner(true);
      }
    };
    const onAppInstalled = () => {
      deferredInstallPromptRef.current = null;
      setShowWebInstallBanner(false);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, [isWeb, isWebPhone]);

  useEffect(() => {
    if (!showWebInstallBanner) return;
    const timer = setTimeout(() => {
      setShowWebInstallBanner(false);
    }, webInstallGuide ? 12000 : 10000);
    return () => clearTimeout(timer);
  }, [showWebInstallBanner, webInstallGuide]);

  useEffect(() => {
    if (Platform.OS !== 'android' || isTvOnly) return;
    if (activeTab === 'youtube') {
      if (!braveBannerHandledRef.current) {
        setShowBraveBgBanner(true);
      }
    } else {
      setShowBraveBgBanner(false);
    }
  }, [activeTab]);

  useEffect(() => {
    if (!showBraveBgBanner) return;
    const timer = setTimeout(() => {
      braveBannerHandledRef.current = true;
      setShowBraveBgBanner(false);
    }, 10000);
    return () => clearTimeout(timer);
  }, [showBraveBgBanner]);

  useEffect(() => {
    setPlaybackRate(appPrefs.defaultPlaybackRate);
  }, [appPrefs.defaultPlaybackRate, setPlaybackRate]);

  useEffect(() => {
    if (Platform.OS !== 'android' || Number(Platform.Version) < 33) return;

    const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
    PermissionsAndroid.check(permission)
      .then((granted) => {
        if (granted) return;
        return PermissionsAndroid.request(permission, {
          title: 'Notificaciones de música',
          message:
            'Permite mostrar los controles de reproducción de Jhyanx.mp3 en las notificaciones y la pantalla bloqueada.',
          buttonPositive: 'Permitir',
          buttonNegative: 'Ahora no',
        });
      })
      .catch(() => {
        // Playback remains available if the notification prompt is unavailable.
      });
  }, []);

  const openQueueFromPlayer = () => {
    setPlaylistsSectionKey('queue');
    setPlaylistsRenderKey((k) => k + 1);
    setActiveTab('playlists');
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <StatusBar style="light" />
      <AppBackdrop />

      <View style={styles.screenArea}>
        {!isTvOnly ? (
          <View
            key="active-screen"
            style={styles.activeScreen}
            pointerEvents={activeTab === 'youtube' ? 'none' : 'auto'}
          >
            {!isWeb ? (
              <View
                style={[
                  styles.librarySurface,
                  activeTab !== 'library' && styles.hiddenLibrarySurface,
                ]}
                pointerEvents={activeTab === 'library' ? 'auto' : 'none'}
              >
                <LibraryScreen />
              </View>
            ) : null}
            {activeTab === 'playlists' ? (
              <PlaylistsScreen
                key={`${playlistsSectionKey}-${playlistsRenderKey}`}
                initialSection={playlistsSectionKey}
              />
            ) : null}
          </View>
        ) : null}
        <View
          key="youtube-player-surface"
          pointerEvents={activeTab === 'youtube' ? 'auto' : 'none'}
          style={[
            styles.youtubeFullSurface,
            activeTab !== 'youtube' && styles.hiddenYoutubeSurface,
          ]}
        >
          <YouTubeMusicScreen compact={false} isVisible={activeTab === 'youtube'} />
        </View>
      </View>

      {!isWeb && !isTvOnly && activeTab === 'library' ? (
        <MiniPlayer onOpenFullPlayer={() => setShowFullPlayer(true)} />
      ) : null}

      {/* The web and TV edition have only YouTube, so omit the fixed tab bar to free space for lists. */}
      {!isWeb && !isTvOnly ? <View style={[styles.tabBar, {
        borderTopColor: `${accentColor}38`,
        paddingTop: 4 * interfaceSizeScale,
        paddingBottom: 5 * interfaceSizeScale,
        paddingHorizontal: 8 * interfaceSizeScale,
      }]}>
        {!isWeb ? (
          <>
            <TabButton
              activeIcon="musical-notes"
              inactiveIcon="musical-notes-outline"
              label="Biblioteca"
              active={activeTab === 'library'}
              activeColor={accentColor}
              sizeScale={interfaceSizeScale}
              onPress={() => setActiveTab('library')}
            />
            <TabButton
              activeIcon="albums"
              inactiveIcon="albums-outline"
              label="Listas"
              active={activeTab === 'playlists'}
              activeColor={accentColor}
              sizeScale={interfaceSizeScale}
              onPress={() => {
                setPlaylistsSectionKey('playlists');
                setActiveTab('playlists');
              }}
            />
          </>
        ) : null}
        <TabButton
          activeIcon="logo-youtube"
          inactiveIcon="logo-youtube"
          label="YouTube"
          active={activeTab === 'youtube'}
          activeColor={COLORS.red}
          sizeScale={interfaceSizeScale}
          onPress={() => setActiveTab('youtube')}
        />
      </View> : null}

      {Platform.OS === 'android' && activeTab === 'youtube' && showBraveBgBanner ? (
        <View
          style={[
            styles.braveHintCard,
            {
              bottom: 92 * interfaceSizeScale,
            },
          ]}
        >
          <View style={styles.braveHintHeaderRow}>
            <View style={styles.braveHintIconWrap}>
              <Ionicons name="logo-youtube" size={24 * interfaceSizeScale} color="#FF2E54" />
            </View>
            <View style={styles.braveHintBody}>
              <Text style={[styles.braveHintTitle, { fontSize: 14.5 * interfaceSizeScale }]}>
                Escucha YouTube
              </Text>
              <Text style={[styles.braveHintDesc, { fontSize: 12 * interfaceSizeScale }]}>
                Escuchar música en segundo plano
              </Text>
              <TouchableOpacity
                style={styles.braveHintPillBtn}
                activeOpacity={0.85}
                onPress={() => {
                  braveBannerHandledRef.current = true;
                  setShowBraveBgBanner(false);
                  const targetUrl = 'https://jhyanxmp3.pages.dev/';
                  const braveTab = NativeModules.BraveTabModule;
                  if (braveTab && typeof braveTab.openUrl === 'function') {
                    void braveTab.openUrl(targetUrl).catch(() => {
                      void Linking.openURL(targetUrl);
                    });
                  } else {
                    void Linking.openURL(targetUrl);
                  }
                }}
              >
                <Ionicons name="open-outline" size={14 * interfaceSizeScale} color="#0A0B12" />
                <Text style={[styles.braveHintPillText, { fontSize: 12.5 * interfaceSizeScale }]}>
                  jhyanxmp3.pages.dev
                </Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              style={styles.braveHintClose}
              onPress={() => {
                braveBannerHandledRef.current = true;
                setShowBraveBgBanner(false);
              }}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Ionicons name="close" size={18 * interfaceSizeScale} color="#9BA3B8" />
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      {isWebPhone && showWebInstallBanner ? (
        <View style={styles.webInstallCenterOverlay} pointerEvents="box-none">
          <View style={styles.webInstallCenterCard}>
            <View style={styles.braveHintHeaderRow}>
            <View style={styles.braveHintIconWrap}>
              <Image
                source={APP_BRAND_ICON}
                style={{
                  width: 28 * interfaceSizeScale,
                  height: 28 * interfaceSizeScale,
                  borderRadius: 14 * interfaceSizeScale,
                }}
                resizeMode="cover"
              />
            </View>
            <View style={styles.braveHintBody}>
              <Text style={[styles.braveHintTitle, { fontSize: 14.5 * interfaceSizeScale }]}>
                Instalar App
              </Text>
              <Text style={[styles.braveHintDesc, { fontSize: 12 * interfaceSizeScale }]}>
                {webInstallGuide
                  ? 'Toca el menú ⋮ del navegador y elige "Instalar aplicación" o "Añadir a pantalla de inicio".'
                  : 'Para facilitar el acceso'}
              </Text>
              <TouchableOpacity
                style={styles.braveHintPillBtn}
                activeOpacity={0.85}
                onPress={() => {
                  const promptEvent = deferredInstallPromptRef.current;
                  if (promptEvent) {
                    void promptEvent.prompt().then(async () => {
                      try {
                        const choice = await promptEvent.userChoice;
                        if (choice?.outcome === 'accepted') {
                          setShowWebInstallBanner(false);
                        }
                      } catch {
                        // Ignore userChoice read error.
                      }
                      deferredInstallPromptRef.current = null;
                    });
                  } else {
                    setWebInstallGuide(true);
                  }
                }}
              >
                <Ionicons name="download-outline" size={14 * interfaceSizeScale} color="#0A0B12" />
                <Text style={[styles.braveHintPillText, { fontSize: 12.5 * interfaceSizeScale }]}>
                  Instalar Jhyanx.mp3 Web
                </Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              style={styles.braveHintClose}
              onPress={() => setShowWebInstallBanner(false)}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Ionicons name="close" size={18 * interfaceSizeScale} color="#9BA3B8" />
            </TouchableOpacity>
          </View>
          </View>
        </View>
      ) : null}

      {!isWeb && !isTvOnly ? (
        <NowPlayingModal
          visible={showFullPlayer}
          onClose={() => setShowFullPlayer(false)}
          onOpenQueue={openQueueFromPlayer}
        />
      ) : null}

      <AccountModal />
      <FollowedChannelsModal />
    </SafeAreaView>
  );
}

function TabButton({
  activeIcon,
  inactiveIcon,
  label,
  active,
  activeColor = COLORS.cyan,
  sizeScale = 1,
  onPress,
}: {
  activeIcon: keyof typeof Ionicons.glyphMap;
  inactiveIcon: keyof typeof Ionicons.glyphMap;
  label: string;
  active: boolean;
  activeColor?: string;
  sizeScale?: number;
  onPress: () => void;
}) {
  const [focused, setFocused] = useState(false);

  return (
    <TouchableOpacity
      style={[styles.tabBtn, { gap: 2 * sizeScale }, Platform.isTV && focused && styles.tabBtnFocused]}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      hasTVPreferredFocus={active}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      activeOpacity={0.78}
    >
      <View
        style={[
          styles.tabIconPill,
          { width: 36 * sizeScale, height: 36 * sizeScale, borderRadius: 13 * sizeScale },
          active && { backgroundColor: `${activeColor}22`, borderColor: `${activeColor}55` },
        ]}
      >
        <Ionicons
          name={active ? activeIcon : inactiveIcon}
          size={20 * sizeScale}
          color={active ? activeColor : COLORS.textMuted}
        />
      </View>
      <Text style={[styles.tabLabel, { fontSize: 11.5 * sizeScale }, active && { color: activeColor, fontWeight: '700' }]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <PlayerProvider>
          <MainShell />
        </PlayerProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  screenArea: {
    flex: 1,
    position: 'relative',
  },
  activeScreen: {
    flex: 1,
  },
  librarySurface: {
    ...StyleSheet.absoluteFill,
  },
  hiddenLibrarySurface: {
    opacity: 0,
  },
  youtubeFullSurface: {
    ...StyleSheet.absoluteFill,
    zIndex: 2,
  },
  hiddenYoutubeSurface: {
    opacity: 0,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: 'rgba(10, 11, 18, 0.92)',
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 4,
    paddingBottom: 5,
    paddingHorizontal: 8,
  },
  braveHintCard: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 20,
    backgroundColor: 'rgba(13, 15, 24, 0.97)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 14,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.45,
    shadowRadius: 16,
    elevation: 10,
  },
  webInstallCenterOverlay: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 14,
    right: 14,
    zIndex: 30,
    justifyContent: 'center',
  },
  webInstallCenterCard: {
    backgroundColor: 'rgba(13, 15, 24, 0.97)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 14,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.5,
    shadowRadius: 18,
    elevation: 12,
  },
  braveHintHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  braveHintIconWrap: {
    paddingTop: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  braveHintBody: {
    flex: 1,
    alignItems: 'flex-start',
  },
  braveHintTitle: {
    color: '#FFFFFF',
    fontWeight: '800',
    marginBottom: 4,
  },
  braveHintDesc: {
    color: '#A5ACBF',
    lineHeight: 17,
    marginBottom: 12,
  },
  braveHintPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 999,
    paddingVertical: 8,
    paddingHorizontal: 16,
    gap: 7,
  },
  braveHintPillText: {
    color: '#0A0B12',
    fontWeight: '700',
  },
  braveHintClose: {
    padding: 2,
  },
  tabBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderWidth: 2,
    borderColor: 'transparent',
    borderRadius: 18,
    paddingVertical: 2,
  },
  tabBtnFocused: {
    borderColor: COLORS.cyan,
    backgroundColor: 'rgba(255,255,255,0.08)',
    transform: [{ scale: 1.08 }],
  },
  tabIconPill: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  tabLabel: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: '600',
  },
});
