import React, { useState } from 'react';
import {
  Linking,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GoogleSignInButton, SpotifySignInButton } from './OAuthButtons';
import { useAuth } from '../context/AuthContext';
import { COLORS } from '../theme/colors';

const PERSONAL_SITE_URL = 'https://jhohanguadalupe.pages.dev/';

export function WebAccountModal() {
  const {
    googleWebClientId,
    googleAccessToken,
    googleProfile,
    signOutGoogle,
    spotifyClientId,
    spotifyAccessToken,
    spotifyProfile,
    signOutSpotify,
    isAccountModalOpen,
    closeAccountModal,
    redirectUriPreview,
  } = useAuth();
  const [showOAuthDetails, setShowOAuthDetails] = useState(false);

  return (
    <Modal
      visible={isAccountModalOpen}
      transparent
      animationType="fade"
      onRequestClose={closeAccountModal}
    >
      <View style={styles.backdrop}>
        <View style={styles.panel}>
          <View style={styles.header}>
            <View style={styles.headerCopy}>
              <View style={styles.brandPill}>
                <View style={styles.brandDot} />
                <Text style={styles.eyebrow}>JHYANX WEB</Text>
              </View>
              <Text style={styles.title}>Mis cuentas</Text>
              <Text style={styles.subtitle}>Conecta tus servicios para personalizar tu música.</Text>
            </View>
            <TouchableOpacity
              onPress={closeAccountModal}
              style={styles.closeButton}
              accessibilityRole="button"
              accessibilityLabel="Cerrar cuentas"
            >
              <Ionicons name="close" size={21} color={COLORS.text} />
            </TouchableOpacity>
          </View>

          <ScrollView
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.sectionHeading}>
              <Text style={styles.sectionTitle}>Tus servicios</Text>
              <Text style={styles.sectionHint}>Accesos independientes</Text>
            </View>

            <View style={[styles.accountCard, styles.googleCard]}>
              <View style={[styles.providerIcon, styles.googleIcon]}>
                <Ionicons name="logo-google" size={20} color="#FFFFFF" />
              </View>
              <View style={styles.accountDetails}>
                <View style={styles.nameLine}>
                  <Text style={styles.providerName}>Google · YouTube</Text>
                  <View style={[styles.statusPill, googleAccessToken ? styles.connectedPill : styles.disconnectedPill]}>
                    <View style={[styles.statusDot, googleAccessToken ? styles.connectedDot : styles.disconnectedDot]} />
                    <Text style={[styles.statusText, googleAccessToken ? styles.connectedText : styles.disconnectedText]}>
                      {googleAccessToken ? 'Conectada' : 'Desconectada'}
                    </Text>
                  </View>
                </View>
                <Text style={styles.accountName} numberOfLines={1}>
                  {googleAccessToken
                    ? googleProfile?.email || googleProfile?.name || 'Sesión activa'
                    : googleWebClientId
                      ? 'Sincroniza tus playlists y canales'
                      : 'Falta configurar Google para web'}
                </Text>
              </View>
              {googleAccessToken ? (
                <TouchableOpacity
                  onPress={() => void signOutGoogle()}
                  style={styles.signOutButton}
                  accessibilityRole="button"
                >
                  <Ionicons name="log-out-outline" size={16} color={COLORS.red} />
                  <Text style={styles.signOutText}>Salir</Text>
                </TouchableOpacity>
              ) : (
                <View style={styles.connectButtonWrap}>
                  <GoogleSignInButton label="Conectar" compact />
                </View>
              )}
            </View>

            <View style={[styles.accountCard, styles.spotifyCard]}>
              <View style={[styles.providerIcon, styles.spotifyIcon]}>
                <Ionicons name="musical-notes" size={20} color="#09130D" />
              </View>
              <View style={styles.accountDetails}>
                <View style={styles.nameLine}>
                  <Text style={styles.providerName}>Spotify</Text>
                  <View style={[styles.statusPill, spotifyAccessToken ? styles.connectedPill : styles.disconnectedPill]}>
                    <View style={[styles.statusDot, spotifyAccessToken ? styles.connectedDot : styles.disconnectedDot]} />
                    <Text style={[styles.statusText, spotifyAccessToken ? styles.connectedText : styles.disconnectedText]}>
                      {spotifyAccessToken ? 'Conectada' : 'Desconectada'}
                    </Text>
                  </View>
                </View>
                <Text style={styles.accountName} numberOfLines={1}>
                  {spotifyAccessToken
                    ? spotifyProfile?.displayName || 'Sesión activa'
                    : spotifyClientId
                      ? 'Playlists, guardados y artistas'
                      : 'Falta configurar Spotify para web'}
                </Text>
              </View>
              {spotifyAccessToken ? (
                <TouchableOpacity
                  onPress={() => void signOutSpotify()}
                  style={styles.signOutButton}
                  accessibilityRole="button"
                >
                  <Ionicons name="log-out-outline" size={16} color={COLORS.red} />
                  <Text style={styles.signOutText}>Salir</Text>
                </TouchableOpacity>
              ) : (
                <View style={styles.connectButtonWrap}>
                  <SpotifySignInButton label="Conectar" />
                </View>
              )}
            </View>

            <TouchableOpacity
              style={styles.detailsToggle}
              onPress={() => setShowOAuthDetails((shown) => !shown)}
              accessibilityRole="button"
              accessibilityState={{ expanded: showOAuthDetails }}
            >
              <View style={styles.detailsIcon}>
                <Ionicons name="settings-outline" size={17} color={COLORS.cyan} />
              </View>
              <View style={styles.detailsCopy}>
                <Text style={styles.detailsTitle}>Configuración de acceso</Text>
                <Text style={styles.detailsSubtitle}>Detalles técnicos para OAuth</Text>
              </View>
              <Ionicons
                name={showOAuthDetails ? 'chevron-up' : 'chevron-down'}
                size={18}
                color={COLORS.textMuted}
              />
            </TouchableOpacity>

            {showOAuthDetails ? (
              <View style={styles.redirectCard}>
                <Text style={styles.redirectTitle}>URI de redirección</Text>
                <Text selectable style={styles.redirectUri}>
                  {redirectUriPreview}
                </Text>
                <Text style={styles.helpText}>
                  Google Cloud → OAuth Client (Web): agrega esta dirección en las URI de
                  redirección autorizadas y el dominio en los orígenes de JavaScript.
                </Text>
                <Text style={styles.helpText}>
                  Spotify Dashboard → Redirect URIs: agrega esta misma dirección.
                </Text>
                {!googleWebClientId ? (
                  <Text style={styles.helpText}>Google todavía no tiene un Client ID web configurado.</Text>
                ) : null}
              </View>
            ) : null}

            <View style={styles.privacyNote}>
              <Ionicons name="shield-checkmark-outline" size={17} color={COLORS.textMuted} />
              <Text style={styles.privacyText}>
                Tus sesiones se guardan en este navegador. Google y Spotify pueden pedirte iniciar
                sesión de nuevo cuando venza el acceso.
              </Text>
            </View>

            <TouchableOpacity
              style={styles.websiteLink}
              onPress={() => void Linking.openURL(PERSONAL_SITE_URL)}
              accessibilityRole="link"
              accessibilityLabel="Visitar la página de Jhohan Guadalupe"
            >
              <View style={styles.websiteIcon}>
                <Ionicons name="globe-outline" size={17} color={COLORS.cyan} />
              </View>
              <View style={styles.websiteCopy}>
                <Text style={styles.websiteLabel}>Mi página web</Text>
                <Text style={styles.websiteUrl}>jhohanguadalupe.pages.dev</Text>
              </View>
              <Ionicons name="open-outline" size={17} color={COLORS.textSecondary} />
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
    backgroundColor: 'rgba(2, 3, 10, 0.82)',
  },
  panel: {
    width: '100%',
    maxWidth: 590,
    maxHeight: '88%',
    overflow: 'hidden',
    borderRadius: 26,
    borderWidth: 1,
    borderColor: 'rgba(0, 240, 255, 0.20)',
    backgroundColor: '#0B0D17',
    shadowColor: '#000000',
    shadowOpacity: 0.42,
    shadowRadius: 28,
    shadowOffset: { width: 0, height: 18 },
    elevation: 18,
  },
  header: {
    paddingHorizontal: 23,
    paddingTop: 21,
    paddingBottom: 18,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
    backgroundColor: 'rgba(18, 21, 35, 0.92)',
  },
  headerCopy: { flex: 1, paddingRight: 16 },
  brandPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
    backgroundColor: 'rgba(0,240,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(0,240,255,0.13)',
  },
  brandDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: COLORS.cyan },
  eyebrow: { color: COLORS.cyan, fontSize: 9, fontWeight: '900', letterSpacing: 1.8 },
  title: { color: COLORS.text, fontSize: 25, fontWeight: '900', marginTop: 9 },
  subtitle: { color: COLORS.textSecondary, fontSize: 12, marginTop: 4 },
  closeButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  content: { padding: 18, gap: 12 },
  sectionHeading: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginBottom: 1,
  },
  sectionTitle: { color: COLORS.text, fontSize: 14, fontWeight: '800' },
  sectionHint: { color: COLORS.textMuted, fontSize: 11 },
  accountCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 13,
    borderRadius: 19,
    borderWidth: 1,
    backgroundColor: '#111321',
  },
  googleCard: { borderColor: 'rgba(255,255,255,0.10)' },
  spotifyCard: { borderColor: 'rgba(29,185,84,0.22)' },
  providerIcon: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  googleIcon: { backgroundColor: '#FFFFFF' },
  spotifyIcon: { backgroundColor: COLORS.green },
  accountDetails: { flex: 1, minWidth: 0 },
  nameLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 7 },
  providerName: { color: COLORS.text, fontWeight: '800', fontSize: 14 },
  accountName: { color: COLORS.textSecondary, fontSize: 11.5, marginTop: 5 },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 12,
  },
  connectedPill: { backgroundColor: 'rgba(29,185,84,0.12)' },
  disconnectedPill: { backgroundColor: 'rgba(255,255,255,0.06)' },
  statusDot: { width: 5, height: 5, borderRadius: 3 },
  connectedDot: { backgroundColor: COLORS.green },
  disconnectedDot: { backgroundColor: COLORS.textMuted },
  statusText: { fontSize: 9, fontWeight: '800' },
  connectedText: { color: '#6BE59A' },
  disconnectedText: { color: COLORS.textMuted },
  connectButtonWrap: { maxWidth: 120, alignItems: 'flex-end' },
  signOutButton: {
    minHeight: 36,
    paddingHorizontal: 10,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 5,
    backgroundColor: 'rgba(255,59,92,0.09)',
    borderWidth: 1,
    borderColor: 'rgba(255,59,92,0.15)',
  },
  signOutText: { color: COLORS.red, fontSize: 11, fontWeight: '800' },
  detailsToggle: {
    minHeight: 58,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: 'rgba(255,255,255,0.025)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  detailsIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: COLORS.cyanSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailsCopy: { flex: 1 },
  detailsTitle: { color: COLORS.text, fontWeight: '700', fontSize: 12 },
  detailsSubtitle: { color: COLORS.textMuted, fontSize: 10, marginTop: 3 },
  redirectCard: {
    marginTop: -5,
    padding: 14,
    gap: 8,
    borderRadius: 16,
    backgroundColor: '#080A12',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  redirectTitle: { color: COLORS.text, fontWeight: '800', fontSize: 12 },
  redirectUri: { color: COLORS.cyan, fontSize: 12 },
  helpText: { color: COLORS.textSecondary, fontSize: 11, lineHeight: 16 },
  privacyNote: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingHorizontal: 2, paddingVertical: 2 },
  privacyText: { flex: 1, color: COLORS.textMuted, fontSize: 10.5, lineHeight: 15 },
  websiteLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(0,240,255,0.14)',
    backgroundColor: 'rgba(0,240,255,0.045)',
  },
  websiteIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: 'rgba(0,240,255,0.09)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  websiteCopy: { flex: 1 },
  websiteLabel: { color: COLORS.text, fontSize: 11, fontWeight: '800' },
  websiteUrl: { color: COLORS.cyan, fontSize: 10, marginTop: 3 },
});
