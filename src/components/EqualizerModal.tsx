import { Sliders, Volume2, X } from 'lucide-react';
import { EQUALIZER_PRESETS, EQ_BAND_LABELS } from '../constants/equalizer';
import { usePlayer } from '../context/PlayerContext';
import { COLORS } from '../theme/colors';

interface EqualizerModalProps {
  visible: boolean;
  onClose: () => void;
}

const SPEED_OPTIONS = [0.75, 1.0, 1.25, 1.5];

export function EqualizerModal({ visible, onClose }: EqualizerModalProps) {
  const {
    eqState,
    setEqEnabled,
    selectEqPreset,
    updateEqBand,
    playbackRate,
    setPlaybackRate,
    volume,
    setVolume,
  } = usePlayer();

  if (!visible) return null;

  return (
    <div className="modal-backdrop modal-backdrop-sheet" onClick={onClose}>
      <div
        className="sheet-card"
        style={{ borderColor: COLORS.borderGlow }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 14,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Sliders size={20} color={COLORS.cyan} />
            <span style={{ fontSize: 18, fontWeight: 700 }}>Ecualizador y Audio</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 12.5, color: COLORS.textSecondary }}>
              <input
                type="checkbox"
                checked={eqState.enabled}
                onChange={(e) => setEqEnabled(e.target.checked)}
                style={{ accentColor: COLORS.cyan, width: 16, height: 16 }}
              />
              Activo
            </label>
            <button type="button" onClick={onClose}>
              <X size={22} color={COLORS.text} />
            </button>
          </div>
        </div>

        <div style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.8, color: COLORS.textSecondary, marginBottom: 8 }}>
          Perfiles
        </div>
        <div className="carousel-row" style={{ marginBottom: 14 }}>
          {EQUALIZER_PRESETS.map((preset) => {
            const active = eqState.preset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => selectEqPreset(preset.id)}
                style={{
                  padding: '8px 14px',
                  borderRadius: 20,
                  background: active ? COLORS.cyanSoft : COLORS.bgElevated,
                  border: `1px solid ${active ? COLORS.cyan : COLORS.border}`,
                  color: active ? COLORS.cyan : COLORS.textSecondary,
                  fontSize: 13,
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                }}
              >
                {preset.label}
              </button>
            );
          })}
          {eqState.preset === 'custom' ? (
            <div
              style={{
                padding: '8px 14px',
                borderRadius: 20,
                background: COLORS.cyanSoft,
                border: `1px solid ${COLORS.cyan}`,
                color: COLORS.cyan,
                fontSize: 13,
                fontWeight: 600,
                whiteSpace: 'nowrap',
              }}
            >
              Personalizado
            </div>
          ) : null}
        </div>

        <div style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.8, color: COLORS.textSecondary, marginBottom: 8 }}>
          Bandas de frecuencia (dB)
        </div>
        <div
          style={{
            background: COLORS.bgElevated,
            borderRadius: 16,
            padding: 14,
            border: `1px solid ${COLORS.border}`,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            marginBottom: 14,
          }}
        >
          {EQ_BAND_LABELS.map((freq, index) => {
            const val = eqState.bands[index];
            return (
              <div key={freq} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span style={{ width: 52, fontSize: 12.5, fontWeight: 600 }}>{freq}</span>
                <input
                  type="range"
                  className="range-slider"
                  min={-12}
                  max={12}
                  step={1}
                  value={val}
                  disabled={!eqState.enabled}
                  onChange={(e) => updateEqBand(index, Number(e.target.value))}
                  style={{ '--slider-accent': eqState.enabled ? COLORS.magenta : COLORS.textMuted } as React.CSSProperties}
                />
                <span style={{ width: 54, textAlign: 'right', fontSize: 12.5, fontWeight: 600, color: COLORS.cyan }}>
                  {val > 0 ? `+${val}` : val} dB
                </span>
              </div>
            );
          })}
        </div>

        <div style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.8, color: COLORS.textSecondary, marginBottom: 8 }}>
          Volumen y Velocidad
        </div>
        <div
          style={{
            background: COLORS.bgElevated,
            borderRadius: 16,
            padding: 14,
            border: `1px solid ${COLORS.border}`,
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <Volume2 size={18} color={COLORS.cyan} />
            <input
              type="range"
              className="range-slider"
              min={0}
              max={1}
              step={0.05}
              value={volume}
              onChange={(e) => setVolume(Number(e.target.value))}
            />
            <span style={{ width: 46, textAlign: 'right', fontSize: 12.5, fontWeight: 600, color: COLORS.cyan }}>
              {Math.round(volume * 100)}%
            </span>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingTop: 10,
              borderTop: '1px solid rgba(255,255,255,0.06)',
            }}
          >
            <span style={{ color: COLORS.textSecondary, fontSize: 13.5, fontWeight: 600 }}>
              Velocidad:
            </span>
            <div style={{ display: 'flex', gap: 6 }}>
              {SPEED_OPTIONS.map((rate) => {
                const active = Math.abs(playbackRate - rate) < 0.01;
                return (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => setPlaybackRate(rate)}
                    style={{
                      padding: '6px 10px',
                      borderRadius: 10,
                      background: active ? COLORS.magentaSoft : COLORS.surface,
                      border: `1px solid ${active ? COLORS.magenta : COLORS.border}`,
                      color: active ? COLORS.magenta : COLORS.textSecondary,
                      fontSize: 12.5,
                      fontWeight: 600,
                    }}
                  >
                    {rate}x
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <p style={{ color: COLORS.textMuted, fontSize: 11.5, lineHeight: 1.5, marginTop: 12, marginBottom: 0 }}>
          El ecualizador de 5 bandas, volumen y velocidad funcionan en tiempo real con Web Audio API para archivos MP3 locales.
        </p>
      </div>
    </div>
  );
}
