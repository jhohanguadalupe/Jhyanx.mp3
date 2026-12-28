import React, { useMemo } from 'react';
import { Dimensions, Platform, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useAuth } from '../context/AuthContext';
import { IS_TV_EDITION } from '../config/tvMode';

const GRID_STEP = 38;

const NativeGridOverlay = React.memo(function NativeGridOverlay() {
  const nativeGridLines = useMemo(() => {
    const { width, height } = Dimensions.get('window');
    const cols = Math.ceil(width / GRID_STEP) + 1;
    const rows = Math.ceil(height / GRID_STEP) + 1;
    return {
      vLines: Array.from({ length: cols }, (_, i) => i * GRID_STEP),
      hLines: Array.from({ length: rows }, (_, i) => i * GRID_STEP),
    };
  }, []);

  return (
    <View style={styles.nativeGrid}>
      {nativeGridLines.vLines.map((left) => (
        <View key={`v-${left}`} style={[styles.vLine, { left }]} />
      ))}
      {nativeGridLines.hLines.map((top) => (
        <View key={`h-${top}`} style={[styles.hLine, { top }]} />
      ))}
    </View>
  );
});

export function AppBackdrop() {
  const { accentColor, secondaryAccentColor } = useAuth();
  const skipNativeGrid = IS_TV_EDITION || Platform.isTV;

  return (
    <View style={styles.root} pointerEvents="none">
      {/* Subtle dark grid layer */}
      {Platform.OS === 'web' ? (
        <View
          style={
            [
              styles.webGrid,
              {
                backgroundImage:
                  'linear-gradient(to right, rgba(255,255,255,0.036) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.036) 1px, transparent 1px)',
                backgroundSize: `${GRID_STEP}px ${GRID_STEP}px`,
              } as any,
            ]
          }
        />
      ) : skipNativeGrid ? null : (
        <NativeGridOverlay />
      )}

      {/* Soft dual-tone gradient gliding gently across the grid without glare */}
      {Platform.OS === 'web' ? (
        <View
          style={
            [
              styles.ambientOverlay,
              {
                backgroundImage: `linear-gradient(155deg, ${accentColor}2C 0%, ${secondaryAccentColor}1A 35%, rgba(6, 7, 11, 0.36) 70%, rgba(6, 7, 11, 0.92) 100%)`,
              } as any,
            ]
          }
        />
      ) : skipNativeGrid ? null : (
        <LinearGradient
          colors={[
            `${accentColor}16`,
            `${secondaryAccentColor}0C`,
            'rgba(6, 7, 11, 0.36)',
            'rgba(6, 7, 11, 0.92)',
          ]}
          locations={[0, 0.35, 0.7, 1]}
          start={{ x: 0.15, y: 0 }}
          end={{ x: 0.85, y: 1 }}
          style={styles.ambientOverlay}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#06070B',
  },
  webGrid: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  nativeGrid: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  vLine: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.034)',
  },
  hLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.034)',
  },
  ambientOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
});
