import React, { useState } from 'react';
import {
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { usePlayer } from '../context/PlayerContext';
import { COLORS } from '../theme/colors';
import type { Track } from '../types/music';
import { ArtworkTile } from './ArtworkTile';

interface TrackActionsModalProps {
  track: Track | null;
  onClose: () => void;
}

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
    deleteTrack,
  } = usePlayer();

  const [showPlaylists, setShowPlaylists] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');

  if (!track) return null;

  const fav = isFavorite(track.id);

  const handleClose = () => {
    setShowPlaylists(false);
    setNewPlaylistName('');
    onClose();
  };

  const handleCreateAndAdd = () => {
    const created = createPlaylist(newPlaylistName);
    if (created) {
      addTrackToPlaylist(created.id, track.id);
      setNewPlaylistName('');
      handleClose();
    }
  };

  const handleDelete = () => {
    const deletesDeviceFile = track.source === 'device' && Boolean(track.mediaAssetId);
    Alert.alert(
      deletesDeviceFile ? 'Eliminar del teléfono' : 'Quitar de la biblioteca',
      deletesDeviceFile
        ? `Se eliminará “${track.title}” de los archivos de música del teléfono.`
        : `“${track.title}” se quitará de la biblioteca de esta app. El archivo original no se borra.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: deletesDeviceFile ? 'Eliminar' : 'Quitar',
          style: 'destructive',
          onPress: () => {
            void deleteTrack(track)
              .then(handleClose)
              .catch(() => {
                Alert.alert(
                  'No se pudo eliminar',
                  'El teléfono no permitió eliminar esta canción. Puede que debas confirmar el permiso del sistema.'
                );
              });
          },
        },
      ]
    );
  };

  return (
    <Modal visible={!!track} transparent animationType="slide" onRequestClose={handleClose}>
      <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={handleClose}>
        <TouchableOpacity
          activeOpacity={1}
          style={styles.sheet}
          onPress={(e) => e.stopPropagation()}
        >
          <View style={styles.handle} />

          <View style={styles.header}>
            <ArtworkTile
              colors={track.gradientColors}
              artworkUri={track.artworkUri}
              size={52}
              borderRadius={10}
            />
            <View style={styles.headerMeta}>
              <Text style={styles.headerTitle} numberOfLines={1}>
                {track.title}
              </Text>
              <Text style={styles.headerArtist} numberOfLines={1}>
                {track.artist}
              </Text>
            </View>
          </View>

          {!showPlaylists ? (
            <View style={styles.actionsList}>
              <ActionItem
                icon="play-circle-outline"
                label="Reproducir ahora"
                color={COLORS.cyan}
                onPress={() => {
                  playTrack(track);
                  handleClose();
                }}
              />
              <ActionItem
                icon="play-skip-forward-outline"
                label="Reproducir a continuación"
                onPress={() => {
                  playNextInQueue(track);
                  handleClose();
                }}
              />
              <ActionItem
                icon="list-outline"
                label="Agregar a la cola"
                onPress={() => {
                  addToQueue(track);
                  handleClose();
                }}
              />
              <ActionItem
                icon={fav ? 'heart' : 'heart-outline'}
                label={fav ? 'Quitar de Favoritos' : 'Agregar a Favoritos'}
                color={fav ? COLORS.magenta : COLORS.text}
                onPress={() => {
                  toggleFavorite(track.id);
                  handleClose();
                }}
              />
              <ActionItem
                icon="albums-outline"
                label="Agregar a una playlist"
                onPress={() => setShowPlaylists(true)}
              />
              <ActionItem
                icon="trash-outline"
                label={track.source === 'device' ? 'Eliminar del teléfono' : 'Quitar de la biblioteca'}
                color={COLORS.red}
                onPress={handleDelete}
              />
            </View>
          ) : (
            <View style={styles.playlistPicker}>
              <View style={styles.pickerHeader}>
                <TouchableOpacity onPress={() => setShowPlaylists(false)} style={styles.backBtn}>
                  <Ionicons name="arrow-back" size={20} color={COLORS.text} />
                </TouchableOpacity>
                <Text style={styles.pickerTitle}>Elegir playlist</Text>
              </View>

              <View style={styles.quickCreateRow}>
                <TextInput
                  style={styles.input}
                  placeholder="Nueva playlist..."
                  placeholderTextColor={COLORS.textMuted}
                  value={newPlaylistName}
                  onChangeText={setNewPlaylistName}
                />
                <TouchableOpacity style={styles.createBtn} onPress={handleCreateAndAdd}>
                  <Ionicons name="add" size={20} color="#07070D" />
                </TouchableOpacity>
              </View>

              <ScrollView style={styles.playlistScroll}>
                {playlists.length === 0 ? (
                  <Text style={styles.emptyText}>
                    Aún no tienes playlists. Crea una arriba para añadir esta canción.
                  </Text>
                ) : (
                  playlists.map((pl) => (
                    <TouchableOpacity
                      key={pl.id}
                      style={styles.playlistItem}
                      onPress={() => {
                        addTrackToPlaylist(pl.id, track.id);
                        handleClose();
                      }}
                    >
                      <Ionicons name="musical-notes-outline" size={20} color={COLORS.cyan} />
                      <View style={styles.playlistMeta}>
                        <Text style={styles.playlistName}>{pl.name}</Text>
                        <Text style={styles.playlistCount}>
                          {pl.trackIds.length} canciones
                        </Text>
                      </View>
                      <Ionicons name="add-circle-outline" size={22} color={COLORS.textSecondary} />
                    </TouchableOpacity>
                  ))
                )}
              </ScrollView>
            </View>
          )}
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}

function ActionItem({
  icon,
  label,
  color = COLORS.text,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  color?: string;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity style={styles.actionRow} onPress={onPress}>
      <Ionicons name={icon} size={22} color={color} />
      <Text style={[styles.actionLabel, { color }]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.68)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingBottom: 28,
    paddingTop: 10,
    borderTopWidth: 1,
    borderColor: COLORS.border,
  },
  handle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.textMuted,
    alignSelf: 'center',
    marginBottom: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerMeta: {
    flex: 1,
    marginLeft: 12,
  },
  headerTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '700',
  },
  headerArtist: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginTop: 2,
  },
  actionsList: {
    marginTop: 8,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
    gap: 14,
  },
  actionLabel: {
    fontSize: 15.5,
    fontWeight: '500',
  },
  playlistPicker: {
    marginTop: 12,
    maxHeight: 320,
  },
  pickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  backBtn: {
    paddingRight: 10,
  },
  pickerTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '700',
  },
  quickCreateRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  input: {
    flex: 1,
    backgroundColor: COLORS.bgElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: COLORS.text,
    fontSize: 14,
  },
  createBtn: {
    backgroundColor: COLORS.cyan,
    borderRadius: 12,
    width: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playlistScroll: {
    maxHeight: 200,
  },
  emptyText: {
    color: COLORS.textMuted,
    textAlign: 'center',
    paddingVertical: 20,
    fontSize: 13,
  },
  playlistItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.05)',
  },
  playlistMeta: {
    flex: 1,
    marginLeft: 12,
  },
  playlistName: {
    color: COLORS.text,
    fontSize: 14.5,
    fontWeight: '600',
  },
  playlistCount: {
    color: COLORS.textMuted,
    fontSize: 12,
  },
});
