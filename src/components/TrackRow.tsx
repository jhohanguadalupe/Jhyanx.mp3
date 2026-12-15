import React from 'react';
import { Heart, MoreVertical } from 'lucide-react';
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
  onPress: (track: Track) => void;
  onToggleFavorite: (trackId: string) => void;
  onMore: (track: Track) => void;
}

export const TrackRow = React.memo(function TrackRow({
  track,
  isActive,
  isPlaying,
  isFavorite,
  onPress,
  onToggleFavorite,
  onMore,
}: TrackRowProps) {
  return (
    <div
      className={`track-row ${isActive ? 'track-row-active' : ''}`}
      style={{
        borderColor: isActive ? 'var(--accent-aa, #00F0FFAA)' : 'var(--accent-26, #00F0FF26)',
        boxShadow: isActive ? '0 0 18px var(--accent-24, #00F0FF24)' : undefined,
      }}
      onClick={() => onPress(track)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onPress(track);
        }
      }}
      aria-label={`${track.title}, ${track.artist}`}
    >
      {track.artworkUri ? (
        <>
          <img className="track-bg-photo" src={track.artworkUri} alt="" />
          <div
            className="track-bg-scrim"
            style={{
              background: isActive
                ? 'linear-gradient(90deg, rgba(5,5,10,0.68) 0%, rgba(8,10,18,0.42) 55%, rgba(5,5,10,0.22) 100%)'
                : 'linear-gradient(90deg, rgba(5,5,10,0.76) 0%, rgba(8,10,18,0.48) 55%, rgba(5,5,10,0.28) 100%)',
            }}
          />
        </>
      ) : null}

      <div style={{ position: 'relative', zIndex: 1 }}>
        <ArtworkTile
          colors={track.gradientColors}
          artworkUri={track.artworkUri}
          size={54}
          borderRadius={12}
          isPlaying={isActive && isPlaying}
        />
      </div>

      <div className="track-meta">
        <div
          className="track-title"
          style={isActive ? { color: 'var(--accent, #00F0FF)' } : undefined}
        >
          {track.title}
        </div>
        <div className="track-sub-row">
          <span className="track-artist">{track.artist}</span>
          {track.duration > 0 ? (
            <span className="duration-pill">{formatDuration(track.duration)}</span>
          ) : null}
        </div>
      </div>

      <button
        type="button"
        className="track-icon-btn"
        style={isFavorite ? { background: 'rgba(255, 46, 147, 0.16)' } : undefined}
        onClick={(e) => {
          e.stopPropagation();
          onToggleFavorite(track.id);
        }}
        aria-label={isFavorite ? 'Quitar de favoritas' : 'Agregar a favoritas'}
      >
        <Heart
          size={18}
          color={isFavorite ? COLORS.magenta : COLORS.textMuted}
          fill={isFavorite ? COLORS.magenta : 'none'}
        />
      </button>

      <button
        type="button"
        className="track-icon-btn"
        onClick={(e) => {
          e.stopPropagation();
          onMore(track);
        }}
        aria-label="Más opciones"
      >
        <MoreVertical size={18} color={COLORS.textSecondary} />
      </button>
    </div>
  );
});
