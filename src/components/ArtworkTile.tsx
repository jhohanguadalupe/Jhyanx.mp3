import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../theme/colors';

interface ArtworkTileProps {
  colors: [string, string];
  artworkUri?: string;
  size: number;
  borderRadius?: number;
  isPlaying?: boolean;
  iconSize?: number;
  accentColor?: string;
}

export const ArtworkTile = React.memo(function ArtworkTile({
  colors,
  artworkUri,
  size,
  borderRadius = 14,
  isPlaying = false,
  iconSize,
  accentColor = COLORS.cyan,
}: ArtworkTileProps) {
  const computedIconSize = iconSize ?? Math.max(18, Math.round(size * 0.4));

  if (artworkUri) {
    return (
      <View
        style={[
          styles.wrapper,
          { width: size, height: size, borderRadius },
          isPlaying && [
            styles.playingGlow,
            { borderColor: accentColor, shadowColor: accentColor },
          ],
        ]}
      >
        <Image
          source={{ uri: artworkUri }}
          style={{ width: size, height: size, borderRadius }}
          resizeMode="cover"
          fadeDuration={0}
        />
        {isPlaying ? (
          <View style={styles.playingScrim}>
            <View style={[styles.playingBadge, { backgroundColor: accentColor }]}>
              <Ionicons
                name="pulse"
                size={Math.max(12, Math.round(size * 0.28))}
                color="#05050A"
              />
            </View>
          </View>
        ) : null}
      </View>
    );
  }

  return (
    <LinearGradient
      colors={colors}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[
        styles.wrapper,
        styles.center,
        { width: size, height: size, borderRadius },
        isPlaying && [
          styles.playingGlow,
          { borderColor: accentColor, shadowColor: accentColor },
        ],
      ]}
    >
      <View style={styles.innerRing}>
        <Ionicons
          name={isPlaying ? 'pulse' : 'musical-notes'}
          size={computedIconSize}
          color="rgba(255,255,255,0.95)"
        />
      </View>
    </LinearGradient>
  );
});

const styles = StyleSheet.create({
  wrapper: {
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  innerRing: {
    width: '66%',
    height: '66%',
    borderRadius: 999,
    backgroundColor: 'rgba(5, 5, 10, 0.28)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playingScrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(5, 5, 10, 0.28)',
    alignItems: 'flex-end',
    justifyContent: 'flex-end',
    padding: 4,
  },
  playingBadge: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playingGlow: {
    borderWidth: 1.5,
    shadowOpacity: 0.5,
    shadowRadius: 12,
    elevation: 6,
  },
});
