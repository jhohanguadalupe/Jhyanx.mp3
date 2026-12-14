import React, { useEffect, useState } from 'react';
import {
  PermissionsAndroid,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { AccountModal } from './src/components/AccountModal';
import { FollowedChannelsModal } from './src/components/FollowedChannelsModal';
import { WebAccountModal } from './src/components/WebAccountModal';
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

function MainShell() {
  const { accentColor, appPrefs } = useAuth();
  const { setPlaybackRate } = usePlayer();

  const isWeb = Platform.OS === 'web';
  const [activeTab, setActiveTab] = useState<MainTab>(isWeb ? 'youtube' : 'library');
  const [playlistsSectionKey, setPlaylistsSectionKey] = useState<'playlists' | 'queue'>('playlists');
  const [playlistsRenderKey, setPlaylistsRenderKey] = useState(0);
  const [showFullPlayer, setShowFullPlayer] = useState(false);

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
        <View key="active-screen" style={styles.activeScreen}>
          {activeTab === 'library' ? (
            <LibraryScreen />
          ) : activeTab === 'playlists' ? (
            <PlaylistsScreen
              key={`${playlistsSectionKey}-${playlistsRenderKey}`}
              initialSection={playlistsSectionKey}
            />
          ) : null}
        </View>
        <View
          key="youtube-player-surface"
          pointerEvents={activeTab === 'youtube' ? 'auto' : 'box-none'}
          style={activeTab === 'youtube' ? styles.youtubeFullSurface : styles.youtubeDockSurface}
        >
          <YouTubeMusicScreen compact={activeTab !== 'youtube'} />
        </View>
      </View>

      {!isWeb ? <MiniPlayer onOpenFullPlayer={() => setShowFullPlayer(true)} /> : null}

      {/* The web has only YouTube, so omit its fixed tab bar to free space for lists. */}
      {!isWeb ? <View style={[styles.tabBar, { borderTopColor: `${accentColor}38` }]}>
        {!isWeb ? (
          <>
            <TabButton
              activeIcon="musical-notes"
              inactiveIcon="musical-notes-outline"
              label="Biblioteca"
              active={activeTab === 'library'}
              activeColor={accentColor}
              onPress={() => setActiveTab('library')}
            />
            <TabButton
              activeIcon="albums"
              inactiveIcon="albums-outline"
              label="Listas"
              active={activeTab === 'playlists'}
              activeColor={accentColor}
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
          onPress={() => setActiveTab('youtube')}
        />
      </View> : null}

      {!isWeb ? (
        <NowPlayingModal
          visible={showFullPlayer}
          onClose={() => setShowFullPlayer(false)}
          onOpenQueue={openQueueFromPlayer}
        />
      ) : null}

      {isWeb ? <WebAccountModal /> : <AccountModal />}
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
  onPress,
}: {
  activeIcon: keyof typeof Ionicons.glyphMap;
  inactiveIcon: keyof typeof Ionicons.glyphMap;
  label: string;
  active: boolean;
  activeColor?: string;
  onPress: () => void;
}) {
  const [focused, setFocused] = useState(false);

  return (
    <TouchableOpacity
      style={[styles.tabBtn, Platform.isTV && focused && styles.tabBtnFocused]}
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
          active && { backgroundColor: `${activeColor}22`, borderColor: `${activeColor}55` },
        ]}
      >
        <Ionicons
          name={active ? activeIcon : inactiveIcon}
          size={20}
          color={active ? activeColor : COLORS.textMuted}
        />
      </View>
      <Text style={[styles.tabLabel, active && { color: activeColor, fontWeight: '700' }]}>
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
  youtubeFullSurface: {
    ...StyleSheet.absoluteFill,
    zIndex: 2,
  },
  youtubeDockSurface: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 260,
    height: 282,
    zIndex: 2,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: 'rgba(10, 11, 18, 0.92)',
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 8,
    paddingBottom: 9,
    paddingHorizontal: 8,
  },
  tabBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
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
    paddingHorizontal: 16,
    paddingVertical: 5,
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
