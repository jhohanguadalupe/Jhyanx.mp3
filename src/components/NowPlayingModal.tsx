import { useState } from 'react';
import {
  ChevronDown,
  FileText,
  Heart,
  Hourglass,
  ListMusic,
  Moon,
  MoreHorizontal,
  Pause,
  Play,
  Repeat,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
} from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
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

export function NowPlayingModal({ visible, onClose, onOpenQueue }: NowPlayingModalProps) {
  const {
    currentTrack,
    isPlaying,
    isBuffering,
    currentTime,
    duration,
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

  const [showEq, setShowEq] = useState(false);
  const [showLyrics, setShowLyrics] = useState(false);
  const [showTimer, setShowTimer] = useState(false);
  const [showActions, setShowActions] = useState(false);
  const [draftSeekTime, setDraftSeekTime] = useState<number | null>(null);

  if (!visible || !currentTrack) return null;

  const fav = isFavorite(currentTrack.id);
  const maxDuration = duration > 0 ? duration : Math.max(currentTime, 1);
  const displayedTime = draftSeekTime !== null ? draftSeekTime : currentTime;
  const activeAccent = 'var(--accent, #00F0FF)';

  return (
    <div className="now-playing-overlay">
      {currentTrack.artworkUri ? (
        <img
          src={currentTrack.artworkUri}
          alt=""
          style={{
            position: 'fixed',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            opacity: 0.38,
            filter: 'blur(26px)',
            pointerEvents: 'none',
          }}
        />
      ) : null}
      <div
        style={{
          position: 'fixed',
          inset: 0,
          pointerEvents: 'none',
          background: currentTrack.artworkUri
            ? 'linear-gradient(180deg, rgba(5,5,10,0.5), rgba(8,9,18,0.72) 50%, rgba(5,5,10,0.96))'
            : `linear-gradient(180deg, ${currentTrack.gradientColors[1]}AA 0%, ${currentTrack.gradientColors[0]}26 35%, #090A12 65%, ${COLORS.bg} 100%)`,
        }}
      />

      <div className="now-playing-inner">
        {/* Top Bar */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              width: 40,
              height: 40,
              borderRadius: 20,
              background: 'rgba(255,255,255,0.08)',
              border: '1px solid rgba(255,255,255,0.12)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <ChevronDown size={22} color={COLORS.text} />
          </button>

          <div style={{ flex: 1, textAlign: 'center', padding: '0 10px', minWidth: 0 }}>
            <div style={{ color: activeAccent, fontSize: 10.5, fontWeight: 800, letterSpacing: 1.5 }}>
              REPRODUCIENDO AHORA
            </div>
            <div
              style={{
                color: COLORS.textSecondary,
                fontSize: 12.5,
                marginTop: 2,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {currentTrack.album}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowActions(true)}
            style={{
              width: 40,
              height: 40,
              borderRadius: 20,
              background: 'rgba(255,255,255,0.08)',
              border: '1px solid rgba(255,255,255,0.12)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <MoreHorizontal size={20} color={COLORS.text} />
          </button>
        </div>

        {/* Artwork */}
        <div style={{ display: 'flex', justifyContent: 'center', margin: '8px 0' }}>
          <div
            style={{
              borderRadius: 28,
              boxShadow: `0 20px 55px ${currentTrack.gradientColors[0]}44`,
            }}
          >
            <ArtworkTile
              colors={currentTrack.gradientColors}
              artworkUri={currentTrack.artworkUri}
              size={280}
              borderRadius={28}
              isPlaying={isPlaying}
              iconSize={84}
              accentColor={activeAccent}
            />
          </div>
        </div>

        {/* Title & Favorite */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{
                color: COLORS.text,
                fontSize: 22,
                fontWeight: 800,
                letterSpacing: -0.4,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {currentTrack.title}
            </div>
            <div
              style={{
                color: COLORS.textSecondary,
                fontSize: 15,
                marginTop: 4,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {currentTrack.artist}
            </div>
          </div>
          <button
            type="button"
            onClick={() => toggleFavorite(currentTrack.id)}
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              background: fav ? 'rgba(255, 46, 147, 0.16)' : 'rgba(255,255,255,0.06)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Heart
              size={23}
              color={fav ? COLORS.magenta : COLORS.textSecondary}
              fill={fav ? COLORS.magenta : 'none'}
            />
          </button>
        </div>

        {/* Progress Slider */}
        <div>
          <input
            type="range"
            className="range-slider"
            min={0}
            max={maxDuration}
            step={0.25}
            value={Math.min(displayedTime, maxDuration)}
            onPointerDown={() => setDraftSeekTime(currentTime)}
            onChange={(e) => {
              const val = Number(e.target.value);
              if (draftSeekTime !== null) {
                setDraftSeekTime(val);
              } else {
                seekTo(val);
              }
            }}
            onPointerUp={(e) => {
              const val = Number((e.target as HTMLInputElement).value);
              setDraftSeekTime(null);
              seekTo(val);
            }}
            onPointerCancel={() => setDraftSeekTime(null)}
            style={{ '--slider-accent': activeAccent } as React.CSSProperties}
          />
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6 }}>
            <span style={{ color: COLORS.textMuted, fontSize: 12, fontWeight: 700 }}>
              {formatDuration(displayedTime)}
            </span>
            <span style={{ color: COLORS.textMuted, fontSize: 12, fontWeight: 700 }}>
              {duration > 0 ? formatDuration(duration) : '--:--'}
            </span>
          </div>
        </div>

        {/* Transport Controls */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 6px' }}>
          <button
            type="button"
            onClick={toggleShuffle}
            style={{
              width: 44,
              height: 44,
              display: 'inline-flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 3,
            }}
          >
            <Shuffle size={22} color={shuffle ? activeAccent : COLORS.textMuted} />
            {shuffle ? (
              <span style={{ width: 5, height: 5, borderRadius: '50%', background: activeAccent }} />
            ) : null}
          </button>

          <button
            type="button"
            onClick={playPrevious}
            style={{
              width: 48,
              height: 48,
              borderRadius: 24,
              background: 'rgba(255,255,255,0.06)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <SkipBack size={26} color={COLORS.text} fill={COLORS.text} />
          </button>

          <button
            type="button"
            onClick={togglePlayPause}
            style={{
              width: 74,
              height: 74,
              borderRadius: 37,
              background: `linear-gradient(135deg, ${activeAccent}, ${COLORS.violet})`,
              boxShadow: '0 10px 28px var(--accent-66, #00F0FF66)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {isBuffering ? (
              <Hourglass size={30} color="#05050A" />
            ) : isPlaying ? (
              <Pause size={30} color="#05050A" fill="#05050A" />
            ) : (
              <Play size={30} color="#05050A" fill="#05050A" />
            )}
          </button>

          <button
            type="button"
            onClick={playNext}
            style={{
              width: 48,
              height: 48,
              borderRadius: 24,
              background: 'rgba(255,255,255,0.06)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <SkipForward size={26} color={COLORS.text} fill={COLORS.text} />
          </button>

          <button
            type="button"
            onClick={cycleRepeatMode}
            style={{
              position: 'relative',
              width: 44,
              height: 44,
              display: 'inline-flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 3,
            }}
          >
            <Repeat size={22} color={repeatMode !== 'off' ? COLORS.magenta : COLORS.textMuted} />
            {repeatMode === 'one' ? (
              <span
                style={{
                  position: 'absolute',
                  bottom: 4,
                  right: 6,
                  color: COLORS.magenta,
                  fontSize: 10,
                  fontWeight: 900,
                }}
              >
                1
              </span>
            ) : repeatMode === 'all' ? (
              <span style={{ width: 5, height: 5, borderRadius: '50%', background: COLORS.magenta }} />
            ) : null}
          </button>
        </div>

        {/* Toolbar */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-around',
            background: 'rgba(13, 14, 23, 0.85)',
            borderRadius: 22,
            padding: '10px 8px',
            border: '1px solid rgba(255,255,255,0.1)',
          }}
        >
          <button
            type="button"
            onClick={() => setShowEq(true)}
            style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5, minWidth: 64 }}
          >
            <div style={{ width: 36, height: 36, borderRadius: 18, background: 'rgba(255,255,255,0.06)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Sliders size={18} color={activeAccent} />
            </div>
            <span style={{ color: COLORS.textSecondary, fontSize: 11, fontWeight: 600 }}>EQ</span>
          </button>

          <button
            type="button"
            onClick={() => setShowLyrics(true)}
            style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5, minWidth: 64 }}
          >
            <div style={{ width: 36, height: 36, borderRadius: 18, background: 'rgba(255,255,255,0.06)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <FileText size={18} color={COLORS.text} />
            </div>
            <span style={{ color: COLORS.textSecondary, fontSize: 11, fontWeight: 600 }}>Letras</span>
          </button>

          <button
            type="button"
            onClick={() => setShowTimer(true)}
            style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5, minWidth: 64 }}
          >
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 18,
                background: sleepTimerMode !== 'off' ? COLORS.violetSoft : 'rgba(255,255,255,0.06)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Moon size={18} color={sleepTimerMode !== 'off' ? COLORS.violet : COLORS.text} />
            </div>
            <span
              style={{
                color: sleepTimerMode !== 'off' ? COLORS.violet : COLORS.textSecondary,
                fontSize: 11,
                fontWeight: 600,
              }}
            >
              {sleepTimerMode === 'minutes'
                ? formatDuration(sleepSecondsLeft)
                : sleepTimerMode === 'end_of_track'
                  ? 'Fin pista'
                  : 'Timer'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenQueue();
            }}
            style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5, minWidth: 64 }}
          >
            <div style={{ width: 36, height: 36, borderRadius: 18, background: 'rgba(255,255,255,0.06)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <ListMusic size={18} color={COLORS.text} />
            </div>
            <span style={{ color: COLORS.textSecondary, fontSize: 11, fontWeight: 600 }}>Cola</span>
          </button>
        </div>
      </div>

      <EqualizerModal visible={showEq} onClose={() => setShowEq(false)} />
      <LyricsModal visible={showLyrics} onClose={() => setShowLyrics(false)} />
      <SleepTimerModal visible={showTimer} onClose={() => setShowTimer(false)} />
      <TrackActionsModal
        track={showActions ? currentTrack : null}
        onClose={() => setShowActions(false)}
      />
    </div>
  );
}
