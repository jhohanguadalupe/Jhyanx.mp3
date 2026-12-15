import { Disc3, Music } from 'lucide-react';

interface ArtworkTileProps {
  colors: [string, string];
  artworkUri?: string;
  size?: number;
  borderRadius?: number;
  isPlaying?: boolean;
  iconSize?: number;
  accentColor?: string;
}

export function ArtworkTile({
  colors,
  artworkUri,
  size = 52,
  borderRadius = 12,
  isPlaying = false,
  iconSize = 24,
  accentColor = 'var(--accent, #00F0FF)',
}: ArtworkTileProps) {
  return (
    <div
      className="artwork-tile"
      style={{
        width: size,
        height: size,
        borderRadius,
        background: `linear-gradient(135deg, ${colors[0]} 0%, ${colors[1]} 100%)`,
        border: isPlaying ? `1.5px solid ${accentColor}` : '1px solid rgba(255,255,255,0.12)',
      }}
    >
      {artworkUri ? (
        <img src={artworkUri} alt="" loading="lazy" />
      ) : (
        <Music size={iconSize} color="rgba(255,255,255,0.9)" />
      )}
      {isPlaying ? (
        <div className="artwork-playing-badge">
          <Disc3 size={Math.max(16, Math.round(iconSize * 0.85))} color={accentColor} />
        </div>
      ) : null}
    </div>
  );
}
