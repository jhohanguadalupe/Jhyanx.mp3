import React, { useContext, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Image as NativeImage,
  Modal,
  StyleSheet,
  TextInput as NativeTextInput,
  TouchableOpacity as NativeTouchableOpacity,
  View as NativeView,
  type StyleProp,
  type TextInputProps,
  type ImageProps,
  type ViewProps,
} from 'react-native';
import { Ionicons as NativeIonicons } from '@expo/vector-icons';
import { LinearGradient as NativeLinearGradient } from 'expo-linear-gradient';
import { useAuth } from '../context/AuthContext';
import { usePlayer } from '../context/PlayerContext';
import { COLORS } from '../theme/colors';
import type { Playlist, Track } from '../types/music';
import { AccountAvatarButton } from '../components/AccountAvatarButton';
import { ArtworkTile } from '../components/ArtworkTile';
import { InterfaceScaleContext, InterfaceScaledText as Text } from '../components/InterfaceScale';
import { TrackActionsModal } from '../components/TrackActionsModal';
import { TrackRow } from '../components/TrackRow';
import { getInterfaceScale } from '../utils/interfaceScale';

type SubView = 'playlists' | 'queue';

function InterfaceScaledIcon(props: React.ComponentProps<typeof NativeIonicons>) {
  const scale = useContext(InterfaceScaleContext);
  const { size = 24, ...iconProps } = props;
  return <NativeIonicons {...iconProps} size={size * scale} />;
}

const SCALED_DIMENSION_KEYS = [
  'width', 'height', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight',
  'margin', 'marginHorizontal', 'marginVertical', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft',
  'padding', 'paddingHorizontal', 'paddingVertical', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
  'gap', 'rowGap', 'columnGap', 'borderRadius', 'borderWidth', 'borderTopWidth', 'borderRightWidth',
  'borderBottomWidth', 'borderLeftWidth', 'top', 'right', 'bottom', 'left', 'fontSize', 'lineHeight', 'letterSpacing',
] as const;

function scaleLayoutStyle<T>(
  style: StyleProp<T>,
  scale: number
): StyleProp<T> {
  if (scale === 1 || !style) return style;
  const flattened = StyleSheet.flatten(style as any) as Record<string, unknown> | undefined;
  if (!flattened) return style;
  const scaled: Record<string, unknown> = { ...flattened };
  for (const key of SCALED_DIMENSION_KEYS) {
    const value = scaled[key];
    if (typeof value === 'number') scaled[key] = value * scale;
  }
  return scaled as T;
}

function InterfaceScaledView(props: ViewProps) {
  const scale = useContext(InterfaceScaleContext);
  return <NativeView {...props} style={scaleLayoutStyle(props.style, scale)} />;
}

function InterfaceScaledTouchableOpacity(props: React.ComponentProps<typeof NativeTouchableOpacity>) {
  const scale = useContext(InterfaceScaleContext);
  return <NativeTouchableOpacity {...props} style={scaleLayoutStyle(props.style, scale)} />;
}

function InterfaceScaledGradient(props: React.ComponentProps<typeof NativeLinearGradient>) {
  const scale = useContext(InterfaceScaleContext);
  return <NativeLinearGradient {...props} style={scaleLayoutStyle(props.style, scale)} />;
}

function InterfaceScaledTextInput(props: TextInputProps) {
  const scale = useContext(InterfaceScaleContext);
  return <NativeTextInput {...props} style={scaleLayoutStyle(props.style, scale)} />;
}

function InterfaceScaledImage(props: ImageProps) {
  const scale = useContext(InterfaceScaleContext);
  return <NativeImage {...props} style={scaleLayoutStyle(props.style, scale)} />;
}

export function PlaylistsScreen({
  initialSection = 'playlists',
}: {
  initialSection?: SubView;
}) {
  const { accentColor, appPrefs } = useAuth();
  const trackSizeScale = getInterfaceScale(appPrefs);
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
    <InterfaceScaleContext.Provider value={trackSizeScale}>
    <InterfaceScaledView style={styles.container}>
      <InterfaceScaledGradient
        colors={[`${accentColor}1C`, 'rgba(255,46,147,0.05)', 'transparent']}
        locations={[0, 0.55, 1]}
        style={styles.header}
      >
        <InterfaceScaledView style={styles.headerTop}>
          <InterfaceScaledView>
            <Text style={[styles.eyebrow, { color: accentColor }]}>COLECCIÓN</Text>
            <Text style={styles.heading}>Listas y Cola</Text>
          </InterfaceScaledView>
          <InterfaceScaledView style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            {section === 'playlists' && !activePlaylist ? (
              <InterfaceScaledTouchableOpacity
                style={[styles.newBtn, { backgroundColor: accentColor }]}
                onPress={() => setShowCreateModal(true)}
              >
                <InterfaceScaledIcon name="add" size={18} color="#05050A" />
                <Text style={styles.newBtnText}>Nueva</Text>
              </InterfaceScaledTouchableOpacity>
            ) : null}
            <AccountAvatarButton sizeScale={trackSizeScale} />
          </InterfaceScaledView>
        </InterfaceScaledView>

        <InterfaceScaledView style={styles.segmentRow}>
          <InterfaceScaledTouchableOpacity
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
          </InterfaceScaledTouchableOpacity>

          <InterfaceScaledTouchableOpacity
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
          </InterfaceScaledTouchableOpacity>
        </InterfaceScaledView>
      </InterfaceScaledGradient>

      {section === 'queue' ? (
        <InterfaceScaledView style={styles.body}>
          {queue.length > 0 ? (
            <InterfaceScaledView style={styles.queueActions}>
              <Text style={styles.queueSubtitle}>
                {queue.length} canciones en cola
              </Text>
              <InterfaceScaledTouchableOpacity onPress={clearQueue}>
                <Text style={styles.clearText}>Limpiar cola</Text>
              </InterfaceScaledTouchableOpacity>
            </InterfaceScaledView>
          ) : null}

          <FlatList
            data={queue}
            keyExtractor={(item, idx) => `${item.id}-${idx}`}
            contentContainerStyle={scaleLayoutStyle(styles.listContent, trackSizeScale)}
            renderItem={({ item, index }) => {
              const isCurrent = index === queueIndex;
              return (
                <InterfaceScaledView style={styles.queueRow}>
                  <InterfaceScaledTouchableOpacity
                    style={[styles.queueCard, isCurrent && styles.queueCardActive]}
                    onPress={() => playTrack(item, queue)}
                  >
                    {item.artworkUri ? (
                      <>
                        <InterfaceScaledImage
                          source={{ uri: item.artworkUri }}
                          style={styles.queueBgPhoto}
                          resizeMode="cover"
                          blurRadius={2}
                        />
                        <InterfaceScaledGradient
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
                    <InterfaceScaledView style={styles.queueMeta}>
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
                    </InterfaceScaledView>
                    <InterfaceScaledTouchableOpacity
                      onPress={() => removeFromQueue(index)}
                      style={styles.removeQueueBtn}
                    >
                      <InterfaceScaledIcon name="close" size={18} color={COLORS.textMuted} />
                    </InterfaceScaledTouchableOpacity>
                  </InterfaceScaledTouchableOpacity>
                </InterfaceScaledView>
              );
            }}
            ListEmptyComponent={
              <InterfaceScaledView style={styles.emptyBox}>
                <InterfaceScaledIcon name="list-outline" size={44} color={COLORS.textMuted} />
                <Text style={styles.emptyTitle}>Tu cola está vacía</Text>
                <Text style={styles.emptySub}>
                  Reproduce cualquier canción desde Tu Música para llenar la cola automáticamente.
                </Text>
              </InterfaceScaledView>
            }
          />
        </InterfaceScaledView>
      ) : activePlaylist ? (
        <InterfaceScaledView style={styles.body}>
          <InterfaceScaledView style={styles.playlistDetailHeader}>
            <InterfaceScaledTouchableOpacity
              style={styles.backRow}
              onPress={() => setOpenedPlaylist(null)}
            >
              <InterfaceScaledIcon name="arrow-back" size={20} color={COLORS.cyan} />
              <Text style={styles.backText}>Volver a playlists</Text>
            </InterfaceScaledTouchableOpacity>

            <InterfaceScaledView style={styles.detailHero}>
              <InterfaceScaledView style={styles.detailMeta}>
                <Text style={styles.detailTitle}>{activePlaylist.name}</Text>
                <Text style={styles.detailCount}>
                  {activePlaylistTracks.length} canciones
                </Text>
              </InterfaceScaledView>
              {activePlaylistTracks.length > 0 ? (
                <InterfaceScaledTouchableOpacity
                  style={styles.playAllBtn}
                  onPress={() =>
                    playTrack(activePlaylistTracks[0], activePlaylistTracks)
                  }
                >
                  <InterfaceScaledIcon name="play" size={18} color="#07070D" />
                  <Text style={styles.playAllText}>Reproducir</Text>
                </InterfaceScaledTouchableOpacity>
              ) : null}
            </InterfaceScaledView>
          </InterfaceScaledView>

          <FlatList
            data={activePlaylistTracks}
            keyExtractor={(item) => item.id}
            contentContainerStyle={scaleLayoutStyle(styles.listContent, trackSizeScale)}
            renderItem={({ item }) => (
              <InterfaceScaledView style={styles.playlistTrackWrap}>
                <InterfaceScaledView style={{ flex: 1 }}>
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
                </InterfaceScaledView>
                <InterfaceScaledTouchableOpacity
                  style={styles.removeFromPlBtn}
                  onPress={() => removeTrackFromPlaylist(activePlaylist.id, item.id)}
                >
                  <InterfaceScaledIcon name="remove-circle-outline" size={20} color={COLORS.red} />
                </InterfaceScaledTouchableOpacity>
              </InterfaceScaledView>
            )}
            ListEmptyComponent={
              <InterfaceScaledView style={styles.emptyBox}>
                <Text style={styles.emptyTitle}>Playlist vacía</Text>
                <Text style={styles.emptySub}>
                  Toca los 3 puntos (⋮) en cualquier canción de Tu Música para agregarla aquí.
                </Text>
              </InterfaceScaledView>
            }
          />
        </InterfaceScaledView>
      ) : (
        <FlatList
          data={playlists}
          keyExtractor={(item) => item.id}
          contentContainerStyle={scaleLayoutStyle(styles.listContent, trackSizeScale)}
          ListHeaderComponent={
            favoriteTracks.length > 0 ? (
              <InterfaceScaledTouchableOpacity
                style={styles.favBanner}
                onPress={() => playTrack(favoriteTracks[0], favoriteTracks)}
              >
                <InterfaceScaledGradient
                  colors={[COLORS.magenta, COLORS.violet]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.favIcon}
                >
                  <InterfaceScaledIcon name="heart" size={24} color="#FFFFFF" />
                </InterfaceScaledGradient>
                <InterfaceScaledView style={styles.favMeta}>
                  <Text style={styles.favTitle}>Tus Favoritas</Text>
                  <Text style={styles.favSub}>
                    {favoriteTracks.length} canciones • Tocar para reproducir
                  </Text>
                </InterfaceScaledView>
                <InterfaceScaledIcon name="play-circle" size={32} color={COLORS.magenta} />
              </InterfaceScaledTouchableOpacity>
            ) : undefined
          }
          renderItem={({ item }) => (
            <InterfaceScaledTouchableOpacity
              style={styles.plCard}
              onPress={() => setOpenedPlaylist(item)}
            >
              <InterfaceScaledGradient
                colors={['#00F0FF', '#7B2CBF']}
                style={styles.plThumb}
              >
                <InterfaceScaledIcon name="musical-notes" size={22} color="#FFFFFF" />
              </InterfaceScaledGradient>
              <InterfaceScaledView style={styles.plMeta}>
                <Text style={styles.plName} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={styles.plCount}>
                  {item.trackIds.length} canciones
                </Text>
              </InterfaceScaledView>
              <InterfaceScaledTouchableOpacity
                onPress={() => confirmDeletePlaylist(item)}
                style={styles.plDelete}
              >
                <InterfaceScaledIcon name="trash-outline" size={19} color={COLORS.textMuted} />
              </InterfaceScaledTouchableOpacity>
            </InterfaceScaledTouchableOpacity>
          )}
          ListEmptyComponent={
            <InterfaceScaledView style={styles.emptyBox}>
              <InterfaceScaledIcon name="albums-outline" size={44} color={COLORS.violet} />
              <Text style={styles.emptyTitle}>Sin playlists todavía</Text>
              <Text style={styles.emptySub}>
                Crea listas personalizadas para entrenar, estudiar o viajar.
              </Text>
            </InterfaceScaledView>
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
        <InterfaceScaledView style={styles.modalBackdrop}>
          <InterfaceScaledView style={styles.modalCard}>
            <Text style={styles.modalTitle}>Nueva Playlist</Text>
            <InterfaceScaledTextInput
              style={styles.modalInput}
              placeholder="Ej. Gym, Chill Nocturno, Favoritas..."
              placeholderTextColor={COLORS.textMuted}
              value={newName}
              onChangeText={setNewName}
              autoFocus
            />
            <InterfaceScaledView style={styles.modalActions}>
              <InterfaceScaledTouchableOpacity
                style={styles.modalCancel}
                onPress={() => setShowCreateModal(false)}
              >
                <Text style={styles.modalCancelText}>Cancelar</Text>
              </InterfaceScaledTouchableOpacity>
              <InterfaceScaledTouchableOpacity
                style={styles.modalConfirm}
                onPress={handleCreatePlaylist}
              >
                <Text style={styles.modalConfirmText}>Crear</Text>
              </InterfaceScaledTouchableOpacity>
            </InterfaceScaledView>
          </InterfaceScaledView>
        </InterfaceScaledView>
      </Modal>
    </InterfaceScaledView>
    </InterfaceScaleContext.Provider>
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
