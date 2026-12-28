import React, { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  ActivityIndicator,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { IS_TV_EDITION } from '../config/tvMode';
import { COLORS } from '../theme/colors';

const TV_PAIR_ENDPOINT = 'https://jhyanxmp3.pages.dev/api/auth/google/tv-pair';

interface PairSession {
  pairId: string;
  secret: string;
  verifyUrl: string;
}

export function TvQrLoginPanel({ size = 168 }: { size?: number }) {
  const { completeGoogleSignIn, accentColor } = useAuth();
  const isTvOnly = IS_TV_EDITION || Platform.isTV;
  const [session, setSession] = useState<PairSession | null>(null);
  const [loading, setLoading] = useState(false);
  const [statusText, setStatusText] = useState('Generando código QR…');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [focusedBtn, setFocusedBtn] = useState(false);

  const createPairSession = useCallback(async () => {
    setLoading(true);
    setErrorText(null);
    setStatusText('Generando código QR…');
    try {
      const response = await fetch(TV_PAIR_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const data = (await response.json().catch(() => ({}))) as Partial<PairSession> & { error?: string };
      if (!response.ok || !data.pairId || !data.secret || !data.verifyUrl) {
        throw new Error(data.error || 'No se pudo generar el código QR.');
      }
      setSession({
        pairId: data.pairId,
        secret: data.secret,
        verifyUrl: data.verifyUrl,
      });
      setStatusText('Escanea el QR con la cámara de tu celular para iniciar sesión automáticamente.');
    } catch (error) {
      setSession(null);
      setErrorText(
        error instanceof Error ? error.message : 'Sin conexión para generar el QR.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isTvOnly) return;
    void createPairSession();
  }, [createPairSession, isTvOnly]);

  useEffect(() => {
    if (!isTvOnly || !session) return;
    let cancelled = false;
    const poll = async () => {
      if (cancelled) return;
      try {
        const pollUrl = `${TV_PAIR_ENDPOINT}?pair=${encodeURIComponent(session.pairId)}&secret=${encodeURIComponent(session.secret)}`;
        const response = await fetch(pollUrl, { cache: 'no-store' });
        if (cancelled) return;
        if (response.status === 404 || response.status === 410) {
          setSession(null);
          setErrorText('El código QR venció. Pulsa para generar uno nuevo.');
          return;
        }
        const data = (await response.json().catch(() => ({}))) as {
          status?: string;
          accessToken?: string;
          tvRefreshToken?: string;
          expiresIn?: number;
          error?: string;
        };
        if (data.status === 'authorized' && data.accessToken) {
          cancelled = true;
          setStatusText('¡Cuenta conectada! Cargando tu música…');
          await completeGoogleSignIn(
            data.accessToken,
            data.tvRefreshToken || null,
            data.expiresIn || 3500
          );
        } else if (data.status === 'error') {
          setErrorText(data.error || 'No se pudo completar el inicio de sesión.');
        }
      } catch {
        // Keep polling silently across brief network blips.
      }
    };

    const timer = setInterval(() => {
      void poll();
    }, 2500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [completeGoogleSignIn, isTvOnly, session]);

  const qrMatrix = useMemo(() => {
    if (!session?.verifyUrl) return null;
    try {
      const qr = QRCode.create(session.verifyUrl, { errorCorrectionLevel: 'M' });
      const count = qr.modules.size;
      const rows: boolean[][] = [];
      for (let r = 0; r < count; r += 1) {
        const row: boolean[] = [];
        for (let c = 0; c < count; c += 1) {
          row.push(Boolean(qr.modules.get(r, c)));
        }
        rows.push(row);
      }
      return { count, rows };
    } catch {
      return null;
    }
  }, [session?.verifyUrl]);

  if (!isTvOnly) return null;

  const cellSize = qrMatrix ? Math.floor((size - 16) / qrMatrix.count) : 4;
  const boardSize = qrMatrix ? cellSize * qrMatrix.count : size - 16;

  return (
    <View style={[styles.container, { borderColor: `${accentColor}44` }]}>
      <View style={styles.qrFrame}>
        {loading ? (
          <View style={[styles.qrPlaceholder, { width: size, height: size }]}>
            <ActivityIndicator size="large" color={accentColor} />
          </View>
        ) : qrMatrix ? (
          <View style={[styles.qrCard, { padding: 8 }]}>
            <View style={{ width: boardSize, height: boardSize }}>
              {qrMatrix.rows.map((row, rIdx) => (
                <View key={`qr-r-${rIdx}`} style={{ flexDirection: 'row', height: cellSize }}>
                  {row.map((dark, cIdx) => (
                    <View
                      key={`qr-c-${cIdx}`}
                      style={{
                        width: cellSize,
                        height: cellSize,
                        backgroundColor: dark ? '#000000' : '#FFFFFF',
                      }}
                    />
                  ))}
                </View>
              ))}
            </View>
          </View>
        ) : (
          <View style={[styles.qrPlaceholder, { width: size, height: size }]}>
            <Ionicons name="qr-code-outline" size={44} color={COLORS.textMuted} />
          </View>
        )}
      </View>

      <View style={styles.copyCol}>
        <Text style={styles.title}>Inicia sesión con tu celular</Text>
        <Text style={styles.subtitle}>{errorText || statusText}</Text>
        <TouchableOpacity
          style={[
            styles.refreshBtn,
            { borderColor: `${accentColor}77` },
            focusedBtn && { borderColor: '#FFFFFF', borderWidth: 2 },
          ]}
          onFocus={() => setFocusedBtn(true)}
          onBlur={() => setFocusedBtn(false)}
          onPress={() => void createPairSession()}
          disabled={loading}
          accessibilityRole="button"
        >
          <Ionicons name="refresh" size={15} color={accentColor} />
          <Text style={[styles.refreshText, { color: accentColor }]}>
            Nuevo código QR
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    backgroundColor: 'rgba(10, 12, 22, 0.85)',
    marginBottom: 12,
  },
  qrFrame: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrPlaceholder: {
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copyCol: {
    flex: 1,
    gap: 8,
    minWidth: 0,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 15.5,
    fontWeight: '800',
  },
  subtitle: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    lineHeight: 18,
  },
  refreshBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  refreshText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
});
