import React, { useState } from 'react';
import { Image, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { COLORS } from '../theme/colors';
import type { Track } from '../types/music';
import { formatDuration } from '../utils/formatters';
import { ArtworkTile } from './ArtworkTile';

interface TrackRowProps {
  track: Track;
  isActive: boolean;
  isPlaying: boolean;
  isFavorite: boolean;
  accentColor?: string;
  sizeScale?: number;
  onPress?: () => void;
  onToggleFavorite?: () => void;
  onMorePress?: () => void;
  onPressTrack?: (track: Track) => void;
  onToggleFavoriteId?: (trackId: string) => void;
  onMoreTrack?: (track: Track) => void;
}

export const TrackRow = React.memo(function TrackRow({
  track,
  isActive,
  isPlaying,
  isFavorite,
  accentColor = COLORS.cyan,
  sizeScale = 1,
  onPress,
  onToggleFavorite,
  onMorePress,
  onPressTrack,
  onToggleFavoriteId,
  onMoreTrack,
}: TrackRowProps) {
  const [focused, setFocused] = useState(false);
  const scale = Math.min(1.35, Math.max(0.75, sizeScale));
  const artworkSize = Math.round(54 * scale);

  return (
    <TouchableOpacity
      style={[
        styles.row,
        {
          paddingVertical: Math.round(10 * scale),
          paddingHorizontal: Math.round(12 * scale),
          borderRadius: Math.round(17 * scale),
          marginBottom: Math.round(8 * scale),
          borderWidth: 1.15 * scale,
        },
        Platform.isTV && focused && styles.rowFocused,
        { borderColor: isActive ? `${accentColor}AA` : `${accentColor}26` },
        isActive && [styles.activeRow, { shadowColor: accentColor }],
      ]}
      onPress={() => (onPressTrack ? onPressTrack(track) : onPress?.())}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      accessibilityRole="button"
      accessibilityLabel={`${track.title}, ${track.artist}`}
      activeOpacity={0.82}
    >
      {track.artworkUri ? (
        <>
          <Image
            source={{ uri: track.artworkUri }}
            style={styles.bgPhoto}
            resizeMode="cover"
            blurRadius={2}
            fadeDuration={0}
          />
          <LinearGradient
            colors={
              isActive
                ? ['rgba(5, 5, 10, 0.64)', 'rgba(8, 10, 18, 0.5)', 'rgba(5, 5, 10, 0.36)']
                : ['rgba(5, 5, 10, 0.72)', 'rgba(8, 10, 18, 0.56)', 'rgba(5, 5, 10, 0.4)']
            }
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.bgScrim}
          />
        </>
      ) : null}

      <ArtworkTile
        colors={track.gradientColors}
        artworkUri={track.artworkUri}
        size={artworkSize}
        borderRadius={Math.round(12 * scale)}
        isPlaying={isActive && isPlaying}
        accentColor={accentColor}
      />

      <View
        style={[
          styles.meta,
          { marginLeft: Math.round(13 * scale), marginRight: Math.round(8 * scale) },
        ]}
      >
        <Text
          style={[styles.title, { fontSize: 15 * scale }, isActive && { color: accentColor }]}
          numberOfLines={1}
        >
          {track.title}
        </Text>
        <View style={[styles.subtitleRow, { marginTop: Math.round(4 * scale), gap: 6 * scale }]}>
          <Text style={[styles.artist, { fontSize: 12.5 * scale }]} numberOfLines={1}>
            {track.artist}
          </Text>
          {track.duration > 0 ? (
            <View
              style={[
                styles.durationPill,
                {
                  paddingHorizontal: Math.round(6 * scale),
                  paddingVertical: Math.max(1, Math.round(2 * scale)),
                  borderRadius: Math.round(6 * scale),
                },
              ]}
            >
              <Text style={[styles.duration, { fontSize: 11 * scale }]}>
                {formatDuration(track.duration)}
              </Text>
            </View>
          ) : null}
        </View>
      </View>

      <TouchableOpacity
        style={[
          styles.iconBtn,
          { width: 34 * scale, height: 34 * scale, borderRadius: 17 * scale },
          isFavorite && styles.iconBtnFav,
        ]}
        onPress={() =>
          onToggleFavoriteId ? onToggleFavoriteId(track.id) : onToggleFavorite?.()
        }
        hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
      >
        <Ionicons
          name={isFavorite ? 'heart' : 'heart-outline'}
          size={19 * scale}
          color={isFavorite ? COLORS.magenta : COLORS.textMuted}
        />
      </TouchableOpacity>

      <TouchableOpacity
        style={[styles.iconBtn, { width: 34 * scale, height: 34 * scale, borderRadius: 17 * scale }]}
        onPress={() => (onMoreTrack ? onMoreTrack(track) : onMorePress?.())}
        hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
      >
        <Ionicons name="ellipsis-vertical" size={18 * scale} color={COLORS.textSecondary} />
      </TouchableOpacity>
    </TouchableOpacity>
  );
});

const styles = StyleSheet.create({
  row: {
    position: 'relative',
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 17,
    marginBottom: 8,
    backgroundColor: 'rgba(13, 14, 23, 0.85)',
    borderWidth: 1.15,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  rowFocused: {
    borderColor: COLORS.cyan,
    borderWidth: 2.5,
    backgroundColor: 'rgba(255,255,255,0.1)',
    transform: [{ scale: 1.015 }],
  },
  activeRow: {
    backgroundColor: COLORS.surfaceHighlight,
    shadowOpacity: 0.16,
    shadowRadius: 8,
    elevation: 3,
  },
  bgPhoto: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    opacity: 0.64,
  },
  bgScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },
  meta: {
    flex: 1,
  },
  title: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
    textShadowColor: 'rgba(0, 0, 0, 0.75)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  subtitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  artist: {
    color: '#CBD0EB',
    fontSize: 12.5,
    flexShrink: 1,
  },
  durationPill: {
    backgroundColor: 'rgba(5, 5, 10, 0.55)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  duration: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnFav: {
    backgroundColor: 'rgba(255, 46, 147, 0.16)',
  },
});
