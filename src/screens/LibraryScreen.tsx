import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Disc3,
  FolderCheck,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Shuffle,
  Type,
  X,
} from 'lucide-react';
import { AccountAvatarButton } from '../components/AccountAvatarButton';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { TrackActionsModal } from '../components/TrackActionsModal';
import { TrackRow } from '../components/TrackRow';
import { useAuth } from '../context/AuthContext';
import { usePlayer } from '../context/PlayerContext';
import { COLORS } from '../theme/colors';
import type { Track } from '../types/music';
import { extractAudioFilesFromDataTransfer } from '../utils/musicStorage';

type LibraryFilter = 'all' | 'favorites' | 'recent';
type SortOrder = 'modified' | 'alpha';

export function LibraryScreen() {
  const { displayName, appPrefs } = useAuth();
  const activeAccent = 'var(--accent, #00F0FF)';
  const {
    allTracks,
    favoriteIds,
    recentIds,
    currentTrack,
    isPlaying,
    isScanning,
    scanProgress,
    permissionStatus,
    libraryFolderName,
    scanNotice,
    clearScanNotice,
    clearPlaybackError,
    playbackError,
    canUseDirectoryHandle,
    requestDirectoryAccess,
    rescanLibrary,
    scanAudioFiles,
    playTrack,
    toggleFavorite,
  } = usePlayer();

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [sortBy, setSortBy] = useState<SortOrder>('modified');
  const [showSortMenu, setShowSortMenu] = useState(false);
  const [selectedTrack, setSelectedTrack] = useState<Track | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const audioFilesInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);

  useEffect(() => {
    const onFocusSearch = () => {
      searchInputRef.current?.focus();
    };
    window.addEventListener('focus-library-search', onFocusSearch);
    return () => window.removeEventListener('focus-library-search', onFocusSearch);
  }, []);

  const favoriteIdSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const actualFavoriteCount = useMemo(
    () => allTracks.filter((t) => favoriteIdSet.has(t.id)).length,
    [allTracks, favoriteIdSet]
  );

  const filteredTracks = useMemo(() => {
    let base: Track[] = allTracks;
    if (filter === 'favorites') {
      base = allTracks.filter((t) => favoriteIdSet.has(t.id));
    } else if (filter === 'recent') {
      const map = new Map(allTracks.map((t) => [t.id, t]));
      base = recentIds.map((id) => map.get(id)).filter((t): t is Track => Boolean(t));
    }

    const q = search.trim().toLowerCase();
    const matched = !q
      ? base
      : base.filter(
          (t) =>
            t.title.toLowerCase().includes(q) ||
            t.artist.toLowerCase().includes(q) ||
            t.album.toLowerCase().includes(q)
        );

    return [...matched].sort((a, b) => {
      if (sortBy === 'alpha') {
        return a.title.localeCompare(b.title, 'es', { sensitivity: 'base' });
      }
      if (b.addedAt !== a.addedAt) return b.addedAt - a.addedAt;
      return a.title.localeCompare(b.title, 'es', { sensitivity: 'base' });
    });
  }, [allTracks, favoriteIdSet, filter, recentIds, search, sortBy]);

  const handleGrantAccess = () => {
    if (canUseDirectoryHandle) {
      void requestDirectoryAccess().then((res) => {
        if (res === 'fallback') {
          folderInputRef.current?.click();
        }
      });
      return;
    }

    const input = folderInputRef.current;
    if (input && 'webkitdirectory' in input) {
      input.click();
    } else {
      audioFilesInputRef.current?.click();
    }
  };

  const handleRescan = () => {
    if (canUseDirectoryHandle) {
      void rescanLibrary().then((res) => {
        if (res === 'fallback') {
          folderInputRef.current?.click();
        }
      });
      return;
    }
    const input = folderInputRef.current;
    if (input && 'webkitdirectory' in input) {
      input.click();
    } else {
      audioFilesInputRef.current?.click();
    }
  };

  const handleFolderSelected = async (e: React.ChangeEvent<HTMLInputElement>, replace: boolean) => {
    if (e.target.files && e.target.files.length > 0) {
      await scanAudioFiles(e.target.files, replace);
    }
    e.target.value = '';
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDragging(false);
    const extracted = await extractAudioFilesFromDataTransfer(e.dataTransfer);
    if (extracted.length > 0) {
      await scanAudioFiles(extracted, false);
    } else {
      await scanAudioFiles([], false);
    }
  };

  return (
    <div
      className="screen-scroll"
      onDragEnter={(e) => {
        e.preventDefault();
        dragDepthRef.current += 1;
        setIsDragging(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
      }}
      onDragLeave={() => {
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) {
          setIsDragging(false);
        }
      }}
      onDrop={(e) => void handleDrop(e)}
    >
      <input
        ref={folderInputRef}
        type="file"
        multiple
        hidden
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
        onChange={(e) => void handleFolderSelected(e, true)}
      />
      <input
        ref={audioFilesInputRef}
        type="file"
        accept="audio/*"
        multiple
        hidden
        onChange={(e) => void handleFolderSelected(e, false)}
      />

      {/* Hero Header */}
      <div
        className="hero-header"
        style={{
          background:
            'linear-gradient(180deg, var(--accent-12, #00F0FF12) 0%, rgba(157, 78, 221, 0.04) 55%, transparent 100%)',
        }}
      >
        <div className="header-row">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', minWidth: 0 }}>
            <div style={{ minWidth: 0 }}>
              <div
                className="brand-pill"
                style={{
                  position: 'relative',
                  overflow: 'hidden',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  borderColor: 'var(--accent-44, #00F0FF44)',
                  backgroundColor: 'var(--accent-16, #00F0FF16)',
                  paddingLeft: 6,
                  paddingRight: 10,
                }}
              >
                <img
                  src="/icon.png"
                  alt=""
                  style={{
                    position: 'absolute',
                    right: 6,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    width: 26,
                    height: 26,
                    borderRadius: 6,
                    objectFit: 'cover',
                    opacity: 0.14,
                    pointerEvents: 'none',
                  }}
                />
                <img
                  src="/icon.png"
                  alt="Jhyanx.mp3"
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: 3,
                    objectFit: 'cover',
                    flexShrink: 0,
                    zIndex: 1,
                  }}
                />
                <span className="brand-dot" style={{ backgroundColor: activeAccent, zIndex: 1 }} />
                <span className="brand-text" style={{ color: activeAccent, zIndex: 1 }}>
                  {appPrefs.showGreeting
                    ? `JHYANX.MP3 • HOLA, ${displayName.toUpperCase()}`
                    : 'JHYANX.MP3'}
                </span>
              </div>
              <h1 className="page-title">Tu Música</h1>
            </div>
          </div>

          <div className="header-actions">
            <PWAInstallButton compact />
            <AccountAvatarButton />
          </div>
        </div>

        {/* Search Input */}
        <div className="search-box" style={{ borderColor: 'var(--accent-2c, #00F0FF2C)' }}>
          <Search size={17} color={COLORS.textMuted} />
          <input
            ref={searchInputRef}
            className="search-input"
            placeholder="Buscar canción, artista o álbum... (pulsa /)"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search ? (
            <button type="button" onClick={() => setSearch('')}>
              <X size={17} color={COLORS.textMuted} />
            </button>
          ) : null}
        </div>

        {/* Quick Actions Row */}
        <div className="quick-row">
          <button
            type="button"
            className="sort-trigger"
            style={{ borderColor: showSortMenu ? activeAccent : 'var(--accent-44, #00F0FF44)' }}
            onClick={() => setShowSortMenu((prev) => !prev)}
          >
            <ArrowUpDown size={14} color={activeAccent} />
            <span>
              Ordenar por:{' '}
              <strong style={{ color: activeAccent }}>
                {sortBy === 'modified' ? 'Fecha' : 'A–Z'}
              </strong>
            </span>
            {showSortMenu ? (
              <ChevronUp size={14} color={COLORS.textSecondary} />
            ) : (
              <ChevronDown size={14} color={COLORS.textSecondary} />
            )}
          </button>

          <div className="playback-actions">
            {allTracks.length > 0 ? (
              <button
                type="button"
                className="icon-only-action"
                onClick={handleRescan}
                disabled={isScanning}
                title={
                  libraryFolderName
                    ? `Actualizar música (${libraryFolderName})`
                    : 'Actualizar carpeta de música'
                }
              >
                <RefreshCw
                  size={16}
                  color={isScanning ? activeAccent : COLORS.textSecondary}
                  className={isScanning ? 'spin-icon' : undefined}
                />
              </button>
            ) : null}

            <button
              type="button"
              className="icon-only-action"
              onClick={() => filteredTracks.length > 0 && playTrack(filteredTracks[0], filteredTracks)}
              disabled={filteredTracks.length === 0}
              title="Reproducir"
            >
              <Play size={16} color={activeAccent} fill={activeAccent} />
            </button>

            <button
              type="button"
              className="icon-only-action"
              onClick={() => {
                if (filteredTracks.length === 0) return;
                const rand = filteredTracks[Math.floor(Math.random() * filteredTracks.length)];
                playTrack(rand, filteredTracks, { enableShuffle: true });
              }}
              disabled={filteredTracks.length === 0}
              title="Reproducción aleatoria"
            >
              <Shuffle size={17} color={COLORS.magenta} />
            </button>
          </div>
        </div>

        {showSortMenu ? (
          <div className="sort-dropdown" style={{ borderColor: 'var(--accent-55, #00F0FF55)' }}>
            <button
              type="button"
              className="sort-option"
              style={sortBy === 'modified' ? { backgroundColor: 'var(--accent-1a, #00F0FF1A)' } : undefined}
              onClick={() => {
                setSortBy('modified');
                setShowSortMenu(false);
              }}
            >
              <Clock size={16} color={sortBy === 'modified' ? activeAccent : COLORS.textSecondary} />
              <span style={{ flex: 1, color: sortBy === 'modified' ? activeAccent : COLORS.text }}>
                Por fecha de modificación
              </span>
              {sortBy === 'modified' ? <Check size={16} color={activeAccent} /> : null}
            </button>

            <button
              type="button"
              className="sort-option"
              style={sortBy === 'alpha' ? { backgroundColor: 'var(--accent-1a, #00F0FF1A)' } : undefined}
              onClick={() => {
                setSortBy('alpha');
                setShowSortMenu(false);
              }}
            >
              <Type size={16} color={sortBy === 'alpha' ? activeAccent : COLORS.textSecondary} />
              <span style={{ flex: 1, color: sortBy === 'alpha' ? activeAccent : COLORS.text }}>
                Por orden alfabético (A–Z)
              </span>
              {sortBy === 'alpha' ? <Check size={16} color={activeAccent} /> : null}
            </button>
          </div>
        ) : null}

        {/* Filter Chips */}
        <div className="filter-row">
          {(
            [
              { id: 'all', label: `Todas (${allTracks.length})` },
              { id: 'favorites', label: `Favoritas (${actualFavoriteCount})` },
              { id: 'recent', label: 'Recientes' },
            ] as const
          ).map((chip) => {
            const active = filter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                className="filter-chip"
                style={
                  active
                    ? {
                        backgroundColor: 'var(--accent-22, #00F0FF22)',
                        borderColor: activeAccent,
                        color: activeAccent,
                        fontWeight: 700,
                      }
                    : undefined
                }
                onClick={() => setFilter(chip.id)}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      </div>

      {isDragging ? (
        <div
          style={{
            margin: '0 20px 12px',
            padding: 18,
            borderRadius: 16,
            border: `2px dashed ${activeAccent}`,
            background: 'var(--accent-16, #00F0FF16)',
            textAlign: 'center',
            fontWeight: 700,
            color: activeAccent,
          }}
        >
          Suelta aquí tu carpeta o archivos MP3 / FLAC / M4A
        </div>
      ) : null}

      {permissionStatus === 'reauth' && allTracks.length > 0 ? (
        <div
          style={{
            margin: '0 20px 10px',
            padding: '10px 14px',
            borderRadius: 12,
            background: 'var(--accent-16, #00F0FF16)',
            border: '1px solid var(--accent-55, #00F0FF55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <FolderCheck size={16} color={activeAccent} style={{ flexShrink: 0 }} />
            <span style={{ fontSize: 12.5, color: COLORS.text }}>
              Confirma el permiso para sincronizar cambios en{' '}
              <strong>{libraryFolderName || 'tu carpeta de música'}</strong>.
            </span>
          </div>
          <button
            type="button"
            onClick={handleGrantAccess}
            style={{
              background: activeAccent,
              color: '#07070D',
              padding: '6px 12px',
              borderRadius: 9,
              fontSize: 12,
              fontWeight: 800,
              flexShrink: 0,
            }}
          >
            Permitir
          </button>
        </div>
      ) : null}

      {scanNotice ? (
        <div
          style={{
            margin: '0 20px 10px',
            padding: '9px 12px',
            borderRadius: 12,
            background: 'rgba(255, 255, 255, 0.06)',
            border: `1px solid ${COLORS.borderStrong}`,
            color: COLORS.textSecondary,
            fontSize: 12.5,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <span>{scanNotice}</span>
          <button type="button" onClick={clearScanNotice} aria-label="Cerrar aviso">
            <X size={15} color={COLORS.textMuted} />
          </button>
        </div>
      ) : null}

      {playbackError ? (
        <div
          style={{
            margin: '0 20px 10px',
            padding: '10px 14px',
            borderRadius: 12,
            background: 'rgba(255, 59, 92, 0.14)',
            border: `1px solid ${COLORS.red}`,
            color: COLORS.red,
            fontSize: 13,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <span>{playbackError}</span>
          <button type="button" onClick={clearPlaybackError} aria-label="Cerrar error">
            <X size={15} color={COLORS.red} />
          </button>
        </div>
      ) : null}

      {isScanning ? (
        <div style={{ padding: '12px 20px', color: activeAccent, fontSize: 13, fontWeight: 600 }}>
          {scanProgress
            ? `Escaneando canciones y carátulas (${scanProgress.done} / ${scanProgress.total})...`
            : 'Buscando archivos de música en tu carpeta...'}
        </div>
      ) : null}

      <div className="list-content">
        {permissionStatus === 'checking' && allTracks.length === 0 ? (
          <div className="empty-card">
            <Disc3 size={48} color={activeAccent} />
            <h2 className="empty-title">Buscando tu música...</h2>
            <p className="empty-sub">Comprobando el acceso a tus archivos MP3 locales.</p>
          </div>
        ) : filteredTracks.length === 0 ? (
          filter === 'all' && !search.trim() ? (
            <div className="empty-card">
              <ShieldCheck size={48} color={activeAccent} />
              <h2 className="empty-title">
                {permissionStatus === 'denied'
                  ? 'Permiso de música denegado'
                  : 'Permitir acceso a tu música'}
              </h2>
              <p className="empty-sub">
                Concede acceso a tu carpeta de música para detectar automáticamente todos tus archivos
                MP3, FLAC o M4A, carátulas y duración sin volver a cargarlos cada vez.
              </p>
              <div className="empty-actions">
                <button
                  type="button"
                  className="primary-cta"
                  style={{ backgroundColor: activeAccent }}
                  onClick={handleGrantAccess}
                  disabled={isScanning}
                >
                  <ShieldCheck size={17} />
                  {permissionStatus === 'denied'
                    ? 'Volver a pedir permiso'
                    : 'Permitir acceso a mis MP3'}
                </button>
              </div>
              <button
                type="button"
                onClick={() => audioFilesInputRef.current?.click()}
                style={{
                  marginTop: 6,
                  color: COLORS.textMuted,
                  fontSize: 12.5,
                  textDecoration: 'underline',
                }}
              >
                O seleccionar archivos MP3 directamente
              </button>
            </div>
          ) : (
            <div className="empty-card">
              <Disc3 size={44} color={COLORS.textMuted} />
              <h2 className="empty-title">No hay canciones aquí todavía</h2>
              <p className="empty-sub">
                {search.trim()
                  ? 'Prueba con otro nombre de canción, artista o álbum.'
                  : filter === 'favorites'
                    ? 'Marca canciones con el corazón para verlas aquí.'
                    : 'Las canciones que reproduzcas aparecerán aquí automáticamente.'}
              </p>
            </div>
          )
        ) : (
          filteredTracks.map((track) => (
            <TrackRow
              key={track.id}
              track={track}
              isActive={currentTrack?.id === track.id}
              isPlaying={isPlaying}
              isFavorite={favoriteIdSet.has(track.id)}
              onPress={(t) => playTrack(t, filteredTracks)}
              onToggleFavorite={toggleFavorite}
              onMore={setSelectedTrack}
            />
          ))
        )}
      </div>

      <TrackActionsModal track={selectedTrack} onClose={() => setSelectedTrack(null)} />
    </div>
  );
}
