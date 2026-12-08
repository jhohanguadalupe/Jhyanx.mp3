import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  DeviceEventEmitter,
  Image,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { WebView } from 'react-native-webview';
import { AccountAvatarButton } from '../components/AccountAvatarButton';
import { SpotifySignInButton } from '../components/OAuthButtons';
import { useAuth } from '../context/AuthContext';
import { usePlayer } from '../context/PlayerContext';
import { searchSpotifyTracks, type SpotifyTrackItem } from '../services/spotifyApi';
import { COLORS } from '../theme/colors';

interface ActiveSpotifyEmbed {
  id: string;
  title: string;
  subtitle: string;
  embedUrl: string;
  url: string;
  deepLinkUrl?: string;
}

export function SpotifyScreen() {
  const {
    spotifyAccessToken,
    spotifyProfile,
    spotifyPlaylists,
    spotifySavedTracks,
    spotifyTopArtists,
    spotifyPopularTracks,
    spotifyPopularLoading,
    spotifyPopularError,
    refreshSpotifyPopularTracks,
    spotifyLoading,
    spotifyError,
    openAccountModal,
  } = useAuth();

  const {
    onlineBookmarks,
    addOnlineBookmark,
    removeOnlineBookmark,
    pauseForExternalPlayback,
  } = usePlayer();

  const spotifyBookmarks = useMemo(
    () => onlineBookmarks.filter((b) => b.platform === 'spotify'),
    [onlineBookmarks]
  );
  const hasSpotifyPreferences =
    spotifyPlaylists.length > 0 || spotifySavedTracks.length > 0 || spotifyTopArtists.length > 0;

  const [urlInput, setUrlInput] = useState('');
  const [titleInput, setTitleInput] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SpotifyTrackItem[] | null>(null);
  const [searching, setSearching] = useState(false);

  const [activeEmbed, setActiveEmbed] = useState<ActiveSpotifyEmbed | null>(() => {
    const first = spotifyBookmarks[0];
    if (!first) return null;
    return {
      id: first.id,
      title: first.title,
      subtitle: 'Enlace guardado',
      embedUrl: first.embedUrl,
      url: first.url,
      deepLinkUrl: first.deepLinkUrl,
    };
  });

  useEffect(() => {
    if (!activeEmbed && spotifyBookmarks.length > 0) {
      const first = spotifyBookmarks[0];
      setActiveEmbed({
        id: first.id,
        title: first.title,
        subtitle: 'Enlace guardado',
        embedUrl: first.embedUrl,
        url: first.url,
        deepLinkUrl: first.deepLinkUrl,
      });
    }
  }, [activeEmbed, spotifyBookmarks]);

  const selectMedia = (item: ActiveSpotifyEmbed) => {
    if (Platform.OS === 'web') {
      DeviceEventEmitter.emit('pause-youtube-player');
    }
    pauseForExternalPlayback();
    setActiveEmbed(item);
  };

  const handleOpenExternal = async (item: { url: string; deepLinkUrl?: string }) => {
    const target = item.deepLinkUrl || item.url;
    try {
      const supported = await Linking.canOpenURL(target);
      await Linking.openURL(supported ? target : item.url);
    } catch {
      Alert.alert('No se pudo abrir', 'No fue posible abrir Spotify.');
    }
  };

  const handleAddUrl = () => {
    const res = addOnlineBookmark(urlInput, titleInput);
    if (!res.ok || !res.item) {
      Alert.alert('Enlace no válido', res.error ?? 'Verifica el enlace de Spotify.');
      return;
    }
    if (res.item.platform !== 'spotify') {
      Alert.alert('Enlace de YouTube', 'Se guardó automáticamente en la pestaña YouTube.');
      setUrlInput('');
      setTitleInput('');
      return;
    }
    setUrlInput('');
    setTitleInput('');
    selectMedia({
      id: res.item.id,
      title: res.item.title,
      subtitle: 'Enlace guardado',
      embedUrl: res.item.embedUrl,
      url: res.item.url,
      deepLinkUrl: res.item.deepLinkUrl,
    });
  };

  const handleSearch = async () => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults(null);
      return;
    }
    if (!spotifyAccessToken) {
      Alert.alert(
        'Conecta Spotify primero',
        'Para buscar en el catálogo de Spotify dentro de la app, conecta tu cuenta de Spotify en Perfil o abajo.'
      );
      return;
    }
    setSearching(true);
    try {
      const res = await searchSpotifyTracks(spotifyAccessToken, q);
      setSearchResults(res);
    } catch (err) {
      Alert.alert(
        'Error al buscar',
        err instanceof Error ? err.message : 'No se pudo buscar en Spotify.'
      );
    } finally {
      setSearching(false);
    }
  };

  return (
    <View style={styles.container}>
      <LinearGradient
        colors={['rgba(29, 185, 84, 0.16)', 'rgba(18, 18, 33, 0.25)', 'transparent']}
        style={styles.header}
      >
        <View style={styles.topRow}>
          <View>
            <Text style={styles.brand}>SPOTIFY HUB</Text>
            <Text style={styles.heading}>Spotify</Text>
          </View>
          <View style={styles.headerActions}>
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={() => {
                setShowSearch((p) => !p);
                if (showSearch) {
                  setSearchQuery('');
                  setSearchResults(null);
                }
              }}
            >
              <Ionicons
                name={showSearch ? 'close' : 'search'}
                size={20}
                color={COLORS.text}
              />
            </TouchableOpacity>
            <AccountAvatarButton />
          </View>
        </View>

        {showSearch ? (
          <View style={styles.searchRow}>
            <TextInput
              style={styles.searchInput}
              placeholder="Buscar canción o artista en Spotify..."
              placeholderTextColor={COLORS.textMuted}
              value={searchQuery}
              onChangeText={setSearchQuery}
              onSubmitEditing={handleSearch}
              returnKeyType="search"
              autoFocus
            />
            <TouchableOpacity style={styles.searchGoBtn} onPress={handleSearch}>
              <Ionicons name="arrow-forward" size={18} color="#07070D" />
            </TouchableOpacity>
          </View>
        ) : null}
      </LinearGradient>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Active Spotify Embed Player */}
        {activeEmbed ? (
          <View style={styles.playerCard}>
            <View style={styles.playerTop}>
              <View style={styles.badgeRow}>
                <Ionicons name="disc" size={18} color={COLORS.green} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.activeTitle} numberOfLines={1}>
                    {activeEmbed.title}
                  </Text>
                  <Text style={styles.activeSub} numberOfLines={1}>
                    {activeEmbed.subtitle}
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                style={styles.openAppBtn}
                onPress={() => handleOpenExternal(activeEmbed)}
              >
                <Ionicons name="open-outline" size={15} color={COLORS.green} />
                <Text style={styles.openAppText}>Abrir app</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.webviewWrap}>
              {Platform.OS === 'web' ? (
                React.createElement('iframe', {
                  key: activeEmbed.id,
                  src: activeEmbed.embedUrl,
                  style: { width: '100%', height: '100%', border: 'none' },
                  allow:
                    'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture',
                })
              ) : (
                <WebView
                  key={activeEmbed.id}
                  source={{ uri: activeEmbed.embedUrl }}
                  style={styles.webview}
                  allowsInlineMediaPlayback
                  mediaPlaybackRequiresUserAction={false}
                  javaScriptEnabled
                  domStorageEnabled
                />
              )}
            </View>
            <Text style={styles.noteText}>
              El reproductor embebido reproduce vistas previas de 30s; toca "Abrir app" para escuchar la pista completa en tu app oficial de Spotify.
            </Text>
          </View>
        ) : null}

        {/* Spotify Connection Card */}
        {!spotifyAccessToken ? (
          <View style={styles.connectCard}>
            <View style={styles.connectHeader}>
              <Ionicons name="disc" size={30} color={COLORS.green} />
              <View style={{ flex: 1 }}>
                <Text style={styles.connectTitle}>
                  Conecta tus preferencias de Spotify
                </Text>
                <Text style={styles.connectSub}>
                  Carga tus playlists de Spotify, tus canciones guardadas y tus artistas más escuchados (también puedes pegar enlaces sin iniciar sesión).
                </Text>
              </View>
            </View>
            {spotifyError ? <Text style={styles.errorText}>{spotifyError}</Text> : null}
            <View style={styles.connectActions}>
              <View style={{ flex: 1 }}>
                <SpotifySignInButton />
              </View>
              <TouchableOpacity
                style={styles.configBtn}
                onPress={openAccountModal}
              >
                <Text style={styles.configBtnText}>ID</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={styles.connectedBanner}>
            <Text style={styles.connectedText}>
              Conectado como {spotifyProfile?.displayName || 'Spotify'}
            </Text>
            <TouchableOpacity onPress={openAccountModal}>
              <Text style={styles.manageLink}>Gestionar</Text>
            </TouchableOpacity>
          </View>
        )}

        {spotifyLoading || searching ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color={COLORS.green} />
            <Text style={styles.loadingText}>Cargando datos de Spotify...</Text>
          </View>
        ) : null}

        {/* Search Results */}
        {searchResults ? (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Resultados en Spotify</Text>
              <TouchableOpacity onPress={() => setSearchResults(null)}>
                <Text style={styles.closeSearchText}>Cerrar</Text>
              </TouchableOpacity>
            </View>
            {searchResults.map((track) => (
              <SpotifyTrackRow
                key={track.id}
                track={track}
                isActive={activeEmbed?.id === track.id}
                onPress={() =>
                  selectMedia({
                    id: track.id,
                    title: track.title,
                    subtitle: track.artist,
                    embedUrl: track.embedUrl,
                    url: track.url,
                    deepLinkUrl: track.deepLinkUrl,
                  })
                }
              />
            ))}
          </View>
        ) : (
          <>
            {spotifyAccessToken && !hasSpotifyPreferences ? (
              <View style={styles.section}>
                <View style={styles.sectionHeader}>
                  <View style={styles.sectionTitleRow}>
                    <Ionicons name="trending-up" size={18} color={COLORS.green} />
                    <Text style={styles.sectionTitle}>Éxitos populares</Text>
                  </View>
                  <TouchableOpacity
                    style={styles.refreshPopularBtn}
                    onPress={refreshSpotifyPopularTracks}
                    disabled={spotifyPopularLoading}
                    accessibilityRole="button"
                    accessibilityLabel="Actualizar canciones populares de Spotify"
                  >
                    {spotifyPopularLoading ? (
                      <ActivityIndicator size="small" color={COLORS.green} />
                    ) : (
                      <>
                        <Ionicons name="refresh" size={16} color={COLORS.green} />
                        <Text style={styles.refreshPopularText}>Actualizar</Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
                {spotifyPopularError ? (
                  <Text style={styles.errorText}>{spotifyPopularError}</Text>
                ) : null}
                {spotifyPopularTracks.map((track) => (
                  <SpotifyTrackRow
                    key={track.id}
                    track={track}
                    isActive={activeEmbed?.id === track.id}
                    onPress={() =>
                      selectMedia({
                        id: track.id,
                        title: track.title,
                        subtitle: track.artist,
                        embedUrl: track.embedUrl,
                        url: track.url,
                        deepLinkUrl: track.deepLinkUrl,
                      })
                    }
                  />
                ))}
                {spotifyPopularLoading && spotifyPopularTracks.length === 0 ? (
                  <Text style={styles.loadingText}>Buscando canciones populares...</Text>
                ) : null}
              </View>
            ) : null}

            {/* User's Spotify Playlists */}
            {spotifyPlaylists.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Tus Playlists de Spotify</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.carouselRow}
                >
                  {spotifyPlaylists.map((pl) => (
                    <TouchableOpacity
                      key={pl.id}
                      style={styles.playlistCard}
                      onPress={() =>
                        selectMedia({
                          id: pl.id,
                          title: pl.name,
                          subtitle: `${pl.tracksTotal} canciones`,
                          embedUrl: pl.embedUrl,
                          url: pl.url,
                          deepLinkUrl: pl.deepLinkUrl,
                        })
                      }
                    >
                      {pl.imageUrl ? (
                        <Image
                          source={{ uri: pl.imageUrl }}
                          style={styles.playlistThumb}
                        />
                      ) : (
                        <View style={[styles.playlistThumb, styles.thumbFallback]}>
                          <Ionicons name="disc" size={32} color={COLORS.green} />
                        </View>
                      )}
                      <Text style={styles.playlistName} numberOfLines={2}>
                        {pl.name}
                      </Text>
                      <Text style={styles.playlistCount}>
                        {pl.tracksTotal} canciones
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            ) : null}

            {/* Top Artists */}
            {spotifyTopArtists.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Tus Artistas Top</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.carouselRow}
                >
                  {spotifyTopArtists.map((artist) => (
                    <TouchableOpacity
                      key={artist.id}
                      style={styles.artistCard}
                      onPress={() => handleOpenExternal({ url: artist.url })}
                    >
                      {artist.imageUrl ? (
                        <Image
                          source={{ uri: artist.imageUrl }}
                          style={styles.artistAvatar}
                        />
                      ) : (
                        <View style={[styles.artistAvatar, styles.thumbFallback]}>
                          <Ionicons name="person" size={24} color={COLORS.green} />
                        </View>
                      )}
                      <Text style={styles.artistName} numberOfLines={2}>
                        {artist.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            ) : null}

            {/* Saved Tracks */}
            {spotifySavedTracks.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Tus Canciones Guardadas</Text>
                {spotifySavedTracks.map((track) => (
                  <SpotifyTrackRow
                    key={track.id}
                    track={track}
                    isActive={activeEmbed?.id === track.id}
                    onPress={() =>
                      selectMedia({
                        id: track.id,
                        title: track.title,
                        subtitle: track.artist,
                        embedUrl: track.embedUrl,
                        url: track.url,
                        deepLinkUrl: track.deepLinkUrl,
                      })
                    }
                  />
                ))}
              </View>
            ) : null}

            {/* Paste Spotify Link Section */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Enlaces guardados</Text>
              <View style={styles.formCard}>
                <TextInput
                  style={styles.input}
                  placeholder="Pega enlace de canción, álbum o playlist de Spotify..."
                  placeholderTextColor={COLORS.textMuted}
                  autoCapitalize="none"
                  keyboardType="url"
                  value={urlInput}
                  onChangeText={setUrlInput}
                />
                <View style={styles.formBottom}>
                  <TextInput
                    style={[styles.input, { flex: 1, marginBottom: 0 }]}
                    placeholder="Nombre (opcional)"
                    placeholderTextColor={COLORS.textMuted}
                    value={titleInput}
                    onChangeText={setTitleInput}
                  />
                  <TouchableOpacity style={styles.addBtn} onPress={handleAddUrl}>
                    <Ionicons name="add" size={19} color="#07070D" />
                    <Text style={styles.addBtnText}>Guardar</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {spotifyBookmarks.map((b) => {
                const isCurrent = activeEmbed?.id === b.id;
                return (
                  <TouchableOpacity
                    key={b.id}
                    style={[styles.bookmarkRow, isCurrent && styles.bookmarkActive]}
                    onPress={() =>
                      selectMedia({
                        id: b.id,
                        title: b.title,
                        subtitle: 'Enlace guardado',
                        embedUrl: b.embedUrl,
                        url: b.url,
                        deepLinkUrl: b.deepLinkUrl,
                      })
                    }
                  >
                    <View style={styles.spIconBox}>
                      <Ionicons name="disc" size={20} color={COLORS.green} />
                    </View>
                    <View style={styles.bookmarkMeta}>
                      <Text style={styles.bookmarkTitle} numberOfLines={1}>
                        {b.title}
                      </Text>
                      <Text style={styles.bookmarkUrl} numberOfLines={1}>
                        {b.url}
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={styles.trashBtn}
                      onPress={() => {
                        if (activeEmbed?.id === b.id) setActiveEmbed(null);
                        removeOnlineBookmark(b.id);
                      }}
                    >
                      <Ionicons
                        name="trash-outline"
                        size={18}
                        color={COLORS.textMuted}
                      />
                    </TouchableOpacity>
                  </TouchableOpacity>
                );
              })}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

function SpotifyTrackRow({
  track,
  isActive,
  onPress,
}: {
  track: SpotifyTrackItem;
  isActive: boolean;
  onPress: () => void;
}) {
  const [focused, setFocused] = useState(false);

  return (
    <TouchableOpacity
      style={[
        styles.bookmarkRow,
        isActive && styles.bookmarkActive,
        Platform.isTV && focused && styles.spotifyTrackFocused,
      ]}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      accessibilityRole="button"
      accessibilityLabel={`${track.title}, ${track.artist}`}
      activeOpacity={0.82}
    >
      {track.imageUrl ? (
        <>
          <Image
            source={{ uri: track.imageUrl }}
            style={styles.rowBgPhoto}
            resizeMode="cover"
            blurRadius={2}
          />
          <LinearGradient
            colors={['rgba(5, 5, 10, 0.72)', 'rgba(8, 10, 18, 0.56)', 'rgba(5, 5, 10, 0.4)']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.rowBgScrim}
          />
        </>
      ) : null}

      {track.imageUrl ? (
        <Image source={{ uri: track.imageUrl }} style={styles.trackThumb} />
      ) : (
        <View style={styles.spIconBox}>
          <Ionicons name="musical-note" size={20} color={COLORS.green} />
        </View>
      )}
      <View style={styles.bookmarkMeta}>
        <Text
          style={[styles.bookmarkTitle, isActive && { color: COLORS.green }]}
          numberOfLines={1}
        >
          {track.title}
        </Text>
        <Text style={styles.bookmarkUrl} numberOfLines={1}>
          {track.artist} • {track.album}
        </Text>
      </View>
      <Ionicons
        name={isActive ? 'volume-high' : 'play-circle-outline'}
        size={22}
        color={isActive ? COLORS.green : COLORS.textSecondary}
      />
    </TouchableOpacity>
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
    paddingBottom: 10,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  brand: {
    color: COLORS.green,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.8,
  },
  heading: {
    color: COLORS.text,
    fontSize: 26,
    fontWeight: '800',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
  },
  searchInput: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 9,
    color: COLORS.text,
    fontSize: 13.5,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  searchGoBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 28,
  },
  playerCard: {
    backgroundColor: COLORS.bgElevated,
    borderRadius: 20,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(29, 185, 84, 0.42)',
    marginBottom: 16,
  },
  playerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    gap: 8,
  },
  badgeRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  activeTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '700',
  },
  activeSub: {
    color: COLORS.textSecondary,
    fontSize: 12,
  },
  openAppBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(29,185,84,0.16)',
  },
  openAppText: {
    color: COLORS.green,
    fontSize: 12,
    fontWeight: '700',
  },
  webviewWrap: {
    height: 162,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#000',
  },
  webview: {
    flex: 1,
    backgroundColor: '#000',
  },
  noteText: {
    color: COLORS.textMuted,
    fontSize: 11.5,
    lineHeight: 16,
    marginTop: 8,
  },
  connectCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: 'rgba(29,185,84,0.35)',
    gap: 10,
  },
  connectHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  connectTitle: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '700',
  },
  connectSub: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 2,
  },
  errorText: {
    color: COLORS.red,
    fontSize: 12.5,
  },
  connectActions: {
    flexDirection: 'row',
    gap: 8,
  },
  configBtn: {
    paddingHorizontal: 14,
    borderRadius: 22,
    backgroundColor: COLORS.bgElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    justifyContent: 'center',
  },
  configBtnText: {
    color: COLORS.text,
    fontWeight: '700',
    fontSize: 12.5,
  },
  connectedBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: 'rgba(29,185,84,0.12)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: 'rgba(29,185,84,0.3)',
  },
  connectedText: {
    color: COLORS.green,
    fontSize: 13,
    fontWeight: '700',
  },
  manageLink: {
    color: COLORS.text,
    fontSize: 12.5,
    fontWeight: '700',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
  },
  loadingText: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  section: {
    marginBottom: 18,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sectionTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 10,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  refreshPopularBtn: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: `${COLORS.green}55`,
    borderRadius: 18,
    paddingHorizontal: 10,
  },
  refreshPopularText: {
    color: COLORS.green,
    fontSize: 12,
    fontWeight: '700',
  },
  closeSearchText: {
    color: COLORS.green,
    fontWeight: '700',
    fontSize: 13,
  },
  carouselRow: {
    gap: 12,
  },
  playlistCard: {
    width: 136,
  },
  playlistThumb: {
    width: 136,
    height: 136,
    borderRadius: 14,
    marginBottom: 7,
  },
  thumbFallback: {
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  playlistName: {
    color: COLORS.text,
    fontSize: 13.5,
    fontWeight: '700',
  },
  playlistCount: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  artistCard: {
    width: 86,
    alignItems: 'center',
  },
  artistAvatar: {
    width: 68,
    height: 68,
    borderRadius: 34,
    marginBottom: 6,
    borderWidth: 1.5,
    borderColor: 'rgba(29,185,84,0.3)',
  },
  artistName: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  formCard: {
    backgroundColor: COLORS.bgElevated,
    borderRadius: 18,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 12,
  },
  input: {
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: COLORS.text,
    fontSize: 13.5,
    marginBottom: 8,
  },
  formBottom: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.green,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  addBtnText: {
    color: '#05050A',
    fontSize: 13,
    fontWeight: '800',
  },
  bookmarkRow: {
    position: 'relative',
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.bgElevated,
    borderRadius: 16,
    padding: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  bookmarkActive: {
    backgroundColor: COLORS.surfaceHighlight,
    borderColor: COLORS.green,
  },
  spotifyTrackFocused: {
    borderColor: COLORS.green,
    borderWidth: 2.5,
    backgroundColor: 'rgba(255,255,255,0.1)',
    transform: [{ scale: 1.015 }],
  },
  rowBgPhoto: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    opacity: 0.64,
  },
  rowBgScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },
  spIconBox: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: 'rgba(29,185,84,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  trackThumb: {
    width: 50,
    height: 50,
    borderRadius: 10,
  },
  bookmarkMeta: {
    flex: 1,
    marginLeft: 11,
    marginRight: 6,
  },
  bookmarkTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '700',
    textShadowColor: 'rgba(0, 0, 0, 0.75)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  bookmarkUrl: {
    color: '#CBD0EB',
    fontSize: 11.5,
    marginTop: 2,
  },
  trashBtn: {
    padding: 7,
  },
});
