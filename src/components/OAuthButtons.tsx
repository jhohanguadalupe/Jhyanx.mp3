import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Google from 'expo-auth-session/providers/google';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { IS_TV_EDITION } from '../config/tvMode';
import { COLORS } from '../theme/colors';
import { signInWithNativeGoogle } from '../services/googleNativeAuth';
import { beginGoogleWebSignIn } from '../services/googleWebAuth';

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
  const [nativeSigningIn, setNativeSigningIn] = useState(false);
  const [focused, setFocused] = useState(false);
  const isTvMode = IS_TV_EDITION || Platform.isTV;

  const [request, response, promptAsync] = Google.useAuthRequest({
    webClientId: webClientId || undefined,
    androidClientId: androidClientId || undefined,
    redirectUri: Platform.OS === 'web'
      ? (typeof window !== 'undefined' ? window.location.origin : undefined)
      : redirectUriPreview,
    scopes: [
      'openid',
      'profile',
      'email',
      'https://www.googleapis.com/auth/youtube.readonly',
      'https://www.googleapis.com/auth/drive.appdata',
    ],
    // Google rejects `access_type=offline` in its implicit token flow on web.
    // Keep the refresh-token request for native sign-in, where the app can store it securely.
    extraParams: Platform.OS === 'web' ? {} : { access_type: 'offline' },
  });

  useEffect(() => {
    if (Platform.OS === 'android' && !isTvMode) return;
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
      const providerError = response.params?.error;
      setYoutubeError(
        (providerError ? `Google rechazó la solicitud: ${providerError}` : null) ||
          response.error?.message ||
          'Error al iniciar sesión con Google. Revisa tu Client ID y URI de redirección.'
      );
    }
  }, [completeGoogleSignIn, response, setYoutubeError]);

  const handleSignIn = async () => {
    if (Platform.OS === 'web') {
      try {
        const usingPersistentSession = await beginGoogleWebSignIn(webClientId);
        if (!usingPersistentSession) await promptAsync();
      } catch (error) {
        setYoutubeError(
          error instanceof Error
            ? error.message
            : 'No se pudo abrir el inicio de sesión web de Google.'
        );
      }
      return;
    }
    if (Platform.OS === 'android') {
      setNativeSigningIn(true);
      try {
        const token = await signInWithNativeGoogle(webClientId);
        if (token) {
          // Native Google sign-in keeps its account in Google Play Services;
          // refresh access tokens silently instead of reopening a browser.
          await completeGoogleSignIn(token, null, 3_500);
          return;
        }
      } catch (error) {
        if (isTvMode && request) {
          try {
            await promptAsync();
            return;
          } catch {
            // Fall through to report the original error if browser OAuth also fails.
          }
        }
        setYoutubeError(
          error instanceof Error
            ? `No se pudo iniciar sesión con Google: ${error.message}`
            : 'No se pudo iniciar sesión con Google. Revisa los servicios de Google del teléfono.'
        );
      } finally {
        setNativeSigningIn(false);
      }
      return;
    }

    await promptAsync();
  };

  return (
    <TouchableOpacity
      style={[
        styles.googleBtn,
        compact && styles.compactBtn,
        focused && { borderWidth: 2, borderColor: '#FFFFFF' },
        (Platform.OS === 'android' ? nativeSigningIn : !request) && { opacity: 0.6 },
      ]}
      disabled={Platform.OS === 'android' ? nativeSigningIn : !request}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={handleSignIn}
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
    android: Boolean(googleWebClientId),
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
});
