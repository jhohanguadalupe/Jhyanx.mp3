export type TrackSource = 'device' | 'imported' | 'url';

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  uri: string;
  mediaAssetId?: string;
  duration: number;
  artworkUri?: string;
  gradientColors: [string, string];
  source: TrackSource;
  addedAt: number;
}

export interface Playlist {
  id: string;
  name: string;
  trackIds: string[];
  createdAt: number;
}

export type RepeatMode = 'off' | 'all' | 'one';

export type OnlinePlatform = 'youtube' | 'spotify';

export interface OnlineBookmark {
  id: string;
  platform: OnlinePlatform;
  title: string;
  url: string;
  embedUrl: string;
  deepLinkUrl?: string;
  addedAt: number;
}

export type EqualizerPresetId =
  | 'normal'
  | 'bass_boost'
  | 'pop'
  | 'rock'
  | 'electronic'
  | 'vocal'
  | 'custom';

export interface EqualizerState {
  enabled: boolean;
  preset: EqualizerPresetId;
  bands: [number, number, number, number, number];
}

export interface LyricLine {
  timeSec: number | null;
  text: string;
}

export type SleepTimerMode = 'off' | 'minutes' | 'end_of_track';

export type MainTab = 'library' | 'playlists' | 'youtube' | 'spotify';
