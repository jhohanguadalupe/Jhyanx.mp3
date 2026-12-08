/**
 * Client IDs públicos integrados en la app (NO pongas aquí ningún Client Secret).
 * Cuando completes estos valores antes de compilar el APK con EAS,
 * cualquier usuario que instale la app podrá tocar "Iniciar sesión con Google"
 * directamente sin tener que configurar claves manualmente.
 */
export const OAUTH_DEFAULTS = {
  googleWebClientId:
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ||
    '697423680053-o5hdgsb472b2rihsnms5jsp99tl65vqi.apps.googleusercontent.com',
  googleAndroidClientId:
    '697423680053-dgvhdmd2q8ed0v99j9sjsdhtdmsa17jt.apps.googleusercontent.com',
  spotifyClientId:
    process.env.EXPO_PUBLIC_SPOTIFY_CLIENT_ID || 'b2a08eac09364af0aae89bf8859dd7d0',
};
