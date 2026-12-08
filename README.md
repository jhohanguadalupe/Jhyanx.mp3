# PulseBeat — Reproductor de Música Personal para Android

App móvil construida con **Expo (SDK 58) + React Native + TypeScript** con estética oscura y acentos neón.

## Funciones incluidas

- **Biblioteca local**: Escaneo de archivos de audio del teléfono (`expo-media-library`), importación manual de MP3/FLAC/M4A/WAV (`expo-document-picker`) y enlaces de audio directo.
- **Reproductor completo**: Carátulas neón, barra de progreso interactiva, aleatorio (*shuffle*), repetir (*off / all / 1*), reproducción en segundo plano y controles de pantalla de bloqueo configurados con `expo-audio`.
- **Playlists, Favoritos y Cola**: Crea playlists personalizadas, marca favoritas, administra la cola actual (*reproducir siguiente*, *agregar a cola*, *limpiar*).
- **Ecualizador y Audio**: Perfiles (`Normal`, `Bass Boost`, `Pop`, `Rock`, `Electrónica`, `Vocal`), bandas de 60Hz a 14kHz, control de volumen y velocidad (`0.75x` a `1.5x`). *(Nota: la ecualización por hardware a nivel de sistema en Android requiere añadir un módulo nativo DSP en compilaciones personalizadas).*
- **Letras**: Visor y editor por canción compatible con texto libre y formato sincronizado `.lrc` (`[mm:ss.xx]`).
- **Temporizador de apagado**: Pausa automática en 5–60 min o al terminar la canción actual.
- **Hub YouTube & Spotify**: Guarda tus enlaces favoritos y reprodúcelos dentro del reproductor oficial embebido o ábrelos directo en su app.

## Cómo probarla ya en tu Android (Expo Go)

1. Instala **Expo Go** desde Google Play Store en tu celular Android (conecta tu PC y celular al mismo Wi-Fi).
2. En PowerShell dentro de `pulsebeat-player`:
   ```powershell
   npx.cmd expo start
   ```
3. Escanea el código QR con la app **Expo Go**.

## Cómo generar tu archivo `.apk` instalable (sin Android Studio)

1. Crea una cuenta gratuita en [expo.dev](https://expo.dev).
2. Inicia sesión y compila el APK en la nube con `eas.json` (ya configurado con `buildType: "apk"`):
   ```powershell
   npx.cmd eas-cli login
   npx.cmd eas-cli build -p android --profile preview
   ```
3. Al finalizar, Expo te dará un enlace/QR para descargar e instalar el `.apk` directamente en tu celular. En el APK compilado también quedan activos los controles nativos de notificación y pantalla de bloqueo en segundo plano.

## Versión web independiente para Cloudflare Pages

La web tiene una interfaz aparte centrada en YouTube y Spotify. No muestra la biblioteca ni las listas locales del celular. Consulta [README_CLOUDFLARE.md](./README_CLOUDFLARE.md) para publicarla en un proyecto de Cloudflare Pages con su propio enlace.
