import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle,
  FolderOpen,
  Globe,
  LogOut,
  Palette,
  RefreshCw,
  RotateCcw,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { ACCENT_THEMES } from '../constants/themes';
import { useAuth } from '../context/AuthContext';
import { usePlayer } from '../context/PlayerContext';
import { COLORS } from '../theme/colors';
import { PWAInstallButton } from './PWAInstallButton';

const SPEED_OPTIONS = [0.75, 1.0, 1.25, 1.5];

export function AccountModal() {
  const {
    googleWebClientId,
    googleAccessToken,
    googleProfile,
    youtubePlaylists,
    youtubeLikedVideos,
    youtubeError,
    saveGoogleWebClientId,
    signInWithGoogle,
    refreshYouTubePreferences,
    signOutGoogle,
    appPrefs,
    accentColor,
    secondaryAccentColor,
    displayName,
    updateAppPrefs,
    isAccountModalOpen,
    closeAccountModal,
  } = useAuth();

  const {
    allTracks,
    libraryFolderName,
    canUseDirectoryHandle,
    excludedCount,
    restoreExcludedTracks,
    requestDirectoryAccess,
    scanAudioFiles,
    clearLibrary,
    setPlaybackRate,
  } = usePlayer();

  const [draftName, setDraftName] = useState(appPrefs.customDisplayName);
  const [draftClientId, setDraftClientId] = useState(googleWebClientId);
  const [notice, setNotice] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const folderSwitchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isAccountModalOpen) {
      setDraftName(appPrefs.customDisplayName);
      setDraftClientId(googleWebClientId);
      setNotice(null);
      setConfirmClear(false);
    }
  }, [appPrefs.customDisplayName, googleWebClientId, isAccountModalOpen]);

  if (!isAccountModalOpen) return null;

  const handleChangeFolder = () => {
    if (canUseDirectoryHandle) {
      void requestDirectoryAccess().then((res) => {
        if (res === 'fallback') {
          folderSwitchInputRef.current?.click();
        } else if (res === 'granted') {
          setNotice('Carpeta de música actualizada.');
        }
      });
      return;
    }
    folderSwitchInputRef.current?.click();
  };

  return (
    <div className="modal-backdrop modal-backdrop-sheet" onClick={closeAccountModal}>
      <div
        className="sheet-card"
        style={{ borderColor: accentColor }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <img
              src="/icon.png"
              alt="Jhyanx.mp3"
              style={{ width: 28, height: 28, borderRadius: 7, objectFit: 'cover' }}
            />
            <span style={{ fontSize: 19, fontWeight: 800 }}>Cuenta y Preferencias</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <PWAInstallButton compact />
            <button type="button" onClick={closeAccountModal}>
              <X size={22} color={COLORS.text} />
            </button>
          </div>
        </div>

        {notice ? (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              background: COLORS.bgElevated,
              borderRadius: 12,
              padding: '9px 12px',
              marginBottom: 12,
              border: `1px solid ${accentColor}`,
            }}
          >
            <CheckCircle size={17} color={accentColor} />
            <span style={{ fontSize: 12.5, fontWeight: 600 }}>{notice}</span>
          </div>
        ) : null}

        {/* Profile Hero */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            background: COLORS.bgElevated,
            borderRadius: 16,
            padding: 12,
            marginBottom: 12,
            border: `1px solid ${COLORS.border}`,
          }}
        >
          {googleProfile?.picture ? (
            <img
              src={googleProfile.picture}
              alt={googleProfile.name}
              style={{
                width: 52,
                height: 52,
                borderRadius: 26,
                border: `2px solid ${accentColor}`,
                objectFit: 'cover',
              }}
            />
          ) : (
            <div
              style={{
                width: 52,
                height: 52,
                borderRadius: 26,
                border: `1.5px solid ${accentColor}`,
                background: COLORS.surfaceHighlight,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <User size={26} color={accentColor} />
            </div>
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 17, fontWeight: 800 }}>{displayName}</div>
            <div style={{ color: COLORS.textSecondary, fontSize: 12.5 }}>
              {googleProfile?.email || 'Sesión local (conecta Google para sincronizar YouTube)'}
            </div>
          </div>
        </div>

        {/* Google / YouTube Section */}
        <div
          style={{
            background: COLORS.bgElevated,
            borderRadius: 16,
            padding: 14,
            marginBottom: 12,
            border: `1px solid ${COLORS.border}`,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <Globe size={17} color={accentColor} />
            <span style={{ fontSize: 15, fontWeight: 700 }}>Cuenta Google & YouTube</span>
          </div>

          {googleAccessToken ? (
            <>
              <div style={{ color: COLORS.green, fontSize: 12.5, fontWeight: 600, marginBottom: 10 }}>
                Conectado • {youtubePlaylists.length} playlists • {youtubeLikedVideos.length} Me gusta
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  onClick={() => void refreshYouTubePreferences()}
                  style={{
                    flex: 1,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    padding: '9px 12px',
                    borderRadius: 11,
                    border: `1px solid ${accentColor}55`,
                    color: accentColor,
                    fontSize: 13,
                    fontWeight: 700,
                  }}
                >
                  <RefreshCw size={15} />
                  Actualizar
                </button>
                <button
                  type="button"
                  onClick={signOutGoogle}
                  style={{
                    flex: 1,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    padding: '9px 12px',
                    borderRadius: 11,
                    border: `1px solid ${COLORS.red}55`,
                    color: COLORS.red,
                    fontSize: 13,
                    fontWeight: 700,
                  }}
                >
                  <LogOut size={15} />
                  Cerrar sesión
                </button>
              </div>
            </>
          ) : (
            <>
              <p style={{ color: COLORS.textSecondary, fontSize: 12.5, margin: '0 0 10px', lineHeight: 1.45 }}>
                Inicia sesión con Google para cargar tus playlists, videos con Me gusta y artistas seguidos de YouTube.
              </p>
              {youtubeError ? (
                <p style={{ color: COLORS.red, fontSize: 12, margin: '0 0 10px' }}>{youtubeError}</p>
              ) : null}
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                style={{
                  width: '100%',
                  padding: '11px 14px',
                  borderRadius: 12,
                  background: '#FFFFFF',
                  color: '#111827',
                  fontSize: 14,
                  fontWeight: 700,
                }}
              >
                Iniciar sesión con Google
              </button>
              <button
                type="button"
                onClick={() => setShowAdvanced((s) => !s)}
                style={{
                  marginTop: 10,
                  color: COLORS.textMuted,
                  fontSize: 12,
                  textDecoration: 'underline',
                }}
              >
                {showAdvanced ? 'Ocultar Client ID OAuth' : 'Configurar Web Client ID (opcional)'}
              </button>
              {showAdvanced ? (
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <input
                    className="modal-input"
                    value={draftClientId}
                    onChange={(e) => setDraftClientId(e.target.value)}
                    placeholder="Google Web Client ID..."
                  />
                  <button
                    type="button"
                    onClick={() => {
                      saveGoogleWebClientId(draftClientId);
                      setNotice('Client ID actualizado.');
                    }}
                    style={{
                      background: accentColor,
                      color: '#05050A',
                      padding: '0 14px',
                      borderRadius: 11,
                      fontWeight: 800,
                    }}
                  >
                    OK
                  </button>
                </div>
              ) : null}
            </>
          )}
        </div>

        {/* App Customization */}
        <div
          style={{
            background: COLORS.bgElevated,
            borderRadius: 16,
            padding: 14,
            border: `1px solid ${COLORS.border}`,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <Palette size={17} color={accentColor} />
            <span style={{ fontSize: 15, fontWeight: 700 }}>Personalización de la App</span>
          </div>

          <div style={{ fontSize: 12, fontWeight: 700, color: COLORS.textSecondary, marginBottom: 6 }}>
            Estilo de color
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 12 }}>
            <button
              type="button"
              onClick={() => updateAppPrefs({ accentMode: 'loop' })}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: 10,
                borderRadius: 12,
                background: appPrefs.accentMode === 'loop' ? 'rgba(255,255,255,0.07)' : COLORS.surface,
                border: `1px solid ${appPrefs.accentMode === 'loop' ? accentColor : COLORS.border}`,
                textAlign: 'left',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center' }}>
                <span style={{ width: 14, height: 14, borderRadius: 7, background: accentColor }} />
                <span style={{ width: 14, height: 14, borderRadius: 7, background: secondaryAccentColor, marginLeft: -4 }} />
              </div>
              <div>
                <div style={{ fontSize: 13, fontWeight: 700 }}>Bucle</div>
                <div style={{ fontSize: 11, color: COLORS.textMuted }}>Transición suave</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => updateAppPrefs({ accentMode: 'static' })}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: 10,
                borderRadius: 12,
                background: appPrefs.accentMode === 'static' ? 'rgba(255,255,255,0.07)' : COLORS.surface,
                border: `1px solid ${appPrefs.accentMode === 'static' ? accentColor : COLORS.border}`,
                textAlign: 'left',
              }}
            >
              <span style={{ width: 14, height: 14, borderRadius: 7, background: accentColor }} />
              <div>
                <div style={{ fontSize: 13, fontWeight: 700 }}>Estático</div>
                <div style={{ fontSize: 11, color: COLORS.textMuted }}>Un color fijo</div>
              </div>
            </button>
          </div>

          {appPrefs.accentMode === 'static' ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, marginBottom: 12 }}>
              {ACCENT_THEMES.map((theme) => {
                const selected = appPrefs.accentId === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => updateAppPrefs({ accentMode: 'static', accentId: theme.id })}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '6px 10px',
                      borderRadius: 999,
                      background: selected ? 'rgba(255,255,255,0.08)' : COLORS.surface,
                      border: `1px solid ${selected ? theme.color : COLORS.border}`,
                      fontSize: 12,
                      fontWeight: 600,
                    }}
                  >
                    <span style={{ width: 10, height: 10, borderRadius: 5, background: theme.color }} />
                    {theme.label}
                  </button>
                );
              })}
            </div>
          ) : null}

          <div style={{ fontSize: 12, fontWeight: 700, color: COLORS.textSecondary, marginBottom: 6 }}>
            Nombre en saludo
          </div>
          <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <input
              className="modal-input"
              placeholder="Tu nombre o apodo..."
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
            />
            <button
              type="button"
              onClick={() => {
                updateAppPrefs({ customDisplayName: draftName.trim() });
                setNotice('Tu nombre personalizado fue actualizado.');
              }}
              style={{
                background: accentColor,
                color: '#05050A',
                padding: '0 14px',
                borderRadius: 12,
                fontWeight: 800,
              }}
            >
              OK
            </button>
          </div>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 12,
              cursor: 'pointer',
              fontSize: 13.5,
            }}
          >
            <span>Mostrar saludo en Biblioteca</span>
            <input
              type="checkbox"
              checked={appPrefs.showGreeting}
              onChange={(e) => updateAppPrefs({ showGreeting: e.target.checked })}
              style={{ accentColor, width: 17, height: 17 }}
            />
          </label>

          <div style={{ fontSize: 12, fontWeight: 700, color: COLORS.textSecondary, marginBottom: 6 }}>
            Velocidad por defecto
          </div>
          <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            {SPEED_OPTIONS.map((rate) => {
              const active = Math.abs(appPrefs.defaultPlaybackRate - rate) < 0.01;
              return (
                <button
                  key={rate}
                  type="button"
                  onClick={() => {
                    updateAppPrefs({ defaultPlaybackRate: rate });
                    setPlaybackRate(rate);
                  }}
                  style={{
                    flex: 1,
                    padding: '7px 10px',
                    borderRadius: 10,
                    background: COLORS.surface,
                    border: `1px solid ${active ? accentColor : COLORS.border}`,
                    color: active ? accentColor : COLORS.textSecondary,
                    fontSize: 12.5,
                    fontWeight: 700,
                  }}
                >
                  {rate}x
                </button>
              );
            })}
          </div>

          <div style={{ fontSize: 12, fontWeight: 700, color: COLORS.textSecondary, marginBottom: 6 }}>
            Tamaño de interfaz
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {(
              [
                { id: 'compact', label: 'Pequeño' },
                { id: 'normal', label: 'Mediano' },
                { id: 'large', label: 'Grande' },
              ] as const
            ).map((item) => {
              const active = (appPrefs.uiSize || 'normal') === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => updateAppPrefs({ uiSize: item.id })}
                  style={{
                    flex: 1,
                    padding: '7px 10px',
                    borderRadius: 10,
                    background: COLORS.surface,
                    border: `1px solid ${active ? accentColor : COLORS.border}`,
                    color: active ? accentColor : COLORS.textSecondary,
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Local Music Library Section */}
        <div
          style={{
            background: COLORS.bgElevated,
            borderRadius: 16,
            padding: 14,
            marginTop: 12,
            border: `1px solid ${COLORS.border}`,
          }}
        >
          <input
            ref={folderSwitchInputRef}
            type="file"
            multiple
            hidden
            {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                void scanAudioFiles(e.target.files, true).then(() => {
                  setNotice('Biblioteca sincronizada con la nueva carpeta.');
                });
              }
              e.target.value = '';
            }}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <FolderOpen size={17} color={accentColor} />
            <span style={{ fontSize: 15, fontWeight: 700 }}>Biblioteca de música</span>
          </div>
          <p style={{ color: COLORS.textSecondary, fontSize: 12.5, margin: '0 0 10px', lineHeight: 1.45 }}>
            {allTracks.length > 0
              ? `${allTracks.length} canciones guardadas${libraryFolderName ? ` • Carpeta: ${libraryFolderName}` : ''}.`
              : 'Aún no has concedido acceso a ninguna carpeta de música.'}
          </p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={handleChangeFolder}
              style={{
                flex: 1,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                padding: '9px 12px',
                borderRadius: 11,
                border: `1px solid ${accentColor}55`,
                color: accentColor,
                fontSize: 13,
                fontWeight: 700,
              }}
            >
              <FolderOpen size={15} />
              {allTracks.length > 0 ? 'Cambiar carpeta' : 'Elegir carpeta'}
            </button>

            {allTracks.length > 0 ? (
              confirmClear ? (
                <button
                  type="button"
                  onClick={() => {
                    void clearLibrary().then(() => {
                      setConfirmClear(false);
                      setNotice('Biblioteca local vaciada.');
                    });
                  }}
                  style={{
                    flex: 1,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    padding: '9px 12px',
                    borderRadius: 11,
                    background: COLORS.red,
                    color: '#FFFFFF',
                    fontSize: 13,
                    fontWeight: 800,
                  }}
                >
                  Confirmar vaciado
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  style={{
                    flex: 1,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    padding: '9px 12px',
                    borderRadius: 11,
                    border: `1px solid ${COLORS.red}55`,
                    color: COLORS.red,
                    fontSize: 13,
                    fontWeight: 700,
                  }}
                >
                  <Trash2 size={15} />
                  Vaciar
                </button>
              )
            ) : null}
          </div>

          {excludedCount > 0 ? (
            <button
              type="button"
              onClick={() => {
                void restoreExcludedTracks().then(() => {
                  setNotice('Pistas ocultas restauradas en tu biblioteca.');
                });
              }}
              style={{
                marginTop: 10,
                width: '100%',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                padding: '8px 12px',
                borderRadius: 10,
                background: 'rgba(255,255,255,0.04)',
                border: `1px solid ${COLORS.border}`,
                color: COLORS.textSecondary,
                fontSize: 12,
                fontWeight: 600,
              }}
            >
              <RotateCcw size={13} />
              Restaurar {excludedCount} {excludedCount === 1 ? 'canción quitada' : 'canciones quitadas'}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
