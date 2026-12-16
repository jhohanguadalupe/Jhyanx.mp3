import React from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useAuth } from '../context/AuthContext';
import { usePlaybackProgress, usePlayer } from '../context/PlayerContext';
import { COLORS } from '../theme/colors';
import { ArtworkTile } from './ArtworkTile';
import { getInterfaceScale } from '../utils/interfaceScale';

interface MiniPlayerProps {
  onOpenFullPlayer: () => void;
}

export const MiniPlayer = React.memo(function MiniPlayer({ onOpenFullPlayer }: MiniPlayerProps) {
  const { accentColor, appPrefs } = useAuth();
  const {
    currentTrack,
    isPlaying,
    isFavorite,
    toggleFavorite,
    togglePlayPause,
    playPrevious,
    playNext,
  } = usePlayer();
  const sizeScale = getInterfaceScale(appPrefs);
  const { currentTime, duration } = usePlaybackProgress();

  if (!currentTrack) {
    return null;
  }

  const progressPct =
    duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const fav = isFavorite(currentTrack.id);

  return (
    <TouchableOpacity
      activeOpacity={0.92}
      onPress={onOpenFullPlayer}
      style={[
        styles.container,
        {
          borderColor: `${accentColor}44`,
          shadowColor: accentColor,
          marginHorizontal: 12 * sizeScale,
          marginBottom: 8 * sizeScale,
          borderRadius: 20 * sizeScale,
        },
      ]}
    >
      {currentTrack.artworkUri ? (
        <Image
          source={{ uri: currentTrack.artworkUri }}
          style={styles.bgPhoto}
          resizeMode="cover"
          blurRadius={3}
        />
      ) : null}

      <LinearGradient
        colors={
          currentTrack.artworkUri
            ? ['rgba(5, 5, 10, 0.68)', 'rgba(10, 11, 20, 0.52)', 'rgba(5, 5, 10, 0.64)']
            : [`${currentTrack.gradientColors[1]}33`, COLORS.surfaceHighlight, COLORS.bgElevated]
        }
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.gradientBg}
      >
        <View style={[styles.content, { paddingHorizontal: 12 * sizeScale, paddingVertical: 9 * sizeScale }]}>
          <ArtworkTile
            colors={currentTrack.gradientColors}
            artworkUri={currentTrack.artworkUri}
            size={Math.round(46 * sizeScale)}
            borderRadius={Math.round(11 * sizeScale)}
            isPlaying={isPlaying}
            accentColor={accentColor}
          />

          <View style={[styles.meta, { marginLeft: 12 * sizeScale, marginRight: 8 * sizeScale }]}>
            <Text style={[styles.title, { fontSize: 14 * sizeScale }]} numberOfLines={1}>
              {currentTrack.title}
            </Text>
            <Text style={[styles.artist, { fontSize: 12 * sizeScale, marginTop: 2 * sizeScale }]} numberOfLines={1}>
              {currentTrack.artist}
            </Text>
          </View>

          <TouchableOpacity
            style={[styles.ctrlBtn, { width: 34 * sizeScale, height: 34 * sizeScale }]}
            onPress={(e) => {
              e.stopPropagation();
              toggleFavorite(currentTrack.id);
            }}
          >
            <Ionicons
              name={fav ? 'heart' : 'heart-outline'}
              size={20 * sizeScale}
              color={fav ? COLORS.magenta : COLORS.textSecondary}
            />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.ctrlBtn, { width: 34 * sizeScale, height: 34 * sizeScale }]}
            onPress={(e) => {
              e.stopPropagation();
              void playPrevious();
            }}
            accessibilityRole="button"
            accessibilityLabel="Canción anterior"
          >
            <Ionicons name="play-skip-back" size={20 * sizeScale} color={COLORS.text} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.playBtn, { backgroundColor: accentColor, width: 38 * sizeScale, height: 38 * sizeScale, borderRadius: 19 * sizeScale, marginHorizontal: 4 * sizeScale }]}
            onPress={(e) => {
              e.stopPropagation();
              togglePlayPause();
            }}
          >
            <Ionicons
              name={isPlaying ? 'pause' : 'play'}
              size={19 * sizeScale}
              color="#05050A"
            />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.ctrlBtn, { width: 34 * sizeScale, height: 34 * sizeScale }]}
            onPress={(e) => {
              e.stopPropagation();
              playNext();
            }}
          >
            <Ionicons name="play-skip-forward" size={20 * sizeScale} color={COLORS.text} />
          </TouchableOpacity>
        </View>

        <View style={[styles.progressTrack, { height: 2.5 * sizeScale }]}>
          <View
            style={[
              styles.progressFill,
              { width: `${progressPct}%`, backgroundColor: accentColor },
            ]}
          />
        </View>
      </LinearGradient>
    </TouchableOpacity>
  );
});

const styles = StyleSheet.create({
  container: {
    position: 'relative',
    marginHorizontal: 12,
    marginBottom: 8,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: COLORS.bgElevated,
    borderWidth: 1,
    shadowOpacity: 0.14,
    shadowRadius: 10,
    elevation: 6,
  },
  bgPhoto: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    opacity: 0.6,
  },
  gradientBg: {
    width: '100%',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  meta: {
    flex: 1,
    marginLeft: 12,
    marginRight: 8,
  },
  title: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: -0.2,
    textShadowColor: 'rgba(0, 0, 0, 0.75)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  artist: {
    color: '#CBD0EB',
    fontSize: 12,
    marginTop: 2,
  },
  ctrlBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 4,
  },
  progressTrack: {
    height: 2.5,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  progressFill: {
    height: '100%',
  },
});
