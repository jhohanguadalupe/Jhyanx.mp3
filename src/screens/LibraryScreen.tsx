import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  ListRenderItemInfo,
  Modal,
  Platform,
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
import type { Track } from '../types/music';
import { AccountAvatarButton } from '../components/AccountAvatarButton';
import { TrackActionsModal } from '../components/TrackActionsModal';
import { TrackRow } from '../components/TrackRow';

type LibraryFilter = 'all' | 'favorites' | 'recent' | 'imported';
type SortOrder = 'modified' | 'alpha';

const trackKeyExtractor = (track: Track) => track.id;
const TITLE_COLLATOR =
  typeof Intl !== 'undefined' && typeof Intl.Collator === 'function'
    ? new Intl.Collator('es', { sensitivity: 'base' })
    : null;

function compareTrackTitles(a: Track, b: Track): number {
  return TITLE_COLLATOR
    ? TITLE_COLLATOR.compare(a.title, b.title)
    : a.title.localeCompare(b.title, 'es', { sensitivity: 'base' });
}

export function LibraryScreen() {
  const { accentColor, displayName, appPrefs } = useAuth();
  const {
    allTracks,
    importedTracks,
    favoriteIds,
    recentIds,
    currentTrack,
    isPlaying,
    isScanning,
    permissionStatus,
    scanError,
    scanDeviceAudio,
    importFolderAudio,
    importAudioFiles,
    addDirectAudioUrl,
    playTrack,
    toggleFavorite,
    prefetchTrackMetadata,
  } = usePlayer();

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [sortBy, setSortBy] = useState<SortOrder>('modified');
  const [showSortMenu, setShowSortMenu] = useState(false);
  const [selectedTrack, setSelectedTrack] = useState<Track | null>(null);
  const [showUrlModal, setShowUrlModal] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [titleInput, setTitleInput] = useState('');
  const [artistInput, setArtistInput] = useState('');
  const prefetchMetadataRef = useRef(prefetchTrackMetadata);
  prefetchMetadataRef.current = prefetchTrackMetadata;

  const favoriteIdSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  // These callbacks stay stable while playback position updates every few
  // hundred milliseconds, so the large music list does not redraw needlessly.
  const viewabilityConfig = useRef({
    itemVisiblePercentThreshold: 30,
    minimumViewTime: 180,
  }).current;
  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: { item?: unknown }[] }) => {
      const visibleTracks = viewableItems
        .map((token) => token.item as Track | undefined)
        .filter((track): track is Track => Boolean(track?.id));
      prefetchMetadataRef.current(visibleTracks);
    }
  ).current;

  const filteredTracks = useMemo(() => {
    let base: Track[] = allTracks;
    if (filter === 'favorites') {
      base = allTracks.filter((t) => favoriteIdSet.has(t.id));
    } else if (filter === 'recent') {
      const map = new Map(allTracks.map((t) => [t.id, t]));
      base = recentIds
        .map((id) => map.get(id))
        .filter((t): t is Track => Boolean(t));
    } else if (filter === 'imported') {
      base = importedTracks;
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
        return compareTrackTitles(a, b);
      }
      if (b.addedAt !== a.addedAt) {
        return b.addedAt - a.addedAt;
      }
      return compareTrackTitles(a, b);
    });
  }, [allTracks, favoriteIdSet, filter, importedTracks, recentIds, search, sortBy]);

  const filteredTracksRef = useRef(filteredTracks);
  filteredTracksRef.current = filteredTracks;
  const playTrackRef = useRef(playTrack);
  playTrackRef.current = playTrack;
  const toggleFavoriteRef = useRef(toggleFavorite);
  toggleFavoriteRef.current = toggleFavorite;

  const handlePressTrack = useCallback((track: Track) => {
    void playTrackRef.current(track, filteredTracksRef.current);
  }, []);

  const handleToggleFavoriteId = useCallback((trackId: string) => {
    toggleFavoriteRef.current(trackId);
  }, []);

  const handleMoreTrack = useCallback((track: Track) => {
    setSelectedTrack(track);
  }, []);

  const handleImportFolder = async () => {
    try {
      const { imported, totalFound, canceled } = await importFolderAudio();
      if (canceled) return;
      if (totalFound === 0) {
        Alert.alert(
          'Sin audios encontrados',
          'No se encontraron archivos MP3, M4A, FLAC o WAV en esa carpeta. Prueba elegir tu carpeta Music o Download.'
        );
      } else if (imported === 0) {
        Alert.alert(
          'Biblioteca al día',
          `Las ${totalFound} canciones encontradas ya estaban en tu biblioteca.`
        );
      } else {
        Alert.alert(
          '¡Música importada!',
          `Se importaron ${imported} canción(es) desde tu celular.`
        );
      }
    } catch {
      Alert.alert(
        'No se pudo abrir la carpeta',
        'Asegúrate de conceder permiso a la carpeta o usa el ícono de archivo suelto.'
      );
    }
  };

  const handleImportFiles = async () => {
    try {
      const count = await importAudioFiles();
      if (count > 0) {
        Alert.alert(
          'Música importada',
          `Se agregaron ${count} archivo(s) a tu biblioteca.`
        );
      }
    } catch {
      Alert.alert('Error', 'No se pudieron importar los archivos seleccionados.');
    }
  };

  const handleAddUrl = async () => {
    const ok = await addDirectAudioUrl(urlInput, titleInput, artistInput);
    if (!ok) {
      Alert.alert(
        'URL inválida',
        'Ingresa un enlace directo de audio válido que empiece por http:// o https://'
      );
      return;
    }
    setUrlInput('');
    setTitleInput('');
    setArtistInput('');
    setShowUrlModal(false);
  };

  const handlePlayAll = () => {
    if (filteredTracks.length === 0) return;
    playTrack(filteredTracks[0], filteredTracks);
  };

  const handleShufflePlay = () => {
    if (filteredTracks.length === 0) return;
    const randomTrack =
      filteredTracks[Math.floor(Math.random() * filteredTracks.length)];
    playTrack(randomTrack, filteredTracks);
  };

  const renderTrackItem = useCallback(
    ({ item }: ListRenderItemInfo<Track>) => (
      <TrackRow
        track={item}
        isActive={currentTrack?.id === item.id}
        isPlaying={isPlaying}
        isFavorite={favoriteIdSet.has(item.id)}
        accentColor={accentColor}
        onPressTrack={handlePressTrack}
        onToggleFavoriteId={handleToggleFavoriteId}
        onMoreTrack={handleMoreTrack}
      />
    ),
    [
      accentColor,
      currentTrack?.id,
      favoriteIdSet,
      handleMoreTrack,
      handlePressTrack,
      handleToggleFavoriteId,
      isPlaying,
    ]
  );

  return (
    <View style={styles.container}>
      {/* Hero Header */}
      <LinearGradient
        colors={[`${accentColor}12`, 'rgba(157, 78, 221, 0.04)', 'transparent']}
        locations={[0, 0.55, 1]}
        style={styles.hero}
      >
        <View style={styles.headerRow}>
          <View style={{ flex: 1, paddingRight: 8 }}>
            <View style={[styles.brandPill, { borderColor: `${accentColor}44`, backgroundColor: `${accentColor}16` }]}>
              <View style={[styles.brandDot, { backgroundColor: accentColor }]} />
              <Text style={[styles.brand, { color: accentColor }]}>
                {appPrefs.showGreeting
                  ? `JHYANX.MP3 • HOLA, ${displayName.toUpperCase()}`
                  : 'JHYANX.MP3'}
              </Text>
            </View>
            <Text style={styles.heading}>Tu Música</Text>
          </View>
          <View style={styles.headerActions}>
            <TouchableOpacity
              style={styles.iconActionBtn}
              onPress={() => scanDeviceAudio(true)}
            >
              {isScanning ? (
                <ActivityIndicator size="small" color={accentColor} />
              ) : (
                <Ionicons name="refresh" size={18} color={accentColor} />
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.iconActionBtn}
              onPress={handleImportFiles}
            >
              <Ionicons name="document-attach-outline" size={18} color={COLORS.text} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.iconActionBtn}
              onPress={() => setShowUrlModal(true)}
            >
              <Ionicons name="link" size={18} color={COLORS.magenta} />
            </TouchableOpacity>
            <AccountAvatarButton />
          </View>
        </View>

        {/* Search Input */}
        <View style={[styles.searchBox, { borderColor: `${accentColor}2C` }]}>
          <Ionicons name="search" size={17} color={COLORS.textMuted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Buscar canción, artista o álbum..."
            placeholderTextColor={COLORS.textMuted}
            value={search}
            onChangeText={setSearch}
          />
          {search ? (
            <TouchableOpacity onPress={() => setSearch('')}>
              <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Quick Actions Row */}
        <View style={styles.quickRow}>
          <TouchableOpacity
            style={[
              styles.sortTrigger,
              { borderColor: showSortMenu ? accentColor : `${accentColor}44` },
            ]}
            onPress={() => setShowSortMenu((prev) => !prev)}
            activeOpacity={0.8}
          >
            <Ionicons name="swap-vertical" size={14} color={accentColor} />
            <Text style={styles.sortTriggerText} numberOfLines={1}>
              Ordenar por:{' '}
              <Text style={{ color: accentColor, fontWeight: '800' }}>
                {sortBy === 'modified' ? 'Fecha' : 'A–Z'}
              </Text>
            </Text>
            <Ionicons
              name={showSortMenu ? 'chevron-up' : 'chevron-down'}
              size={14}
              color={COLORS.textSecondary}
            />
          </TouchableOpacity>

          <View style={styles.playbackActions}>
            <TouchableOpacity
              style={styles.secondaryAction}
              onPress={handlePlayAll}
              disabled={filteredTracks.length === 0}
            >
              <Ionicons name="play" size={15} color={accentColor} />
              <Text style={styles.secondaryActionText}>Reproducir</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.iconOnlyAction}
              onPress={handleShufflePlay}
              disabled={filteredTracks.length === 0}
            >
              <Ionicons name="shuffle" size={17} color={COLORS.magenta} />
            </TouchableOpacity>
          </View>
        </View>

        {showSortMenu ? (
          <View style={[styles.sortDropdown, { borderColor: `${accentColor}55` }]}>
            <TouchableOpacity
              style={[
                styles.sortOption,
                sortBy === 'modified' && { backgroundColor: `${accentColor}1A` },
              ]}
              onPress={() => {
                setSortBy('modified');
                setShowSortMenu(false);
              }}
            >
              <Ionicons
                name="time-outline"
                size={16}
                color={sortBy === 'modified' ? accentColor : COLORS.textSecondary}
              />
              <Text
                style={[
                  styles.sortOptionText,
                  sortBy === 'modified' && { color: accentColor, fontWeight: '700' },
                ]}
              >
                Por fecha de modificación
              </Text>
              {sortBy === 'modified' ? (
                <Ionicons name="checkmark" size={16} color={accentColor} />
              ) : null}
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.sortOption,
                sortBy === 'alpha' && { backgroundColor: `${accentColor}1A` },
              ]}
              onPress={() => {
                setSortBy('alpha');
                setShowSortMenu(false);
              }}
            >
              <Ionicons
                name="text-outline"
                size={16}
                color={sortBy === 'alpha' ? accentColor : COLORS.textSecondary}
              />
              <Text
                style={[
                  styles.sortOptionText,
                  sortBy === 'alpha' && { color: accentColor, fontWeight: '700' },
                ]}
              >
                Por orden alfabético (A–Z)
              </Text>
              {sortBy === 'alpha' ? (
                <Ionicons name="checkmark" size={16} color={accentColor} />
              ) : null}
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Filter Chips */}
        <View style={styles.filterRow}>
          {(
            [
              { id: 'all', label: `Todas (${allTracks.length})` },
              { id: 'favorites', label: `Favoritas (${favoriteIds.length})` },
              { id: 'recent', label: 'Recientes' },
              { id: 'imported', label: `Importadas (${importedTracks.length})` },
            ] as const
          ).map((chip) => {
            const active = filter === chip.id;
            return (
              <TouchableOpacity
                key={chip.id}
                style={[
                  styles.filterChip,
                  active && {
                    backgroundColor: `${accentColor}22`,
                    borderColor: accentColor,
                  },
                ]}
                onPress={() => setFilter(chip.id)}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    active && { color: accentColor, fontWeight: '700' },
                  ]}
                >
                  {chip.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </LinearGradient>

      {scanError ? (
        <View style={styles.bannerError}>
          <Text style={styles.bannerErrorText}>{scanError}</Text>
        </View>
      ) : null}

      <FlatList
        data={filteredTracks}
        keyExtractor={trackKeyExtractor}
        contentContainerStyle={styles.listContent}
        renderItem={renderTrackItem}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={viewabilityConfig}
        removeClippedSubviews={Platform.OS === 'android'}
        initialNumToRender={9}
        maxToRenderPerBatch={6}
        updateCellsBatchingPeriod={50}
        windowSize={5}
        ListEmptyComponent={
          <View style={styles.emptyCard}>
            <Ionicons name="disc-outline" size={48} color={COLORS.cyan} />
            <Text style={styles.emptyTitle}>
              {permissionStatus === 'expo-go-restricted' && filter === 'all'
                ? 'Importa tus canciones en Expo Go'
                : permissionStatus !== 'granted' && filter === 'all'
                  ? 'Escanea la música de tu teléfono'
                  : 'No hay canciones aquí todavía'}
            </Text>
            <Text style={styles.emptySub}>
              {permissionStatus === 'expo-go-restricted' && filter === 'all'
                ? 'En Expo Go puedes usar el botón de abajo o ir a tu Perfil -> Importar MP3 para elegir tu carpeta de Música o Descargas.'
                : permissionStatus !== 'granted' && filter === 'all'
                  ? 'Concede permiso de audio para cargar automáticamente todos tus MP3 del celular, o importa una carpeta desde tu Perfil.'
                  : 'Abre tu Perfil (arriba a la derecha) -> Importar MP3 o usa el botón de enlace para agregar música.'}
            </Text>
            {permissionStatus === 'expo-go-restricted' && filter === 'all' ? (
              <TouchableOpacity
                style={styles.grantBtn}
                onPress={Platform.OS === 'web' ? handleImportFiles : handleImportFolder}
              >
                <Ionicons name="folder-open" size={18} color="#07070D" />
                <Text style={styles.grantBtnText}>Permitir carpeta e importar MP3</Text>
              </TouchableOpacity>
            ) : permissionStatus !== 'granted' && filter === 'all' ? (
              <TouchableOpacity
                style={styles.grantBtn}
                onPress={() => scanDeviceAudio(true)}
              >
                <Ionicons name="musical-notes" size={18} color="#07070D" />
                <Text style={styles.grantBtnText}>Permitir acceso a música</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        }
      />

      <TrackActionsModal
        track={selectedTrack}
        onClose={() => setSelectedTrack(null)}
      />

      {/* Modal Add Direct Audio URL */}
      <Modal
        visible={showUrlModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowUrlModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Agregar URL de audio o radio</Text>
            <Text style={styles.modalSub}>
              Pega un enlace directo a un MP3/AAC/stream online (para YouTube usa su sección).
            </Text>

            <TextInput
              style={styles.modalInput}
              placeholder="https://ejemplo.com/cancion.mp3"
              placeholderTextColor={COLORS.textMuted}
              autoCapitalize="none"
              keyboardType="url"
              value={urlInput}
              onChangeText={setUrlInput}
            />
            <TextInput
              style={styles.modalInput}
              placeholder="Título (opcional)"
              placeholderTextColor={COLORS.textMuted}
              value={titleInput}
              onChangeText={setTitleInput}
            />
            <TextInput
              style={styles.modalInput}
              placeholder="Artista (opcional)"
              placeholderTextColor={COLORS.textMuted}
              value={artistInput}
              onChangeText={setArtistInput}
            />

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancel}
                onPress={() => setShowUrlModal(false)}
              >
                <Text style={styles.modalCancelText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalConfirm} onPress={handleAddUrl}>
                <Text style={styles.modalConfirmText}>Agregar</Text>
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
  hero: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  brandPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    marginBottom: 5,
  },
  brandDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  brand: {
    color: COLORS.cyan,
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  heading: {
    color: COLORS.text,
    fontSize: 28,
    fontWeight: '900',
    letterSpacing: -0.6,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  iconActionBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(19, 21, 36, 0.85)',
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(19, 21, 36, 0.85)',
    borderRadius: 16,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 9,
  },
  searchInput: {
    flex: 1,
    color: COLORS.text,
    fontSize: 14,
    paddingVertical: 0,
  },
  quickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 12,
  },
  sortTrigger: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(19, 21, 36, 0.9)',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  sortTriggerText: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    fontWeight: '600',
  },
  playbackActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  sortDropdown: {
    marginTop: 8,
    borderRadius: 14,
    backgroundColor: 'rgba(14, 16, 28, 0.96)',
    borderWidth: 1,
    padding: 5,
    gap: 4,
  },
  sortOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 10,
  },
  sortOptionText: {
    flex: 1,
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '500',
  },
  secondaryAction: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: 'rgba(19, 21, 36, 0.9)',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  iconOnlyAction: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(19, 21, 36, 0.9)',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
  },
  secondaryActionText: {
    color: COLORS.text,
    fontSize: 12.5,
    fontWeight: '700',
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    marginTop: 12,
  },
  filterChip: {
    paddingHorizontal: 13,
    paddingVertical: 6.5,
    borderRadius: 20,
    backgroundColor: 'rgba(19, 21, 36, 0.78)',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  filterChipActive: {
    backgroundColor: COLORS.cyanSoft,
    borderColor: COLORS.cyan,
  },
  filterChipText: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    fontWeight: '600',
  },
  filterChipTextActive: {
    color: COLORS.cyan,
  },
  bannerError: {
    marginHorizontal: 16,
    marginBottom: 8,
    padding: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 59, 92, 0.14)',
    borderWidth: 1,
    borderColor: COLORS.red,
  },
  bannerErrorText: {
    color: COLORS.red,
    fontSize: 12.5,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 24,
  },
  emptyCard: {
    marginTop: 24,
    padding: 24,
    borderRadius: 20,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    gap: 10,
  },
  emptyTitle: {
    color: COLORS.text,
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptySub: {
    color: COLORS.textSecondary,
    fontSize: 13.5,
    textAlign: 'center',
    lineHeight: 20,
  },
  grantBtn: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.cyan,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 14,
  },
  grantBtnText: {
    color: '#07070D',
    fontSize: 14,
    fontWeight: '800',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  modalCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 22,
    padding: 20,
    borderWidth: 1,
    borderColor: COLORS.borderGlow,
    gap: 10,
  },
  modalTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '700',
  },
  modalSub: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    lineHeight: 18,
  },
  modalInput: {
    backgroundColor: COLORS.bgElevated,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: COLORS.text,
    fontSize: 14,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 6,
  },
  modalCancel: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
  },
  modalCancelText: {
    color: COLORS.textSecondary,
    fontWeight: '600',
  },
  modalConfirm: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: COLORS.magenta,
  },
  modalConfirmText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
});
