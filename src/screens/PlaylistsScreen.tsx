import React, { useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Image,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useAuth } from '../context/AuthContext';
import { usePlayer } from '../context/PlayerContext';
import { COLORS } from '../theme/colors';
import type { Playlist, Track } from '../types/music';
import { AccountAvatarButton } from '../components/AccountAvatarButton';
import { ArtworkTile } from '../components/ArtworkTile';
import { TrackActionsModal } from '../components/TrackActionsModal';
import { TrackRow } from '../components/TrackRow';

type SubView = 'playlists' | 'queue';

export function PlaylistsScreen({
  initialSection = 'playlists',
}: {
  initialSection?: SubView;
}) {
  const { accentColor, appPrefs } = useAuth();
  const trackSizeScale =
    appPrefs.interfaceSize === 'small' ? 0.82 : appPrefs.interfaceSize === 'large' ? 1.25 : 1;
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
    createPlaylist,
    deletePlaylist,
    removeTrackFromPlaylist,
    removeFromQueue,
    clearQueue,
  } = usePlayer();

  const [section, setSection] = useState<SubView>(initialSection);
  const [openedPlaylist, setOpenedPlaylist] = useState<Playlist | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [selectedTrack, setSelectedTrack] = useState<Track | null>(null);

  const trackById = useMemo(
    () => new Map(allTracks.map((t) => [t.id, t])),
    [allTracks]
  );

  const activePlaylist = useMemo(() => {
    if (!openedPlaylist) return null;
    return playlists.find((p) => p.id === openedPlaylist.id) ?? null;
  }, [openedPlaylist, playlists]);

  const activePlaylistTracks = useMemo(() => {
    if (!activePlaylist) return [];
    return activePlaylist.trackIds
      .map((id) => trackById.get(id))
      .filter((t): t is Track => Boolean(t));
  }, [activePlaylist, trackById]);

  const favoriteTracks = useMemo(
    () =>
      favoriteIds
        .map((id) => trackById.get(id))
        .filter((t): t is Track => Boolean(t)),
    [favoriteIds, trackById]
  );

  const handleCreatePlaylist = () => {
    const created = createPlaylist(newName);
    if (!created) return;
    setNewName('');
    setShowCreateModal(false);
  };

  const confirmDeletePlaylist = (pl: Playlist) => {
    Alert.alert(
      'Eliminar playlist',
      `¿Seguro que deseas eliminar "${pl.name}"?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: () => {
            if (activePlaylist?.id === pl.id) {
              setOpenedPlaylist(null);
            }
            deletePlaylist(pl.id);
          },
        },
      ]
    );
  };

  return (
    <View style={styles.container}>
      <LinearGradient
        colors={[`${accentColor}1C`, 'rgba(255,46,147,0.05)', 'transparent']}
        locations={[0, 0.55, 1]}
        style={styles.header}
      >
        <View style={styles.headerTop}>
          <View>
            <Text style={[styles.eyebrow, { color: accentColor }]}>COLECCIÓN</Text>
            <Text style={styles.heading}>Listas y Cola</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            {section === 'playlists' && !activePlaylist ? (
              <TouchableOpacity
                style={[styles.newBtn, { backgroundColor: accentColor }]}
                onPress={() => setShowCreateModal(true)}
              >
                <Ionicons name="add" size={18} color="#05050A" />
                <Text style={styles.newBtnText}>Nueva</Text>
              </TouchableOpacity>
            ) : null}
            <AccountAvatarButton />
          </View>
        </View>

        <View style={styles.segmentRow}>
          <TouchableOpacity
            style={[
              styles.segmentBtn,
              section === 'playlists' && [
                styles.segmentActive,
                { borderColor: `${accentColor}44` },
              ],
            ]}
            onPress={() => setSection('playlists')}
          >
            <Text
              style={[
                styles.segmentText,
                section === 'playlists' && { color: accentColor },
              ]}
            >
              Playlists ({playlists.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.segmentBtn,
              section === 'queue' && [
                styles.segmentActive,
                { borderColor: `${accentColor}44` },
              ],
            ]}
            onPress={() => {
              setOpenedPlaylist(null);
              setSection('queue');
            }}
          >
            <Text
              style={[
                styles.segmentText,
                section === 'queue' && { color: accentColor },
              ]}
            >
              Cola actual ({queue.length})
            </Text>
          </TouchableOpacity>
        </View>
      </LinearGradient>

      {section === 'queue' ? (
        <View style={styles.body}>
          {queue.length > 0 ? (
            <View style={styles.queueActions}>
              <Text style={styles.queueSubtitle}>
                {queue.length} canciones en cola
              </Text>
              <TouchableOpacity onPress={clearQueue}>
                <Text style={styles.clearText}>Limpiar cola</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          <FlatList
            data={queue}
            keyExtractor={(item, idx) => `${item.id}-${idx}`}
            contentContainerStyle={styles.listContent}
            renderItem={({ item, index }) => {
              const isCurrent = index === queueIndex;
              return (
                <View style={styles.queueRow}>
                  <TouchableOpacity
                    style={[styles.queueCard, isCurrent && styles.queueCardActive]}
                    onPress={() => playTrack(item, queue)}
                  >
                    {item.artworkUri ? (
                      <>
                        <Image
                          source={{ uri: item.artworkUri }}
                          style={styles.queueBgPhoto}
                          resizeMode="cover"
                          blurRadius={2}
                        />
                        <LinearGradient
                          colors={['rgba(5, 5, 10, 0.7)', 'rgba(8, 10, 18, 0.54)', 'rgba(5, 5, 10, 0.4)']}
                          start={{ x: 0, y: 0 }}
                          end={{ x: 1, y: 0 }}
                          style={styles.queueBgScrim}
                        />
                      </>
                    ) : null}
                    <ArtworkTile
                      colors={item.gradientColors}
                      artworkUri={item.artworkUri}
                      size={44}
                      borderRadius={9}
                      isPlaying={isCurrent && isPlaying}
                      accentColor={accentColor}
                    />
                    <View style={styles.queueMeta}>
                      <Text
                        style={[
                          styles.queueTitle,
                          isCurrent && { color: COLORS.cyan },
                        ]}
                        numberOfLines={1}
                      >
                        {item.title}
                      </Text>
                      <Text style={styles.queueArtist} numberOfLines={1}>
                        {item.artist}
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => removeFromQueue(index)}
                      style={styles.removeQueueBtn}
                    >
                      <Ionicons name="close" size={18} color={COLORS.textMuted} />
                    </TouchableOpacity>
                  </TouchableOpacity>
                </View>
              );
            }}
            ListEmptyComponent={
              <View style={styles.emptyBox}>
                <Ionicons name="list-outline" size={44} color={COLORS.textMuted} />
                <Text style={styles.emptyTitle}>Tu cola está vacía</Text>
                <Text style={styles.emptySub}>
                  Reproduce cualquier canción desde Tu Música para llenar la cola automáticamente.
                </Text>
              </View>
            }
          />
        </View>
      ) : activePlaylist ? (
        <View style={styles.body}>
          <View style={styles.playlistDetailHeader}>
            <TouchableOpacity
              style={styles.backRow}
              onPress={() => setOpenedPlaylist(null)}
            >
              <Ionicons name="arrow-back" size={20} color={COLORS.cyan} />
              <Text style={styles.backText}>Volver a playlists</Text>
            </TouchableOpacity>

            <View style={styles.detailHero}>
              <View style={styles.detailMeta}>
                <Text style={styles.detailTitle}>{activePlaylist.name}</Text>
                <Text style={styles.detailCount}>
                  {activePlaylistTracks.length} canciones
                </Text>
              </View>
              {activePlaylistTracks.length > 0 ? (
                <TouchableOpacity
                  style={styles.playAllBtn}
                  onPress={() =>
                    playTrack(activePlaylistTracks[0], activePlaylistTracks)
                  }
                >
                  <Ionicons name="play" size={18} color="#07070D" />
                  <Text style={styles.playAllText}>Reproducir</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>

          <FlatList
            data={activePlaylistTracks}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.listContent}
            renderItem={({ item }) => (
              <View style={styles.playlistTrackWrap}>
                <View style={{ flex: 1 }}>
                  <TrackRow
                    track={item}
                    isActive={currentTrack?.id === item.id}
                    isPlaying={isPlaying}
                    isFavorite={isFavorite(item.id)}
                    accentColor={accentColor}
                    sizeScale={trackSizeScale}
                    onPress={() => playTrack(item, activePlaylistTracks)}
                    onToggleFavorite={() => toggleFavorite(item.id)}
                    onMorePress={() => setSelectedTrack(item)}
                  />
                </View>
                <TouchableOpacity
                  style={styles.removeFromPlBtn}
                  onPress={() => removeTrackFromPlaylist(activePlaylist.id, item.id)}
                >
                  <Ionicons name="remove-circle-outline" size={20} color={COLORS.red} />
                </TouchableOpacity>
              </View>
            )}
            ListEmptyComponent={
              <View style={styles.emptyBox}>
                <Text style={styles.emptyTitle}>Playlist vacía</Text>
                <Text style={styles.emptySub}>
                  Toca los 3 puntos (⋮) en cualquier canción de Tu Música para agregarla aquí.
                </Text>
              </View>
            }
          />
        </View>
      ) : (
        <FlatList
          data={playlists}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          ListHeaderComponent={
            favoriteTracks.length > 0 ? (
              <TouchableOpacity
                style={styles.favBanner}
                onPress={() => playTrack(favoriteTracks[0], favoriteTracks)}
              >
                <LinearGradient
                  colors={[COLORS.magenta, COLORS.violet]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.favIcon}
                >
                  <Ionicons name="heart" size={24} color="#FFFFFF" />
                </LinearGradient>
                <View style={styles.favMeta}>
                  <Text style={styles.favTitle}>Tus Favoritas</Text>
                  <Text style={styles.favSub}>
                    {favoriteTracks.length} canciones • Tocar para reproducir
                  </Text>
                </View>
                <Ionicons name="play-circle" size={32} color={COLORS.magenta} />
              </TouchableOpacity>
            ) : undefined
          }
          renderItem={({ item }) => (
            <TouchableOpacity
              style={styles.plCard}
              onPress={() => setOpenedPlaylist(item)}
            >
              <LinearGradient
                colors={['#00F0FF', '#7B2CBF']}
                style={styles.plThumb}
              >
                <Ionicons name="musical-notes" size={22} color="#FFFFFF" />
              </LinearGradient>
              <View style={styles.plMeta}>
                <Text style={styles.plName} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={styles.plCount}>
                  {item.trackIds.length} canciones
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => confirmDeletePlaylist(item)}
                style={styles.plDelete}
              >
                <Ionicons name="trash-outline" size={19} color={COLORS.textMuted} />
              </TouchableOpacity>
            </TouchableOpacity>
          )}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Ionicons name="albums-outline" size={44} color={COLORS.violet} />
              <Text style={styles.emptyTitle}>Sin playlists todavía</Text>
              <Text style={styles.emptySub}>
                Crea listas personalizadas para entrenar, estudiar o viajar.
              </Text>
            </View>
          }
        />
      )}

      <TrackActionsModal
        track={selectedTrack}
        onClose={() => setSelectedTrack(null)}
      />

      <Modal
        visible={showCreateModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowCreateModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Nueva Playlist</Text>
            <TextInput
              style={styles.modalInput}
              placeholder="Ej. Gym, Chill Nocturno, Favoritas..."
              placeholderTextColor={COLORS.textMuted}
              value={newName}
              onChangeText={setNewName}
              autoFocus
            />
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancel}
                onPress={() => setShowCreateModal(false)}
              >
                <Text style={styles.modalCancelText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalConfirm}
                onPress={handleCreatePlaylist}
              >
                <Text style={styles.modalConfirmText}>Crear</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  header: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 12,
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  eyebrow: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.8,
    marginBottom: 2,
  },
  heading: {
    color: COLORS.text,
    fontSize: 27,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  newBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.cyan,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 14,
  },
  newBtnText: {
    color: '#05050A',
    fontSize: 13.5,
    fontWeight: '800',
  },
  segmentRow: {
    flexDirection: 'row',
    backgroundColor: 'rgba(19, 21, 36, 0.88)',
    borderRadius: 16,
    padding: 4,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 8.5,
    borderRadius: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  segmentActive: {
    backgroundColor: COLORS.surfaceHighlight,
  },
  segmentText: {
    color: COLORS.textMuted,
    fontSize: 13.5,
    fontWeight: '700',
  },
  segmentTextActive: {
    color: COLORS.cyan,
  },
  body: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 24,
  },
  favBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 46, 147, 0.1)',
    borderRadius: 18,
    padding: 13,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,46,147,0.38)',
  },
  favIcon: {
    width: 52,
    height: 52,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  favMeta: {
    flex: 1,
    marginLeft: 13,
  },
  favTitle: {
    color: COLORS.text,
    fontSize: 16.5,
    fontWeight: '800',
  },
  favSub: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    marginTop: 2,
  },
  plCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(13, 14, 23, 0.85)',
    borderRadius: 17,
    padding: 12,
    marginBottom: 9,
    borderWidth: 1.1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  plThumb: {
    width: 48,
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plMeta: {
    flex: 1,
    marginLeft: 12,
  },
  plName: {
    color: COLORS.text,
    fontSize: 15.5,
    fontWeight: '700',
  },
  plCount: {
    color: COLORS.textMuted,
    fontSize: 12.5,
    marginTop: 2,
  },
  plDelete: {
    padding: 8,
  },
  playlistDetailHeader: {
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
  },
  backText: {
    color: COLORS.cyan,
    fontSize: 13.5,
    fontWeight: '600',
  },
  detailHero: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.surface,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  detailMeta: {
    flex: 1,
    marginRight: 10,
  },
  detailTitle: {
    color: COLORS.text,
    fontSize: 19,
    fontWeight: '800',
  },
  detailCount: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    marginTop: 2,
  },
  playAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.cyan,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 12,
  },
  playAllText: {
    color: '#07070D',
    fontSize: 13,
    fontWeight: '800',
  },
  playlistTrackWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  removeFromPlBtn: {
    paddingLeft: 8,
    paddingVertical: 10,
  },
  queueActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  queueSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  clearText: {
    color: COLORS.magenta,
    fontSize: 13,
    fontWeight: '700',
  },
  queueRow: {
    marginBottom: 6,
  },
  queueCard: {
    position: 'relative',
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.bgElevated,
    borderRadius: 15,
    padding: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.07)',
  },
  queueBgPhoto: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    opacity: 0.62,
  },
  queueBgScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },
  queueCardActive: {
    backgroundColor: COLORS.surfaceHighlight,
    borderColor: COLORS.borderGlow,
  },
  queueMeta: {
    flex: 1,
    marginLeft: 12,
  },
  queueTitle: {
    color: COLORS.text,
    fontSize: 14.5,
    fontWeight: '600',
  },
  queueArtist: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  removeQueueBtn: {
    padding: 6,
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: 48,
    paddingHorizontal: 24,
    gap: 10,
  },
  emptyTitle: {
    color: COLORS.text,
    fontSize: 16.5,
    fontWeight: '700',
  },
  emptySub: {
    color: COLORS.textSecondary,
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 20,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  modalCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: COLORS.borderGlow,
    gap: 12,
  },
  modalTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '700',
  },
  modalInput: {
    backgroundColor: COLORS.bgElevated,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: COLORS.text,
    fontSize: 14.5,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
  },
  modalCancel: {
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  modalCancelText: {
    color: COLORS.textSecondary,
    fontWeight: '600',
  },
  modalConfirm: {
    backgroundColor: COLORS.cyan,
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 11,
  },
  modalConfirmText: {
    color: '#07070D',
    fontWeight: '800',
  },
});
