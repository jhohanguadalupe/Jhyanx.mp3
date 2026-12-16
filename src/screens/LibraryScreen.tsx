import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  ListRenderItemInfo,
  Platform,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { InterfaceScaleContext, InterfaceScaledText as Text } from '../components/InterfaceScale';
import { useAuth } from '../context/AuthContext';
import { usePlayer } from '../context/PlayerContext';
import { COLORS } from '../theme/colors';
import type { Track } from '../types/music';
import { AccountAvatarButton } from '../components/AccountAvatarButton';
import { TrackActionsModal } from '../components/TrackActionsModal';
import { TrackRow } from '../components/TrackRow';
import { getInterfaceScale } from '../utils/interfaceScale';

type LibraryFilter = 'all' | 'favorites' | 'recent';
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
    playTrack,
    toggleFavorite,
    prefetchTrackMetadata,
    shuffle,
    toggleShuffle,
  } = usePlayer();

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [sortBy, setSortBy] = useState<SortOrder>('modified');
  const [showSortMenu, setShowSortMenu] = useState(false);
  const [selectedTrack, setSelectedTrack] = useState<Track | null>(null);
  const prefetchMetadataRef = useRef(prefetchTrackMetadata);
  prefetchMetadataRef.current = prefetchTrackMetadata;

  const favoriteIdSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);
  const librarySizeScale = getInterfaceScale(appPrefs);
  const brandPillScale = librarySizeScale * 1.1;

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

    // Recientes stays in listen order. Date and A–Z apply to the other filters.
    if (filter === 'recent') {
      return matched;
    }

    return [...matched].sort((a, b) => {
      if (sortBy === 'alpha') {
        return compareTrackTitles(a, b);
      }
      if (b.addedAt !== a.addedAt) {
        return b.addedAt - a.addedAt;
      }
      return compareTrackTitles(a, b);
    });
  }, [allTracks, favoriteIdSet, filter, recentIds, search, sortBy]);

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

  const handlePlayAll = () => {
    if (filteredTracks.length === 0) return;
    playTrack(filteredTracks[0], filteredTracks);
  };

  const handleShufflePlay = () => {
    if (filteredTracks.length === 0) return;
    // The queue itself is shuffled, so the lock-screen next button follows the mix.
    if (shuffle) toggleShuffle();
    const shuffled = [...filteredTracks];
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const current = shuffled[i];
      shuffled[i] = shuffled[j];
      shuffled[j] = current;
    }
    playTrack(shuffled[0], shuffled);
  };

  const renderTrackItem = useCallback(
    ({ item }: ListRenderItemInfo<Track>) => (
      <TrackRow
        track={item}
        isActive={currentTrack?.id === item.id}
        isPlaying={isPlaying}
        isFavorite={favoriteIdSet.has(item.id)}
        accentColor={accentColor}
        sizeScale={librarySizeScale}
        onPressTrack={handlePressTrack}
        onToggleFavoriteId={handleToggleFavoriteId}
        onMoreTrack={handleMoreTrack}
      />
    ),
    [
      accentColor,
      currentTrack?.id,
      favoriteIdSet,
      librarySizeScale,
      handleMoreTrack,
      handlePressTrack,
      handleToggleFavoriteId,
      isPlaying,
    ]
  );

  return (
    <InterfaceScaleContext.Provider value={librarySizeScale}>
    <View style={styles.container}>
      {/* Hero Header */}
      <LinearGradient
        colors={[`${accentColor}12`, 'rgba(157, 78, 221, 0.04)', 'transparent']}
        locations={[0, 0.55, 1]}
        style={[styles.hero, {
          borderColor: `${accentColor}28`,
          marginHorizontal: 8 * librarySizeScale,
          marginTop: 6 * librarySizeScale,
          paddingHorizontal: 10 * librarySizeScale,
          paddingTop: 8 * librarySizeScale,
          paddingBottom: 8 * librarySizeScale,
          borderRadius: 18 * librarySizeScale,
        }]}
      >
        <View style={[styles.headerRow, { marginBottom: 8 * librarySizeScale }]}>
          <View style={{ flex: 1, paddingRight: 8 * librarySizeScale }}>
            <View style={[styles.brandPill, {
              borderColor: `${accentColor}44`,
              backgroundColor: `${accentColor}16`,
              gap: 6 * brandPillScale,
              paddingHorizontal: 9 * brandPillScale,
              paddingVertical: 3 * brandPillScale,
              marginBottom: 3 * brandPillScale,
            }]}>
              <Image
                source={require('../../assets/icon.png')}
                style={[styles.brandIcon, {
                  width: 18 * brandPillScale,
                  height: 18 * brandPillScale,
                  borderRadius: 4 * brandPillScale,
                }]}
                resizeMode="cover"
                accessible={false}
              />
              <View style={[styles.brandDot, { backgroundColor: accentColor, width: 6 * brandPillScale, height: 6 * brandPillScale, borderRadius: 3 * brandPillScale }]} />
              <Text style={[styles.brand, { color: accentColor, fontSize: 11.22 }]} numberOfLines={1}>
                {appPrefs.showGreeting
                  ? `JHYANX.MP3 • HOLA, ${displayName.toUpperCase()}`
                  : 'JHYANX.MP3'}
              </Text>
            </View>
            <Text style={styles.heading}>Tu Música</Text>
          </View>
          <View style={[styles.headerActions, { gap: 7 * librarySizeScale }]}>
            <AccountAvatarButton sizeScale={librarySizeScale} />
          </View>
        </View>

        {/* Search Input */}
        <View style={[styles.searchBox, {
          borderColor: `${accentColor}2C`,
          borderRadius: 13 * librarySizeScale,
          paddingHorizontal: 10 * librarySizeScale,
          paddingVertical: 7 * librarySizeScale,
          gap: 7 * librarySizeScale,
        }]}>
          <Ionicons name="search" size={17 * librarySizeScale} color={COLORS.textMuted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Buscar canción, artista o álbum..."
            placeholderTextColor={COLORS.textMuted}
            value={search}
            onChangeText={setSearch}
          />
          {search ? (
            <TouchableOpacity onPress={() => setSearch('')}>
              <Ionicons name="close-circle" size={18 * librarySizeScale} color={COLORS.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Quick Actions Row */}
        <View style={[styles.quickRow, { gap: 6 * librarySizeScale, marginTop: 7 * librarySizeScale }]}>
          <TouchableOpacity
            style={[
              styles.sortTrigger,
              {
                borderColor: showSortMenu ? accentColor : `${accentColor}44`,
                gap: 4 * librarySizeScale,
                borderRadius: 12 * librarySizeScale,
                paddingHorizontal: 7 * librarySizeScale,
                paddingVertical: 6 * librarySizeScale,
              },
            ]}
            onPress={() => setShowSortMenu((prev) => !prev)}
            activeOpacity={0.8}
          >
            <Ionicons name="swap-vertical" size={14 * librarySizeScale} color={accentColor} />
            <Text style={styles.sortTriggerText} numberOfLines={1}>
              Ordenar por:{' '}
              <Text style={{ color: accentColor, fontWeight: '800' }}>
                {sortBy === 'modified' ? 'Fecha' : 'A–Z'}
              </Text>
            </Text>
            <Ionicons
              name={showSortMenu ? 'chevron-up' : 'chevron-down'}
              size={14 * librarySizeScale}
              color={COLORS.textSecondary}
            />
          </TouchableOpacity>

          <View style={[styles.playbackActions, { gap: 5 * librarySizeScale }]}>
            <TouchableOpacity
              style={[styles.iconOnlyAction, { width: 32 * librarySizeScale, height: 32 * librarySizeScale, borderRadius: 11 * librarySizeScale }]}
              onPress={() => scanDeviceAudio(true)}
              disabled={isScanning}
              accessibilityRole="button"
              accessibilityLabel="Actualizar biblioteca"
            >
              {isScanning ? (
                <ActivityIndicator size="small" color={accentColor} />
              ) : (
                <Ionicons name="refresh" size={15 * librarySizeScale} color={accentColor} />
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.iconOnlyAction, { width: 32 * librarySizeScale, height: 32 * librarySizeScale, borderRadius: 11 * librarySizeScale }]}
              onPress={handlePlayAll}
              disabled={filteredTracks.length === 0}
              accessibilityRole="button"
              accessibilityLabel="Reproducir canciones"
            >
              <Ionicons
                name="play"
                size={15 * librarySizeScale}
                color={filteredTracks.length === 0 ? COLORS.textMuted : accentColor}
              />
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.iconOnlyAction, { width: 32 * librarySizeScale, height: 32 * librarySizeScale, borderRadius: 11 * librarySizeScale }]}
              onPress={handleShufflePlay}
              disabled={filteredTracks.length === 0}
              accessibilityRole="button"
              accessibilityLabel="Reproducir en aleatorio"
            >
              <Ionicons
                name="shuffle"
                size={16 * librarySizeScale}
                color={filteredTracks.length === 0 ? COLORS.textMuted : COLORS.magenta}
              />
            </TouchableOpacity>
          </View>
        </View>

        {showSortMenu ? (
          <View style={[styles.sortDropdown, {
            borderColor: `${accentColor}55`,
            marginTop: 7 * librarySizeScale,
            borderRadius: 14 * librarySizeScale,
            padding: 5 * librarySizeScale,
            gap: 4 * librarySizeScale,
          }]}>
            <TouchableOpacity
              style={[
                styles.sortOption,
                { gap: 9 * librarySizeScale, paddingHorizontal: 11 * librarySizeScale, paddingVertical: 9 * librarySizeScale, borderRadius: 10 * librarySizeScale },
                sortBy === 'modified' && { backgroundColor: `${accentColor}1A` },
              ]}
              onPress={() => {
                setSortBy('modified');
                setShowSortMenu(false);
              }}
            >
              <Ionicons
                name="time-outline"
                size={16 * librarySizeScale}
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
                <Ionicons name="checkmark" size={16 * librarySizeScale} color={accentColor} />
              ) : null}
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.sortOption,
                { gap: 9 * librarySizeScale, paddingHorizontal: 11 * librarySizeScale, paddingVertical: 9 * librarySizeScale, borderRadius: 10 * librarySizeScale },
                sortBy === 'alpha' && { backgroundColor: `${accentColor}1A` },
              ]}
              onPress={() => {
                setSortBy('alpha');
                setShowSortMenu(false);
              }}
            >
              <Ionicons
                name="text-outline"
                size={16 * librarySizeScale}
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
                <Ionicons name="checkmark" size={16 * librarySizeScale} color={accentColor} />
              ) : null}
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Filter Chips */}
        <View style={[styles.filterRow, { gap: 6 * librarySizeScale, marginTop: 8 * librarySizeScale }]}>
          {(
            [
              { id: 'all', label: `Todas (${allTracks.length})` },
              { id: 'favorites', label: `Favoritas (${favoriteIds.length})` },
              { id: 'recent', label: 'Recientes' },
            ] as const
          ).map((chip) => {
            const active = filter === chip.id;
            return (
              <TouchableOpacity
                key={chip.id}
                style={[
                  styles.filterChip,
                  { paddingHorizontal: 10 * librarySizeScale, paddingVertical: 5 * librarySizeScale, borderRadius: 20 * librarySizeScale },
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
        <View style={[styles.bannerError, { marginHorizontal: 16 * librarySizeScale, marginBottom: 8 * librarySizeScale, padding: 10 * librarySizeScale, borderRadius: 12 * librarySizeScale }]}>
          <Text style={styles.bannerErrorText}>{scanError}</Text>
        </View>
      ) : null}

      <FlatList
        data={filteredTracks}
        keyExtractor={trackKeyExtractor}
        contentContainerStyle={[styles.listContent, {
          paddingHorizontal: 12 * librarySizeScale,
          paddingTop: 6 * librarySizeScale,
          paddingBottom: 24 * librarySizeScale,
        }]}
        renderItem={renderTrackItem}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={viewabilityConfig}
        removeClippedSubviews={Platform.OS === 'android'}
        initialNumToRender={9}
        maxToRenderPerBatch={6}
        updateCellsBatchingPeriod={50}
        windowSize={5}
        ListEmptyComponent={
          <View style={[styles.emptyCard, { marginTop: 24 * librarySizeScale, padding: 24 * librarySizeScale, borderRadius: 20 * librarySizeScale, gap: 10 * librarySizeScale }]}>
            <Ionicons name="disc-outline" size={48 * librarySizeScale} color={COLORS.cyan} />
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
                  : 'Abre tu Perfil (arriba a la derecha) -> Importar MP3 para agregar música a tu biblioteca.'}
            </Text>
            {permissionStatus === 'expo-go-restricted' && filter === 'all' ? (
              <TouchableOpacity
                style={[styles.grantBtn, { marginTop: 6 * librarySizeScale, gap: 8 * librarySizeScale, paddingHorizontal: 18 * librarySizeScale, paddingVertical: 11 * librarySizeScale, borderRadius: 14 * librarySizeScale }]}
                onPress={Platform.OS === 'web' ? handleImportFiles : handleImportFolder}
              >
                <Ionicons name="folder-open" size={18 * librarySizeScale} color="#07070D" />
                <Text style={styles.grantBtnText}>Permitir carpeta e importar MP3</Text>
              </TouchableOpacity>
            ) : permissionStatus !== 'granted' && filter === 'all' ? (
              <TouchableOpacity
                style={[styles.grantBtn, { marginTop: 6 * librarySizeScale, gap: 8 * librarySizeScale, paddingHorizontal: 18 * librarySizeScale, paddingVertical: 11 * librarySizeScale, borderRadius: 14 * librarySizeScale }]}
                onPress={() => scanDeviceAudio(true)}
              >
                <Ionicons name="musical-notes" size={18 * librarySizeScale} color="#07070D" />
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

    </View>
    </InterfaceScaleContext.Provider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  hero: {
    marginHorizontal: 8,
    marginTop: 6,
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 8,
    borderWidth: 1,
    borderRadius: 18,
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  brandPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
    marginBottom: 2,
  },
  brandDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  brandIcon: {
    width: 14,
    height: 14,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  brand: {
    color: COLORS.cyan,
    fontSize: 8.5,
    fontWeight: '800',
    letterSpacing: 1.1,
    flexShrink: 1,
  },
  heading: {
    color: COLORS.text,
    fontSize: 21,
    fontWeight: '900',
    letterSpacing: -0.3,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(19, 21, 36, 0.85)',
    borderRadius: 13,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 7,
  },
  searchInput: {
    flex: 1,
    color: COLORS.text,
    fontSize: 12,
    paddingVertical: 0,
  },
  quickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    marginTop: 7,
  },
  sortTrigger: {
    flex: 1,
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(19, 21, 36, 0.9)',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 7,
    paddingVertical: 6,
  },
  sortTriggerText: {
    color: COLORS.textSecondary,
    fontSize: 10.5,
    fontWeight: '600',
  },
  playbackActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  sortDropdown: {
    marginTop: 7,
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
  iconOnlyAction: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(19, 21, 36, 0.9)',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 11,
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  filterChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
    backgroundColor: 'rgba(19, 21, 36, 0.78)',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  filterChipText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '600',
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
    paddingHorizontal: 12,
    paddingTop: 6,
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
});
