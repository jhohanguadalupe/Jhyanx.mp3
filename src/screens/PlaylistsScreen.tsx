import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Disc,
  Heart,
  ListMusic,
  MinusCircle,
  Music,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { AccountAvatarButton } from '../components/AccountAvatarButton';
import { ArtworkTile } from '../components/ArtworkTile';
import { TrackActionsModal } from '../components/TrackActionsModal';
import { TrackRow } from '../components/TrackRow';
import { useAuth } from '../context/AuthContext';
import { usePlayer } from '../context/PlayerContext';
import { COLORS } from '../theme/colors';
import type { Playlist, Track } from '../types/music';

type SubView = 'playlists' | 'queue';

export function PlaylistsScreen({ initialSection = 'playlists' }: { initialSection?: SubView }) {
  const { accentColor } = useAuth();
  const {
    allTracks,
    playlists,
    favoriteIds,
    queue,
    queueIndex,
    currentTrack,
    isPlaying,
    isFavorite,
    toggleFavorite,
    playTrack,
    playQueueIndex,
    createPlaylist,
    deletePlaylist,
    removeTrackFromPlaylist,
    removeFromQueue,
    clearQueue,
  } = usePlayer();

  const [section, setSection] = useState<SubView>(initialSection);
  const [openedPlaylistId, setOpenedPlaylistId] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [selectedTrack, setSelectedTrack] = useState<Track | null>(null);

  const trackById = useMemo(() => new Map(allTracks.map((t) => [t.id, t])), [allTracks]);

  const activePlaylist: Playlist | null = useMemo(
    () => playlists.find((p) => p.id === openedPlaylistId) ?? null,
    [openedPlaylistId, playlists]
  );

  const activePlaylistTracks = useMemo(() => {
    if (!activePlaylist) return [];
    return activePlaylist.trackIds
      .map((id) => trackById.get(id))
      .filter((t): t is Track => Boolean(t));
  }, [activePlaylist, trackById]);

  const favoriteTracks = useMemo(
    () => favoriteIds.map((id) => trackById.get(id)).filter((t): t is Track => Boolean(t)),
    [favoriteIds, trackById]
  );

  const handleCreatePlaylist = () => {
    const created = createPlaylist(newName);
    if (!created) return;
    setNewName('');
    setShowCreateModal(false);
  };

  return (
    <div className="screen-scroll">
      <div
        className="hero-header"
        style={{
          background: `linear-gradient(180deg, ${accentColor}1C 0%, rgba(255,46,147,0.05) 55%, transparent 100%)`,
        }}
      >
        <div className="header-row">
          <div>
            <div style={{ color: accentColor, fontSize: 10.5, fontWeight: 800, letterSpacing: 1.8, marginBottom: 2 }}>
              COLECCIÓN
            </div>
            <h1 className="page-title">Listas y Cola</h1>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {section === 'playlists' && !activePlaylist ? (
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  background: accentColor,
                  color: '#05050A',
                  padding: '8px 14px',
                  borderRadius: 14,
                  fontSize: 13.5,
                  fontWeight: 800,
                }}
              >
                <Plus size={17} />
                Nueva
              </button>
            ) : null}
            <AccountAvatarButton />
          </div>
        </div>

        <div className="segment-row">
          <button
            type="button"
            className={`segment-btn ${section === 'playlists' ? 'segment-btn-active' : ''}`}
            style={
              section === 'playlists'
                ? { borderColor: `${accentColor}44`, color: accentColor }
                : undefined
            }
            onClick={() => setSection('playlists')}
          >
            Playlists ({playlists.length})
          </button>
          <button
            type="button"
            className={`segment-btn ${section === 'queue' ? 'segment-btn-active' : ''}`}
            style={
              section === 'queue'
                ? { borderColor: `${accentColor}44`, color: accentColor }
                : undefined
            }
            onClick={() => {
              setOpenedPlaylistId(null);
              setSection('queue');
            }}
          >
            Cola actual ({queue.length})
          </button>
        </div>
      </div>

      <div className="list-content">
        {section === 'queue' ? (
          <>
            {queue.length > 0 ? (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 10,
                }}
              >
                <span style={{ color: COLORS.textSecondary, fontSize: 13 }}>
                  {queue.length} canciones en cola
                </span>
                <button
                  type="button"
                  onClick={clearQueue}
                  style={{ color: COLORS.magenta, fontSize: 13, fontWeight: 700 }}
                >
                  Limpiar cola
                </button>
              </div>
            ) : null}

            {queue.length === 0 ? (
              <div className="empty-card">
                <ListMusic size={44} color={COLORS.textMuted} />
                <h2 className="empty-title">Tu cola está vacía</h2>
                <p className="empty-sub">
                  Reproduce cualquier canción desde Tu Música para llenar la cola automáticamente.
                </p>
              </div>
            ) : (
              queue.map((item, index) => {
                const isCurrent = index === queueIndex;
                return (
                  <div
                    key={`${item.id}-${index}`}
                    className={`track-row ${isCurrent ? 'track-row-active' : ''}`}
                    style={{
                      borderColor: isCurrent ? COLORS.borderGlow : 'rgba(255,255,255,0.07)',
                    }}
                    onClick={() => playQueueIndex(index)}
                  >
                    <ArtworkTile
                      colors={item.gradientColors}
                      artworkUri={item.artworkUri}
                      size={44}
                      borderRadius={9}
                      isPlaying={isCurrent && isPlaying}
                      accentColor={accentColor}
                    />
                    <div className="track-meta">
                      <div className="track-title" style={isCurrent ? { color: COLORS.cyan } : undefined}>
                        {item.title}
                      </div>
                      <div className="track-artist">{item.artist}</div>
                    </div>
                    <button
                      type="button"
                      className="track-icon-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeFromQueue(index);
                      }}
                      aria-label="Quitar de la cola"
                    >
                      <X size={17} color={COLORS.textMuted} />
                    </button>
                  </div>
                );
              })
            )}
          </>
        ) : activePlaylist ? (
          <>
            <button
              type="button"
              onClick={() => setOpenedPlaylistId(null)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                color: COLORS.cyan,
                fontSize: 13.5,
                fontWeight: 600,
                marginBottom: 12,
              }}
            >
              <ArrowLeft size={18} />
              Volver a playlists
            </button>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                background: COLORS.surface,
                padding: 16,
                borderRadius: 16,
                border: `1px solid ${COLORS.border}`,
                marginBottom: 14,
              }}
            >
              <div>
                <div style={{ fontSize: 19, fontWeight: 800 }}>{activePlaylist.name}</div>
                <div style={{ color: COLORS.textSecondary, fontSize: 12.5, marginTop: 2 }}>
                  {activePlaylistTracks.length} canciones
                </div>
              </div>
              {activePlaylistTracks.length > 0 ? (
                <button
                  type="button"
                  onClick={() => playTrack(activePlaylistTracks[0], activePlaylistTracks)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    background: COLORS.cyan,
                    color: '#07070D',
                    padding: '9px 14px',
                    borderRadius: 12,
                    fontSize: 13,
                    fontWeight: 800,
                  }}
                >
                  <Play size={16} fill="#07070D" />
                  Reproducir
                </button>
              ) : null}
            </div>

            {activePlaylistTracks.length === 0 ? (
              <div className="empty-card">
                <h2 className="empty-title">Playlist vacía</h2>
                <p className="empty-sub">
                  Toca los 3 puntos (⋮) en cualquier canción de Tu Música para agregarla aquí.
                </p>
              </div>
            ) : (
              activePlaylistTracks.map((item) => (
                <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <TrackRow
                      track={item}
                      isActive={currentTrack?.id === item.id}
                      isPlaying={isPlaying}
                      isFavorite={isFavorite(item.id)}
                      accentColor={accentColor}
                      onPress={(t) => playTrack(t, activePlaylistTracks)}
                      onToggleFavorite={toggleFavorite}
                      onMore={setSelectedTrack}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => removeTrackFromPlaylist(activePlaylist.id, item.id)}
                    style={{ padding: 8 }}
                    title="Quitar de playlist"
                  >
                    <MinusCircle size={19} color={COLORS.red} />
                  </button>
                </div>
              ))
            )}
          </>
        ) : (
          <>
            {favoriteTracks.length > 0 ? (
              <div
                role="button"
                tabIndex={0}
                onClick={() => playTrack(favoriteTracks[0], favoriteTracks)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') playTrack(favoriteTracks[0], favoriteTracks);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                  background: 'rgba(255, 46, 147, 0.1)',
                  borderRadius: 18,
                  padding: 14,
                  marginBottom: 14,
                  border: '1px solid rgba(255,46,147,0.38)',
                  cursor: 'pointer',
                }}
              >
                <div
                  style={{
                    width: 52,
                    height: 52,
                    borderRadius: 14,
                    background: `linear-gradient(135deg, ${COLORS.magenta}, ${COLORS.violet})`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <Heart size={24} color="#FFF" fill="#FFF" />
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 16.5, fontWeight: 800 }}>Tus Favoritas</div>
                  <div style={{ color: COLORS.textSecondary, fontSize: 12.5, marginTop: 2 }}>
                    {favoriteTracks.length} canciones • Tocar para reproducir
                  </div>
                </div>
                <Play size={26} color={COLORS.magenta} fill={COLORS.magenta} />
              </div>
            ) : null}

            {playlists.length === 0 ? (
              <div className="empty-card">
                <Disc size={44} color={COLORS.violet} />
                <h2 className="empty-title">Sin playlists todavía</h2>
                <p className="empty-sub">
                  Crea listas personalizadas para entrenar, estudiar o viajar.
                </p>
              </div>
            ) : (
              playlists.map((item) => (
                <div
                  key={item.id}
                  className="track-row"
                  onClick={() => setOpenedPlaylistId(item.id)}
                >
                  <div
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: 12,
                      background: 'linear-gradient(135deg, #00F0FF, #7B2CBF)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Music size={21} color="#FFF" />
                  </div>
                  <div className="track-meta">
                    <div className="track-title">{item.name}</div>
                    <div className="track-artist">{item.trackIds.length} canciones</div>
                  </div>
                  <button
                    type="button"
                    className="track-icon-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (openedPlaylistId === item.id) setOpenedPlaylistId(null);
                      deletePlaylist(item.id);
                    }}
                    title="Eliminar playlist"
                  >
                    <Trash2 size={18} color={COLORS.textMuted} />
                  </button>
                </div>
              ))
            )}
          </>
        )}
      </div>

      <TrackActionsModal track={selectedTrack} onClose={() => setSelectedTrack(null)} />

      {showCreateModal ? (
        <div className="modal-backdrop" onClick={() => setShowCreateModal(false)}>
          <div
            className="modal-card"
            style={{ borderColor: COLORS.borderGlow }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ fontSize: 18, fontWeight: 700 }}>Nueva Playlist</div>
            <input
              className="modal-input"
              placeholder="Ej. Gym, Chill Nocturno, Favoritas..."
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleCreatePlaylist();
              }}
              autoFocus
            />
            <div className="modal-actions">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                style={{ padding: '9px 14px', color: COLORS.textSecondary, fontWeight: 600 }}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleCreatePlaylist}
                style={{
                  background: COLORS.cyan,
                  color: '#07070D',
                  padding: '9px 18px',
                  borderRadius: 11,
                  fontWeight: 800,
                }}
              >
                Crear
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
