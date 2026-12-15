import { Moon } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { COLORS } from '../theme/colors';
import { formatDuration } from '../utils/formatters';

interface SleepTimerModalProps {
  visible: boolean;
  onClose: () => void;
}

const MINUTE_OPTIONS = [5, 15, 30, 45, 60];

export function SleepTimerModal({ visible, onClose }: SleepTimerModalProps) {
  const {
    sleepTimerMode,
    sleepSecondsLeft,
    setSleepTimerMinutes,
    setSleepTimerEndOfTrack,
    cancelSleepTimer,
  } = usePlayer();

  if (!visible) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ borderColor: COLORS.borderGlow }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Moon size={22} color={COLORS.violet} />
          <span style={{ fontSize: 18, fontWeight: 700 }}>Temporizador de apagado</span>
        </div>

        {sleepTimerMode !== 'off' ? (
          <div
            style={{
              background: COLORS.violetSoft,
              borderRadius: 12,
              padding: 10,
              border: `1px solid ${COLORS.violet}`,
              textAlign: 'center',
              fontSize: 13.5,
              fontWeight: 600,
            }}
          >
            {sleepTimerMode === 'end_of_track'
              ? 'Se pausará al terminar la canción actual'
              : `Pausa automática en ${formatDuration(sleepSecondsLeft)}`}
          </div>
        ) : null}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
          {MINUTE_OPTIONS.map((mins) => (
            <button
              key={mins}
              type="button"
              onClick={() => {
                setSleepTimerMinutes(mins);
                onClose();
              }}
              style={{
                padding: '13px 8px',
                borderRadius: 14,
                background: COLORS.bgElevated,
                border: `1px solid ${COLORS.border}`,
                fontSize: 14,
                fontWeight: 600,
              }}
            >
              {mins} min
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setSleepTimerEndOfTrack();
              onClose();
            }}
            style={{
              gridColumn: '1 / -1',
              padding: '13px 12px',
              borderRadius: 14,
              background: COLORS.bgElevated,
              border: `1px solid ${COLORS.border}`,
              fontSize: 14,
              fontWeight: 600,
            }}
          >
            Al terminar canción actual
          </button>
        </div>

        {sleepTimerMode !== 'off' ? (
          <button
            type="button"
            onClick={() => {
              cancelSleepTimer();
              onClose();
            }}
            style={{
              padding: 12,
              borderRadius: 14,
              background: 'rgba(255, 59, 92, 0.16)',
              border: `1px solid ${COLORS.red}`,
              color: COLORS.red,
              fontSize: 14,
              fontWeight: 700,
            }}
          >
            Desactivar temporizador
          </button>
        ) : null}
      </div>
    </div>
  );
}
