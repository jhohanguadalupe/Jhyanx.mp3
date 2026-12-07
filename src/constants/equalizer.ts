import type { EqualizerPresetId } from '../types/music';

export const EQ_BAND_LABELS = ['60Hz', '230Hz', '910Hz', '3.6kHz', '14kHz'] as const;

export interface EqualizerPreset {
  id: EqualizerPresetId;
  label: string;
  bands: [number, number, number, number, number];
}

export const EQUALIZER_PRESETS: EqualizerPreset[] = [
  { id: 'normal', label: 'Normal', bands: [0, 0, 0, 0, 0] },
  { id: 'bass_boost', label: 'Bass Boost', bands: [8, 5, 0, -1, 1] },
  { id: 'pop', label: 'Pop', bands: [-1, 3, 5, 3, -1] },
  { id: 'rock', label: 'Rock', bands: [5, 3, -2, 4, 6] },
  { id: 'electronic', label: 'Electrónica', bands: [6, 4, 1, 5, 7] },
  { id: 'vocal', label: 'Vocal', bands: [-3, 1, 6, 4, 1] },
];
