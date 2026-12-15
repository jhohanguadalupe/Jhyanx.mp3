export type AccentThemeId =
  | 'cyan'
  | 'violet'
  | 'magenta'
  | 'emerald'
  | 'gold'
  | 'crimson'
  | 'blue'
  | 'orange';

export const ACCENT_THEMES: { id: AccentThemeId; label: string; color: string }[] = [
  { id: 'cyan', label: 'Cyber Cyan', color: '#00F0FF' },
  { id: 'violet', label: 'Violeta', color: '#A855F7' },
  { id: 'magenta', label: 'Neon Magenta', color: '#FF2E93' },
  { id: 'emerald', label: 'Esmeralda', color: '#22C55E' },
  { id: 'gold', label: 'Dorado', color: '#FACC15' },
  { id: 'crimson', label: 'YT Carmesí', color: '#FF3B5C' },
  { id: 'blue', label: 'Azul Eléctrico', color: '#3B82F6' },
  { id: 'orange', label: 'Naranja Neón', color: '#F97316' },
];

export type AccentMode = 'loop' | 'static';

export type UiSize = 'compact' | 'normal' | 'large';

export interface AppPreferences {
  accentMode: AccentMode;
  accentId: AccentThemeId;
  customDisplayName: string;
  showGreeting: boolean;
  defaultPlaybackRate: number;
  uiSize: UiSize;
}

export const DEFAULT_APP_PREFS: AppPreferences = {
  accentMode: 'loop',
  accentId: 'cyan',
  customDisplayName: '',
  showGreeting: true,
  defaultPlaybackRate: 1.0,
  uiSize: 'normal',
};

export function lerpHexColor(hexA: string, hexB: string, t: number): string {
  const a = parseInt(hexA.replace('#', ''), 16);
  const b = parseInt(hexB.replace('#', ''), 16);
  const rA = (a >> 16) & 255;
  const gA = (a >> 8) & 255;
  const bA = a & 255;
  const rB = (b >> 16) & 255;
  const gB = (b >> 8) & 255;
  const bB = b & 255;
  const r = Math.round(rA + (rB - rA) * t);
  const g = Math.round(gA + (gB - gA) * t);
  const bl = Math.round(bA + (bB - bA) * t);
  const toHex = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(bl)}`.toUpperCase();
}

export function applyAccentCssVariables(accent: string, secondary: string): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement.style;
  root.setProperty('--accent', accent);
  root.setProperty('--accent-secondary', secondary);
  root.setProperty('--accent-12', `${accent}12`);
  root.setProperty('--accent-16', `${accent}16`);
  root.setProperty('--accent-1a', `${accent}1A`);
  root.setProperty('--accent-22', `${accent}22`);
  root.setProperty('--accent-24', `${accent}24`);
  root.setProperty('--accent-26', `${accent}26`);
  root.setProperty('--accent-2c', `${accent}2C`);
  root.setProperty('--accent-38', `${accent}38`);
  root.setProperty('--accent-44', `${accent}44`);
  root.setProperty('--accent-4a', `${accent}4A`);
  root.setProperty('--accent-55', `${accent}55`);
  root.setProperty('--accent-66', `${accent}66`);
  root.setProperty('--accent-aa', `${accent}AA`);
  root.setProperty('--accent-secondary-0c', `${secondary}0C`);
}
