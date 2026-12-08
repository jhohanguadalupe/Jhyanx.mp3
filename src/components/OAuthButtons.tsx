import React, { useEffect, useMemo } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as AuthSession from 'expo-auth-session';
import * as Google from 'expo-auth-session/providers/google';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { COLORS } from '../theme/colors';

const SPOTIFY_DISCOVERY: AuthSession.DiscoveryDocument = {
  authorizationEndpoint: 'https://accounts.spotify.com/authorize',
  tokenEndpoint: 'https://accounts.spotify.com/api/token',
};

function GoogleAuthInner({
  webClientId,
  androidClientId,
  label,
  compact,
}: {
  webClientId: string;
  androidClientId: string;
  label: string;
  compact?: boolean;
}) {
  const { completeGoogleSignIn, setYoutubeError, redirectUriPreview } = useAuth();

  const [request, response, promptAsync] = Google.useAuthRequest({
    webClientId: webClientId || undefined,
    androidClientId: androidClientId || undefined,
    redirectUri: Platform.OS === 'web' ? redirectUriPreview : undefined,
    scopes: [
      'openid',
      'profile',
      'email',
      'https://www.googleapis.com/auth/youtube.readonly',
    ],
    // Google rejects `access_type=offline` in its implicit token flow on web.
    // Keep the refresh-token request for native sign-in, where the app can store it securely.
    extraParams: Platform.OS === 'web' ? {} : { access_type: 'offline' },
  });

  useEffect(() => {
    if (!response) return;
    if (response.type === 'success') {
      const authentication = response.authentication;
      const token =
        authentication?.accessToken || response.params?.access_token;
      if (token) {
        const expiresIn =
          authentication?.expiresIn ||
          (response.params?.expires_in ? Number(response.params.expires_in) : null);
        completeGoogleSignIn(
          token,
          authentication?.refreshToken || response.params?.refresh_token || null,
          expiresIn
        );
      } else {
        setYoutubeError('Google no devolvió un token de acceso válido.');
      }
    } else if (response.type === 'error') {
      setYoutubeError(
        response.error?.message ||
          'Error al iniciar sesión con Google. Revisa tu Client ID y URI de redirección.'
      );
    }
  }, [completeGoogleSignIn, response, setYoutubeError]);

  return (
    <TouchableOpacity
      style={[
        styles.googleBtn,
        compact && styles.compactBtn,
        !request && { opacity: 0.6 },
      ]}
      disabled={!request}
      onPress={() => promptAsync()}
    >
      <Ionicons name="logo-google" size={18} color="#030303" />
      <Text style={styles.googleBtnText}>{label}</Text>
    </TouchableOpacity>
  );
}

export function GoogleSignInButton({
  label = 'Iniciar sesión con Google',
  compact = false,
}: {
  label?: string;
  compact?: boolean;
}) {
  const { googleWebClientId, googleAndroidClientId } = useAuth();
  const hasPlatformId = Platform.select({
    android: Boolean(googleAndroidClientId),
    web: Boolean(googleWebClientId),
    // This project does not currently have an iOS OAuth client ID.
    ios: false,
    default: false,
  });

  if (!hasPlatformId) {
    return (
      <View style={[styles.googleBtn, compact && styles.compactBtn, styles.unavailableBtn]}>
        <Ionicons name="alert-circle-outline" size={18} color={COLORS.textMuted} />
        <Text style={[styles.googleBtnText, styles.unavailableText]}>
          {Platform.OS === 'ios'
            ? 'Google aún no está configurado para iOS'
            : Platform.OS === 'web'
              ? 'Google aún no está configurado para web'
              : 'Google no está configurado'}
        </Text>
      </View>
    );
  }

  return (
    <GoogleAuthInner
      webClientId={googleWebClientId}
      androidClientId={googleAndroidClientId}
      label={label}
      compact={compact}
    />
  );
}

function SpotifyAuthInner({
  clientId,
  label,
}: {
  clientId: string;
  label: string;
}) {
  const { completeSpotifySignIn, setSpotifyError, redirectUriPreview } = useAuth();

  const redirectUri = useMemo(
    () =>
      Platform.OS === 'web'
        ? redirectUriPreview
        : AuthSession.makeRedirectUri({
            scheme: 'jhyanxmp3',
            path: 'oauthredirect',
            native: 'jhyanxmp3://oauthredirect',
          }),
    [redirectUriPreview]
  );

  const [request, response, promptAsync] = AuthSession.useAuthRequest(
    {
      clientId,
      scopes: [
        'user-read-private',
        'user-read-email',
        'playlist-read-private',
        'user-library-read',
        'user-top-read',
      ],
      usePKCE: true,
      responseType: AuthSession.ResponseType.Code,
      redirectUri,
    },
    SPOTIFY_DISCOVERY
  );

  useEffect(() => {
    if (!response) return;
    if (response.type === 'success' && response.params?.code) {
      AuthSession.exchangeCodeAsync(
        {
          clientId,
          code: response.params.code,
          redirectUri,
          extraParams: {
            code_verifier: request?.codeVerifier || '',
          },
        },
        SPOTIFY_DISCOVERY
      )
        .then((tokenRes) => {
          if (tokenRes.accessToken) {
            completeSpotifySignIn(tokenRes.accessToken);
          } else {
            setSpotifyError('Spotify no devolvió un token válido.');
          }
        })
        .catch((err) => {
          setSpotifyError(
            err instanceof Error
              ? err.message
              : 'No se pudo completar la conexión con Spotify.'
          );
        });
    } else if (response.type === 'error') {
      setSpotifyError(
        response.error?.message || 'Error al conectar con Spotify.'
      );
    }
  }, [
    clientId,
    completeSpotifySignIn,
    redirectUri,
    request?.codeVerifier,
    response,
    setSpotifyError,
  ]);

  return (
    <TouchableOpacity
      style={[styles.spotifyBtn, !request && { opacity: 0.6 }]}
      disabled={!request}
      onPress={() => promptAsync()}
    >
      <Ionicons name="disc" size={18} color="#030303" />
      <Text style={styles.spotifyBtnText}>{label}</Text>
    </TouchableOpacity>
  );
}

export function SpotifySignInButton({
  label = 'Conectar cuenta de Spotify',
  onMissingConfig,
}: {
  label?: string;
  onMissingConfig?: () => void;
}) {
  const { spotifyClientId, openAccountModal } = useAuth();

  if (!spotifyClientId) {
    return (
      <TouchableOpacity
        style={styles.spotifyBtn}
        onPress={onMissingConfig ?? openAccountModal}
      >
        <Ionicons name="key-outline" size={18} color="#030303" />
        <Text style={styles.spotifyBtnText}>Configurar Spotify Client ID</Text>
      </TouchableOpacity>
    );
  }

  return <SpotifyAuthInner clientId={spotifyClientId} label={label} />;
}

const styles = StyleSheet.create({
  googleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    paddingVertical: 11,
    paddingHorizontal: 16,
  },
  compactBtn: {
    paddingVertical: 9,
    paddingHorizontal: 14,
  },
  unavailableBtn: {
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  unavailableText: {
    color: COLORS.textMuted,
  },
  googleBtnText: {
    color: '#030303',
    fontSize: 13.5,
    fontWeight: '800',
  },
  spotifyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.green,
    borderRadius: 22,
    paddingVertical: 11,
    paddingHorizontal: 16,
  },
  spotifyBtnText: {
    color: '#030303',
    fontSize: 13.5,
    fontWeight: '800',
  },
});
