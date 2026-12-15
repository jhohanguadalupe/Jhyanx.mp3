import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import { COLORS } from '../theme/colors';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      style={{
        position: 'fixed',
        top: 10,
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 60,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 7,
        padding: '6px 12px',
        borderRadius: 999,
        background: 'rgba(22, 16, 8, 0.94)',
        border: `1px solid ${COLORS.amber}88`,
        color: COLORS.amber,
        fontSize: 12,
        fontWeight: 700,
        boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
        pointerEvents: 'none',
      }}
    >
      <WifiOff size={13} />
      <span>Sin conexión — Música local disponible</span>
    </div>
  );
}
