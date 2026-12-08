# Jhyanx Web en Cloudflare Pages

Esta publicación es un sitio aparte de `jhohanguadalupe.pages.dev` y del APK. Conserva la reproducción en el navegador con los reproductores oficiales de YouTube y Spotify; la interfaz web no muestra la biblioteca ni las listas locales del teléfono.

## Publicar con un enlace propio

1. En Cloudflare, crea un proyecto nuevo de **Workers & Pages → Pages** para esta versión.
2. Para conectarlo a Git, selecciona el repositorio `Jhyanx.mp3` y la rama que contiene estos cambios. Configura:
   - **Build command:** `npm run build:web`
   - **Build output directory:** `dist`
   - **Root directory:** `/`
3. Para una carga manual, ejecuta `npm ci` y luego `npm run build:web`; sube el contenido de `dist` al proyecto nuevo de Pages.
4. Cloudflare asignará una dirección propia `*.pages.dev`. El sitio mostrará esa dirección en **Cuenta → Dominio para configurar OAuth**.

## Inicio de sesión

- La web usa el Client ID público del cliente Web de Google Cloud configurado para Jhyanx.mp3. Si Google rechaza el acceso, añade el origen y la URI de redirección exactos que muestra **Cuenta** a ese cliente OAuth y confirma que YouTube Data API esté habilitada en el proyecto de Google Cloud.
- Si deseas usar otro cliente web, define `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` en Cloudflare Pages antes de compilar. No pongas secretos de OAuth en el navegador.
- Añade la URI de redirección que muestra **Cuenta** al cliente de Spotify en Spotify Developer Dashboard. Si usas otro Client ID, puedes definir `EXPO_PUBLIC_SPOTIFY_CLIENT_ID` y volver a desplegar.
- Puedes probar y reproducir los embeds oficiales sin iniciar sesión. Para playlists y preferencias personales, inicia sesión con la cuenta correspondiente.

## Qué datos se comparten

Al iniciar sesión, YouTube y Spotify muestran los datos que ya tienen asociados a esas cuentas. Los enlaces guardados, sesiones del navegador y preferencias internas de la app siguen separados entre dispositivos porque actualmente la app los guarda localmente; esta versión web no añade un servidor o una base de datos compartida. Los proveedores pueden pedir que vuelvas a iniciar sesión cuando venza el acceso. La biblioteca de archivos de audio continúa siendo exclusiva del celular.
