import { Pause, Play, SkipBack, SkipForward } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { ArtworkTile } from './ArtworkTile';

export function MiniPlayer({ onOpenFullPlayer }: { onOpenFullPlayer: () => void }) {
  const {
    currentTrack,
    isPlaying,
    currentTime,
    duration,
    togglePlayPause,
    playNext,
    playPrevious,
  } = usePlayer();

  if (!currentTrack) return null;

  const progressPct =
    duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  return (
    <div
      className="mini-player-bar"
      style={{
        position: 'relative',
        overflow: 'hidden',
        borderColor: 'var(--accent-4a, #00F0FF4A)',
        boxShadow: '0 10px 30px rgba(0,0,0,0.45), 0 0 18px var(--accent-1a, #00F0FF1A)',
      }}
    >
      {/* Track artwork photo covering the background in high quality, with slightly lowered contrast */}
      {currentTrack.artworkUri ? (
        <>
          <img
            className="track-bg-photo"
            src={currentTrack.artworkUri}
            alt=""
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              objectPosition: 'center',
              opacity: 0.65,
              filter: 'contrast(0.9) brightness(0.88)',
              imageRendering: 'auto',
              pointerEvents: 'none',
              zIndex: 1,
            }}
          />
          <div
            className="track-bg-scrim"
            style={{
              position: 'absolute',
              inset: 0,
              background:
                'linear-gradient(90deg, rgba(6,7,12,0.82) 0%, rgba(9,10,18,0.58) 55%, rgba(6,7,12,0.32) 100%)',
              pointerEvents: 'none',
              zIndex: 1,
            }}
          />
        </>
      ) : (
        <>
          <img
            className="track-bg-photo"
            src="/icon.png"
            alt=""
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              objectPosition: 'center',
              opacity: 0.28,
              filter: 'contrast(0.9) brightness(0.85)',
              imageRendering: 'auto',
              pointerEvents: 'none',
              zIndex: 1,
            }}
          />
          <div
            className="track-bg-scrim"
            style={{
              position: 'absolute',
              inset: 0,
              background:
                'linear-gradient(90deg, rgba(6,7,12,0.88) 0%, rgba(9,10,18,0.72) 100%)',
              pointerEvents: 'none',
              zIndex: 1,
            }}
          />
        </>
      )}

      <div className="mini-progress-track" style={{ position: 'relative', zIndex: 2 }}>
        <div
          className="mini-progress-fill"
          style={{ width: `${progressPct}%`, backgroundColor: 'var(--accent, #00F0FF)' }}
        />
      </div>

      <div className="mini-player-body" style={{ position: 'relative', zIndex: 2 }}>
        <button
          type="button"
          onClick={onOpenFullPlayer}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            flex: 1,
            minWidth: 0,
            textAlign: 'left',
          }}
        >
          <ArtworkTile
            colors={currentTrack.gradientColors}
            artworkUri={currentTrack.artworkUri}
            size={42}
            borderRadius={10}
            isPlaying={isPlaying}
            iconSize={20}
          />
          <div className="mini-meta">
            <div className="mini-title">{currentTrack.title}</div>
            <div className="mini-artist">{currentTrack.artist}</div>
          </div>
        </button>

        <div className="mini-controls" style={{ gap: 2 }}>
          <button
            type="button"
            className="track-icon-btn"
            onClick={playPrevious}
            aria-label="Canción anterior"
          >
            <SkipBack size={18} color="var(--text-secondary, #A8AED0)" />
          </button>
          <button
            type="button"
            className="track-icon-btn"
            onClick={playNext}
            aria-label="Siguiente canción"
          >
            <SkipForward size={18} color="var(--text-secondary, #A8AED0)" />
          </button>
          <button
            type="button"
            className="mini-play-btn"
            style={{
              backgroundColor: 'var(--accent, #00F0FF)',
              width: 36,
              height: 36,
              borderRadius: 18,
              marginLeft: 4,
            }}
            onClick={togglePlayPause}
            aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
          >
            {isPlaying ? <Pause size={17} fill="#05050A" /> : <Play size={17} fill="#05050A" />}
          </button>
        </div>
      </div>
    </div>
  );
}
