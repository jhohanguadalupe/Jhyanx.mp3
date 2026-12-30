import React, { useMemo } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  SectionList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import type { YouTubePlaylistItem, YouTubeSubscriptionItem } from '../services/youtubeApi';
import { COLORS } from '../theme/colors';

interface ManagedChannel extends YouTubeSubscriptionItem {
  hidden: boolean;
}

interface ChannelSection {
  title: string;
  data: ManagedChannel[];
}

interface ManagedPlaylist extends YouTubePlaylistItem {
  hidden: boolean;
}

interface PlaylistSection {
  title: string;
  data: ManagedPlaylist[];
}

export function FollowedChannelsModal() {
  const {
    accentColor,
    googleAccessToken,
    youtubeLoading,
    youtubePlaylists,
    youtubeSubscriptions,
    hiddenYouTubeChannelIds,
    hiddenYouTubeChannelsLoaded,
    hiddenYouTubePlaylistIds,
    hiddenYouTubePlaylistsLoaded,
    youtubeChannelOrderIds,
    youtubeChannelOrderLoaded,
    setYouTubeChannelHidden,
    setYouTubePlaylistHidden,
    setYouTubeChannelOrder,
    isFollowedChannelsOpen,
    followedChannelsSection,
    openFollowedChannels,
    closeFollowedChannels,
    closeAccountModal,
  } = useAuth();

  const sections = useMemo<ChannelSection[]>(() => {
    const hiddenIds = new Set(hiddenYouTubeChannelIds);
    const visible: ManagedChannel[] = [];
    const hidden: ManagedChannel[] = [];
    const order = new Map(youtubeChannelOrderIds.map((id, index) => [id, index]));
    const orderedChannels = youtubeChannelOrderLoaded
      ? youtubeSubscriptions
        .map((channel, originalIndex) => ({ channel, originalIndex }))
        .sort((a, b) => {
          const aRank = order.get(a.channel.id);
          const bRank = order.get(b.channel.id);
          if (aRank === undefined && bRank === undefined) return a.originalIndex - b.originalIndex;
          if (aRank === undefined) return 1;
          if (bRank === undefined) return -1;
          return aRank - bRank;
        })
        .map(({ channel }) => channel)
      : youtubeSubscriptions;
    for (const channel of orderedChannels) {
      const isHidden = hiddenIds.has(channel.id);
      (isHidden ? hidden : visible).push({ ...channel, hidden: isHidden });
    }
    return [
      { title: 'Artistas', data: visible },
      { title: 'Canales ocultos', data: hidden },
    ];
  }, [hiddenYouTubeChannelIds, youtubeChannelOrderIds, youtubeChannelOrderLoaded, youtubeSubscriptions]);

  const playlistSections = useMemo<PlaylistSection[]>(() => {
    const hiddenIds = new Set(hiddenYouTubePlaylistIds);
    const visible: ManagedPlaylist[] = [];
    const hidden: ManagedPlaylist[] = [];
    for (const playlist of youtubePlaylists) {
      const isHidden = hiddenIds.has(playlist.id);
      (isHidden ? hidden : visible).push({ ...playlist, hidden: isHidden });
    }
    return [
      { title: 'Playlists visibles', data: visible },
      { title: 'Playlists ocultas', data: hidden },
    ];
  }, [hiddenYouTubePlaylistIds, youtubePlaylists]);

  const moveVisibleChannel = (index: number, direction: -1 | 1) => {
    const visibleIds = sections[0].data.map((channel) => channel.id);
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= visibleIds.length) return;
    [visibleIds[index], visibleIds[nextIndex]] = [visibleIds[nextIndex], visibleIds[index]];
    const hiddenIds = sections[1].data.map((channel) => channel.id);
    setYouTubeChannelOrder([...visibleIds, ...hiddenIds]);
  };

  const returnToMain = () => {
    closeFollowedChannels();
    closeAccountModal();
  };

  const renderItem = ({ item, index, section }: { item: ManagedChannel; index: number; section: ChannelSection }) => (
    <View style={styles.row}>
      {item.thumbnailUrl ? (
        <Image source={{ uri: item.thumbnailUrl }} style={styles.avatar} />
      ) : (
        <View style={[styles.avatar, styles.avatarFallback]}>
          <Ionicons name="person" size={21} color={COLORS.textMuted} />
        </View>
      )}
      <View style={styles.channelCopy}>
        <Text style={styles.channelName} numberOfLines={1}>{item.title}</Text>
        <Text style={styles.channelSubtitle} numberOfLines={1}>
          {item.hidden ? 'Oculto de la pantalla principal' : 'Canal que sigues'}
        </Text>
      </View>
      {!item.hidden ? (
        <View style={styles.orderActions}>
          <TouchableOpacity
            style={[styles.orderButton, index === 0 && styles.disabledAction]}
            onPress={() => moveVisibleChannel(index, -1)}
            disabled={index === 0 || !youtubeChannelOrderLoaded}
            accessibilityRole="button"
            accessibilityLabel={`Subir ${item.title}`}
          >
            <Ionicons name="chevron-up" size={17} color={index === 0 ? COLORS.textMuted : accentColor} />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.orderButton, index === section.data.length - 1 && styles.disabledAction]}
            onPress={() => moveVisibleChannel(index, 1)}
            disabled={index === section.data.length - 1 || !youtubeChannelOrderLoaded}
            accessibilityRole="button"
            accessibilityLabel={`Bajar ${item.title}`}
          >
            <Ionicons name="chevron-down" size={17} color={index === section.data.length - 1 ? COLORS.textMuted : accentColor} />
          </TouchableOpacity>
        </View>
      ) : null}
      <TouchableOpacity
        style={[
          styles.visibilityButton,
          item.hidden ? styles.restoreButton : styles.hideButton,
          { borderColor: `${accentColor}55` },
        ]}
        onPress={() => setYouTubeChannelHidden(item.id, !item.hidden)}
        accessibilityRole="button"
        accessibilityLabel={item.hidden ? `Volver a mostrar ${item.title}` : `Ocultar ${item.title}`}
        hasTVPreferredFocus={false}
      >
        <Ionicons
          name={item.hidden ? 'eye-outline' : 'eye-off-outline'}
          size={17}
          color={item.hidden ? accentColor : COLORS.red}
        />
        <Text style={[styles.visibilityText, { color: item.hidden ? accentColor : COLORS.textSecondary }]}>
          {item.hidden ? 'Mostrar' : 'Ocultar'}
        </Text>
      </TouchableOpacity>
    </View>
  );

  const renderPlaylistItem = ({ item }: { item: ManagedPlaylist }) => (
    <View style={styles.row}>
      {item.thumbnailUrl ? (
        <Image source={{ uri: item.thumbnailUrl }} style={styles.playlistThumbnail} />
      ) : (
        <View style={[styles.playlistThumbnail, styles.avatarFallback]}>
          <Ionicons name="musical-notes" size={20} color={COLORS.textMuted} />
        </View>
      )}
      <View style={styles.channelCopy}>
        <Text style={styles.channelName} numberOfLines={1}>{item.title}</Text>
        <Text style={styles.channelSubtitle} numberOfLines={1}>
          {item.hidden ? 'Oculta de la lista de playlists' : `${item.itemCount} canciones`}
        </Text>
      </View>
      <TouchableOpacity
        style={[
          styles.visibilityButton,
          item.hidden ? styles.restoreButton : styles.hideButton,
          { borderColor: `${accentColor}55` },
        ]}
        onPress={() => setYouTubePlaylistHidden(item.id, !item.hidden)}
        accessibilityRole="button"
        accessibilityLabel={item.hidden ? `Volver a mostrar playlist ${item.title}` : `Ocultar playlist ${item.title}`}
        hasTVPreferredFocus={false}
      >
        <Ionicons
          name={item.hidden ? 'eye-outline' : 'eye-off-outline'}
          size={17}
          color={item.hidden ? accentColor : COLORS.red}
        />
        <Text style={[styles.visibilityText, { color: item.hidden ? accentColor : COLORS.textSecondary }]}>
          {item.hidden ? 'Mostrar' : 'Ocultar'}
        </Text>
      </TouchableOpacity>
    </View>
  );

  return (
    <Modal
      visible={isFollowedChannelsOpen}
      transparent
      animationType="fade"
      onRequestClose={returnToMain}
      statusBarTranslucent={Platform.OS === 'android'}
    >
      <View style={styles.backdrop}>
        <View style={styles.panel}>
          <View style={[styles.header, { borderBottomColor: `${accentColor}35` }]}>
            <View style={styles.headerTitleLine}>
              <Ionicons name={followedChannelsSection === 'playlists' ? 'musical-notes' : 'people'} size={21} color={accentColor} />
              <Text style={styles.title}>{followedChannelsSection === 'playlists' ? 'Playlists de YouTube' : 'Canales y artistas'}</Text>
            </View>
            <Text style={styles.subtitle}>
              Administra lo que aparece en la pantalla principal.
            </Text>
            <TouchableOpacity
              style={[styles.backButton, { borderColor: `${accentColor}45` }]}
              onPress={returnToMain}
              accessibilityRole="button"
              accessibilityLabel="Volver a la pantalla principal"
              hasTVPreferredFocus
            >
              <Ionicons name="arrow-back" size={18} color={accentColor} />
              <Text style={[styles.backButtonText, { color: accentColor }]}>Volver a la pantalla principal</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.managerTabs}>
            <TouchableOpacity
              style={[styles.managerTab, followedChannelsSection === 'channels' && { borderColor: `${accentColor}88`, backgroundColor: `${accentColor}18` }]}
              onPress={() => openFollowedChannels('channels')}
              accessibilityRole="button"
              accessibilityState={{ selected: followedChannelsSection === 'channels' }}
            >
              <Ionicons name="people-outline" size={15} color={followedChannelsSection === 'channels' ? accentColor : COLORS.textMuted} />
              <Text style={[styles.managerTabText, followedChannelsSection === 'channels' && { color: accentColor }]}>Canales y artistas</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.managerTab, followedChannelsSection === 'playlists' && { borderColor: `${accentColor}88`, backgroundColor: `${accentColor}18` }]}
              onPress={() => openFollowedChannels('playlists')}
              accessibilityRole="button"
              accessibilityState={{ selected: followedChannelsSection === 'playlists' }}
            >
              <Ionicons name="musical-notes-outline" size={15} color={followedChannelsSection === 'playlists' ? accentColor : COLORS.textMuted} />
              <Text style={[styles.managerTabText, followedChannelsSection === 'playlists' && { color: accentColor }]}>Playlists</Text>
            </TouchableOpacity>
          </View>

          {youtubeLoading && (followedChannelsSection === 'channels' ? youtubeSubscriptions.length : youtubePlaylists.length) === 0 ? (
            <View style={styles.loadingState}>
              <ActivityIndicator color={accentColor} />
              <Text style={styles.emptyText}>{followedChannelsSection === 'playlists' ? 'Cargando tus playlists…' : 'Cargando todos los canales que sigues…'}</Text>
            </View>
          ) : !googleAccessToken ? (
            <View style={styles.emptyState}>
              <Ionicons name="logo-youtube" size={28} color={COLORS.textMuted} />
              <Text style={styles.emptyTitle}>Conecta tu cuenta de Google</Text>
              <Text style={styles.emptyText}>Inicia sesión para administrar tus canales, artistas y playlists de YouTube.</Text>
            </View>
          ) : followedChannelsSection === 'playlists' && !hiddenYouTubePlaylistsLoaded ? (
            <View style={styles.loadingState}>
              <ActivityIndicator color={accentColor} />
              <Text style={styles.emptyText}>Cargando tus preferencias…</Text>
            </View>
          ) : followedChannelsSection === 'channels' && (!hiddenYouTubeChannelsLoaded || !youtubeChannelOrderLoaded) ? (
            <View style={styles.loadingState}>
              <ActivityIndicator color={accentColor} />
              <Text style={styles.emptyText}>Cargando tus preferencias…</Text>
            </View>
          ) : followedChannelsSection === 'channels' && youtubeSubscriptions.length === 0 ? (
            <View style={styles.emptyState}>
              <Ionicons name="people-outline" size={28} color={COLORS.textMuted} />
              <Text style={styles.emptyTitle}>No sigues canales todavía</Text>
              <Text style={styles.emptyText}>Al seguir canales en YouTube aparecerán aquí para que puedas organizarlos.</Text>
            </View>
          ) : followedChannelsSection === 'playlists' && youtubePlaylists.length === 0 ? (
            <View style={styles.emptyState}>
              <Ionicons name="musical-notes-outline" size={28} color={COLORS.textMuted} />
              <Text style={styles.emptyTitle}>No hay playlists para administrar</Text>
              <Text style={styles.emptyText}>Las playlists disponibles en tu cuenta de YouTube aparecerán aquí.</Text>
            </View>
          ) : followedChannelsSection === 'channels' ? (
            <SectionList
              sections={sections}
              keyExtractor={(item) => item.id}
              renderItem={renderItem}
              stickySectionHeadersEnabled={false}
              showsVerticalScrollIndicator
              contentContainerStyle={styles.listContent}
              renderSectionHeader={({ section }) => (
                <View style={styles.sectionHeader}>
                  <Text style={[styles.sectionTitle, { color: accentColor }]}>{section.title}</Text>
                  <Text style={styles.sectionCount}>{section.data.length}</Text>
                </View>
              )}
              renderSectionFooter={({ section }) => section.data.length === 0 ? (
                <Text style={styles.sectionEmpty}>
                  {section.title === 'Artistas' ? 'No hay canales visibles.' : 'No hay canales ocultos.'}
                </Text>
              ) : <View style={styles.sectionSpacer} />}
              initialNumToRender={12}
              maxToRenderPerBatch={10}
              windowSize={7}
              removeClippedSubviews={Platform.OS !== 'web'}
            />
          ) : (
            <SectionList
              sections={playlistSections}
              keyExtractor={(item) => item.id}
              renderItem={renderPlaylistItem}
              stickySectionHeadersEnabled={false}
              showsVerticalScrollIndicator
              contentContainerStyle={styles.listContent}
              renderSectionHeader={({ section }) => (
                <View style={styles.sectionHeader}>
                  <Text style={[styles.sectionTitle, { color: accentColor }]}>{section.title}</Text>
                  <Text style={styles.sectionCount}>{section.data.length}</Text>
                </View>
              )}
              renderSectionFooter={({ section }) => section.data.length === 0 ? (
                <Text style={styles.sectionEmpty}>
                  {section.title === 'Playlists visibles' ? 'No hay playlists visibles.' : 'No hay playlists ocultas.'}
                </Text>
              ) : <View style={styles.sectionSpacer} />}
              initialNumToRender={12}
              maxToRenderPerBatch={10}
              windowSize={7}
              removeClippedSubviews={Platform.OS !== 'web'}
            />
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 12,
    backgroundColor: 'rgba(2, 3, 10, 0.82)',
  },
  panel: {
    width: '100%',
    maxWidth: 760,
    height: '92%',
    maxHeight: 900,
    overflow: 'hidden',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(168,85,247,0.35)',
    backgroundColor: '#0B0D17',
    elevation: 20,
  },
  header: {
    paddingHorizontal: 18,
    paddingTop: 15,
    paddingBottom: 13,
    borderBottomWidth: 1,
    backgroundColor: 'rgba(18, 21, 35, 0.96)',
  },
  headerTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  title: { color: COLORS.text, fontSize: 20, fontWeight: '900' },
  subtitle: { color: COLORS.textMuted, fontSize: 12, marginTop: 5 },
  backButton: {
    minHeight: 40,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    paddingHorizontal: 12,
    borderRadius: 13,
    borderWidth: 1,
    backgroundColor: 'rgba(255,255,255,0.035)',
  },
  backButtonText: { fontSize: 12, fontWeight: '800' },
  managerTabs: { flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingTop: 10 },
  managerTab: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    flex: 1,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.025)',
  },
  managerTabText: { color: COLORS.textMuted, fontSize: 11, fontWeight: '800' },
  listContent: { paddingHorizontal: 14, paddingBottom: 20 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 17,
    paddingBottom: 8,
  },
  sectionTitle: { fontSize: 15, fontWeight: '900' },
  sectionCount: {
    minWidth: 22,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 10,
    overflow: 'hidden',
    color: COLORS.textSecondary,
    backgroundColor: 'rgba(255,255,255,0.07)',
    textAlign: 'center',
    fontSize: 10,
    fontWeight: '800',
  },
  sectionSpacer: { height: 8 },
  sectionEmpty: { color: COLORS.textMuted, fontSize: 12, paddingVertical: 8 },
  row: {
    minHeight: 66,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 7,
    padding: 8,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    backgroundColor: 'rgba(255,255,255,0.035)',
  },
  avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: COLORS.surface },
  avatarFallback: { alignItems: 'center', justifyContent: 'center' },
  playlistThumbnail: { width: 46, height: 46, borderRadius: 10, backgroundColor: COLORS.surface },
  channelCopy: { flex: 1, minWidth: 0 },
  channelName: { color: COLORS.text, fontSize: 13, fontWeight: '800' },
  channelSubtitle: { color: COLORS.textMuted, fontSize: 10.5, marginTop: 3 },
  visibilityButton: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: 'rgba(255,255,255,0.035)',
  },
  hideButton: { borderColor: 'rgba(255,59,92,0.30)' },
  restoreButton: { borderColor: 'rgba(168,85,247,0.32)' },
  visibilityText: { fontSize: 11, fontWeight: '800' },
  orderActions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  orderButton: {
    width: 27,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.045)',
  },
  disabledAction: { opacity: 0.42 },
  loadingState: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24 },
  emptyTitle: { color: COLORS.text, fontSize: 15, fontWeight: '800', textAlign: 'center' },
  emptyText: { color: COLORS.textMuted, fontSize: 12, lineHeight: 18, textAlign: 'center' },
});
