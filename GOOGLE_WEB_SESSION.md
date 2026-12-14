# Sesión persistente de Google en la web

La sesión del navegador usa OAuth de código de autorización. El refresh token se sella en una cookie `HttpOnly`, `Secure` y `SameSite=Lax`; el código del navegador solo recibe tokens de acceso de corta duración. No guardes el client secret ni la clave de cifrado en Git o en el código de la app.

## Configuración de Google Cloud

En el cliente OAuth de tipo **Aplicación web**, agrega:

- Origen autorizado de JavaScript: `https://jhyanxmp3.pages.dev`
- URI de redirección autorizada: `https://jhyanxmp3.pages.dev/api/auth/google/callback`

La cuenta OAuth debe permitir usuarios externos en producción para que Google pueda mantener refresh tokens de larga duración. El usuario puede revocar el permiso en cualquier momento.

## Secretos de Cloudflare Pages

En `Workers & Pages → jhyanxmp3 → Settings → Variables and Secrets`, configura en producción:

- `GOOGLE_CLIENT_SECRET`: secreto del cliente OAuth web de Google.
- `GOOGLE_SESSION_ENCRYPTION_KEY`: una clave aleatoria privada de al menos 32 caracteres.

Opcionalmente configura variables:

- `GOOGLE_WEB_CLIENT_ID`: Client ID web. Si se omite, se usa el Client ID web integrado en `src/config/oauthDefaults.ts`.
- `GOOGLE_REDIRECT_URI`: normalmente `https://jhyanxmp3.pages.dev/api/auth/google/callback`.

La interfaz detecta si esos secretos están configurados. Mientras falten, mantiene disponible el inicio de sesión web anterior.
