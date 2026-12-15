import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Disc,
  Edit3,
  FileText,
  Heart,
  ListPlus,
  PlayCircle,
  Plus,
  SkipForward,
  Trash2,
} from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { COLORS } from '../theme/colors';
import type { Track } from '../types/music';
import { ArtworkTile } from './ArtworkTile';
import { LyricsModal } from './LyricsModal';

interface TrackActionsModalProps {
  track: Track | null;
  onClose: () => void;
}

type SheetPanel = 'actions' | 'playlists' | 'edit';

export function TrackActionsModal({ track, onClose }: TrackActionsModalProps) {
  const {
    playTrack,
    playNextInQueue,
    addToQueue,
    isFavorite,
    toggleFavorite,
    playlists,
    createPlaylist,
    addTrackToPlaylist,
    updateTrackMetadata,
    deleteTrack,
  } = usePlayer();

  const [panel, setPanel] = useState<SheetPanel>('actions');
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editArtist, setEditArtist] = useState('');
  const [editAlbum, setEditAlbum] = useState('');
  const [lyricsTrack, setLyricsTrack] = useState<Track | null>(null);

  useEffect(() => {
    if (track) {
      setPanel('actions');
      setNewPlaylistName('');
      setEditTitle(track.title);
      setEditArtist(track.artist);
      setEditAlbum(track.album);
    }
  }, [track]);

  if (!track && !lyricsTrack) return null;

  const handleClose = () => {
    setPanel('actions');
    setNewPlaylistName('');
    onClose();
  };

  const handleCreateAndAdd = () => {
    if (!track) return;
    const created = createPlaylist(newPlaylistName);
    if (created) {
      addTrackToPlaylist(created.id, track.id);
      setNewPlaylistName('');
      handleClose();
    }
  };

  const handleSaveMetadata = async () => {
    if (!track) return;
    await updateTrackMetadata(track.id, {
      title: editTitle,
      artist: editArtist,
      album: editAlbum,
    });
    handleClose();
  };

  const fav = track ? isFavorite(track.id) : false;

  return (
    <>
      {track ? (
        <div className="modal-backdrop modal-backdrop-sheet" onClick={handleClose}>
          <div
            className="sheet-card"
            style={{ borderColor: COLORS.border }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                width: 42,
                height: 4,
                borderRadius: 2,
                background: COLORS.textMuted,
                margin: '0 auto 14px',
              }}
            />

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                paddingBottom: 14,
                borderBottom: `1px solid ${COLORS.border}`,
              }}
            >
              <ArtworkTile
                colors={track.gradientColors}
                artworkUri={track.artworkUri}
                size={52}
                borderRadius={10}
              />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div
                  style={{
                    color: COLORS.text,
                    fontSize: 16,
                    fontWeight: 700,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {track.title}
                </div>
                <div style={{ color: COLORS.textSecondary, fontSize: 13, marginTop: 2 }}>
                  {track.artist}
                </div>
              </div>
            </div>

            {panel === 'actions' ? (
              <div style={{ display: 'flex', flexDirection: 'column', marginTop: 8 }}>
                <button
                  type="button"
                  onClick={() => {
                    playTrack(track);
                    handleClose();
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 14,
                    padding: '13px 4px',
                    textAlign: 'left',
                  }}
                >
                  <PlayCircle size={21} color={COLORS.cyan} />
                  <span style={{ color: COLORS.cyan, fontSize: 15, fontWeight: 600 }}>
                    Reproducir ahora
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playNextInQueue(track);
                    handleClose();
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 14,
                    padding: '13px 4px',
                    textAlign: 'left',
                  }}
                >
                  <SkipForward size={21} color={COLORS.text} />
                  <span style={{ fontSize: 15, fontWeight: 500 }}>Reproducir a continuación</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    addToQueue(track);
                    handleClose();
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 14,
                    padding: '13px 4px',
                    textAlign: 'left',
                  }}
                >
                  <ListPlus size={21} color={COLORS.text} />
                  <span style={{ fontSize: 15, fontWeight: 500 }}>Agregar a la cola</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    toggleFavorite(track.id);
                    handleClose();
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 14,
                    padding: '13px 4px',
                    textAlign: 'left',
                  }}
                >
                  <Heart
                    size={21}
                    color={fav ? COLORS.magenta : COLORS.text}
                    fill={fav ? COLORS.magenta : 'none'}
                  />
                  <span
                    style={{ color: fav ? COLORS.magenta : COLORS.text, fontSize: 15, fontWeight: 500 }}
                  >
                    {fav ? 'Quitar de Favoritos' : 'Agregar a Favoritos'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setPanel('playlists')}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 14,
                    padding: '13px 4px',
                    textAlign: 'left',
                  }}
                >
                  <Disc size={21} color={COLORS.text} />
                  <span style={{ fontSize: 15, fontWeight: 500 }}>Agregar a una playlist</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = track;
                    handleClose();
                    setLyricsTrack(target);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 14,
                    padding: '13px 4px',
                    textAlign: 'left',
                  }}
                >
                  <FileText size={21} color={COLORS.text} />
                  <span style={{ fontSize: 15, fontWeight: 500 }}>Ver / editar letra</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPanel('edit')}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 14,
                    padding: '13px 4px',
                    textAlign: 'left',
                  }}
                >
                  <Edit3 size={21} color={COLORS.text} />
                  <span style={{ fontSize: 15, fontWeight: 500 }}>Editar título y artista</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    deleteTrack(track);
                    handleClose();
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 14,
                    padding: '13px 4px',
                    textAlign: 'left',
                  }}
                >
                  <Trash2 size={21} color={COLORS.red} />
                  <span style={{ color: COLORS.red, fontSize: 15, fontWeight: 500 }}>
                    Quitar de la biblioteca
                  </span>
                </button>
              </div>
            ) : panel === 'playlists' ? (
              <div style={{ marginTop: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                  <button type="button" onClick={() => setPanel('actions')}>
                    <ArrowLeft size={20} color={COLORS.text} />
                  </button>
                  <span style={{ fontSize: 16, fontWeight: 700 }}>Elegir playlist</span>
                </div>

                <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                  <input
                    className="modal-input"
                    placeholder="Nueva playlist..."
                    value={newPlaylistName}
                    onChange={(e) => setNewPlaylistName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleCreateAndAdd();
                    }}
                  />
                  <button
                    type="button"
                    onClick={handleCreateAndAdd}
                    style={{
                      background: COLORS.cyan,
                      borderRadius: 12,
                      width: 44,
                      flexShrink: 0,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Plus size={20} color="#07070D" />
                  </button>
                </div>

                <div style={{ maxHeight: 220, overflowY: 'auto' }}>
                  {playlists.length === 0 ? (
                    <p style={{ color: COLORS.textMuted, textAlign: 'center', fontSize: 13 }}>
                      Aún no tienes playlists. Crea una arriba para añadir esta canción.
                    </p>
                  ) : (
                    playlists.map((pl) => (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => {
                          addTrackToPlaylist(pl.id, track.id);
                          handleClose();
                        }}
                        style={{
                          width: '100%',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '10px 4px',
                          borderBottom: '1px solid rgba(255,255,255,0.06)',
                          textAlign: 'left',
                        }}
                      >
                        <div>
                          <div style={{ fontSize: 14.5, fontWeight: 600 }}>{pl.name}</div>
                          <div style={{ color: COLORS.textMuted, fontSize: 12 }}>
                            {pl.trackIds.length} canciones
                          </div>
                        </div>
                        <Plus size={18} color={COLORS.cyan} />
                      </button>
                    ))
                  )}
                </div>
              </div>
            ) : (
              <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
                  <button type="button" onClick={() => setPanel('actions')}>
                    <ArrowLeft size={20} color={COLORS.text} />
                  </button>
                  <span style={{ fontSize: 16, fontWeight: 700 }}>Editar información</span>
                </div>

                <div>
                  <div style={{ fontSize: 12, color: COLORS.textSecondary, marginBottom: 4 }}>
                    Título
                  </div>
                  <input
                    className="modal-input"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    placeholder="Título de la canción"
                  />
                </div>
                <div>
                  <div style={{ fontSize: 12, color: COLORS.textSecondary, marginBottom: 4 }}>
                    Artista
                  </div>
                  <input
                    className="modal-input"
                    value={editArtist}
                    onChange={(e) => setEditArtist(e.target.value)}
                    placeholder="Artista"
                  />
                </div>
                <div>
                  <div style={{ fontSize: 12, color: COLORS.textSecondary, marginBottom: 4 }}>
                    Álbum o carpeta
                  </div>
                  <input
                    className="modal-input"
                    value={editAlbum}
                    onChange={(e) => setEditAlbum(e.target.value)}
                    placeholder="Álbum"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => void handleSaveMetadata()}
                  style={{
                    marginTop: 4,
                    background: COLORS.cyan,
                    color: '#07070D',
                    borderRadius: 12,
                    padding: '12px 16px',
                    fontSize: 14.5,
                    fontWeight: 800,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                  }}
                >
                  <Check size={18} />
                  Guardar cambios
                </button>
              </div>
            )}
          </div>
        </div>
      ) : null}

      <LyricsModal
        visible={Boolean(lyricsTrack)}
        track={lyricsTrack}
        onClose={() => setLyricsTrack(null)}
      />
    </>
  );
}
