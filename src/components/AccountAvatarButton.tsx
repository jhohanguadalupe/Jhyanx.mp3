import { User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function AccountAvatarButton() {
  const { googleProfile, accentColor, openAccountModal } = useAuth();

  return (
    <button
      type="button"
      className="avatar-btn"
      onClick={openAccountModal}
      style={{ borderColor: accentColor }}
      title="Cuenta y preferencias"
      aria-label="Abrir cuenta y preferencias"
    >
      {googleProfile?.picture ? (
        <img src={googleProfile.picture} alt={googleProfile.name} />
      ) : (
        <User size={18} color={accentColor} />
      )}
    </button>
  );
}
