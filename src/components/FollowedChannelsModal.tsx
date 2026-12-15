import { ArrowDown, ArrowUp, Eye, EyeOff, RotateCcw, User, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { COLORS } from '../theme/colors';

interface FollowedChannelsModalProps {
  visible: boolean;
  onClose: () => void;
}

export function FollowedChannelsModal({ visible, onClose }: FollowedChannelsModalProps) {
  const {
    orderedYouTubeSubscriptions,
    hiddenYouTubeChannelIds,
    setYouTubeChannelHidden,
    setYouTubeChannelOrder,
  } = useAuth();

  if (!visible) return null;

  const hiddenSet = new Set(hiddenYouTubeChannelIds);

  const moveChannel = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= orderedYouTubeSubscriptions.length) return;
    const ids = orderedYouTubeSubscriptions.map((ch) => ch.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(target, 0, moved);
    setYouTubeChannelOrder(ids);
  };

  const showAll = () => {
    for (const id of hiddenYouTubeChannelIds) {
      setYouTubeChannelHidden(id, false);
    }
    setYouTubeChannelOrder([]);
  };

  return (
    <div className="modal-backdrop modal-backdrop-sheet" onClick={onClose}>
      <div
        className="sheet-card"
        style={{ borderColor: 'var(--accent, #00F0FF)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 800 }}>Canales seguidos</div>
            <div style={{ color: COLORS.textSecondary, fontSize: 12.5 }}>
              Oculta o reordena qué artistas aparecen en tu hub de YouTube.
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar">
            <X size={21} color={COLORS.text} />
          </button>
        </div>

        {(hiddenYouTubeChannelIds.length > 0 || orderedYouTubeSubscriptions.length > 1) ? (
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 10 }}>
            <button
              type="button"
              onClick={showAll}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 12,
                fontWeight: 700,
                color: COLORS.cyan,
              }}
            >
              <RotateCcw size={13} />
              Restablecer orden y visibilidad
            </button>
          </div>
        ) : null}

        {orderedYouTubeSubscriptions.length === 0 ? (
          <div style={{ padding: '20px 0', textAlign: 'center', color: COLORS.textMuted, fontSize: 13 }}>
            Conecta tu cuenta de Google para gestionar tus canales seguidos.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {orderedYouTubeSubscriptions.map((ch, idx) => {
              const hidden = hiddenSet.has(ch.id);
              return (
                <div
                  key={ch.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '9px 10px',
                    borderRadius: 14,
                    background: COLORS.bgElevated,
                    border: `1px solid ${hidden ? 'rgba(255,255,255,0.05)' : COLORS.border}`,
                    opacity: hidden ? 0.55 : 1,
                  }}
                >
                  {ch.thumbnailUrl ? (
                    <img
                      src={ch.thumbnailUrl}
                      alt=""
                      style={{ width: 38, height: 38, borderRadius: 19, objectFit: 'cover', flexShrink: 0 }}
                    />
                  ) : (
                    <div
                      style={{
                        width: 38,
                        height: 38,
                        borderRadius: 19,
                        background: COLORS.surfaceHighlight,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <User size={18} color={COLORS.textMuted} />
                    </div>
                  )}

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 13.5,
                        fontWeight: 700,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {ch.title}
                    </div>
                    <div style={{ fontSize: 11.5, color: COLORS.textMuted }}>
                      {hidden ? 'Oculto' : ch.isMusicChannel ? 'Artista musical' : 'Canal'}
                    </div>
                  </div>

                  <button
                    type="button"
                    className="track-icon-btn"
                    onClick={() => moveChannel(idx, -1)}
                    disabled={idx === 0}
                    title="Subir"
                  >
                    <ArrowUp size={15} color={COLORS.textSecondary} />
                  </button>
                  <button
                    type="button"
                    className="track-icon-btn"
                    onClick={() => moveChannel(idx, 1)}
                    disabled={idx === orderedYouTubeSubscriptions.length - 1}
                    title="Bajar"
                  >
                    <ArrowDown size={15} color={COLORS.textSecondary} />
                  </button>
                  <button
                    type="button"
                    className="track-icon-btn"
                    onClick={() => setYouTubeChannelHidden(ch.id, !hidden)}
                    title={hidden ? 'Mostrar canal' : 'Ocultar canal'}
                  >
                    {hidden ? (
                      <EyeOff size={16} color={COLORS.textMuted} />
                    ) : (
                      <Eye size={16} color={COLORS.cyan} />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
