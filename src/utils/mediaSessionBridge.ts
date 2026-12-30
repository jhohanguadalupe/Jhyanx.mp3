import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

export type ExternalMediaCommand = {
  action: 'seek' | 'next' | 'previous';
  value: number;
};

type ExpoAudioNativeBridge = {
  setExternalMediaTimeline?: (
    active: boolean,
    positionSeconds: number,
    durationSeconds: number,
    isPlaying: boolean
  ) => void;
  addListener?: (
    eventName: string,
    listener: (event: ExternalMediaCommand) => void
  ) => { remove: () => void };
};

export const EMBED_VISIBILITY_GUARD = `(function () {
  try {
    Object.defineProperty(document, 'hidden', { configurable: true, get: function () { return false; } });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: function () { return 'visible'; } });
    document.addEventListener('visibilitychange', function (e) {
      e.stopImmediatePropagation();
    }, true);
    window.addEventListener('visibilitychange', function (e) {
      e.stopImmediatePropagation();
    }, true);
  } catch (e) {}
})();`;

function getAudioNativeModule(): ExpoAudioNativeBridge | null {
  if (Platform.OS === 'web') return null;
  try {
    return requireOptionalNativeModule<ExpoAudioNativeBridge>('ExpoAudio');
  } catch {
    return null;
  }
}

export function syncExternalMediaTimeline(
  active: boolean,
  positionSeconds: number,
  durationSeconds: number,
  isPlaying: boolean
): void {
  if (Platform.OS === 'web') return;
  const mod = getAudioNativeModule();
  if (!mod?.setExternalMediaTimeline) return;
  try {
    const safePos = Number.isFinite(positionSeconds) && positionSeconds > 0 ? positionSeconds : 0;
    const safeDur = Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : 0;
    mod.setExternalMediaTimeline(active, safePos, safeDur, isPlaying);
  } catch {
    // Ignore when native module does not expose external timeline sync.
  }
}

export function subscribeExternalMediaCommands(
  listener: (command: ExternalMediaCommand) => void
): () => void {
  if (Platform.OS === 'web') return () => {};
  const mod = getAudioNativeModule();
  if (!mod?.addListener) return () => {};
  try {
    const sub = mod.addListener('externalMediaCommand', (event) => {
      if (event && typeof event.action === 'string') {
        listener(event);
      }
    });
    return () => {
      try {
        sub.remove();
      } catch {
        // Ignore cleanup errors.
      }
    };
  } catch {
    return () => {};
  }
}
