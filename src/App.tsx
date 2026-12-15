import { useEffect, useState } from 'react';
import { Disc3, ListMusic, Youtube } from 'lucide-react';
import { AccountModal } from './components/AccountModal';
import { AppBackdrop } from './components/AppBackdrop';
import { MiniPlayer } from './components/MiniPlayer';
import { NowPlayingModal } from './components/NowPlayingModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { AuthProvider, useAuth } from './context/AuthContext';
import { PlayerProvider, usePlayer } from './context/PlayerContext';
import { LibraryScreen } from './screens/LibraryScreen';
import { PlaylistsScreen } from './screens/PlaylistsScreen';
import { YouTubeMusicScreen } from './screens/YouTubeMusicScreen';
import { COLORS } from './theme/colors';
import type { MainTab } from './types/music';

function MainShell() {
  const { appPrefs } = useAuth();
  const {
    currentTrack,
    currentTime,
    setPlaybackRate,
    togglePlayPause,
    seekTo,
    playNext,
    playPrevious,
  } = usePlayer();

  const [activeTab, setActiveTab] = useState<MainTab>('library');
  const [playlistsSectionKey, setPlaylistsSectionKey] = useState<'playlists' | 'queue'>('playlists');
  const [playlistsRenderKey, setPlaylistsRenderKey] = useState(0);
  const [showFullPlayer, setShowFullPlayer] = useState(false);

  useEffect(() => {
    setPlaybackRate(appPrefs.defaultPlaybackRate);
  }, [appPrefs.defaultPlaybackRate, setPlaybackRate]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName || '';
      const isEditing =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable;
      if (isEditing) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setActiveTab('library');
        window.dispatchEvent(new CustomEvent('focus-library-search'));
        return;
      }

      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setActiveTab('library');
        window.dispatchEvent(new CustomEvent('focus-library-search'));
        return;
      }

      if (!currentTrack) return;

      if (e.code === 'Space' && tag !== 'BUTTON' && tag !== 'A') {
        e.preventDefault();
        togglePlayPause();
      } else if (e.key === 'ArrowRight' && e.shiftKey) {
        e.preventDefault();
        playNext();
      } else if (e.key === 'ArrowLeft' && e.shiftKey) {
        e.preventDefault();
        playPrevious();
      } else if (e.key === 'ArrowRight' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        seekTo(currentTime + 5);
      } else if (e.key === 'ArrowLeft' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        seekTo(Math.max(0, currentTime - 5));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentTime, currentTrack, playNext, playPrevious, seekTo, togglePlayPause]);

  const openQueueFromPlayer = () => {
    setPlaylistsSectionKey('queue');
    setPlaylistsRenderKey((k) => k + 1);
    setActiveTab('playlists');
  };

  const activeAccent = 'var(--accent, #00F0FF)';
  const sizeMode = appPrefs.uiSize || 'normal';

  return (
    <div className={`app-shell ui-size-${sizeMode}`}>
      <OfflineIndicator />
      <AppBackdrop />

      <div className="main-layout">
        <div style={{ flex: 1, minHeight: 0, display: activeTab === 'library' ? 'flex' : 'none', flexDirection: 'column' }}>
          <LibraryScreen />
        </div>

        <div style={{ flex: 1, minHeight: 0, display: activeTab === 'playlists' ? 'flex' : 'none', flexDirection: 'column' }}>
          <PlaylistsScreen
            key={`${playlistsSectionKey}-${playlistsRenderKey}`}
            initialSection={playlistsSectionKey}
          />
        </div>

        <div style={{ flex: 1, minHeight: 0, display: activeTab === 'youtube' ? 'flex' : 'none', flexDirection: 'column' }}>
          <YouTubeMusicScreen />
        </div>

        <MiniPlayer onOpenFullPlayer={() => setShowFullPlayer(true)} />

        <nav className="tab-bar" style={{ borderTopColor: 'var(--accent-38, #00F0FF38)' }}>
          <button
            type="button"
            className="tab-btn"
            onClick={() => setActiveTab('library')}
          >
            <span
              className="tab-icon-pill"
              style={
                activeTab === 'library'
                  ? {
                      backgroundColor: 'var(--accent-22, #00F0FF22)',
                      borderColor: 'var(--accent-55, #00F0FF55)',
                    }
                  : undefined
              }
            >
              <Disc3 size={20} color={activeTab === 'library' ? activeAccent : COLORS.textMuted} />
            </span>
            <span
              className="tab-label"
              style={activeTab === 'library' ? { color: activeAccent, fontWeight: 700 } : undefined}
            >
              Biblioteca
            </span>
          </button>

          <button
            type="button"
            className="tab-btn"
            onClick={() => {
              setPlaylistsSectionKey('playlists');
              setActiveTab('playlists');
            }}
          >
            <span
              className="tab-icon-pill"
              style={
                activeTab === 'playlists'
                  ? {
                      backgroundColor: 'var(--accent-22, #00F0FF22)',
                      borderColor: 'var(--accent-55, #00F0FF55)',
                    }
                  : undefined
              }
            >
              <ListMusic size={20} color={activeTab === 'playlists' ? activeAccent : COLORS.textMuted} />
            </span>
            <span
              className="tab-label"
              style={activeTab === 'playlists' ? { color: activeAccent, fontWeight: 700 } : undefined}
            >
              Listas
            </span>
          </button>

          <button
            type="button"
            className="tab-btn"
            onClick={() => setActiveTab('youtube')}
          >
            <span
              className="tab-icon-pill"
              style={
                activeTab === 'youtube'
                  ? { backgroundColor: `${COLORS.red}22`, borderColor: `${COLORS.red}55` }
                  : undefined
              }
            >
              <Youtube size={20} color={activeTab === 'youtube' ? COLORS.red : COLORS.textMuted} />
            </span>
            <span
              className="tab-label"
              style={activeTab === 'youtube' ? { color: COLORS.red, fontWeight: 700 } : undefined}
            >
              YouTube
            </span>
          </button>
        </nav>
      </div>

      <NowPlayingModal
        visible={showFullPlayer}
        onClose={() => setShowFullPlayer(false)}
        onOpenQueue={openQueueFromPlayer}
      />

      <AccountModal />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <PlayerProvider>
        <MainShell />
      </PlayerProvider>
    </AuthProvider>
  );
}
