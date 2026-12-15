import { useEffect, useMemo, useState } from 'react';
import { Check, Clock, Edit3, Eye, Music2, X } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { COLORS } from '../theme/colors';
import type { Track } from '../types/music';
import { getActiveLyricIndex, parseLyrics } from '../utils/lyrics';

interface LyricsModalProps {
  visible: boolean;
  onClose: () => void;
  track?: Track | null;
}

function formatLrcTag(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const cs = Math.floor((seconds % 1) * 100);
  return `[${mins < 10 ? '0' : ''}${mins}:${secs < 10 ? '0' : ''}${secs}.${cs < 10 ? '0' : ''}${cs}]`;
}

export function LyricsModal({ visible, onClose, track }: LyricsModalProps) {
  const { currentTrack, currentTime, seekTo, getLyricsForTrack, setTrackLyrics } = usePlayer();
  const targetTrack = track ?? currentTrack;

  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState('');

  const stored = targetTrack ? getLyricsForTrack(targetTrack.id) : '';
  const isCurrentlyPlayingTrack = Boolean(
    targetTrack && currentTrack && targetTrack.id === currentTrack.id
  );

  useEffect(() => {
    if (visible && targetTrack) {
      setDraft(stored);
      setIsEditing(!stored.trim());
    }
  }, [visible, targetTrack, stored]);

  const parsed = useMemo(() => parseLyrics(stored), [stored]);
  const activeIdx = useMemo(
    () =>
      isCurrentlyPlayingTrack && parsed.synced
        ? getActiveLyricIndex(parsed.lines, currentTime)
        : -1,
    [isCurrentlyPlayingTrack, parsed, currentTime]
  );

  if (!visible || !targetTrack) return null;

  const handleSave = () => {
    setTrackLyrics(targetTrack.id, draft);
    setIsEditing(false);
  };

  const handleAppendTimestamp = () => {
    const tag = formatLrcTag(isCurrentlyPlayingTrack ? currentTime : 0);
    setDraft((prev) => (prev ? `${prev}\n${tag} ` : `${tag} `));
  };

  return (
    <div className="modal-backdrop modal-backdrop-sheet" onClick={onClose}>
      <div
        className="sheet-card"
        style={{
          borderColor: COLORS.borderGlow,
          display: 'flex',
          flexDirection: 'column',
          height: '78vh',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            paddingBottom: 12,
            borderBottom: `1px solid ${COLORS.border}`,
          }}
        >
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{
                fontSize: 16.5,
                fontWeight: 700,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              Letras • {targetTrack.title}
            </div>
            <div style={{ color: COLORS.textSecondary, fontSize: 12, marginTop: 2 }}>
              {parsed.synced
                ? 'Formato sincronizado (.lrc) activo'
                : 'Soporta texto libre o formato [mm:ss.xx]'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsEditing((prev) => !prev)}
            style={{
              padding: 8,
              borderRadius: 10,
              background: COLORS.cyanSoft,
            }}
            title={isEditing ? 'Ver letra' : 'Editar letra'}
          >
            {isEditing ? (
              <Eye size={18} color={COLORS.cyan} />
            ) : (
              <Edit3 size={18} color={COLORS.cyan} />
            )}
          </button>
          <button type="button" onClick={onClose}>
            <X size={22} color={COLORS.text} />
          </button>
        </div>

        {isEditing ? (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10, marginTop: 12 }}>
            <div>
              <button
                type="button"
                onClick={handleAppendTimestamp}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '7px 12px',
                  borderRadius: 10,
                  background: COLORS.cyanSoft,
                  border: `1px solid ${COLORS.borderGlow}`,
                  color: COLORS.cyan,
                  fontSize: 12.5,
                  fontWeight: 600,
                }}
              >
                <Clock size={15} />
                Insertar marca {formatLrcTag(isCurrentlyPlayingTrack ? currentTime : 0)}
              </button>
            </div>
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={
                'Pega aquí la letra de tu canción...\n\nEjemplo sincronizado:\n[00:12.50]Primera línea de la canción\n[00:18.20]Segunda línea al ritmo'
              }
              style={{
                flex: 1,
                resize: 'none',
                background: COLORS.bgElevated,
                border: `1px solid ${COLORS.border}`,
                borderRadius: 14,
                padding: 14,
                color: COLORS.text,
                fontSize: 14.5,
                lineHeight: 1.55,
              }}
            />
            <button
              type="button"
              onClick={handleSave}
              style={{
                background: COLORS.cyan,
                borderRadius: 14,
                padding: '13px 16px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                color: '#07070D',
                fontSize: 15,
                fontWeight: 700,
              }}
            >
              <Check size={18} />
              Guardar letra
            </button>
          </div>
        ) : (
          <div style={{ flex: 1, overflowY: 'auto', marginTop: 12, paddingBottom: 24 }}>
            {parsed.lines.length === 0 ? (
              <div
                style={{
                  textAlign: 'center',
                  padding: '48px 20px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 12,
                }}
              >
                <Music2 size={38} color={COLORS.textMuted} />
                <p style={{ color: COLORS.textSecondary, fontSize: 14, maxWidth: 320, margin: 0 }}>
                  Esta canción aún no tiene letra guardada. Toca el ícono de lápiz arriba para
                  agregarla.
                </p>
              </div>
            ) : (
              parsed.lines.map((line, index) => {
                const isActive = index === activeIdx;
                return (
                  <button
                    key={`${index}-${line.text}`}
                    type="button"
                    disabled={!isCurrentlyPlayingTrack || line.timeSec === null}
                    onClick={() => {
                      if (isCurrentlyPlayingTrack && line.timeSec !== null) {
                        seekTo(line.timeSec);
                      }
                    }}
                    style={{
                      width: '100%',
                      padding: '8px 6px',
                      textAlign: 'center',
                      color: isActive
                        ? COLORS.cyan
                        : line.timeSec !== null
                          ? COLORS.textSecondary
                          : COLORS.text,
                      fontSize: isActive ? 20 : 17,
                      fontWeight: isActive ? 800 : 500,
                      lineHeight: 1.5,
                      opacity: 1,
                    }}
                  >
                    {line.text}
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
}
