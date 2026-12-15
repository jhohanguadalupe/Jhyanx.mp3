import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { COLORS } from '../theme/colors';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="pwa-install-btn"
        title="Instalar Jhyanx.mp3 como aplicación"
      >
        <Download size={15} />
        <span>{compact ? 'Instalar' : 'Instalar App'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="pwa-install-btn"
          title="Cómo instalar en iPhone o iPad"
        >
          <Download size={15} />
          <span>{compact ? 'Instalar' : 'Instalar en iOS'}</span>
        </button>

        {showIOSGuide ? (
          <div className="modal-backdrop" onClick={() => setShowIOSGuide(false)}>
            <div
              className="modal-card"
              style={{ borderColor: COLORS.borderGlow, maxWidth: 380 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <img
                    src="/icon.png"
                    alt="Jhyanx.mp3"
                    style={{ width: 36, height: 36, borderRadius: 9, objectFit: 'cover' }}
                  />
                  <span style={{ fontSize: 16, fontWeight: 800 }}>Instalar en iPhone / iPad</span>
                </div>
                <button type="button" onClick={() => setShowIOSGuide(false)} aria-label="Cerrar">
                  <X size={20} color={COLORS.textSecondary} />
                </button>
              </div>
              <p style={{ margin: 0, color: COLORS.textSecondary, fontSize: 13.5, lineHeight: 1.55 }}>
                1. Toca el botón <strong style={{ color: COLORS.text }}>Compartir</strong>{' '}
                <Share size={14} style={{ display: 'inline', verticalAlign: '-2px' }} /> en la barra de Safari.
                <br />
                2. Desliza hacia abajo y selecciona{' '}
                <strong style={{ color: COLORS.text }}>Agregar a inicio</strong>.
              </p>
              <button
                type="button"
                className="primary-cta"
                style={{ background: 'var(--accent, #00F0FF)', justifyContent: 'center' }}
                onClick={() => setShowIOSGuide(false)}
              >
                Entendido
              </button>
            </div>
          </div>
        ) : null}
      </>
    );
  }

  return null;
}
