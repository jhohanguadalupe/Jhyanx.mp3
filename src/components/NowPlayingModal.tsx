import React, { useEffect, useState } from 'react';
import {
  Dimensions,
  Image,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Slider from '@react-native-community/slider';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { usePlaybackProgress, usePlayer } from '../context/PlayerContext';
import { COLORS } from '../theme/colors';
import { formatDuration } from '../utils/formatters';
import { ArtworkTile } from './ArtworkTile';
import { EqualizerModal } from './EqualizerModal';
import { LyricsModal } from './LyricsModal';
import { SleepTimerModal } from './SleepTimerModal';
import { TrackActionsModal } from './TrackActionsModal';

interface NowPlayingModalProps {
  visible: boolean;
  onClose: () => void;
  onOpenQueue: () => void;
}

const { width } = Dimensions.get('window');
const ARTWORK_SIZE = Math.min(width - 68, 316);

export function NowPlayingModal({
  visible,
  onClose,
  onOpenQueue,
}: NowPlayingModalProps) {
  const { accentColor } = useAuth();
  const {
    currentTrack,
    isPlaying,
    isBuffering,
    shuffle,
    repeatMode,
    sleepTimerMode,
    sleepSecondsLeft,
    isFavorite,
    toggleFavorite,
    togglePlayPause,
    playNext,
    playPrevious,
    seekTo,
    toggleShuffle,
    cycleRepeatMode,
  } = usePlayer();
  const { currentTime, duration } = usePlaybackProgress();

  const [isSeeking, setIsSeeking] = useState(false);
  const [seekPreview, setSeekPreview] = useState(0);
  const [showEq, setShowEq] = useState(false);
  const [showLyrics, setShowLyrics] = useState(false);
  const [showTimer, setShowTimer] = useState(false);
  const [showActions, setShowActions] = useState(false);

  useEffect(() => {
    if (visible && !isSeeking) {
      setSeekPreview(currentTime);
    }
  }, [currentTime, isSeeking, visible]);

  if (!currentTrack) return null;

  const fav = isFavorite(currentTrack.id);
  const displayTime = isSeeking ? seekPreview : currentTime;
  const maxDuration = duration > 0 ? duration : Math.max(displayTime, 1);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalShell}>
        {currentTrack.artworkUri ? (
          <Image
            source={{ uri: currentTrack.artworkUri }}
            style={styles.bgArtwork}
            resizeMode="cover"
            blurRadius={10}
          />
        ) : null}
        <LinearGradient
          colors={
            currentTrack.artworkUri
              ? ['rgba(5, 5, 10, 0.44)', 'rgba(8, 9, 18, 0.66)', 'rgba(5, 5, 10, 0.92)']
              : [
                  `${currentTrack.gradientColors[1]}CC`,
                  `${currentTrack.gradientColors[0]}28`,
                  '#090A12',
                  COLORS.bg,
                ]
          }
          locations={currentTrack.artworkUri ? [0, 0.5, 1] : [0, 0.35, 0.65, 1]}
          style={styles.root}
        >
        <SafeAreaView style={styles.safeArea}>
          <View style={styles.handlePill} />

          {/* Top Header */}
          <View style={styles.topBar}>
            <TouchableOpacity onPress={onClose} style={styles.topGlassBtn}>
              <Ionicons name="chevron-down" size={22} color={COLORS.text} />
            </TouchableOpacity>
            <View style={styles.topCenter}>
              <Text style={[styles.topLabel, { color: accentColor }]}>
                REPRODUCIENDO AHORA
              </Text>
              <Text style={styles.topSource} numberOfLines={1}>
                {currentTrack.album}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => setShowActions(true)}
              style={styles.topGlassBtn}
            >
              <Ionicons name="ellipsis-horizontal" size={20} color={COLORS.text} />
            </TouchableOpacity>
          </View>

          {/* Artwork */}
          <View style={styles.artworkContainer}>
            <View
              style={[
                styles.artworkShadow,
                { shadowColor: currentTrack.gradientColors[0] },
              ]}
            >
              <ArtworkTile
                colors={currentTrack.gradientColors}
                artworkUri={currentTrack.artworkUri}
                size={ARTWORK_SIZE}
                borderRadius={28}
                isPlaying={isPlaying}
                iconSize={92}
                accentColor={accentColor}
              />
            </View>
          </View>

          {/* Title & Favorite */}
          <View style={styles.metaRow}>
            <View style={styles.metaText}>
              <Text style={styles.trackTitle} numberOfLines={1}>
                {currentTrack.title}
              </Text>
              <Text style={styles.trackArtist} numberOfLines={1}>
                {currentTrack.artist}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => toggleFavorite(currentTrack.id)}
              style={[styles.favBtn, fav && styles.favBtnActive]}
            >
              <Ionicons
                name={fav ? 'heart' : 'heart-outline'}
                size={24}
                color={fav ? COLORS.magenta : COLORS.textSecondary}
              />
            </TouchableOpacity>
          </View>

          {/* Progress Slider */}
          <View style={styles.sliderBox}>
            <Slider
              style={styles.slider}
              minimumValue={0}
              maximumValue={maxDuration}
              value={Math.min(displayTime, maxDuration)}
              minimumTrackTintColor={accentColor}
              maximumTrackTintColor="rgba(255,255,255,0.16)"
              thumbTintColor={accentColor}
              onSlidingStart={() => setIsSeeking(true)}
              onValueChange={(v) => setSeekPreview(v)}
              onSlidingComplete={async (v) => {
                await seekTo(v);
                setIsSeeking(false);
              }}
            />
            <View style={styles.timeRow}>
              <Text style={styles.timeText}>{formatDuration(displayTime)}</Text>
              <Text style={styles.timeText}>
                {duration > 0 ? formatDuration(duration) : '--:--'}
              </Text>
            </View>
          </View>

          {/* Main Transport Controls */}
          <View style={styles.controlsRow}>
            <TouchableOpacity onPress={toggleShuffle} style={styles.secCtrl}>
              <Ionicons
                name="shuffle"
                size={23}
                color={shuffle ? accentColor : COLORS.textMuted}
              />
              {shuffle ? (
                <View style={[styles.activeDot, { backgroundColor: accentColor }]} />
              ) : null}
            </TouchableOpacity>

            <TouchableOpacity onPress={playPrevious} style={styles.skipCtrl}>
              <Ionicons name="play-skip-back" size={30} color={COLORS.text} />
            </TouchableOpacity>

            <TouchableOpacity onPress={togglePlayPause} activeOpacity={0.85}>
              <LinearGradient
                colors={[accentColor, COLORS.violet]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={[styles.playCircle, { shadowColor: accentColor }]}
              >
                <Ionicons
                  name={
                    isBuffering
                      ? 'hourglass-outline'
                      : isPlaying
                        ? 'pause'
                        : 'play'
                  }
                  size={33}
                  color="#05050A"
                />
              </LinearGradient>
            </TouchableOpacity>

            <TouchableOpacity onPress={playNext} style={styles.skipCtrl}>
              <Ionicons name="play-skip-forward" size={30} color={COLORS.text} />
            </TouchableOpacity>

            <TouchableOpacity onPress={cycleRepeatMode} style={styles.secCtrl}>
              <Ionicons
                name="repeat"
                size={23}
                color={repeatMode !== 'off' ? COLORS.magenta : COLORS.textMuted}
              />
              {repeatMode === 'one' ? (
                <Text style={styles.repeatOneBadge}>1</Text>
              ) : repeatMode === 'all' ? (
                <View style={[styles.activeDot, { backgroundColor: COLORS.magenta }]} />
              ) : null}
            </TouchableOpacity>
          </View>

          {/* Feature toolbar */}
          <View style={styles.toolbar}>
            <TouchableOpacity
              style={styles.toolItem}
              onPress={() => setShowLyrics(true)}
            >
              <View style={styles.toolIconWrap}>
                <Ionicons name="text-outline" size={19} color={COLORS.text} />
              </View>
              <Text style={styles.toolLabel}>Letras</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.toolItem}
              onPress={() => setShowTimer(true)}
            >
              <View
                style={[
                  styles.toolIconWrap,
                  sleepTimerMode !== 'off' && { backgroundColor: COLORS.violetSoft },
                ]}
              >
                <Ionicons
                  name="moon-outline"
                  size={19}
                  color={sleepTimerMode !== 'off' ? COLORS.violet : COLORS.text}
                />
              </View>
              <Text
                style={[
                  styles.toolLabel,
                  sleepTimerMode !== 'off' && { color: COLORS.violet },
                ]}
              >
                {sleepTimerMode === 'minutes'
                  ? formatDuration(sleepSecondsLeft)
                  : sleepTimerMode === 'end_of_track'
                    ? 'Fin pista'
                    : 'Timer'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.toolItem}
              onPress={() => {
                onClose();
                onOpenQueue();
              }}
            >
              <View style={styles.toolIconWrap}>
                <Ionicons name="list-outline" size={19} color={COLORS.text} />
              </View>
              <Text style={styles.toolLabel}>Cola</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.toolItem}
              onPress={() => setShowEq(true)}
              accessibilityRole="button"
              accessibilityLabel="Abrir ecualizador"
            >
              <View style={styles.toolIconWrap}>
                <Ionicons name="options-outline" size={19} color={accentColor} />
              </View>
              <Text style={styles.toolLabel}>EQ</Text>
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </LinearGradient>
      </View>

      <EqualizerModal visible={showEq} onClose={() => setShowEq(false)} />
      <LyricsModal visible={showLyrics} onClose={() => setShowLyrics(false)} />
      <SleepTimerModal visible={showTimer} onClose={() => setShowTimer(false)} />
      <TrackActionsModal
        track={showActions ? currentTrack : null}
        onClose={() => setShowActions(false)}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalShell: {
    flex: 1,
    backgroundColor: COLORS.bg,
    position: 'relative',
  },
  bgArtwork: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    opacity: 0.54,
  },
  root: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
    paddingHorizontal: 22,
    justifyContent: 'space-between',
    paddingBottom: 16,
  },
  handlePill: {
    alignSelf: 'center',
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.24)',
    marginTop: 4,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topGlassBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topCenter: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 10,
  },
  topLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  topSource: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    marginTop: 2,
  },
  artworkContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 6,
  },
  artworkShadow: {
    shadowOpacity: 0.42,
    shadowRadius: 28,
    elevation: 16,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  metaText: {
    flex: 1,
  },
  trackTitle: {
    color: COLORS.text,
    fontSize: 23,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  trackArtist: {
    color: COLORS.textSecondary,
    fontSize: 15,
    marginTop: 4,
  },
  favBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  favBtnActive: {
    backgroundColor: 'rgba(255, 46, 147, 0.16)',
  },
  sliderBox: {
    marginTop: 4,
  },
  slider: {
    width: '100%',
    height: 36,
  },
  timeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  timeText: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: '700',
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
  },
  secCtrl: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipCtrl: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playCircle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOpacity: 0.55,
    shadowRadius: 18,
    elevation: 12,
  },
  activeDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    marginTop: 3,
  },
  repeatOneBadge: {
    position: 'absolute',
    bottom: 5,
    right: 6,
    color: COLORS.magenta,
    fontSize: 10,
    fontWeight: '900',
  },
  toolbar: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    backgroundColor: 'rgba(13, 14, 23, 0.85)',
    borderRadius: 22,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  toolItem: {
    alignItems: 'center',
    gap: 5,
    minWidth: 64,
  },
  toolIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolLabel: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
});
