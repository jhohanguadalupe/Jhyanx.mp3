import React from 'react';
import {
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { COLORS } from '../theme/colors';

export function WebAccountModal() {
  const {
    googleWebClientId,
    googleAccessToken,
    googleProfile,
    signOutGoogle,
    spotifyAccessToken,
    spotifyProfile,
    signOutSpotify,
    isAccountModalOpen,
    closeAccountModal,
    redirectUriPreview,
  } = useAuth();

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
            <View>
              <Text style={styles.eyebrow}>JHYANX WEB</Text>
              <Text style={styles.title}>Cuentas</Text>
            </View>
            <TouchableOpacity
              onPress={closeAccountModal}
              style={styles.closeButton}
              accessibilityRole="button"
              accessibilityLabel="Cerrar cuentas"
            >
              <Ionicons name="close" size={23} color={COLORS.text} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={styles.content}>
            <View style={styles.accountCard}>
              <View style={[styles.providerIcon, { backgroundColor: '#FF3B5C22' }]}>
                <Ionicons name="logo-youtube" size={20} color={COLORS.red} />
              </View>
              <View style={styles.accountDetails}>
                <Text style={styles.providerName}>Google / YouTube</Text>
                <Text style={styles.accountName} numberOfLines={1}>
                  {googleAccessToken
                    ? googleProfile?.email || googleProfile?.name || 'Conectado'
                    : googleWebClientId
                      ? 'No conectado'
                      : 'Falta configurar Google para web'}
                </Text>
              </View>
              {googleAccessToken ? (
                <TouchableOpacity onPress={() => void signOutGoogle()} accessibilityRole="button">
                  <Text style={styles.disconnect}>Salir</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            <View style={styles.accountCard}>
              <View style={[styles.providerIcon, { backgroundColor: '#1DB95422' }]}>
                <Ionicons name="disc" size={20} color={COLORS.green} />
              </View>
              <View style={styles.accountDetails}>
                <Text style={styles.providerName}>Spotify</Text>
                <Text style={styles.accountName} numberOfLines={1}>
                  {spotifyAccessToken
                    ? spotifyProfile?.displayName || 'Conectado'
                    : 'No conectado'}
                </Text>
              </View>
              {spotifyAccessToken ? (
                <TouchableOpacity onPress={() => void signOutSpotify()} accessibilityRole="button">
                  <Text style={styles.disconnect}>Salir</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {googleProfile?.picture ? (
              <Image source={{ uri: googleProfile.picture }} style={styles.avatar} />
            ) : null}

            <View style={styles.redirectCard}>
              <Text style={styles.redirectTitle}>Dominio para configurar OAuth</Text>
              <Text selectable style={styles.redirectUri}>
                {redirectUriPreview}
              </Text>
              <Text style={styles.helpText}>
                Esta es la URI de redirección que usa el inicio de sesión. Cópiala exactamente en
                Google Cloud → OAuth Client (Web) → URIs de redirección autorizados. Agrega también
                el mismo valor a Orígenes de JavaScript autorizados.
              </Text>
              <Text style={styles.helpText}>
                Para Spotify, agrega este mismo valor en Spotify Dashboard → Redirect URIs. En
                local se verá como http://127.0.0.1:5500; publicada, será la URL pages.dev.
              </Text>
              {!googleWebClientId ? (
                <Text style={styles.helpText}>
                  Configura un Client ID web para Google antes de iniciar sesión.
                </Text>
              ) : (
                <Text style={styles.helpText}>
                  Google ya tiene un Client ID web configurado. Si el acceso se rechaza, agrega
                  este dominio a los orígenes autorizados de Google y verifica que YouTube Data API
                  esté habilitada para ese proyecto.
                </Text>
              )}
            </View>

            <Text style={styles.privacyNote}>
              Esta web guarda tus sesiones en este navegador. La música local y las preferencias
              privadas de la app siguen en tu celular. Google o Spotify pueden pedirte iniciar
              sesión otra vez cuando venza el acceso.
            </Text>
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
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
  },
  panel: {
    width: '100%',
    maxWidth: 560,
    maxHeight: '88%',
    overflow: 'hidden',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.bgElevated,
  },
  header: {
    paddingHorizontal: 22,
    paddingTop: 20,
    paddingBottom: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  eyebrow: { color: COLORS.cyan, fontSize: 11, fontWeight: '800', letterSpacing: 2 },
  title: { color: COLORS.text, fontSize: 24, fontWeight: '800', marginTop: 3 },
  closeButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.glassLight,
  },
  content: { padding: 18, gap: 12 },
  accountCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  providerIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  accountDetails: { flex: 1, minWidth: 0 },
  providerName: { color: COLORS.text, fontWeight: '700', fontSize: 15 },
  accountName: { color: COLORS.textSecondary, fontSize: 13, marginTop: 3 },
  disconnect: { color: COLORS.red, fontWeight: '700', padding: 8 },
  avatar: { width: 44, height: 44, borderRadius: 22, alignSelf: 'flex-end' },
  redirectCard: {
    marginTop: 3,
    padding: 15,
    gap: 8,
    borderRadius: 17,
    backgroundColor: '#080A12',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  redirectTitle: { color: COLORS.text, fontWeight: '700', fontSize: 14 },
  redirectUri: { color: COLORS.cyan, fontSize: 13 },
  helpText: { color: COLORS.textSecondary, fontSize: 12, lineHeight: 18 },
  privacyNote: { color: COLORS.textMuted, fontSize: 12, lineHeight: 18, paddingHorizontal: 2 },
});
