import { IS_TV_EDITION } from '../config/tvMode';

export const INTERFACE_SCALE_MIN = 0.75;
export const INTERFACE_SCALE_MAX = 1.55;

export const INTERFACE_SIZE_PRESETS = {
  small: 0.82,
  medium: IS_TV_EDITION ? 0.92 : 1,
  large: 1.25,
} as const;

export type InterfaceSizePreset = keyof typeof INTERFACE_SIZE_PRESETS;

export function clampInterfaceScale(scale: number): number {
  return Math.min(INTERFACE_SCALE_MAX, Math.max(INTERFACE_SCALE_MIN, scale));
}

export function getInterfaceScale(preferences: {
  interfaceSize?: InterfaceSizePreset;
  interfaceScale?: number;
}): number {
  if (typeof preferences.interfaceScale === 'number' && Number.isFinite(preferences.interfaceScale)) {
    return clampInterfaceScale(preferences.interfaceScale);
  }
  const preset = preferences.interfaceSize;
  return preset === 'small' || preset === 'large' || preset === 'medium'
    ? INTERFACE_SIZE_PRESETS[preset]
    : INTERFACE_SIZE_PRESETS.medium;
}
