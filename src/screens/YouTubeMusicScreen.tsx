import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ActivityIndicator,
  AppState,
  Alert,
  BackHandler,
  Image,
  Linking,
  Modal,
  Platform,
  Share,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
  DeviceEventEmitter,
  findNodeHandle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { WebView } from 'react-native-webview';
import { AccountAvatarButton } from '../components/AccountAvatarButton';
import { GoogleSignInButton } from '../components/OAuthButtons';
import { TvQrLoginPanel } from '../components/TvQrLoginPanel';
import { InterfaceScaleContext, InterfaceScaledText as Text } from '../components/InterfaceScale';
import { IS_TV_EDITION } from '../config/tvMode';
import { useAuth } from '../context/AuthContext';
import { usePlayer } from '../context/PlayerContext';
import {
  createListeningSessionId,
  LISTENING_PLAY_THRESHOLD_MS,
  loadListeningSessions,
  saveListeningSessions,
  upsertListeningSession,
  type ListeningSessionRecord,
} from '../services/listeningStats';
import { syncYouTubeListeningSummary } from '../services/youtubeSummarySync';
import { getInterfaceScale } from '../utils/interfaceScale';
import {
  EMBED_VISIBILITY_GUARD,
  subscribeExternalMediaCommands,
  syncExternalMediaTimeline,
} from '../utils/mediaSessionBridge';
import {
  fetchYouTubeArtistCatalogPages,
  fetchYouTubeArtistMusicPage,
  fetchYouTubePlaylistVideos,
  fetchYouTubeVideoRating,
  filterYouTubeArtistSongs,
  filterYouTubeMusicSongs,
  isYouTubeShortVideo,
  isYouTubeMusicSubscription,
  searchYouTubeMusic,
  rateYouTubeVideo,
  subscribeToYouTubeChannel,
  unsubscribeFromYouTubeChannel,
  type YouTubePlaylistItem,
  type YouTubeSubscriptionItem,
  type YouTubeVideoItem,
  type YouTubeVideoRating,
} from '../services/youtubeApi';
import { COLORS } from '../theme/colors';

const UntypedWebView: any = WebView;

const APP_REFERER_ORIGIN = 'https://com.pulsebeat.personalplayer';
const YOUTUBE_PLAYBACK_STORAGE_KEY = 'pulsebeat.youtube.playback.v1';
const YOUTUBE_PLAYLIST_ITEMS_CACHE_PREFIX = '@jhyanx/youtube/playlist_items_v1_';
const YOUTUBE_SUMMARY_DRIVE_SCOPE_PREFIX = '@jhyanx/youtube_summary_drive_scope_v1_';
const YOUTUBE_TASTE_ADDITIONS_STORAGE_PREFIX = '@jhyanx/youtube/taste_additions_v1_';
const YOUTUBE_ARTIST_MIX_STORAGE_PREFIX = '@jhyanx/youtube/artist_mix_v1_';

// Android phones: opt-in background controls keep the official YouTube
// embed alive while a silent native player exposes lock-screen controls.
const YOUTUBE_BACKGROUND_SILENCE = require('../../assets/silence.wav');
const YOUTUBE_BRAND_LOGO = require('../../assets/youtube-header-logo.jpg');

function getContrastAccentColor(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '#00E5FF';
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return '#00E5FF';
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  const shiftedH = (h + 165) % 360;
  const s = 0.85;
  const l = 0.60;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((shiftedH / 60) % 2) - 1));
  const m = l - c / 2;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (shiftedH < 60) [r1, g1, b1] = [c, x, 0];
  else if (shiftedH < 120) [r1, g1, b1] = [x, c, 0];
  else if (shiftedH < 180) [r1, g1, b1] = [0, c, x];
  else if (shiftedH < 240) [r1, g1, b1] = [0, x, c];
  else if (shiftedH < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];
  const toHex = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r1)}${toHex(g1)}${toHex(b1)}`;
}

function formatPlaybackTime(seconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const minutes = Math.floor(safeSeconds / 60);
  const remainder = safeSeconds % 60;
  return `${minutes}:${String(remainder).padStart(2, '0')}`;
}

function extractEmbedVideoId(embedUrl: string): string | null {
  const match = embedUrl.match(/\/embed\/([A-Za-z0-9_-]{11})(?:[?/#]|$)/);
  return match ? match[1] : null;
}

type YtMoodFilter = 'home' | 'likes' | 'playlists' | 'channels' | 'saved';
type ArtistSortOrder = 'popular' | 'newest' | 'oldest';
type MobileWebMusicMode = 'tastes' | 'artistMix' | 'individual' | 'search';
type TvYouTubeListKey = 'search' | 'playlist' | 'playlists' | 'channels' | 'mix' | 'likes' | 'saved';

const YOUTUBE_WEB_VIEW_STORAGE_KEY = '@jhyanx/youtube/web_view_v1';

interface PersistedYouTubeWebView {
  filter: YtMoodFilter;
  mode: Exclude<MobileWebMusicMode, 'search'>;
  selectedPlaylistId: string | null;
}

function readPersistedYouTubeWebView(): PersistedYouTubeWebView {
  const fallback: PersistedYouTubeWebView = {
    filter: 'home',
    mode: 'tastes',
    selectedPlaylistId: null,
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(YOUTUBE_WEB_VIEW_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fallback;
    const saved = parsed as Record<string, unknown>;
    const filter: YtMoodFilter =
      saved.filter === 'likes' || saved.filter === 'playlists' || saved.filter === 'channels' || saved.filter === 'saved'
        ? saved.filter
        : 'home';
    const mode: PersistedYouTubeWebView['mode'] =
      saved.mode === 'artistMix' || saved.mode === 'individual' ? saved.mode : 'tastes';
    return {
      filter,
      mode,
      selectedPlaylistId: typeof saved.selectedPlaylistId === 'string' ? saved.selectedPlaylistId : null,
    };
  } catch {
    return fallback;
  }
}

const TV_YOUTUBE_BATCH_SIZE = 12;

interface ActivePlayerMedia {
  id: string;
  title: string;
  subtitle: string;
  channelId?: string;
  embedUrl: string;
  url: string;
  thumbnailUrl?: string;
  durationSeconds?: number;
  autoPlay?: boolean;
  startAtSeconds?: number;
}

interface YouTubePlaybackViewContext {
  filter: YtMoodFilter;
  mode: MobileWebMusicMode;
  playlistId: string | null;
  artist: YouTubeSubscriptionItem | null;
  isArtistResultView: boolean;
  searchQuery: string;
}

function buildPlayableEmbedUrl(
  embedUrl: string,
  autoPlay: boolean,
  origin: string,
  startAtSeconds = 0
): string {
  const baseNormalized = embedUrl.replace(
    'https://www.youtube-nocookie.com/',
    'https://www.youtube.com/'
  );
  const [basePath, rawQuery = ''] = baseNormalized.split('?');
  const params = new URLSearchParams(rawQuery);
  // Playlist playback is controlled by the app queue, not YouTube's internal
  // playlist player. Remove stale list params from cached/older video records.
  params.delete('list');
  params.set('playsinline', '1');
  params.set('rel', '0');
  params.set('enablejsapi', '1');
  params.set('cc_load_policy', '0');
  if (IS_TV_EDITION) {
    params.set('vq', 'hd720');
  }
  params.set('origin', origin);
  if (autoPlay) {
    params.set('autoplay', '1');
  } else {
    params.delete('autoplay');
  }
  if (Number.isFinite(startAtSeconds) && startAtSeconds > 0) {
    params.set('start', String(Math.floor(startAtSeconds)));
  } else {
    params.delete('start');
  }
  return `${basePath}?${params.toString()}`;
}

function videosToMediaQueue(videos: YouTubeVideoItem[]): ActivePlayerMedia[] {
  return videos.filter((video) => !isYouTubeShortVideo(video)).map((v) => ({
    id: v.id,
    title: v.title,
    subtitle: v.channelTitle,
    channelId: v.channelId,
    embedUrl: v.embedUrl,
    url: v.url,
    thumbnailUrl: v.thumbnailUrl,
    durationSeconds: v.durationSeconds,
  }));
}

function mediaQueueToVideos(queue: ActivePlayerMedia[]): YouTubeVideoItem[] {
  return queue.map((item) => ({
    id: item.id,
    title: item.title,
    channelTitle: item.subtitle || 'YouTube',
    channelId: item.channelId,
    isMusic: true,
    thumbnailUrl: item.thumbnailUrl || '',
    durationSeconds: item.durationSeconds,
    embedUrl: item.embedUrl,
    url: item.url,
  }));
}

function isYouTubePlaybackViewContext(value: unknown): value is YouTubePlaybackViewContext {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const context = value as Partial<YouTubePlaybackViewContext>;
  const validFilter = ['home', 'likes', 'playlists', 'channels', 'saved'].includes(String(context.filter));
  const validMode = ['tastes', 'artistMix', 'individual', 'search'].includes(String(context.mode));
  return validFilter && validMode &&
    (context.playlistId === null || typeof context.playlistId === 'string') &&
    (context.artist === null || Boolean(context.artist && typeof context.artist.id === 'string' && typeof context.artist.title === 'string')) &&
    typeof context.isArtistResultView === 'boolean' &&
    typeof context.searchQuery === 'string';
}

function shuffleVideos(videos: YouTubeVideoItem[]): YouTubeVideoItem[] {
  const shuffled = [...videos];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

function rotateArtistMixFromPool(
  pool: YouTubeVideoItem[],
  rounds: string[][] = [],
  maxSize = 120
): { videos: YouTubeVideoItem[]; nextRounds: string[][] } {
  if (pool.length === 0) return { videos: [], nextRounds: rounds.slice(0, 2) };
  const lastRound = new Set(rounds[0] || []);
  const prevRound = new Set(rounds[1] || []);

  // 1. Fresh tracks not in the last 2 mixes
  const fresh = shuffleVideos(
    pool.filter((video) => !lastRound.has(video.id) && !prevRound.has(video.id))
  );
  // 2. Tracks from 2+ mixes ago (in prevRound only, not lastRound)
  const returning = shuffleVideos(
    pool.filter((video) => !lastRound.has(video.id) && prevRound.has(video.id))
  );
  // 3. Tracks from the immediate last mix (only used if the catalog is smaller than targetCount)
  const recent = shuffleVideos(pool.filter((video) => lastRound.has(video.id)));

  // For small catalogs (e.g. 1-2 artists), pick ~75% of the pool (at least 15) so each remix rotates meaningfully.
  const targetCount =
    pool.length <= maxSize
      ? Math.min(pool.length, Math.max(Math.min(pool.length, 15), Math.ceil(pool.length * 0.75)))
      : maxSize;

  const picked = [...fresh, ...returning, ...recent].slice(0, targetCount);
  const nextRounds = [picked.map((video) => video.id), ...rounds].slice(0, 2);
  return { videos: picked, nextRounds };
}

function isYouTubeVideoItem(value: unknown): value is YouTubeVideoItem {
  if (!value || typeof value !== 'object') return false;
  const video = value as Partial<YouTubeVideoItem>;
  return typeof video.id === 'string' &&
    typeof video.title === 'string' &&
    typeof video.channelTitle === 'string' &&
    typeof video.thumbnailUrl === 'string' &&
    typeof video.url === 'string' &&
    typeof video.embedUrl === 'string';
}

function mergeYouTubeVideosById(...lists: YouTubeVideoItem[][]): YouTubeVideoItem[] {
  const seen = new Set<string>();
  const merged: YouTubeVideoItem[] = [];
  for (const list of lists) {
    for (const video of list) {
      if (!video?.id || isYouTubeShortVideo(video) || seen.has(video.id)) continue;
      seen.add(video.id);
      merged.push(video);
    }
  }
  return merged;
}

function buildYouTubeEmbedHtml(
  embedUrl: string,
  autoPlay: boolean,
  startAtSeconds = 0
): string {
  const normalized = buildPlayableEmbedUrl(
    embedUrl,
    autoPlay,
    APP_REFERER_ORIGIN,
    startAtSeconds
  );
  const safeUrl = normalized.replace(/"/g, '&quot;');
  return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0">
  <script>${EMBED_VISIBILITY_GUARD}</script>
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #000; overflow: hidden; }
    ${IS_TV_EDITION
      ? 'iframe { width: 100%; height: 100%; border: 0; }'
      : `/* Scale the YouTube chrome down proportionally while keeping the video filling its viewport. */
    iframe {
      position: absolute;
      left: 50%;
      top: 50%;
      width: 125%;
      height: 125%;
      border: 0;
      transform: translate(-50%, -50%) scale(0.8);
      transform-origin: center center;
    }`}
  </style>
</head>
<body>
  <iframe
    id="ytplayer"
    src="${safeUrl}"
    referrerpolicy="strict-origin-when-cross-origin"
    allow="autoplay; accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
    allowfullscreen>
  </iframe>
  <script>
    (function () {
      var iframe = document.getElementById('ytplayer');
      var ack = false;
      var endedSent = false;
      var shouldAutoPlay = ${autoPlay ? 'true' : 'false'};

      function sendCmd(payload) {
        if (iframe && iframe.contentWindow) {
          iframe.contentWindow.postMessage(JSON.stringify(payload), '*');
        }
      }

      function registerWidget() {
        sendCmd({ event: 'listening', id: 1, channel: 'widget' });
        sendCmd({ event: 'command', func: 'addEventListener', args: ['onStateChange'] });
      }

      var timer = setInterval(function () {
        if (ack) { clearInterval(timer); return; }
        registerWidget();
      }, 350);
      setTimeout(function () { clearInterval(timer); }, 10000);

      if (iframe) {
        iframe.addEventListener('load', registerWidget);
      }

      window.addEventListener('message', function (ev) {
        if (typeof ev.data !== 'string') return;
        try {
          var d = JSON.parse(ev.data);
          if (d && (d.event === 'initialDelivery' || d.event === 'infoDelivery' || d.event === 'onReady')) {
            ack = true;
            clearInterval(timer);
            if (d.event === 'onReady') {
              ${IS_TV_EDITION ? "sendCmd({ event: 'command', func: 'setPlaybackQuality', args: ['hd720'] });" : ''}
              if (shouldAutoPlay) {
                sendCmd({ event: 'command', func: 'playVideo', args: [] });
              }
            }
          }
          var isEnded =
            (d && d.event === 'onStateChange' && d.info === 0) ||
            (d && d.event === 'infoDelivery' && d.info && d.info.playerState === 0);
          var playerState = d && d.event === 'onStateChange'
            ? d.info
            : d && d.event === 'infoDelivery' && d.info
              ? d.info.playerState
              : null;
          if (playerState === 1) { endedSent = false; }
          if (typeof playerState === 'number' && window.ReactNativeWebView) {
            window.ReactNativeWebView.postMessage('YT_STATE:' + playerState);
          }
          if (d && d.event === 'infoDelivery' && d.info &&
              typeof d.info.currentTime === 'number' && window.ReactNativeWebView) {
            window.ReactNativeWebView.postMessage('YT_TIME:' + d.info.currentTime + ':' + (Number(d.info.duration) || 0));
          }
          if (isEnded && !endedSent) {
            endedSent = true;
            if (window.ReactNativeWebView) {
              window.ReactNativeWebView.postMessage('YT_ENDED');
            }
          }
        } catch (e) {}
      });
    })();
  </script>
</body>
</html>`;
}

export function YouTubeMusicScreen({
  compact = false,
  isVisible = true,
}: {
  compact?: boolean;
  isVisible?: boolean;
}) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const tvVideoWidth = Math.min(windowWidth - 32, windowHeight * 0.74 * (16 / 9));
  const tvVideoHeight = tvVideoWidth * (9 / 16);
  const isTvEdition = IS_TV_EDITION || Platform.isTV;
  const isDesktopWeb = (Platform.OS === 'web' && windowWidth >= 900) || isTvEdition;
  const isMobileWeb = Platform.OS === 'web' && windowWidth < 1000 && !isTvEdition;
  const isAppPhone = Platform.OS !== 'web' && !isTvEdition;
  const isPhoneExperience = isMobileWeb || isAppPhone;
  const [initialWebViewState] = useState(readPersistedYouTubeWebView);

  const {
    accentColor,
    appPrefs,
    googleAccessToken,
    googleProfile,
    youtubeLikedVideos,
    youtubeRecommended,
    youtubePlaylists,
    youtubeSubscriptions,
    hiddenYouTubeChannelIds,
    hiddenYouTubeChannelsLoaded,
    hiddenYouTubePlaylistIds,
    hiddenYouTubePlaylistsLoaded,
    youtubeChannelOrderIds,
    youtubeChannelOrderLoaded,
    isAccountModalOpen,
    youtubePlaylistSortMode,
    setYouTubePlaylistSortMode,
    setYouTubeChannelHidden,
    setYouTubePlaylistHidden,
    youtubeLoading,
    youtubeMixLoading,
    youtubeError,
    getValidGoogleAccessToken,
    refreshYouTubeMix,
    refreshYouTubePreferences,
    recordYouTubeSeed,
    openAccountModal,
  } = useAuth();

  const interfaceSizeScale = getInterfaceScale(appPrefs);

  const {
    onlineBookmarks,
    addOnlineBookmark,
    removeOnlineBookmark,
    pauseForExternalPlayback,
  } = usePlayer();

  const youtubeBookmarks = useMemo(
    () => onlineBookmarks.filter((b) => b.platform === 'youtube' && !isYouTubeShortVideo({ title: b.title, url: b.url })),
    [onlineBookmarks]
  );

  const youtubeMusicLikes = useMemo(
    () => youtubeLikedVideos.filter((v) => v.isMusic && !isYouTubeShortVideo(v)),
    [youtubeLikedVideos]
  );

  const [selectedPlaylist, setSelectedPlaylist] = useState<YouTubePlaylistItem | null>(
    null
  );
  const [pendingPlaylistRestore, setPendingPlaylistRestore] = useState<{
    storageKey: string;
    id: string;
  } | null>(() => initialWebViewState.selectedPlaylistId
    ? { storageKey: YOUTUBE_WEB_VIEW_STORAGE_KEY, id: initialWebViewState.selectedPlaylistId }
    : null);
  const [playlistVideos, setPlaylistVideos] = useState<YouTubeVideoItem[]>([]);
  const playlistItemsCacheKey = `${YOUTUBE_PLAYLIST_ITEMS_CACHE_PREFIX}${googleProfile?.id || 'guest'}`;
  const [isPlaylistSectionExpanded, setIsPlaylistSectionExpanded] = useState(true);
  const [isArtistMixPickerOpen, setIsArtistMixPickerOpen] = useState(false);
  const artistMixSelectionStorageKey = `pulsebeat.youtube.artistMix.selection.v1.${googleProfile?.id || 'guest'}`;
  const artistMixStorageKey = `${YOUTUBE_ARTIST_MIX_STORAGE_PREFIX}${googleProfile?.id || 'guest'}`;
  const tasteAdditionsStorageKey = `${YOUTUBE_TASTE_ADDITIONS_STORAGE_PREFIX}${googleProfile?.id || 'guest'}`;
  const [artistMixCacheReadyKey, setArtistMixCacheReadyKey] = useState<string | null>(null);
  const [storedArtistSelection, setStoredArtistSelection] = useState<{
    storageKey: string;
    ids: string[];
  } | null>(null);
  const selectedArtistIds = storedArtistSelection?.storageKey === artistMixSelectionStorageKey
    ? storedArtistSelection.ids
    : [];
  const [artistMixSnapshot, setArtistMixSnapshot] = useState<{
    storageKey: string;
    videos: YouTubeVideoItem[];
    pool: YouTubeVideoItem[];
    rounds: string[][];
    channelNames: string;
  } | null>(null);
  const artistMixVideos = useMemo(
    () => artistMixSnapshot?.storageKey === artistMixStorageKey ? artistMixSnapshot.videos : [],
    [artistMixSnapshot, artistMixStorageKey]
  );
  const artistMixPool = useMemo(
    () => artistMixSnapshot?.storageKey === artistMixStorageKey ? artistMixSnapshot.pool : [],
    [artistMixSnapshot, artistMixStorageKey]
  );
  const artistMixRounds = useMemo(
    () => artistMixSnapshot?.storageKey === artistMixStorageKey ? artistMixSnapshot.rounds : [],
    [artistMixSnapshot, artistMixStorageKey]
  );
  const artistMixChannelNames = artistMixSnapshot?.storageKey === artistMixStorageKey ? artistMixSnapshot.channelNames : '';
  const setArtistMixVideos = useCallback((videos: YouTubeVideoItem[]) => {
    setArtistMixSnapshot((current) => ({
      storageKey: artistMixStorageKey,
      videos,
      pool: current?.storageKey === artistMixStorageKey ? current.pool : videos,
      rounds: current?.storageKey === artistMixStorageKey ? current.rounds : [],
      channelNames: current?.storageKey === artistMixStorageKey ? current.channelNames : '',
    }));
  }, [artistMixStorageKey]);
  const setArtistMixChannelNames = useCallback((channelNames: string) => {
    setArtistMixSnapshot((current) => ({
      storageKey: artistMixStorageKey,
      videos: current?.storageKey === artistMixStorageKey ? current.videos : [],
      pool: current?.storageKey === artistMixStorageKey ? current.pool : [],
      rounds: current?.storageKey === artistMixStorageKey ? current.rounds : [],
      channelNames,
    }));
  }, [artistMixStorageKey]);
  const [storedTasteAdditions, setStoredTasteAdditions] = useState<{
    storageKey: string;
    videos: YouTubeVideoItem[];
  } | null>(null);
  const tasteAddedVideos = useMemo(
    () => storedTasteAdditions?.storageKey === tasteAdditionsStorageKey ? storedTasteAdditions.videos : [],
    [storedTasteAdditions, tasteAdditionsStorageKey]
  );
  const effectiveYoutubeRecommended = useMemo(
    () => mergeYouTubeVideosById(tasteAddedVideos, youtubeRecommended).filter((video) => !isYouTubeShortVideo(video)),
    [tasteAddedVideos, youtubeRecommended]
  );
  const [artistMixLoading, setArtistMixLoading] = useState(false);
  const [artistMixError, setArtistMixError] = useState<string | null>(null);
  const [mobileWebMusicMode, setMobileWebMusicMode] = useState<MobileWebMusicMode>(initialWebViewState.mode);
  const [searchResults, setSearchResults] = useState<YouTubeVideoItem[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchResultsSectionRef = useRef<any>(null);
  const [artistSearchError, setArtistSearchError] = useState<string | null>(null);
  const [isArtistResultView, setIsArtistResultView] = useState(false);
  const [artistResultName, setArtistResultName] = useState('');
  const [artistUploadsPlaylistId, setArtistUploadsPlaylistId] = useState<string | null>(null);
  const [artistNextPageToken, setArtistNextPageToken] = useState<string | null>(null);
  const [isLoadingMoreArtistSongs, setIsLoadingMoreArtistSongs] = useState(false);
  const [artistSortOrder, setArtistSortOrder] = useState<ArtistSortOrder>('popular');
  const [isArtistSortMenuOpen, setIsArtistSortMenuOpen] = useState(false);
  const playlistSortMode = youtubePlaylistSortMode;
  const [shuffledPlaylistVideos, setShuffledPlaylistVideos] = useState<YouTubeVideoItem[]>([]);
  const [isPlaylistSortMenuOpen, setIsPlaylistSortMenuOpen] = useState(false);
  const [isMobileWebFullscreen, setIsMobileWebFullscreen] = useState(false);
  const [playerViewMode, setPlayerViewMode] = useState<'video' | 'audio'>('video');
  const [failedAudioArtworkUrl, setFailedAudioArtworkUrl] = useState<string | null>(null);
  const [activeYouTubeRating, setActiveYouTubeRating] = useState<YouTubeVideoRating>('none');
  const [isRatingActiveVideo, setIsRatingActiveVideo] = useState(false);
  const [isQueueShuffled, setIsQueueShuffled] = useState(false);
  const [isCurrentTrackRepeated, setIsCurrentTrackRepeated] = useState(false);
  const originalYtQueueRef = useRef<ActivePlayerMedia[] | null>(null);
  const [expandedPlayerPosition, setExpandedPlayerPosition] = useState(0);
  const [progressTrackWidth, setProgressTrackWidth] = useState(0);
  const [busyInner, setBusyInner] = useState(false);

  const [activeFilter, setActiveFilter] = useState<YtMoodFilter>(initialWebViewState.filter);
  const supportsMobileFloatingPlayer = Platform.OS === 'web' && isPhoneExperience && !compact && !isTvEdition;
  const [mobilePlayerPortalHost, setMobilePlayerPortalHost] = useState<HTMLElement | null>(null);
  const isMobileWebPlayerPortal = supportsMobileFloatingPlayer && Boolean(mobilePlayerPortalHost?.isConnected);
  useEffect(() => {
    if (!supportsMobileFloatingPlayer || typeof document === 'undefined') return;

    const host = document.createElement('div');
    host.dataset.jhyanxYoutubePlayerPortal = 'true';
    host.style.position = 'fixed';
    host.style.inset = '0';
    host.style.zIndex = '9999';
    host.style.pointerEvents = 'none';
    host.style.overflow = 'visible';
    document.body.appendChild(host);
    const attachFrame = window.requestAnimationFrame(() => setMobilePlayerPortalHost(host));

    return () => {
      window.cancelAnimationFrame(attachFrame);
      host.remove();
    };
  }, [supportsMobileFloatingPlayer]);
  useEffect(() => {
    if (Platform.OS !== 'web' || !isMobileWebFullscreen || typeof document === 'undefined') return;

    const root = document.documentElement;
    const body = document.body;
    const previousRootOverflow = root.style.overflow;
    const previousRootOverscroll = root.style.overscrollBehavior;
    const previousBodyOverflow = body.style.overflow;
    const previousBodyOverscroll = body.style.overscrollBehavior;
    root.style.overflow = 'hidden';
    root.style.overscrollBehavior = 'none';
    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';

    return () => {
      root.style.overflow = previousRootOverflow;
      root.style.overscrollBehavior = previousRootOverscroll;
      body.style.overflow = previousBodyOverflow;
      body.style.overscrollBehavior = previousBodyOverscroll;
    };
  }, [isMobileWebFullscreen]);
  const isMobilePhoneFullscreen = Platform.OS === 'web' && isMobileWebFullscreen && !isDesktopWeb;
  const mobileFullscreenVideoTop = Math.min(195, Math.max(96, windowHeight * 0.16));
  const mobileFullscreenVideoHeight = Math.min(windowWidth * 0.75, windowHeight * 0.38);
  const mobileFullscreenControlsHeight = Math.min(
    318 * interfaceSizeScale,
    Math.max(220 * interfaceSizeScale, windowHeight * 0.27)
  );
  const mobileFullscreenDetailsTop = Math.max(
    mobileFullscreenVideoTop + mobileFullscreenVideoHeight + 18 * interfaceSizeScale,
    Math.min(windowHeight * 0.59, windowHeight - mobileFullscreenControlsHeight - 144 * interfaceSizeScale)
  );
  const mobileFullscreenActionsTop = mobileFullscreenDetailsTop + 62 * interfaceSizeScale;
  const [isPlayerMinimized, setIsPlayerMinimized] = useState(false);
  const [isMiniPlayerDismissed, setIsMiniPlayerDismissed] = useState(false);
  const [miniPlayerOffset, setMiniPlayerOffset] = useState({ x: 0, y: 0 });
  const [miniPlayerWidthOverride, setMiniPlayerWidthOverride] = useState<number | null>(null);
  const [mobilePlayerSlotHeight, setMobilePlayerSlotHeight] = useState(0);
  const previousActiveFilterRef = useRef(activeFilter);
  const playerOriginFilterRef = useRef<YtMoodFilter | null>(null);
  const restorePlayerFilterRef = useRef<YtMoodFilter | null>(null);
  const miniPlayerDragHandleRef = useRef<any>(null);
  const miniPlayerPointersRef = useRef(new Map<number, { x: number; y: number }>());
  const miniPlayerPinchStateRef = useRef<{
    pointerIds: [number, number];
    startDistance: number;
    startWidth: number;
    lastWidth: number;
  } | null>(null);
  const miniPlayerDragStateRef = useRef<{
    pointerId: number | null;
    startX: number;
    startY: number;
    offsetX: number;
    offsetY: number;
  }>({ pointerId: null, startX: 0, startY: 0, offsetX: 0, offsetY: 0 });
  const [channelContextMenu, setChannelContextMenu] = useState<YouTubeSubscriptionItem | null>(null);
  const [playlistContextMenu, setPlaylistContextMenu] = useState<YouTubePlaylistItem | null>(null);
  const hiddenChannelIds = hiddenYouTubeChannelIds;
  const subscribedChannels = useMemo(() => {
    const hidden = new Set(hiddenChannelIds);
    const visible = hiddenYouTubeChannelsLoaded
      ? youtubeSubscriptions.filter((channel) => !hidden.has(channel.id))
      : youtubeSubscriptions;
    if (!youtubeChannelOrderLoaded || youtubeChannelOrderIds.length === 0) return visible;
    const order = new Map(youtubeChannelOrderIds.map((id, index) => [id, index]));
    return visible
      .map((channel, originalIndex) => ({ channel, originalIndex }))
      .sort((a, b) => {
        const aRank = order.get(a.channel.id);
        const bRank = order.get(b.channel.id);
        if (aRank === undefined && bRank === undefined) return a.originalIndex - b.originalIndex;
        if (aRank === undefined) return 1;
        if (bRank === undefined) return -1;
        return aRank - bRank;
      })
      .map(({ channel }) => channel);
  }, [hiddenChannelIds, hiddenYouTubeChannelsLoaded, youtubeChannelOrderIds, youtubeChannelOrderLoaded, youtubeSubscriptions]);
  const musicSubscriptions = useMemo(
    () => subscribedChannels.filter(isYouTubeMusicSubscription),
    [subscribedChannels]
  );
  const handleChannelContextMenu = (event: any, channel: YouTubeSubscriptionItem) => {
    if (Platform.OS !== 'web') return;
    event?.preventDefault?.();
    setChannelContextMenu(channel);
  };
  const hideChannelFromWeb = () => {
    if (!channelContextMenu) return;
    setYouTubeChannelHidden(channelContextMenu.id, true);
    setChannelContextMenu(null);
  };
  const handlePlaylistContextMenu = (event: any, playlist: YouTubePlaylistItem) => {
    if (Platform.OS !== 'web') return;
    event?.preventDefault?.();
    setPlaylistContextMenu(playlist);
  };
  const hidePlaylist = () => {
    if (!playlistContextMenu) return;
    setYouTubePlaylistHidden(playlistContextMenu.id, true);
    if (selectedPlaylist?.id === playlistContextMenu.id) setSelectedPlaylist(null);
    setPlaylistContextMenu(null);
  };
  const visibleChannelSubscriptions = subscribedChannels;
  // The mix picker lists every followed channel that is not hidden. Wait for
  // the hidden-channel preferences so hidden entries never flash into the UI.
  const artistMixSubscriptions = useMemo(
    () => hiddenYouTubeChannelsLoaded ? visibleChannelSubscriptions : [],
    [hiddenYouTubeChannelsLoaded, visibleChannelSubscriptions]
  );
  const selectedMixArtistIds = useMemo(
    () => selectedArtistIds.filter((id) => artistMixSubscriptions.some((channel) => channel.id === id)),
    [artistMixSubscriptions, selectedArtistIds]
  );
  const hasDesktopQueue = isDesktopWeb && (
    selectedPlaylist !== null ||
    (!isArtistResultView && searchResults !== null) ||
    mobileWebMusicMode === 'artistMix' ||
    (mobileWebMusicMode === 'individual' &&
      (visibleChannelSubscriptions.length > 0 || youtubeLoading || isArtistResultView)) ||
    (mobileWebMusicMode === 'tastes' && activeFilter === 'home')
  );
  const isYouTubeSearchView = searchResults !== null && !isArtistResultView;
  const webVideoWidth = isDesktopWeb
    ? Math.max(220, Math.min(windowWidth * (hasDesktopQueue ? 0.62 : 0.82), windowHeight * 0.78 * (16 / 9)))
    : Math.max(180, Math.min(windowWidth - 56, windowHeight * 0.68 * (16 / 9)));
  const webVideoHeight = webVideoWidth * (9 / 16);
  const [showAllLikes, setShowAllLikes] = useState(false);
  const [tvVisibleCounts, setTvVisibleCounts] = useState<Partial<Record<TvYouTubeListKey, number>>>({});
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [urlInput, setUrlInput] = useState('');
  const [titleInput, setTitleInput] = useState('');

  const [activeMedia, setActiveMedia] = useState<ActivePlayerMedia | null>(null);
  const activePlaybackViewRef = useRef<YouTubePlaybackViewContext | null>(null);
  const pendingLocateTrackIdRef = useRef<string | null>(null);
  const [locateRequestVersion, setLocateRequestVersion] = useState(0);
  const [isYoutubeActionBusy, setIsYoutubeActionBusy] = useState(false);
  const youtubeActionLockRef = useRef(false);
  const [ytQueue, setYtQueue] = useState<ActivePlayerMedia[]>([]);
  const [ytQueueIndex, setYtQueueIndex] = useState<number>(-1);
  const [ytQueueSource, setYtQueueSource] = useState<'mix' | 'other'>('other');
  const [playNonce, setPlayNonce] = useState(0);
  const autoPlayNext = appPrefs.youtubeAutoPlayNext;
  const backgroundPlayback = appPrefs.youtubeBackgroundPlayback;
  const [isYoutubePlaying, setIsYoutubePlaying] = useState(false);
  const [hasStartedPlayback, setHasStartedPlayback] = useState(false);
  useEffect(() => {
    if (!isMobileWebFullscreen || !activeMedia) return;
    const updatePosition = () => {
      setExpandedPlayerPosition(Math.max(0, playbackPositionRef.current || 0));
    };
    updatePosition();
    const timer = setInterval(updatePosition, 750);
    return () => clearInterval(timer);
  }, [activeMedia?.id, isMobileWebFullscreen]);
  const [isCompactPlayerDismissed, setIsCompactPlayerDismissed] = useState(false);
  const canBackgroundPlay = false;
  const [wvFreeze, setWvFreeze] = useState<{ media: ActivePlayerMedia; nonce: number } | null>(null);
  const backgroundPlaybackRef = useRef(backgroundPlayback);
  const ytPlayingRef = useRef(false);
  const lastBgAdvanceRef = useRef(0);
  const backgroundTransitionIdRef = useRef(0);
  const playbackPositionRef = useRef(0);
  const lastPlaybackPersistAtRef = useRef(0);
  const playbackRestoreStartedRef = useRef(false);
  const persistPlaybackRef = useRef<(force?: boolean) => void>(() => {});
  const tabPauseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nativeAudioRef = useRef<AudioPlayer | null>(null);
  const nativeOwnsRef = useRef(false);
  const advancedInBackgroundRef = useRef(false);
  const onLeaveAppRef = useRef<() => void>(() => {});
  const onReturnAppRef = useRef<() => void>(() => {});
  const stopNativeAudioRef = useRef<() => void>(() => {});
  const startBackgroundSessionRef = useRef<(media: ActivePlayerMedia) => Promise<boolean>>(
    async () => false
  );
  const pendingSearchVideoRef = useRef<YouTubeVideoItem | null>(null);
  const artistMixNeedsConfirmationRef = useRef(false);
  const artistMixExternalReturnRef = useRef(false);
  const wasYoutubeVisibleRef = useRef(isVisible);
  const youtubeListeningSessionRef = useRef<ListeningSessionRecord | null>(null);
  const lastYoutubeListeningPositionRef = useRef<{ videoId: string; position: number } | null>(null);
  const youtubeSummarySyncRef = useRef({ inFlight: false, lastAttemptAt: 0 });

  const syncYouTubeSummaryIfAuthorized = useCallback(async () => {
    const accountId = googleProfile?.id;
    if (!accountId || youtubeSummarySyncRef.current.inFlight || Date.now() - youtubeSummarySyncRef.current.lastAttemptAt < 120_000) return;
    youtubeSummarySyncRef.current.lastAttemptAt = Date.now();
    const scopeGranted = await AsyncStorage.getItem(`${YOUTUBE_SUMMARY_DRIVE_SCOPE_PREFIX}${accountId}`).catch(() => null);
    if (scopeGranted !== '1' && Platform.OS !== 'web') return;
    youtubeSummarySyncRef.current.inFlight = true;
    try {
      const token = await getValidGoogleAccessToken();
      if (!token) return;
      const local = await loadListeningSessions('youtube', accountId);
      const synced = await syncYouTubeListeningSummary(token, local);
      await saveListeningSessions('youtube', accountId, synced);
      if (Platform.OS === 'web' && scopeGranted !== '1') {
        await AsyncStorage.setItem(`${YOUTUBE_SUMMARY_DRIVE_SCOPE_PREFIX}${accountId}`, '1').catch(() => {});
      }
    } catch {
      // A summary sync is best effort; never interrupt the YouTube player.
    } finally {
      youtubeSummarySyncRef.current.inFlight = false;
    }
  }, [getValidGoogleAccessToken, googleProfile?.id]);

  const recordYouTubeListeningPosition = useCallback((position: number, durationSeconds?: number) => {
    const media = activeMedia;
    if (!media || !ytPlayingRef.current || !Number.isFinite(position) || position < 0) return;
    const durationMs = (media.durationSeconds || durationSeconds || 0) * 1000;
    let session = youtubeListeningSessionRef.current;
    const previous = lastYoutubeListeningPositionRef.current;
    const restarted = Boolean(
      session && session.trackId === media.id && previous?.videoId === media.id &&
      (session.completed || session.playCounted) && position + 2 < previous.position
    );
    if (!session || session.trackId !== media.id || restarted) {
      if (session) void upsertListeningSession(session, googleProfile?.id || 'guest');
      const now = Date.now();
      session = {
        id: createListeningSessionId('youtube'),
        source: 'youtube',
        trackId: media.id,
        title: media.title,
        artist: media.subtitle,
        imageUri: media.thumbnailUrl || `https://i.ytimg.com/vi/${media.id}/hqdefault.jpg`,
        channelId: media.channelId,
        listenedMs: 0,
        durationMs: durationMs > 0 ? Math.round(durationMs) : undefined,
        startedAt: now,
        updatedAt: now,
      };
      youtubeListeningSessionRef.current = session;
      lastYoutubeListeningPositionRef.current = { videoId: media.id, position };
      void upsertListeningSession(session, googleProfile?.id || 'guest');
      return;
    }

    lastYoutubeListeningPositionRef.current = { videoId: media.id, position };
    if (!previous || previous.videoId !== media.id) return;
    const deltaSeconds = position - previous.position;
    // Regular IFrame time updates arrive about every 3 seconds. Ignore jumps
    // from seeking or buffering instead of counting them as listening time.
    if (deltaSeconds <= 0 || deltaSeconds > 6) return;
    const now = Date.now();
    session.listenedMs += Math.min(6000, Math.round(deltaSeconds * 1000));
    if (durationMs > 0) session.durationMs = Math.round(durationMs);
    if (session.listenedMs >= LISTENING_PLAY_THRESHOLD_MS) session.playCounted = true;
    session.updatedAt = now;
    void upsertListeningSession(session, googleProfile?.id || 'guest').then(() => {
      void syncYouTubeSummaryIfAuthorized();
    });
  }, [activeMedia, googleProfile?.id, syncYouTubeSummaryIfAuthorized]);

  const finalizeYouTubeListeningSession = useCallback(() => {
    const session = youtubeListeningSessionRef.current;
    if (!session) return;
    const media = activeMediaRef.current;
    if (!session.durationMs && media?.id === session.trackId && media.durationSeconds) {
      session.durationMs = Math.round(media.durationSeconds * 1000);
    }
    session.completed = true;
    if (
      session.durationMs && session.durationMs < LISTENING_PLAY_THRESHOLD_MS &&
      session.listenedMs >= session.durationMs * 0.5
    ) session.playCounted = true;
    session.updatedAt = Date.now();
    youtubeListeningSessionRef.current = null;
    lastYoutubeListeningPositionRef.current = null;
    void upsertListeningSession(session, googleProfile?.id || 'guest').then(() => {
      void syncYouTubeSummaryIfAuthorized();
    });
  }, [googleProfile?.id, syncYouTubeSummaryIfAuthorized]);

  useEffect(() => {
    if (!googleProfile?.id) return;
    void syncYouTubeSummaryIfAuthorized();
    const timer = setInterval(() => void syncYouTubeSummaryIfAuthorized(), 120_000);
    return () => clearInterval(timer);
  }, [googleProfile?.id, syncYouTubeSummaryIfAuthorized]);

  useEffect(() => () => {
    const pending = youtubeListeningSessionRef.current;
    if (pending) void upsertListeningSession(pending, googleProfile?.id || 'guest');
  }, [googleProfile?.id]);

  const webIframeRef = useRef<any>(null);
  const webPlayerWrapRef = useRef<any>(null);
  const desktopQueueScrollRef = useRef<any>(null);
  const [seekFeedback, setSeekFeedback] = useState<'back' | 'forward' | null>(null);
  const [isTvFullscreen, setIsTvFullscreen] = useState(false);
  const [isTvVideoFocused, setIsTvVideoFocused] = useState(false);
  const [isTvFullscreenHudVisible, setIsTvFullscreenHudVisible] = useState(true);
  const [tvHudFocusedId, setTvHudFocusedId] = useState<string | null>(null);
  const tvFullscreenHudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastVideoTapRef = useRef<{ side: 'back' | 'forward'; time: number }>({ side: 'forward', time: 0 });
  const singleVideoTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seekFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mainScrollRef = useRef<any>(null);
  const mobilePlayerSlotRef = useRef<any>(null);
  const mobilePlayerPortalModuleRef = useRef<any>(null);
  const mainScrollOffsetRef = useRef(0);
  const compactModeRef = useRef(compact);
  const playlistSectionRef = useRef<any>(null);
  const mobileWebModesRef = useRef<any>(null);
  const nativeWebViewRef = useRef<any>(null);
  const webAckRef = useRef(false);
  const artistRequestIdRef = useRef(0);
  const webRegisterTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // PROTECTED WEB BACKGROUND PLAYBACK — DO NOT READ OR MODIFY
  const webSilentAudioRef = useRef<HTMLAudioElement | null>(null);
  const webIntendedPlayingRef = useRef(false);
  const webHiddenResumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const webHiddenRetryCountRef = useRef(0);
  const webDurationRef = useRef(0);
  const webMediaIdRef = useRef<string | null>(null);
  const webLastPositionSyncAtRef = useRef(0);
  const syncWebMediaSessionRef = useRef<(playing: boolean, media: ActivePlayerMedia | null) => void>(
    () => {}
  );
  // END PROTECTED WEB BACKGROUND PLAYBACK
  const nativeIntendedPlayingRef = useRef(false);
  const nativeDurationRef = useRef(0);
  const nativeHiddenResumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nativeHiddenRetryRef = useRef(0);
  const nativeLastTimelineSyncRef = useRef(0);
  const endedKeyRef = useRef<string | null>(null);
  const webPlaybackAwaitingStartRef = useRef(false);
  const activeMediaRef = useRef<ActivePlayerMedia | null>(activeMedia);
  const isVisibleRef = useRef(isVisible);
  const pausedForTabVideoIdRef = useRef<string | null>(null);
  const youtubeBookmarksRef = useRef(youtubeBookmarks);
  const playbackSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    youtubeBookmarksRef.current = youtubeBookmarks;
  }, [youtubeBookmarks]);
  const ytQueueRef = useRef<ActivePlayerMedia[]>(ytQueue);
  const ytQueueIndexRef = useRef<number>(ytQueueIndex);
  const ytQueueSourceRef = useRef<'mix' | 'other'>(ytQueueSource);
  const autoPlayNextRef = useRef<boolean>(autoPlayNext);
  const playNonceRef = useRef<number>(playNonce);
  const youtubeWebViewMedia = wvFreeze?.media ?? activeMedia;
  const nativeWebViewSource = useMemo(
    () => youtubeWebViewMedia
      ? {
          html: buildYouTubeEmbedHtml(
            youtubeWebViewMedia.embedUrl,
            Boolean(youtubeWebViewMedia.autoPlay),
            youtubeWebViewMedia.startAtSeconds ?? 0
          ),
          baseUrl: APP_REFERER_ORIGIN,
        }
      : null,
    [youtubeWebViewMedia?.autoPlay, youtubeWebViewMedia?.embedUrl, youtubeWebViewMedia?.startAtSeconds]
  );

  useEffect(() => {
    const wasCompact = compactModeRef.current;
    compactModeRef.current = compact;
    if (!wasCompact || compact || !isAppPhone) return;

    let secondFrame = 0;
    const firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => {
        mainScrollRef.current?.scrollTo({
          y: mainScrollOffsetRef.current,
          animated: false,
        });
      });
    });
    return () => {
      cancelAnimationFrame(firstFrame);
      if (secondFrame) cancelAnimationFrame(secondFrame);
    };
  }, [compact, isAppPhone]);

  const artistSelectionLoaded = storedArtistSelection?.storageKey === artistMixSelectionStorageKey;
  const updateSelectedArtistIds = useCallback(
    (update: (ids: string[]) => string[]) => {
      setStoredArtistSelection((current) => {
        const ids = current?.storageKey === artistMixSelectionStorageKey ? current.ids : [];
        return { storageKey: artistMixSelectionStorageKey, ids: update(ids) };
      });
      setArtistMixVideos([]);
      setArtistMixChannelNames('');
    },
    [artistMixSelectionStorageKey, setArtistMixChannelNames, setArtistMixVideos]
  );

  useEffect(() => {
    let active = true;
    setStoredArtistSelection(null);
    AsyncStorage.getItem(artistMixSelectionStorageKey)
      .then((raw) => {
        if (!active) return;
        let ids: string[] = [];
        try {
          const parsed = raw ? JSON.parse(raw) : [];
          if (Array.isArray(parsed)) ids = parsed.filter((id): id is string => typeof id === 'string');
        } catch {
          ids = [];
        }
        setStoredArtistSelection({ storageKey: artistMixSelectionStorageKey, ids });
      })
      .catch(() => {
        if (active) setStoredArtistSelection({ storageKey: artistMixSelectionStorageKey, ids: [] });
      });
    return () => { active = false; };
  }, [artistMixSelectionStorageKey]);

  useEffect(() => {
    if (!artistSelectionLoaded) return;
    AsyncStorage.setItem(artistMixSelectionStorageKey, JSON.stringify(selectedArtistIds)).catch(() => {});
  }, [artistMixSelectionStorageKey, artistSelectionLoaded, selectedArtistIds, storedArtistSelection]);

  useEffect(() => {
    let active = true;
    artistMixNeedsConfirmationRef.current = false;
    artistMixExternalReturnRef.current = false;
    AsyncStorage.getItem(artistMixStorageKey)
      .then((raw) => {
        if (!active) return;
        let videos: YouTubeVideoItem[] = [];
        let pool: YouTubeVideoItem[] = [];
        let rounds: string[][] = [];
        let channelNames = '';
        try {
          const parsed: unknown = raw ? JSON.parse(raw) : null;
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            const saved = parsed as { videos?: unknown; pool?: unknown; rounds?: unknown; channelNames?: unknown };
            if (Array.isArray(saved.videos)) videos = saved.videos.filter(isYouTubeVideoItem).filter((video) => !isYouTubeShortVideo(video));
            if (Array.isArray(saved.pool)) pool = saved.pool.filter(isYouTubeVideoItem).filter((video) => !isYouTubeShortVideo(video));
            if (Array.isArray(saved.rounds)) {
              rounds = saved.rounds.filter((r): r is string[] => Array.isArray(r)).slice(0, 2);
            }
            if (typeof saved.channelNames === 'string') channelNames = saved.channelNames;
          }
        } catch {
          videos = [];
          pool = [];
          rounds = [];
        }
        if (pool.length === 0 && videos.length > 0) pool = videos;
        if (rounds.length === 0 && videos.length > 0) rounds = [videos.map((video) => video.id)];
        setArtistMixSnapshot({ storageKey: artistMixStorageKey, videos, pool, rounds, channelNames });
        artistMixNeedsConfirmationRef.current = videos.length > 0;
        setArtistMixCacheReadyKey(artistMixStorageKey);
      })
      .catch(() => {
        if (!active) return;
        artistMixNeedsConfirmationRef.current = false;
        setArtistMixCacheReadyKey(artistMixStorageKey);
      });
    return () => { active = false; };
  }, [artistMixStorageKey]);

  useEffect(() => {
    if (artistMixCacheReadyKey !== artistMixStorageKey) return;
    AsyncStorage.setItem(
      artistMixStorageKey,
      JSON.stringify({
        videos: artistMixVideos,
        pool: artistMixPool,
        rounds: artistMixRounds,
        channelNames: artistMixChannelNames,
      })
    ).catch(() => {});
  }, [artistMixCacheReadyKey, artistMixChannelNames, artistMixPool, artistMixRounds, artistMixStorageKey, artistMixVideos]);

  const activeModeStorageKey = `@jhyanx/youtube/active_mode_v1_${googleProfile?.id || 'guest'}`;
  const [activeModeReadyKey, setActiveModeReadyKey] = useState<string | null>(null);
  const activeIndividualArtistRef = useRef<YouTubeSubscriptionItem | null>(null);
  const pendingRestoredArtistRef = useRef<YouTubeSubscriptionItem | null>(null);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(activeModeStorageKey)
      .then((raw) => {
        if (!active) return;
        let restoredPlaylistId: string | null = null;
        try {
          const parsed: unknown = raw ? JSON.parse(raw) : null;
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            const saved = parsed as {
              mode?: unknown;
              filter?: unknown;
              selectedPlaylistId?: unknown;
              individualArtist?: unknown;
            };
            if (Platform.OS !== 'web' && (saved.mode === 'tastes' || saved.mode === 'artistMix' || saved.mode === 'individual')) {
              setMobileWebMusicMode(saved.mode);
              if (saved.mode === 'artistMix') {
                setIsArtistMixPickerOpen(false);
              }
            }
            if (Platform.OS !== 'web' && (
              saved.filter === 'home' ||
              saved.filter === 'likes' ||
              saved.filter === 'playlists' ||
              saved.filter === 'channels' ||
              saved.filter === 'saved'
            )) {
              setActiveFilter(saved.filter);
            }
            if (Platform.OS !== 'web') {
              restoredPlaylistId =
                typeof saved.selectedPlaylistId === 'string' ? saved.selectedPlaylistId : null;
              if (restoredPlaylistId) setActiveFilter('playlists');
            }
            if (saved.individualArtist && typeof saved.individualArtist === 'object') {
              const artist = saved.individualArtist as Partial<YouTubeSubscriptionItem>;
              if (typeof artist.id === 'string' && typeof artist.title === 'string') {
                const normalizedArtist = artist as YouTubeSubscriptionItem;
                activeIndividualArtistRef.current = normalizedArtist;
                if (saved.mode === 'individual') {
                  pendingRestoredArtistRef.current = normalizedArtist;
                }
              }
            }
          }
        } catch {
          // Ignore malformed mode cache.
        }
        if (Platform.OS !== 'web') {
          setPendingPlaylistRestore(
            restoredPlaylistId ? { storageKey: activeModeStorageKey, id: restoredPlaylistId } : null
          );
        }
        setActiveModeReadyKey(activeModeStorageKey);
      })
      .catch(() => {
        if (!active) return;
        if (Platform.OS !== 'web') setPendingPlaylistRestore(null);
        setActiveModeReadyKey(activeModeStorageKey);
      });
    return () => { active = false; };
  }, [activeModeStorageKey]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    if (activeModeReadyKey !== activeModeStorageKey) return;
    if (pendingPlaylistRestore?.storageKey === activeModeStorageKey && !selectedPlaylist) return;
    AsyncStorage.setItem(
      activeModeStorageKey,
      JSON.stringify({
        mode: mobileWebMusicMode === 'search' ? 'tastes' : mobileWebMusicMode,
        filter: activeFilter,
        selectedPlaylistId: selectedPlaylist?.id ?? null,
        individualArtist: activeIndividualArtistRef.current,
      })
    ).catch(() => {});
  }, [activeFilter, activeModeReadyKey, activeModeStorageKey, mobileWebMusicMode, pendingPlaylistRestore, selectedPlaylist?.id]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (pendingPlaylistRestore?.storageKey === YOUTUBE_WEB_VIEW_STORAGE_KEY && !selectedPlaylist) return;
    try {
      window.localStorage.setItem(
        YOUTUBE_WEB_VIEW_STORAGE_KEY,
        JSON.stringify({
          filter: activeFilter,
          mode: mobileWebMusicMode === 'search' ? 'tastes' : mobileWebMusicMode,
          selectedPlaylistId: selectedPlaylist?.id ?? null,
        } satisfies PersistedYouTubeWebView)
      );
    } catch {
      // Keep the current in-memory view if browser storage is unavailable.
    }
  }, [activeFilter, mobileWebMusicMode, pendingPlaylistRestore, selectedPlaylist?.id]);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(tasteAdditionsStorageKey)
      .then((raw) => {
        if (!active) return;
        let videos: YouTubeVideoItem[] = [];
        try {
          const parsed: unknown = raw ? JSON.parse(raw) : [];
          if (Array.isArray(parsed)) videos = parsed.filter(isYouTubeVideoItem).filter((video) => !isYouTubeShortVideo(video));
        } catch {
          videos = [];
        }
        setStoredTasteAdditions({ storageKey: tasteAdditionsStorageKey, videos });
      })
      .catch(() => {
        if (active) setStoredTasteAdditions({ storageKey: tasteAdditionsStorageKey, videos: [] });
      });
    return () => { active = false; };
  }, [tasteAdditionsStorageKey]);

  useEffect(() => {
    activeMediaRef.current = activeMedia;
    ytQueueRef.current = ytQueue;
    ytQueueIndexRef.current = ytQueueIndex;
    ytQueueSourceRef.current = ytQueueSource;
    autoPlayNextRef.current = autoPlayNext;
    playNonceRef.current = playNonce;
  }, [activeMedia, autoPlayNext, playNonce, ytQueue, ytQueueIndex, ytQueueSource]);

  useEffect(() => {
    if (!activeMedia) {
      setActiveYouTubeRating('none');
      return;
    }
    let cancelled = false;
    setActiveYouTubeRating(youtubeLikedVideos.some((video) => video.id === activeMedia.id) ? 'like' : 'none');
    if (!isMobilePhoneFullscreen) return;

    void getValidGoogleAccessToken()
      .then((token) => token ? fetchYouTubeVideoRating(token, activeMedia.id) : 'none')
      .then((rating) => {
        if (!cancelled) setActiveYouTubeRating(rating);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [activeMedia?.id, getValidGoogleAccessToken, isMobilePhoneFullscreen, youtubeLikedVideos]);

  useEffect(() => {
    if (Platform.OS === 'web') {
      // A reused iframe can emit a late ENDED event from the previous song
      // while the newly selected video is still loading. Ignore those events
      // until the current media reports that playback has actually started.
      webPlaybackAwaitingStartRef.current = Boolean(activeMedia?.id);
    }
  }, [activeMedia?.id, playNonce]);

  const persistActiveYouTubePlayback = useCallback((force = false) => {
    const media = activeMediaRef.current;
    if (!media) return;
    const now = Date.now();
    const minIntervalMs = isTvEdition ? 15_000 : 4_000;
    if (!force && now - lastPlaybackPersistAtRef.current < minIntervalMs) return;
    lastPlaybackPersistAtRef.current = now;
    const { autoPlay: _autoPlay, startAtSeconds: _startAtSeconds, ...savedMedia } = media;
    const savedQueue = (isTvEdition ? ytQueueRef.current.slice(0, 40) : ytQueueRef.current)
      .map(({ startAtSeconds: _startAt, ...item }) => item);
    const snapshot = {
      media: savedMedia,
      queue: savedQueue,
      queueIndex: ytQueueIndexRef.current,
      queueSource: ytQueueSourceRef.current,
      listContext: activePlaybackViewRef.current,
      position: Math.max(0, Math.floor(playbackPositionRef.current)),
      wasPlaying: ytPlayingRef.current,
    };
    void AsyncStorage.setItem(YOUTUBE_PLAYBACK_STORAGE_KEY, JSON.stringify(snapshot)).catch(() => {});
  }, [isTvEdition]);

  useEffect(() => {
    persistPlaybackRef.current = persistActiveYouTubePlayback;
  }, [persistActiveYouTubePlayback]);

  useEffect(() => {
    if (!activeMedia) return;
    playbackPositionRef.current = activeMedia.startAtSeconds ?? 0;
    persistActiveYouTubePlayback(true);
  }, [activeMedia?.id, persistActiveYouTubePlayback]);

  const showYouTubeActionError = (error: unknown) => {
    const message = error instanceof Error ? error.message : '';
    if (message === 'SESSION_EXPIRED') {
      Alert.alert('Sesión de Google', 'Vuelve a conectar tu cuenta de Google e inténtalo otra vez.');
      return;
    }
    if (/403|insufficientPermissions|insufficient authentication scopes/i.test(message)) {
      Alert.alert(
        'Permiso de YouTube requerido',
        'Esta sesión todavía no autorizó estas acciones. En Cuenta y Preferencias, cierra sesión y vuelve a conectar Google para aceptar el nuevo permiso de YouTube.'
      );
      return;
    }
    Alert.alert('No se pudo completar', 'YouTube no aceptó la acción. Revisa tu conexión e inténtalo otra vez.');
  };

  const rateActiveYouTubeVideo = async (requestedRating: 'like' | 'dislike') => {
    const media = activeMediaRef.current;
    if (!media || youtubeActionLockRef.current) return;
    const nextRating: YouTubeVideoRating = activeYouTubeRating === requestedRating ? 'none' : requestedRating;
    youtubeActionLockRef.current = true;
    setIsRatingActiveVideo(true);
    try {
      const token = await getValidGoogleAccessToken();
      if (!token) {
        openAccountModal();
        return;
      }
      await rateYouTubeVideo(token, media.id, nextRating);
      setActiveYouTubeRating(nextRating);
      await refreshYouTubePreferences();
    } catch (error) {
      showYouTubeActionError(error);
      void refreshYouTubePreferences().catch(() => {});
    } finally {
      youtubeActionLockRef.current = false;
      setIsRatingActiveVideo(false);
    }
  };

  const toggleYouTubeSubscription = async () => {
    const media = activeMediaRef.current;
    if (Platform.OS !== 'android' || !media?.channelId || youtubeActionLockRef.current) return;
    const subscription = youtubeSubscriptions.find((item) => item.channelId === media.channelId);
    youtubeActionLockRef.current = true;
    setIsYoutubeActionBusy(true);
    try {
      const token = await getValidGoogleAccessToken();
      if (!token) {
        Alert.alert('Conecta Google', 'Inicia sesión con Google para seguir este canal en YouTube.');
        openAccountModal();
        return;
      }
      if (subscription) {
        await unsubscribeFromYouTubeChannel(token, subscription.id);
      } else {
        await subscribeToYouTubeChannel(token, media.channelId);
      }
      await refreshYouTubePreferences();
    } catch (error) {
      showYouTubeActionError(error);
      void refreshYouTubePreferences().catch(() => {});
    } finally {
      youtubeActionLockRef.current = false;
      setIsYoutubeActionBusy(false);
    }
  };

  const shareActiveYouTubeVideo = async () => {
    const media = activeMediaRef.current;
    if (!media) return;
    try {
      await Share.share({
        title: media.title,
        message: `${media.title} — ${media.url}`,
      }, { dialogTitle: 'Compartir video de YouTube' });
    } catch {
      Alert.alert('No se pudo compartir', 'Vuelve a intentarlo.');
    }
  };

  useEffect(() => {
    if (!isVisible || compact || playbackRestoreStartedRef.current) return;
    playbackRestoreStartedRef.current = true;
    let cancelled = false;
    let finished = false;
    const restoreOrUseBookmark = (raw: string | null) => {
      if (cancelled) return;
      finished = true;
      let restored = false;
      if (raw) {
        try {
          const saved = JSON.parse(raw) as {
            media?: ActivePlayerMedia;
            queue?: ActivePlayerMedia[];
            queueIndex?: number;
            queueSource?: 'mix' | 'other';
            listContext?: unknown;
            position?: number;
            wasPlaying?: boolean;
          };
          const media = saved.media;
          if (
            media && typeof media.id === 'string' && !isYouTubeShortVideo(media) && typeof media.embedUrl === 'string' &&
            typeof media.url === 'string' && typeof media.title === 'string'
          ) {
            const position = Number.isFinite(saved.position) ? Math.max(0, Number(saved.position)) : 0;
            const restoredMedia: ActivePlayerMedia = {
              ...media,
              autoPlay: true,
              startAtSeconds: position,
            };
            const queue = Array.isArray(saved.queue)
              ? saved.queue.filter((item) => item && typeof item.id === 'string' && typeof item.embedUrl === 'string')
              : [media];
            const safeQueue = queue.filter((item) => !isYouTubeShortVideo(item));
            if (safeQueue.length === 0) return;
            const queueIndex = Number.isInteger(saved.queueIndex)
              ? Math.max(0, Math.min(Number(saved.queueIndex), safeQueue.length - 1))
              : Math.max(0, safeQueue.findIndex((item) => item.id === media.id));
            setActiveMedia(restoredMedia);
            setYtQueue(safeQueue);
            setYtQueueIndex(queueIndex);
            setYtQueueSource(saved.queueSource === 'mix' ? 'mix' : 'other');
            activePlaybackViewRef.current = isYouTubePlaybackViewContext(saved.listContext)
              ? saved.listContext
              : null;
            playbackPositionRef.current = position;
            ytPlayingRef.current = false;
            nativeIntendedPlayingRef.current = true;
            setIsYoutubePlaying(false);
            setHasStartedPlayback(true);
            restored = true;
          }
        } catch {
          // A damaged snapshot must not prevent normal YouTube browsing.
        }
      }
      if (!restored) {
        const first = youtubeBookmarksRef.current[0];
        if (first) {
          setActiveMedia({
            id: first.id,
            title: first.title,
            subtitle: 'YouTube',
            embedUrl: first.embedUrl,
            url: first.url,
            autoPlay: false,
          });
        }
      }
    };
    void AsyncStorage.getItem(YOUTUBE_PLAYBACK_STORAGE_KEY)
      .then(restoreOrUseBookmark)
      .catch(() => restoreOrUseBookmark(null));
    return () => {
      cancelled = true;
      if (!finished) playbackRestoreStartedRef.current = false;
    };
  }, [compact, isVisible]);

  const sendYouTubeCommand = useCallback((command: 'playVideo' | 'pauseVideo' | 'getCurrentTime') => {
    if (Platform.OS === 'web') {
      webIframeRef.current?.contentWindow?.postMessage(
        JSON.stringify({ event: 'command', func: command, args: [] }),
        '*'
      );
      return;
    }
    nativeWebViewRef.current?.injectJavaScript(
      `(() => { const f = document.getElementById('ytplayer'); if (f && f.contentWindow) f.contentWindow.postMessage(JSON.stringify({event:'command',func:'${command}',args:[]}), '*'); })(); true;`
    );
  }, []);

  const syncBackgroundSessionPlayback = useCallback((playing: boolean) => {
    if (!nativeOwnsRef.current) return;
    const player = nativeAudioRef.current;
    if (!player) return;
    if (playing && !player.playing) player.play();
    else if (!playing && player.playing) player.pause();
  }, []);

  // Keep the same YouTube WebView mounted across app tabs. Leaving YouTube
  // snapshots its position and pauses it; returning resumes only that video.
  useEffect(() => {
    const wasVisible = isVisibleRef.current;
    isVisibleRef.current = isVisible;
    if (wasVisible === isVisible || !isAppPhone) return;

    if (tabPauseTimerRef.current) {
      clearTimeout(tabPauseTimerRef.current);
      tabPauseTimerRef.current = null;
    }

    if (!isVisible) {
      const mediaId = activeMediaRef.current?.id;
      const wasPlaying = ytPlayingRef.current;
      pausedForTabVideoIdRef.current = wasPlaying ? mediaId ?? null : null;
      if (wasPlaying) sendYouTubeCommand('getCurrentTime');
      ytPlayingRef.current = false;
      setIsYoutubePlaying(false);
      syncBackgroundSessionPlayback(false);
      stopNativeAudioRef.current();
      tabPauseTimerRef.current = setTimeout(() => {
        tabPauseTimerRef.current = null;
        sendYouTubeCommand('pauseVideo');
        persistPlaybackRef.current(true);
      }, wasPlaying ? 180 : 0);
      return;
    }

    const videoId = pausedForTabVideoIdRef.current ?? activeMediaRef.current?.id ?? null;
    pausedForTabVideoIdRef.current = null;
    if (!videoId || activeMediaRef.current?.id !== videoId) return;
    nativeIntendedPlayingRef.current = true;
    requestAnimationFrame(() => {
      if (!isVisibleRef.current || activeMediaRef.current?.id !== videoId) return;
      sendYouTubeCommand('playVideo');
      ytPlayingRef.current = true;
      setIsYoutubePlaying(true);
    });
  }, [isAppPhone, isVisible, sendYouTubeCommand, syncBackgroundSessionPlayback]);

  useEffect(() => () => {
    if (tabPauseTimerRef.current) clearTimeout(tabPauseTimerRef.current);
  }, []);

  // Loads another video inside the already-running player so the next song
  // can start in the background without remounting the WebView or web iframe.
  const sendYouTubeLoadVideo = useCallback((videoId: string) => {
    if (Platform.OS === 'web') {
      webPlaybackAwaitingStartRef.current = true;
    }
    const payload = JSON.stringify({ event: 'command', func: 'loadVideoById', args: [videoId] });
    if (Platform.OS === 'web') {
      webIframeRef.current?.contentWindow?.postMessage(payload, '*');
      return;
    }
    nativeWebViewRef.current?.injectJavaScript(
      `(() => { const f = document.getElementById('ytplayer'); if (f && f.contentWindow) f.contentWindow.postMessage(${JSON.stringify(payload)}, '*'); })(); true;`
    );
  }, []);

  const sendYouTubeSeek = useCallback((seconds: number) => {
    const safeSeconds = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
    const payload = JSON.stringify({ event: 'command', func: 'seekTo', args: [safeSeconds, true] });
    if (Platform.OS === 'web') {
      webIframeRef.current?.contentWindow?.postMessage(payload, '*');
      return;
    }
    nativeWebViewRef.current?.injectJavaScript(
      `(() => { const f = document.getElementById('ytplayer'); if (f && f.contentWindow) f.contentWindow.postMessage(${JSON.stringify(payload)}, '*'); })(); true;`
    );
  }, []);

  const seekYouTubeByDelta = useCallback((deltaSeconds: number) => {
    const nextSeconds = Math.max(0, (playbackPositionRef.current || 0) + deltaSeconds);
    playbackPositionRef.current = nextSeconds;
    sendYouTubeSeek(nextSeconds);
    setSeekFeedback(deltaSeconds >= 0 ? 'forward' : 'back');
    if (seekFeedbackTimerRef.current) clearTimeout(seekFeedbackTimerRef.current);
    seekFeedbackTimerRef.current = setTimeout(() => {
      setSeekFeedback(null);
    }, 650);
  }, [sendYouTubeSeek]);

  const handleVideoEdgeTap = useCallback((side: 'back' | 'forward') => {
    const now = Date.now();
    const isDoubleTap =
      lastVideoTapRef.current.side === side &&
      now - lastVideoTapRef.current.time <= 320;

    if (isDoubleTap) {
      lastVideoTapRef.current = { side, time: 0 };
      seekYouTubeByDelta(side === 'forward' ? 10 : -10);
      return;
    }

    lastVideoTapRef.current = { side, time: now };
  }, [seekYouTubeByDelta]);

  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener('pause-youtube-player', () => {
      nativeIntendedPlayingRef.current = false;
      sendYouTubeCommand('pauseVideo');
      setIsYoutubePlaying(false);
      ytPlayingRef.current = false;
      stopNativeAudioRef.current();
      if (playbackSaveTimerRef.current) clearTimeout(playbackSaveTimerRef.current);
      sendYouTubeCommand('getCurrentTime');
      playbackSaveTimerRef.current = setTimeout(() => {
        playbackSaveTimerRef.current = null;
        persistPlaybackRef.current(true);
      }, 180);
    });
    // Let the browser apply its own background-media behavior on web.
    const appStateSubscription =
      Platform.OS === 'web'
        ? null
        : AppState.addEventListener('change', (state) => {
            if (state === 'active') {
              nativeHiddenRetryRef.current = 0;
              if (nativeHiddenResumeTimerRef.current) {
                clearTimeout(nativeHiddenResumeTimerRef.current);
                nativeHiddenResumeTimerRef.current = null;
              }
              if (isVisibleRef.current) onReturnAppRef.current();
              return;
            }
            if (state !== 'background') return;
            const listeningSession = youtubeListeningSessionRef.current;
            if (listeningSession) {
              void upsertListeningSession(listeningSession, googleProfile?.id || 'guest');
            }
            if (!isVisibleRef.current) {
              nativeIntendedPlayingRef.current = false;
              stopNativeAudioRef.current();
              sendYouTubeCommand('pauseVideo');
              setIsYoutubePlaying(false);
              ytPlayingRef.current = false;
              persistPlaybackRef.current(true);
              return;
            }
            if (Platform.OS === 'android' && backgroundPlaybackRef.current) {
              persistPlaybackRef.current(true);
              onLeaveAppRef.current();
              return;
            }
            nativeIntendedPlayingRef.current = false;
            sendYouTubeCommand('pauseVideo');
            setIsYoutubePlaying(false);
            ytPlayingRef.current = false;
            persistPlaybackRef.current(true);
          });
    return () => {
      subscription.remove();
      appStateSubscription?.remove();
      if (playbackSaveTimerRef.current) clearTimeout(playbackSaveTimerRef.current);
      if (nativeHiddenResumeTimerRef.current) clearTimeout(nativeHiddenResumeTimerRef.current);
    };
  }, [googleProfile?.id, sendYouTubeCommand]);

  useEffect(() => {
    if (!activeMedia) return;
    const intervalMs = Platform.OS === 'web' ? 3000 : isTvEdition ? 4000 : 1000;
    const timer = setInterval(() => sendYouTubeCommand('getCurrentTime'), intervalMs);
    return () => clearInterval(timer);
  }, [activeMedia?.id, isTvEdition, sendYouTubeCommand]);

  // ---- Background playback ("Fondo"), opt-in and Android phones only ----
  useEffect(() => {
    backgroundPlaybackRef.current = backgroundPlayback;
    if (!backgroundPlayback) stopNativeAudioRef.current();
  }, [backgroundPlayback]);

  // When a new playback is started normally (queue jump, tap, app in foreground),
  // release the frozen WebView source so the player reloads as usual.
  useEffect(() => {
    setWvFreeze(null);
  }, [playNonce]);

  const displayedLikes = useMemo(() => {
    const nonShortLikes = youtubeLikedVideos.filter((video) => !isYouTubeShortVideo(video));
    if (showAllLikes || youtubeMusicLikes.length === 0) {
      return nonShortLikes;
    }
    return youtubeMusicLikes;
  }, [showAllLikes, youtubeLikedVideos, youtubeMusicLikes]);

  const visibleYoutubeItems = <T,>(key: TvYouTubeListKey, items: T[]) =>
    Platform.isTV || isTvEdition ? items.slice(0, tvVisibleCounts[key] ?? TV_YOUTUBE_BATCH_SIZE) : items;

  const renderMoreYoutubeItems = (
    key: TvYouTubeListKey,
    totalCount: number,
    visibleCount: number
  ) => {
    if ((!Platform.isTV && !isTvEdition) || visibleCount >= totalCount) return null;
    return (
      <TouchableOpacity
        style={styles.tvLoadMoreBtn}
        onPress={() =>
          setTvVisibleCounts((current) => ({
            ...current,
            [key]: Math.min(
              totalCount,
              (current[key] ?? TV_YOUTUBE_BATCH_SIZE) + TV_YOUTUBE_BATCH_SIZE
            ),
          }))
        }
        accessibilityRole="button"
        accessibilityLabel={`Mostrar más elementos, ${visibleCount} de ${totalCount}`}
      >
        <Text style={styles.tvLoadMoreText}>
          Mostrar más ({visibleCount}/{totalCount})
        </Text>
        <Ionicons name="chevron-down" size={16} color={COLORS.cyan} />
      </TouchableOpacity>
    );
  };

  const orderedSearchResults = useMemo(() => {
    if (!searchResults) return null;
    const videos = searchResults.filter((video) => !isYouTubeShortVideo(video));
    if (!isArtistResultView) return videos;
    videos.sort((a, b) => {
      if (artistSortOrder === 'popular') {
        return (b.viewCount || 0) - (a.viewCount || 0);
      }
      const aDate = a.publishedAt ? Date.parse(a.publishedAt) : 0;
      const bDate = b.publishedAt ? Date.parse(b.publishedAt) : 0;
      if (!aDate && !bDate) return 0;
      if (!aDate) return 1;
      if (!bDate) return -1;
      return artistSortOrder === 'newest' ? bDate - aDate : aDate - bDate;
    });
    return videos;
  }, [artistSortOrder, isArtistResultView, searchResults]);

  const orderedPlaylistVideos = useMemo(
    () => (playlistSortMode === 'random' ? shuffledPlaylistVideos : playlistVideos),
    [playlistSortMode, playlistVideos, shuffledPlaylistVideos]
  );

  const selectPlaylistSortMode = useCallback(
    (mode: 'modified' | 'random') => {
      setYouTubePlaylistSortMode(mode);
      setIsPlaylistSortMenuOpen(false);
    },
    [setYouTubePlaylistSortMode]
  );

  useEffect(() => {
    if (!selectedPlaylist) {
      setShuffledPlaylistVideos([]);
      return;
    }
    const nextVideos = playlistSortMode === 'random' ? shuffleVideos(playlistVideos) : [];
    setShuffledPlaylistVideos(nextVideos);

    if (activePlaybackViewRef.current?.playlistId !== selectedPlaylist.id) return;
    const nextQueue = videosToMediaQueue(playlistSortMode === 'random' ? nextVideos : playlistVideos);
    const activeIndex = nextQueue.findIndex((item) => item.id === activeMediaRef.current?.id);
    if (activeIndex >= 0) {
      setYtQueue(nextQueue);
      setYtQueueIndex(activeIndex);
      setYtQueueSource('other');
    }
  }, [playlistSortMode, playlistVideos, selectedPlaylist?.id]);

  // If YouTube's playlistItems endpoint is temporarily unavailable (for
  // example, after the daily API quota is exhausted), the playback snapshot
  // still contains the playlist queue. Reuse it to keep the visible list in
  // sync with the playlist that is already playing.
  useEffect(() => {
    if (!selectedPlaylist || playlistVideos.length > 0) return;
    if (activePlaybackViewRef.current?.playlistId !== selectedPlaylist.id) return;
    const recoveredVideos = mediaQueueToVideos(ytQueueRef.current);
    if (recoveredVideos.length > 0) setPlaylistVideos(recoveredVideos);
  }, [playlistVideos.length, selectedPlaylist?.id, ytQueue]);

  const scrollToActiveSongInList = useCallback(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const activeEl = document.querySelector('[data-active-track="true"]') as HTMLElement | null;
    if (!activeEl) return;

    if (isDesktopWeb) {
      activeEl.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      return;
    }

    const stickyTopOffset =
      isPhoneExperience && !compact && Boolean(activeMedia)
        ? Math.round(windowWidth * (9 / 16) + 120)
        : 70;
    const rect = activeEl.getBoundingClientRect();
    const visibleListHeight = Math.max(160, windowHeight - stickyTopOffset);
    const targetTop = stickyTopOffset + visibleListHeight / 2 - rect.height / 2;
    const deltaY = rect.top - targetTop;

    let scrollParent: HTMLElement | null = activeEl.parentElement;
    while (scrollParent) {
      const style = window.getComputedStyle(scrollParent);
      if (
        (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
        scrollParent.scrollHeight > scrollParent.clientHeight
      ) {
        scrollParent.scrollBy({ top: deltaY, behavior: 'smooth' });
        return;
      }
      scrollParent = scrollParent.parentElement;
    }
    window.scrollBy({ top: deltaY, behavior: 'smooth' });
  }, [activeMedia, compact, isDesktopWeb, isPhoneExperience, windowHeight, windowWidth]);

  const handleLocateCurrentTrack = useCallback(() => {
    const currentMedia = activeMediaRef.current;
    if (!currentMedia) return;
    setIsPlayerMinimized(false);
    setIsMiniPlayerDismissed(false);
    pendingLocateTrackIdRef.current = currentMedia.id;
    setLocateRequestVersion((version) => version + 1);

    let context = activePlaybackViewRef.current;
    if (!context) {
      const playlistId = /[?&]list=([^&]+)/.exec(currentMedia.url)?.[1];
      if (playlistId) {
        context = {
          filter: 'playlists',
          mode: 'tastes',
          playlistId: decodeURIComponent(playlistId),
          artist: null,
          isArtistResultView: false,
          searchQuery: '',
        };
      }
    }
    const targetFilter = context?.playlistId ? 'playlists' : context?.filter;
    playerOriginFilterRef.current = targetFilter || activeFilter;
    restorePlayerFilterRef.current = targetFilter && targetFilter !== activeFilter ? targetFilter : null;
    if (!context) {
      requestAnimationFrame(() => scrollToActiveSongInList());
      return;
    }

    if (context.playlistId) {
      setActiveFilter('playlists');
      setMobileWebMusicMode('tastes');
      setIsArtistResultView(false);
      setSearchResults(null);
      setSearchError(null);
      if (selectedPlaylist?.id !== context.playlistId) {
        setSelectedPlaylist(null);
        setPendingPlaylistRestore({ storageKey: YOUTUBE_WEB_VIEW_STORAGE_KEY, id: context.playlistId });
      } else {
        setPendingPlaylistRestore(null);
      }
      return;
    }

    setPendingPlaylistRestore(null);
    setSelectedPlaylist(null);
    setActiveFilter(context.filter);
    setMobileWebMusicMode(context.mode);
    setSearchError(null);

    const shouldRestoreResults = context.isArtistResultView || context.mode === 'search';
    if (shouldRestoreResults) {
      const videos = mediaQueueToVideos(ytQueueRef.current);
      setSearchResults(videos);
      setIsArtistResultView(context.isArtistResultView);
      setSearchQuery(context.searchQuery);
      setArtistSearchError(null);
      if (context.isArtistResultView) {
        activeIndividualArtistRef.current = context.artist;
        setArtistResultName(context.artist?.title || currentMedia.subtitle);
        setArtistUploadsPlaylistId(context.artist?.uploadsPlaylistId || null);
        setArtistNextPageToken(null);
      }
    } else {
      setSearchResults(null);
      setIsArtistResultView(false);
      setArtistSearchError(null);
    }

    if (context.mode === 'artistMix' && artistMixVideos.length === 0) {
      const videos = mediaQueueToVideos(ytQueueRef.current);
      setArtistMixSnapshot({
        storageKey: artistMixStorageKey,
        videos,
        pool: videos,
        rounds: [],
        channelNames: artistMixChannelNames || currentMedia.subtitle,
      });
    }
  }, [
    artistMixChannelNames,
    artistMixStorageKey,
    artistMixVideos.length,
    activeFilter,
    scrollToActiveSongInList,
    selectedPlaylist?.id,
  ]);

  useEffect(() => {
    const targetId = pendingLocateTrackIdRef.current;
    if (Platform.OS !== 'web' || !targetId || activeMedia?.id !== targetId || typeof document === 'undefined') return;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const findAndCenter = () => {
      const activeElement = document.querySelector('[data-active-track="true"]');
      if (activeElement) {
        pendingLocateTrackIdRef.current = null;
        scrollToActiveSongInList();
        return;
      }
      attempts += 1;
      if (attempts < 12) timer = setTimeout(findAndCenter, 55);
    };
    timer = setTimeout(findAndCenter, 40);
    return () => { if (timer) clearTimeout(timer); };
  }, [
    activeFilter,
    activeMedia?.id,
    artistMixVideos,
    isArtistResultView,
    locateRequestVersion,
    mobileWebMusicMode,
    playlistVideos,
    scrollToActiveSongInList,
    searchResults,
    selectedPlaylist?.id,
  ]);

  useEffect(() => {
    const previousFilter = previousActiveFilterRef.current;
    if (previousFilter === activeFilter) return;
    previousActiveFilterRef.current = activeFilter;
    if (!supportsMobileFloatingPlayer || !activeMedia) return;

    if (restorePlayerFilterRef.current === activeFilter) {
      restorePlayerFilterRef.current = null;
      playerOriginFilterRef.current = activeFilter;
      setIsPlayerMinimized(false);
      setIsMiniPlayerDismissed(false);
      return;
    }

    if (playerOriginFilterRef.current === null) {
      playerOriginFilterRef.current = previousFilter;
    }
    if (activeFilter === playerOriginFilterRef.current) {
      playerOriginFilterRef.current = null;
      setIsPlayerMinimized(false);
      setIsMiniPlayerDismissed(false);
      return;
    }

    setPlayerViewMode('video');
    setIsMobileWebFullscreen(false);
    setIsPlayerMinimized(true);
  }, [activeFilter, activeMedia?.id, supportsMobileFloatingPlayer]);

  useEffect(() => {
    if (Platform.OS !== 'web' || !googleAccessToken || typeof document === 'undefined') return;
    let lastRefreshAt = Date.now();
    const refreshWhenVisible = () => {
      if (document.visibilityState !== 'visible' || Date.now() - lastRefreshAt < 45_000) return;
      lastRefreshAt = Date.now();
      void refreshYouTubePreferences().catch(() => {});
    };
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => document.removeEventListener('visibilitychange', refreshWhenVisible);
  }, [googleAccessToken, refreshYouTubePreferences]);

  const toggleMobileWebFullscreen = useCallback(() => {
    if (Platform.OS !== 'web') return;
    setPlayerViewMode('video');
    setIsMobileWebFullscreen((prev) => !prev);
  }, []);

  const visibleSearchResults = orderedSearchResults
    ? visibleYoutubeItems('search', orderedSearchResults)
    : null;
  const visiblePlaylistVideos = visibleYoutubeItems('playlist', orderedPlaylistVideos);
  const unhiddenYoutubePlaylists = hiddenYouTubePlaylistsLoaded
    ? youtubePlaylists.filter((playlist) => !hiddenYouTubePlaylistIds.includes(playlist.id))
    : [];
  const favoriteMusicPlaylist = youtubePlaylists.find(
    (playlist) => playlist.title.trim().toLocaleLowerCase() === 'music favoritas'
  );
  const availableYoutubePlaylists = hiddenYouTubePlaylistsLoaded
    ? unhiddenYoutubePlaylists.length > 0
      ? unhiddenYoutubePlaylists
      : favoriteMusicPlaylist
        ? [favoriteMusicPlaylist]
        : []
    : [];
  useEffect(() => {
    if (
      !hiddenYouTubePlaylistsLoaded ||
      unhiddenYoutubePlaylists.length > 0 ||
      !favoriteMusicPlaylist ||
      !hiddenYouTubePlaylistIds.includes(favoriteMusicPlaylist.id)
    ) return;
    setYouTubePlaylistHidden(favoriteMusicPlaylist.id, false);
  }, [favoriteMusicPlaylist?.id, hiddenYouTubePlaylistIds, hiddenYouTubePlaylistsLoaded, setYouTubePlaylistHidden, unhiddenYoutubePlaylists.length]);
  const visibleYoutubePlaylists = visibleYoutubeItems('playlists', availableYoutubePlaylists);
  const visibleSubscriptions = visibleYoutubeItems('channels', visibleChannelSubscriptions);
  const visibleRecommended = visibleYoutubeItems('mix', effectiveYoutubeRecommended);
  const visibleLikes = visibleYoutubeItems('likes', displayedLikes);
  const visibleBookmarks = visibleYoutubeItems('saved', youtubeBookmarks);
  const playlistCardWidth = isDesktopWeb
    ? Math.min(224, Math.max(160, (windowWidth - 170) / 4))
    : Math.max(132, (windowWidth - 48 * interfaceSizeScale) / 2);
  const renderPlaylistArtwork = (playlist: YouTubePlaylistItem, size: number) => {
    const covers = playlist.coverImages?.slice(0, 4) ?? [];
    const fallback = covers.length === 0 ? playlist.thumbnailUrl : '';
    return (
      <View
        style={{
          width: size,
          height: size,
          flexDirection: 'row',
          flexWrap: 'wrap',
          overflow: 'hidden',
          borderRadius: 12 * interfaceSizeScale,
          backgroundColor: '#171923',
          borderWidth: 1,
          borderColor: 'rgba(255,255,255,0.10)',
          marginBottom: 8 * interfaceSizeScale,
        }}
      >
        {[0, 1, 2, 3].map((index) => {
          const uri = covers[index] || (index === 0 ? fallback : '');
          return uri ? (
            <Image
              key={`${playlist.id}-cover-${index}`}
              source={{ uri }}
              resizeMode="cover"
              style={{
                width: '50%',
                height: '50%',
                borderWidth: 0.5,
                borderColor: 'rgba(8,10,16,0.6)',
              }}
            />
          ) : (
            <View
              key={`${playlist.id}-cover-empty-${index}`}
              style={{
                width: '50%',
                height: '50%',
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: index % 2 === 0 ? '#171923' : '#1D202B',
              }}
            >
              <Ionicons name="musical-notes" size={18 * interfaceSizeScale} color={COLORS.textMuted} />
            </View>
          );
        })}
      </View>
    );
  };
  const renderPlaylistGridCard = (playlist: YouTubePlaylistItem) => (
    <TouchableOpacity
      key={playlist.id}
      style={[
        styles.playlistGridCard,
        {
          width: playlistCardWidth,
          padding: 9 * interfaceSizeScale,
          borderRadius: 14 * interfaceSizeScale,
        },
      ]}
      onPress={() => handleOpenPlaylist(playlist)}
      onLongPress={() => setPlaylistContextMenu(playlist)}
      {...({ onContextMenu: (event: any) => handlePlaylistContextMenu(event, playlist) } as any)}
      accessibilityRole="button"
      accessibilityLabel={`Abrir playlist ${playlist.title}`}
    >
      {renderPlaylistArtwork(playlist, playlistCardWidth - 18 * interfaceSizeScale)}
      <Text style={[styles.playlistTitle, { fontSize: 13.5 * interfaceSizeScale }]} numberOfLines={2}>
        {playlist.title}
      </Text>
      <Text style={[styles.playlistOwner, { fontSize: 11.5 * interfaceSizeScale }]} numberOfLines={1}>
        {playlist.ownerTitle || googleProfile?.name || 'Tu cuenta'}
      </Text>
      <Text style={[styles.playlistCount, { fontSize: 11 * interfaceSizeScale }]}>
        Playlist • {playlist.itemCount} pistas
      </Text>
    </TouchableOpacity>
  );

  const youtubePlaylistSection = !isPhoneExperience && activeFilter === 'playlists' && !selectedPlaylist ? (
    <View ref={playlistSectionRef} style={[styles.section, { marginBottom: 22 * interfaceSizeScale }]}>
      <TouchableOpacity
        style={[styles.sectionHeader, { gap: 8 * interfaceSizeScale, marginBottom: 10 * interfaceSizeScale }]}
        onPress={() => setIsPlaylistSectionExpanded((expanded) => !expanded)}
        accessibilityRole="button"
        accessibilityState={{ expanded: isPlaylistSectionExpanded }}
      >
        <Text style={[styles.sectionTitle, styles.playlistSectionTitle]}>Tus Playlists</Text>
        <Ionicons
          name={isPlaylistSectionExpanded ? 'chevron-up' : 'chevron-down'}
          size={20 * interfaceSizeScale}
          color={COLORS.textMuted}
        />
      </TouchableOpacity>
      {isPlaylistSectionExpanded && (activeFilter as string) === 'home' && youtubePlaylists.length > 0 ? (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.carouselRow, { gap: 12 * interfaceSizeScale }]}>
            {visibleYoutubePlaylists.map((pl) => (
              <TouchableOpacity
                key={pl.id}
                style={[styles.playlistCard, { width: 142 * interfaceSizeScale }]}
                onPress={() => handleOpenPlaylist(pl)}
                onLongPress={() => setPlaylistContextMenu(pl)}
                {...({ onContextMenu: (event: any) => handlePlaylistContextMenu(event, pl) } as any)}
                accessibilityRole="button"
                accessibilityLabel={`Abrir playlist ${pl.title}`}
              >
                {renderPlaylistArtwork(pl, 142 * interfaceSizeScale)}
                <Text style={styles.playlistTitle} numberOfLines={2}>{pl.title}</Text>
                <Text style={styles.playlistCount}>{pl.itemCount} canciones</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
          {renderMoreYoutubeItems('playlists', availableYoutubePlaylists.length, visibleYoutubePlaylists.length)}
        </>
      ) : null}
      {isPlaylistSectionExpanded && activeFilter === 'playlists' ? (
        <>
          <View style={[styles.playlistGrid, { gap: 10 * interfaceSizeScale }]}>
            {visibleYoutubePlaylists.map(renderPlaylistGridCard)}
          </View>
          {visibleYoutubePlaylists.length === 0 ? (
            <Text style={styles.mobileWebEmptyText}>
              {youtubeLoading
                ? 'Cargando tus playlists…'
                : youtubeError || 'No hay playlists disponibles en esta cuenta.'}
            </Text>
          ) : null}
          {renderMoreYoutubeItems('playlists', availableYoutubePlaylists.length, visibleYoutubePlaylists.length)}
        </>
      ) : null}
      {isPlaylistSectionExpanded && (activeFilter as string) === 'home' && artistMixSubscriptions.length > 0 && !isDesktopWeb ? (
        <View style={[styles.artistMixCard, { marginTop: 12 * interfaceSizeScale, padding: 11 * interfaceSizeScale, borderRadius: 15 * interfaceSizeScale }]}>
          <TouchableOpacity
            style={[styles.artistMixToggle, { gap: 10 * interfaceSizeScale, minHeight: 42 * interfaceSizeScale }]}
            onPress={() => {
              setIsArtistMixPickerOpen((open) => !open);
              setArtistMixError(null);
            }}
            accessibilityRole="button"
            accessibilityState={{ expanded: isArtistMixPickerOpen }}
          >
            <View style={[styles.artistMixToggleIcon, { width: 34 * interfaceSizeScale, height: 34 * interfaceSizeScale, borderRadius: 12 * interfaceSizeScale }]}>
              <Ionicons name="shuffle" size={17 * interfaceSizeScale} color={COLORS.cyan} />
            </View>
            <View style={styles.artistMixToggleTextWrap}>
              <Text style={styles.artistMixToggleTitle}>Mezcla de artistas</Text>
              <Text style={styles.artistMixToggleSubtitle}>
                Elige canales que sigues y combina sus canciones
              </Text>
            </View>
            <Ionicons
              name={isArtistMixPickerOpen ? 'chevron-up' : 'chevron-down'}
              size={18 * interfaceSizeScale}
              color={COLORS.textMuted}
            />
          </TouchableOpacity>
          {isArtistMixPickerOpen ? (
            <View style={[styles.artistMixPicker, { marginTop: 9 * interfaceSizeScale, paddingTop: 9 * interfaceSizeScale }]}>
              <Text style={styles.artistMixHint}>
                {artistSelectionLoaded
                  ? `Se muestran todos tus canales visibles. Elige los artistas que quieras incluir en la mezcla.`
                  : 'Cargando tu selección guardada…'}
              </Text>
              <ScrollView
                style={[styles.artistMixChannelList, { maxHeight: 260 * interfaceSizeScale }]}
                nestedScrollEnabled
                showsVerticalScrollIndicator
              >
                {artistMixSubscriptions.map((sub) => {
                  const selected = selectedMixArtistIds.includes(sub.id);
                  return (
                    <TouchableOpacity
                      key={`artist-mix-${sub.id}`}
                      style={[styles.artistMixChannelRow, { minHeight: 43 * interfaceSizeScale, gap: 9 * interfaceSizeScale, paddingHorizontal: 7 * interfaceSizeScale, borderRadius: 10 * interfaceSizeScale }, selected && styles.artistMixChannelRowSelected]}
                      onPress={() => {
                        if (!artistSelectionLoaded) return;
                        if (selected) {
                          updateSelectedArtistIds((current) => current.filter((id) => id !== sub.id));
                          setArtistMixError(null);
                        } else {
                          updateSelectedArtistIds((current) => current.includes(sub.id)
                            ? current
                            : [...current.filter((id) => artistMixSubscriptions.some((channel) => channel.id === id)), sub.id]);
                          setArtistMixError(null);
                        }
                      }}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: selected, disabled: !artistSelectionLoaded }}
                      disabled={!artistSelectionLoaded}
                    >
                      {sub.thumbnailUrl ? (
                        <Image source={{ uri: sub.thumbnailUrl }} style={[styles.artistMixAvatar, { width: 30 * interfaceSizeScale, height: 30 * interfaceSizeScale, borderRadius: 15 * interfaceSizeScale }]} />
                      ) : (
                        <View style={[styles.artistMixAvatar, styles.thumbFallback, { width: 30 * interfaceSizeScale, height: 30 * interfaceSizeScale, borderRadius: 15 * interfaceSizeScale }]}>
                          <Ionicons name="person" size={16 * interfaceSizeScale} color="#FFF" />
                        </View>
                      )}
                      <Text style={styles.artistMixChannelName} numberOfLines={1}>{sub.title}</Text>
                      <Ionicons
                        name={selected ? 'checkbox' : 'square-outline'}
                        size={19 * interfaceSizeScale}
                        color={selected ? COLORS.cyan : COLORS.textMuted}
                      />
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
              {artistMixError ? <Text style={styles.artistMixError}>{artistMixError}</Text> : null}
              <TouchableOpacity
                style={[
                  styles.artistMixBuildButton,
                  { minHeight: 38 * interfaceSizeScale, marginTop: 9 * interfaceSizeScale, paddingHorizontal: 13 * interfaceSizeScale, borderRadius: 12 * interfaceSizeScale, gap: 7 * interfaceSizeScale },
                  (!artistSelectionLoaded || selectedMixArtistIds.length === 0 || artistMixLoading) && styles.artistMixBuildButtonDisabled,
                ]}
                onPress={() => void handleBuildArtistMix()}
                disabled={!artistSelectionLoaded || selectedMixArtistIds.length === 0 || artistMixLoading}
                accessibilityRole="button"
              >
                {artistMixLoading ? (
                  <ActivityIndicator size="small" color="#071117" />
                ) : (
                  <Ionicons name="play" size={15 * interfaceSizeScale} color="#071117" />
                )}
                <Text style={styles.artistMixBuildButtonText}>
                  {artistMixLoading ? 'Buscando canciones…' : `Crear mezcla (${selectedMixArtistIds.length})`}
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}
          {artistMixVideos.length > 0 ? (
            <View style={[styles.artistMixReadyRow, { gap: 8 * interfaceSizeScale, marginTop: 10 * interfaceSizeScale, paddingTop: 9 * interfaceSizeScale }]}>
              <View style={styles.artistMixReadyMeta}>
                <Text style={styles.artistMixReadyTitle} numberOfLines={1}>
                  {artistMixVideos.length} canciones listas
                </Text>
                <Text style={styles.artistMixReadySubtitle} numberOfLines={1}>
                  {artistMixChannelNames}
                </Text>
              </View>
              <TouchableOpacity
                style={[styles.artistMixRemixButton, { gap: 5 * interfaceSizeScale, paddingHorizontal: 10 * interfaceSizeScale, paddingVertical: 7 * interfaceSizeScale, borderRadius: 15 * interfaceSizeScale }]}
                onPress={() => void handleRemixArtistMix()}
                accessibilityRole="button"
                accessibilityLabel="Remezclar canciones de los artistas elegidos"
              >
                <Ionicons name="shuffle" size={15 * interfaceSizeScale} color="#061015" />
                <Text style={styles.artistMixRemixText}>Remezclar</Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  ) : null;

  const phonePlaylistSection = isPhoneExperience && activeFilter === 'playlists' && !selectedPlaylist ? (
    <View style={[styles.section, { marginBottom: 12 * interfaceSizeScale }]}>
      <Text style={[styles.sectionTitle, { marginBottom: 10 * interfaceSizeScale }]}>Tus Playlists</Text>
      <View style={[styles.playlistGrid, { gap: 10 * interfaceSizeScale }]}>
        {visibleYoutubePlaylists.map(renderPlaylistGridCard)}
      </View>
      {visibleYoutubePlaylists.length === 0 ? (
        <Text style={styles.mobileWebEmptyText}>
          {youtubeLoading
            ? 'Cargando tus playlists…'
            : youtubeError || 'No hay playlists disponibles en esta cuenta.'}
        </Text>
      ) : null}
      {renderMoreYoutubeItems('playlists', availableYoutubePlaylists.length, visibleYoutubePlaylists.length)}
    </View>
  ) : null;

  const selectedPlaylistHero = Platform.OS === 'web' && !compact && activeFilter === 'playlists' && selectedPlaylist ? (() => {
    const coverUris = Array.from(new Set([
      ...(selectedPlaylist.coverImages || []),
      ...playlistVideos.map((video) => video.thumbnailUrl),
      selectedPlaylist.thumbnailUrl,
    ].filter(Boolean))).slice(0, 4);
    const artworkSize = isPhoneExperience
      ? Math.max(120, Math.min(158, windowWidth * 0.4))
      : 96 * interfaceSizeScale;
    const ownerName = selectedPlaylist.ownerTitle || googleProfile?.name || 'Tu cuenta';

    return (
      <View
        style={{
          marginBottom: 12 * interfaceSizeScale,
          padding: (isPhoneExperience ? 14 : 12) * interfaceSizeScale,
          borderRadius: 18 * interfaceSizeScale,
          borderWidth: 1,
          borderColor: `${accentColor}52`,
          backgroundColor: 'rgba(13, 15, 24, 0.9)',
          ...(Platform.OS === 'web' ? { backdropFilter: 'blur(16px)' } : null),
        } as any}
      >
        <View
          style={{
            flexDirection: isPhoneExperience ? 'column' : 'row',
            alignItems: 'center',
            justifyContent: isPhoneExperience ? 'center' : 'flex-start',
            gap: 12 * interfaceSizeScale,
          }}
        >
          <View
            style={{
              width: artworkSize,
              height: artworkSize,
              flexDirection: 'row',
              flexWrap: 'wrap',
              overflow: 'hidden',
              borderRadius: 14 * interfaceSizeScale,
              borderWidth: 1,
              borderColor: 'rgba(255,255,255,0.14)',
              backgroundColor: '#171923',
            }}
          >
            {[0, 1, 2, 3].map((index) => coverUris[index] ? (
              <Image
                key={`${selectedPlaylist.id}-hero-${index}`}
                source={{ uri: coverUris[index] }}
                resizeMode="cover"
                style={{ width: '50%', height: '50%' }}
              />
            ) : (
              <View
                key={`${selectedPlaylist.id}-hero-empty-${index}`}
                style={{ width: '50%', height: '50%', alignItems: 'center', justifyContent: 'center', backgroundColor: index % 2 ? '#1D202B' : '#171923' }}
              >
                <Ionicons name="musical-notes" size={18 * interfaceSizeScale} color={COLORS.textMuted} />
              </View>
            ))}
          </View>
          <View style={{ flex: isPhoneExperience ? undefined : 1, minWidth: 0, alignItems: isPhoneExperience ? 'center' : 'flex-start' }}>
            <Text style={{ color: '#FFFFFF', fontSize: (isPhoneExperience ? 20 : 18) * interfaceSizeScale, fontWeight: '900', textAlign: isPhoneExperience ? 'center' : 'left' }} numberOfLines={2}>
              {selectedPlaylist.title}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 * interfaceSizeScale, marginTop: 8 * interfaceSizeScale }}>
              {googleProfile?.picture ? (
                <Image source={{ uri: googleProfile.picture }} style={{ width: 24 * interfaceSizeScale, height: 24 * interfaceSizeScale, borderRadius: 12 * interfaceSizeScale }} />
              ) : null}
              <Text style={{ color: COLORS.textSecondary, fontSize: 12 * interfaceSizeScale }} numberOfLines={1}>{ownerName}</Text>
            </View>
            <Text style={{ color: COLORS.textMuted, fontSize: 11 * interfaceSizeScale, marginTop: 6 * interfaceSizeScale }}>
              Playlist de YouTube • {selectedPlaylist.itemCount} {selectedPlaylist.itemCount === 1 ? 'pista' : 'pistas'}
            </Text>
          </View>
        </View>
      </View>
    );
  })() : null;

  const youtubeArtistSection = (activeFilter === 'home' || activeFilter === 'channels') &&
    visibleChannelSubscriptions.length > 0 ? (
    <View style={[styles.section, { marginBottom: (isPhoneExperience ? 4 : 22) * interfaceSizeScale }]}>
      <View style={[styles.channelSectionHeader, { marginBottom: 10 * interfaceSizeScale }]}>
        <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>Artistas que sigues</Text>
      </View>
      {visibleSubscriptions.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.carouselRow, { gap: 12 * interfaceSizeScale }]}>
        {visibleSubscriptions.map((sub) => (
          <TouchableOpacity
            key={sub.id}
            style={[styles.channelCard, { width: 90 * interfaceSizeScale }]}
            onPress={() => void handleArtistPress(sub)}
            {...({ onContextMenu: (event: any) => handleChannelContextMenu(event, sub) } as any)}
          >
            {sub.thumbnailUrl ? (
              <Image source={{ uri: sub.thumbnailUrl }} style={[styles.channelAvatar, { width: 72 * interfaceSizeScale, height: 72 * interfaceSizeScale, borderRadius: 36 * interfaceSizeScale, marginBottom: 6 * interfaceSizeScale }]} />
            ) : (
              <View style={[styles.channelAvatar, styles.thumbFallback, { width: 72 * interfaceSizeScale, height: 72 * interfaceSizeScale, borderRadius: 36 * interfaceSizeScale, marginBottom: 6 * interfaceSizeScale }]}><Ionicons name="person" size={24 * interfaceSizeScale} color="#FFF" /></View>
            )}
            <Text style={styles.channelName} numberOfLines={2}>{sub.title}</Text>
          </TouchableOpacity>
        ))}
        </ScrollView>
      ) : null}
      {renderMoreYoutubeItems('channels', visibleChannelSubscriptions.length, visibleSubscriptions.length)}
    </View>
  ) : null;

  const playlistFollowedArtistsSection =
    Platform.OS === 'web' && isDesktopWeb && !isTvEdition && selectedPlaylist && visibleSubscriptions.length > 0 ? (
      <View style={[styles.section, { marginTop: 18 * interfaceSizeScale, marginBottom: 14 * interfaceSizeScale }]}>
        <View style={[styles.channelSectionHeader, { marginBottom: 10 * interfaceSizeScale }]}>
          <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>Artistas que sigues</Text>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[styles.carouselRow, { gap: 12 * interfaceSizeScale }]}
        >
          {visibleSubscriptions.map((sub) => (
            <TouchableOpacity
              key={`playlist-following-${sub.id}`}
              style={[styles.channelCard, { width: 90 * interfaceSizeScale }]}
              onPress={() => void handleArtistPress(sub)}
              {...({ onContextMenu: (event: any) => handleChannelContextMenu(event, sub) } as any)}
            >
              {sub.thumbnailUrl ? (
                <Image source={{ uri: sub.thumbnailUrl }} style={[styles.channelAvatar, { width: 72 * interfaceSizeScale, height: 72 * interfaceSizeScale, borderRadius: 36 * interfaceSizeScale, marginBottom: 6 * interfaceSizeScale }]} />
              ) : (
                <View style={[styles.channelAvatar, styles.thumbFallback, { width: 72 * interfaceSizeScale, height: 72 * interfaceSizeScale, borderRadius: 36 * interfaceSizeScale, marginBottom: 6 * interfaceSizeScale }]}><Ionicons name="person" size={24 * interfaceSizeScale} color="#FFF" /></View>
              )}
              <Text style={styles.channelName} numberOfLines={2}>{sub.title}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>
    ) : null;

  const playFromQueue = useCallback(
    (
      items: ActivePlayerMedia[],
      index: number,
      seed?: string,
      source: 'mix' | 'other' = 'other'
    ) => {
      const allowedItems = items.filter((item) => !isYouTubeShortVideo(item));
      if (allowedItems.length === 0) return;
      const requestedId = items[Math.max(0, Math.min(index, items.length - 1))]?.id;
      const requestedIndex = allowedItems.findIndex((item) => item.id === requestedId);
      const safeIndex = requestedIndex >= 0 ? requestedIndex : 0;
      const target = { ...allowedItems[safeIndex], autoPlay: true };
      stopNativeAudioRef.current();
      pauseForExternalPlayback();
      playbackPositionRef.current = 0;
      setIsCompactPlayerDismissed(false);
      endedKeyRef.current = null;
      webAckRef.current = false;
      const targetVideoId = extractEmbedVideoId(target.embedUrl);
      const canReuseTvWebView =
        isTvEdition &&
        Platform.OS === 'android' &&
        Boolean(nativeWebViewRef.current) &&
        Boolean(activeMediaRef.current) &&
        Boolean(targetVideoId);

      setYtQueue(allowedItems);
      setYtQueueIndex(safeIndex);
      setYtQueueSource(source);
      originalYtQueueRef.current = null;
      setIsQueueShuffled(false);
      setIsCurrentTrackRepeated(false);
      activePlaybackViewRef.current = {
        filter: selectedPlaylist ? 'playlists' : activeFilter,
        mode: mobileWebMusicMode,
        playlistId: selectedPlaylist?.id ?? null,
        artist: isArtistResultView ? activeIndividualArtistRef.current : null,
        isArtistResultView,
        searchQuery,
      };
      setActiveMedia(target);
      setHasStartedPlayback(true);
      if (canReuseTvWebView && targetVideoId) {
        const current = activeMediaRef.current;
        lastBgAdvanceRef.current = Date.now();
        nativeIntendedPlayingRef.current = true;
        setWvFreeze((prev) =>
          prev ?? (current ? { media: current, nonce: playNonceRef.current } : null)
        );
        sendYouTubeLoadVideo(targetVideoId);
      } else {
        setIsYoutubePlaying(false);
        setPlayNonce((n) => n + 1);
      }
      if (seed) {
        recordYouTubeSeed(seed);
      }
    },
    [activeFilter, isAppPhone, isArtistResultView, isTvEdition, mobileWebMusicMode, pauseForExternalPlayback, recordYouTubeSeed, searchQuery, selectedPlaylist, sendYouTubeLoadVideo]
  );

  const playPlaylistVideo = useCallback(
    (video: YouTubeVideoItem) => {
      const orderedIndex = orderedPlaylistVideos.indexOf(video);
      if (orderedIndex < 0) return;

      const queue = videosToMediaQueue(orderedPlaylistVideos);
      const queueIndex = orderedPlaylistVideos
        .slice(0, orderedIndex)
        .filter((item) => !isYouTubeShortVideo(item)).length;
      if (queue[queueIndex]?.id !== video.id) return;
      playFromQueue(queue, queueIndex, video.channelTitle);
    },
    [orderedPlaylistVideos, playFromQueue]
  );

  const addVideoToTasteList = useCallback(async (video: YouTubeVideoItem) => {
    let existing = storedTasteAdditions?.storageKey === tasteAdditionsStorageKey
      ? storedTasteAdditions.videos
      : [];
    if (storedTasteAdditions?.storageKey !== tasteAdditionsStorageKey) {
      try {
        const raw = await AsyncStorage.getItem(tasteAdditionsStorageKey);
        const parsed: unknown = raw ? JSON.parse(raw) : [];
        existing = Array.isArray(parsed) ? parsed.filter(isYouTubeVideoItem).filter((item) => !isYouTubeShortVideo(item)) : [];
      } catch {
        existing = [];
      }
    }
    const additions = mergeYouTubeVideosById([video], existing);
    setStoredTasteAdditions({ storageKey: tasteAdditionsStorageKey, videos: additions });
    await AsyncStorage.setItem(tasteAdditionsStorageKey, JSON.stringify(additions)).catch(() => {});
    return additions;
  }, [storedTasteAdditions, tasteAdditionsStorageKey]);

  const enterMobileWebMode = useCallback((nextMode: MobileWebMusicMode, keepArtistMix = false, forceArtistPicker = false) => {
    setMobileWebMusicMode(nextMode);
    setIsArtistMixPickerOpen(
      nextMode === 'artistMix' &&
      (forceArtistPicker || (!keepArtistMix && artistMixVideos.length === 0))
    );
    setSearchResults(null);
    setSearchError(null);
    if (nextMode !== 'tastes' || pendingSearchVideoRef.current?.id !== activeMedia?.id) {
      pendingSearchVideoRef.current = null;
    }
  }, [activeMedia?.id, artistMixVideos.length]);

  const promptToResumeArtistMix = useCallback(() => {
    const keepArtistMix = () => {
      artistMixNeedsConfirmationRef.current = false;
      artistMixExternalReturnRef.current = false;
      enterMobileWebMode('artistMix', true);
    };
    const chooseArtistsAgain = () => {
      artistMixNeedsConfirmationRef.current = false;
      artistMixExternalReturnRef.current = false;
      setArtistMixVideos([]);
      setArtistMixChannelNames('');
      setStoredArtistSelection({ storageKey: artistMixSelectionStorageKey, ids: [] });
      enterMobileWebMode('artistMix', false, true);
    };
    const message = '¿Quieres mantener la lista actual de la Mezcla de artistas?';
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (window.confirm(message)) keepArtistMix();
      else chooseArtistsAgain();
    } else {
      Alert.alert('Mezcla de artistas', message, [
        { text: 'No, elegir de nuevo', style: 'destructive', onPress: chooseArtistsAgain },
        { text: 'Sí, mantener', onPress: keepArtistMix },
      ]);
    }
  }, [artistMixSelectionStorageKey, enterMobileWebMode, setArtistMixChannelNames, setArtistMixVideos]);

  useEffect(() => {
    if (!isVisible) {
      if (wasYoutubeVisibleRef.current && artistMixVideos.length > 0 && artistMixCacheReadyKey === artistMixStorageKey) {
        artistMixNeedsConfirmationRef.current = true;
        artistMixExternalReturnRef.current = true;
      }
      wasYoutubeVisibleRef.current = false;
      return;
    }

    if (!wasYoutubeVisibleRef.current) {
      wasYoutubeVisibleRef.current = true;
      if (artistMixExternalReturnRef.current && mobileWebMusicMode === 'artistMix' && artistMixVideos.length > 0) {
        artistMixExternalReturnRef.current = false;
        const timer = setTimeout(promptToResumeArtistMix, 250);
        return () => clearTimeout(timer);
      }
    }
  }, [artistMixCacheReadyKey, artistMixStorageKey, artistMixVideos.length, isVisible, mobileWebMusicMode, promptToResumeArtistMix]);

  const handleMobileWebModePress = (mode: MobileWebMusicMode) => {
    if (mode === 'artistMix' && artistMixCacheReadyKey !== artistMixStorageKey) return;

    if (mode === 'tastes' && isYouTubeSearchView &&
      pendingSearchVideoRef.current?.id === activeMedia?.id && activeMedia) {
      const selectedVideo = pendingSearchVideoRef.current;
      if (!selectedVideo) return;
      enterMobileWebMode('tastes');
      const addSelectedToTastes = async () => {
        let tasteVideos = youtubeRecommended;
        if (tasteVideos.length === 0 && googleAccessToken) {
          tasteVideos = await refreshYouTubeMix([selectedVideo.id]);
        }
        const currentBeforeSave = activeMediaRef.current;
        if (!currentBeforeSave || currentBeforeSave.id !== selectedVideo.id) return;
        const additions = await addVideoToTasteList(selectedVideo);
        const current = activeMediaRef.current;
        if (!current || current.id !== selectedVideo.id) return;
        const fullTasteList = mergeYouTubeVideosById(additions, tasteVideos);
        const recommendedQueue = videosToMediaQueue(fullTasteList.filter((video) => video.id !== current.id));
        const nextQueue = [current, ...recommendedQueue];
        ytQueueRef.current = nextQueue;
        ytQueueIndexRef.current = 0;
        ytQueueSourceRef.current = 'mix';
        activePlaybackViewRef.current = {
          filter: 'home',
          mode: 'tastes',
          playlistId: null,
          artist: null,
          isArtistResultView: false,
          searchQuery: '',
        };
        setYtQueue(nextQueue);
        setYtQueueIndex(0);
        setYtQueueSource('mix');
        recordYouTubeSeed(selectedVideo.channelTitle);
        persistPlaybackRef.current(true);
      };
      const clearPending = () => { pendingSearchVideoRef.current = null; };
      const message = `¿Quieres añadir “${selectedVideo.title}” al inicio de la cola de Tus gustos?`;
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        if (window.confirm(message)) void addSelectedToTastes();
        clearPending();
      } else {
        Alert.alert('Añadir a Tus gustos', message, [
          { text: 'No', style: 'cancel', onPress: clearPending },
          { text: 'Sí', onPress: () => { void addSelectedToTastes(); clearPending(); } },
        ]);
      }
      return;
    }

    if (mode === 'artistMix' && mobileWebMusicMode !== 'artistMix' && artistMixVideos.length > 0 && artistMixNeedsConfirmationRef.current) {
      promptToResumeArtistMix();
      return;
    }

    enterMobileWebMode(mode);
  };

  const handleBuildArtistMix = async () => {
    if (artistMixCacheReadyKey !== artistMixStorageKey) return;
    const selectedChannels = artistMixSubscriptions
      .filter((channel) => selectedMixArtistIds.includes(channel.id));
    if (selectedChannels.length === 0 || artistMixLoading) return;
    setArtistMixLoading(true);
    setArtistMixError(null);
    try {
      const token = await getValidGoogleAccessToken();
      if (!token) {
        setArtistMixError('Vuelve a conectar Google para cargar las canciones de tus canales.');
        return;
      }
      const channelQueues: YouTubeVideoItem[][] = [];
      // Fetch every selected channel without flooding MediaStore/API requests
      // when a user follows a large number of creators.
      const pagesPerArtist = selectedChannels.length <= 5 ? 5 : 3;
      for (let start = 0; start < selectedChannels.length; start += 4) {
        const batch = selectedChannels.slice(start, start + 4);
        const batchQueues = await Promise.all(batch.map(async (channel) => {
          const collected: YouTubeVideoItem[] = [];
          if (channel.uploadsPlaylistId) {
            try {
              const catalog = await fetchYouTubeArtistCatalogPages(token, channel.uploadsPlaylistId, pagesPerArtist);
              collected.push(...catalog);
            } catch {
              // Fall back to music search for channels whose upload list is unavailable.
            }
          }
          if (collected.length < 40) {
            try {
              const candidates = await searchYouTubeMusic(token, `${channel.title} musica`, 25, 'viewCount');
              const valid = await filterYouTubeMusicSongs(token, candidates, null);
              collected.push(...valid);
            } catch {
              // Ignore search fallback error if uploads already yielded tracks.
            }
          }
          return collected;
        }));
        channelQueues.push(...batchQueues);
      }
      const unique = new Map<string, YouTubeVideoItem>();
      channelQueues.flat().forEach((video) => unique.set(video.id, video));
      const pool = Array.from(unique.values());
      const { videos: mixed, nextRounds } = rotateArtistMixFromPool(pool, artistMixRounds, 120);
      if (mixed.length === 0) {
        setArtistMixError('No encontramos canciones válidas en los canales seleccionados.');
        return;
      }
      const channelNames = selectedChannels.map((channel) => channel.title);
      setArtistMixSnapshot({
        storageKey: artistMixStorageKey,
        videos: mixed,
        pool,
        rounds: nextRounds,
        channelNames: channelNames.join(' • '),
      });
      artistMixNeedsConfirmationRef.current = false;
      artistMixExternalReturnRef.current = false;
      setIsArtistResultView(false);
      setSearchResults(null);
      setSelectedPlaylist(null);
      setArtistMixError(null);
      playFromQueue(videosToMediaQueue(mixed), 0, channelNames.join(', '));
      setIsArtistMixPickerOpen(false);
    } catch (error) {
      setArtistMixError(
        error instanceof Error && error.message === 'SESSION_EXPIRED'
          ? 'Tu sesión de Google expiró. Vuelve a conectarla e inténtalo otra vez.'
          : 'No se pudo crear la mezcla. Revisa tu conexión e inténtalo otra vez.'
      );
    } finally {
      setArtistMixLoading(false);
    }
  };

  const handleRemixArtistMix = async () => {
    let sourcePool = artistMixPool.length > 0 ? [...artistMixPool] : [...artistMixVideos];
    if (sourcePool.length === 0 || artistMixLoading) return;

    const lastRoundSet = new Set(artistMixRounds[0] || []);
    const freshCount = sourcePool.filter((video) => !lastRoundSet.has(video.id)).length;
    const selectedChannels = artistMixSubscriptions.filter((channel) =>
      selectedMixArtistIds.includes(channel.id)
    );

    // If the cached pool doesn't have enough fresh songs for a 120-track rotation, expand it from YouTube.
    if ((freshCount < 90 || sourcePool.length < 180) && selectedChannels.length > 0) {
      setArtistMixLoading(true);
      try {
        const token = await getValidGoogleAccessToken();
        if (token) {
          const sampleChannels = shuffleVideos(
            selectedChannels.map((c) => c as unknown as YouTubeVideoItem)
          ) as unknown as YouTubeSubscriptionItem[];
          const pickedChannels = sampleChannels.slice(0, 6);
          const modifiers = ['hits', 'feat', 'remix', 'musica'];
          const orders: Array<'relevance' | 'viewCount' | 'date'> = ['viewCount', 'date', 'relevance'];
          const modifier = modifiers[Math.floor(Math.random() * modifiers.length)];
          const order = orders[Math.floor(Math.random() * orders.length)];

          const extraLists = await Promise.all(
            pickedChannels.map(async (channel) => {
              const items: YouTubeVideoItem[] = [];
              if (channel.uploadsPlaylistId) {
                try {
                  const catalog = await fetchYouTubeArtistCatalogPages(token, channel.uploadsPlaylistId, 4);
                  items.push(...catalog);
                } catch {
                  // Continue with search fallback.
                }
              }
              try {
                const searched = await searchYouTubeMusic(token, `${channel.title} ${modifier}`, 20, order);
                const valid = await filterYouTubeMusicSongs(token, searched, null);
                items.push(...valid);
              } catch {
                // Keep whatever was already fetched.
              }
              return items;
            })
          );

          const merged = new Map<string, YouTubeVideoItem>();
          sourcePool.forEach((v) => merged.set(v.id, v));
          extraLists.flat().forEach((v) => merged.set(v.id, v));
          sourcePool = Array.from(merged.values());
        }
      } finally {
        setArtistMixLoading(false);
      }
    }

    const previousFirstId = artistMixVideos[0]?.id;
    const { videos: remixed, nextRounds } = rotateArtistMixFromPool(sourcePool, artistMixRounds, 120);
    if (remixed.length > 1 && remixed[0]?.id === previousFirstId) {
      remixed.push(remixed.shift() as YouTubeVideoItem);
    }
    setArtistMixSnapshot((current) => ({
      storageKey: artistMixStorageKey,
      videos: remixed,
      pool: sourcePool,
      rounds: nextRounds,
      channelNames: current?.storageKey === artistMixStorageKey ? current.channelNames : artistMixChannelNames,
    }));
    artistMixNeedsConfirmationRef.current = false;
    playFromQueue(videosToMediaQueue(remixed), 0, artistMixChannelNames || 'Mezcla de artistas');
  };

  const playNextYoutube = useCallback(async () => {
    const q = ytQueueRef.current;
    const idx = ytQueueIndexRef.current;
    if (q.length === 0) return;

    // When the entire "Para ti" mix finishes, auto-remix and keep playing fresh songs
    if (ytQueueSourceRef.current === 'mix' && idx >= q.length - 1) {
      let freshMix: YouTubeVideoItem[] = [];
      try {
        freshMix = await refreshYouTubeMix(q.map((item) => item.id));
      } catch {
        // Keep the current queue moving if refreshing recommendations fails.
      }
      if (freshMix.length > 0 && tasteAddedVideos.length > 0) {
        const playedIds = new Set(q.map((item) => item.id));
        freshMix = mergeYouTubeVideosById(
          tasteAddedVideos.filter((video) => !playedIds.has(video.id)),
          freshMix
        );
      }
      if (freshMix.length > 0) {
        const nextQueue = videosToMediaQueue(freshMix);
        const firstNew = { ...nextQueue[0], autoPlay: true };
        const isWebReusableIframe =
          Platform.OS === 'web' &&
          webAckRef.current &&
          Boolean(webIframeRef.current?.contentWindow);
        const isAndroidReusablePlayer =
          Platform.OS === 'android' &&
          Boolean(nativeWebViewRef.current) &&
          Boolean(activeMediaRef.current);
        const isBackgroundPlayback =
          Platform.OS === 'android' &&
          backgroundPlaybackRef.current &&
          (nativeOwnsRef.current || AppState.currentState !== 'active');
        pauseForExternalPlayback();
        endedKeyRef.current = null;
        if (!isWebReusableIframe) {
          webAckRef.current = false;
        }
        setYtQueue(nextQueue);
        setYtQueueIndex(0);
        setYtQueueSource('mix');
        setActiveMedia(firstNew);
        setHasStartedPlayback(true);
        const firstVideoId = extractEmbedVideoId(firstNew.embedUrl);
        if ((isBackgroundPlayback || isAndroidReusablePlayer || isWebReusableIframe) && firstVideoId) {
          const current = activeMediaRef.current;
          if (isBackgroundPlayback) {
            lastBgAdvanceRef.current = Date.now();
            advancedInBackgroundRef.current = true;
          } else if (isAndroidReusablePlayer) {
            lastBgAdvanceRef.current = Date.now();
            nativeIntendedPlayingRef.current = true;
          } else {
            webIntendedPlayingRef.current = true;
            syncWebMediaSessionRef.current(true, firstNew);
          }
          setWvFreeze((prev) =>
            prev ?? (current ? { media: current, nonce: playNonceRef.current } : null)
          );
          if (isBackgroundPlayback && !nativeOwnsRef.current) {
            await startBackgroundSessionRef.current(firstNew);
          }
          sendYouTubeLoadVideo(firstVideoId);
        } else {
          setIsYoutubePlaying(false);
          setPlayNonce((n) => n + 1);
        }
        return;
      }
    }

    const nextIdx = (idx + 1) % q.length;
    const nextItem = { ...q[nextIdx], autoPlay: true };

    // Keep the official embed mounted while background playback advances.
    const nextVideoId = extractEmbedVideoId(nextItem.embedUrl);
    const isAndroidBackground =
      Platform.OS === 'android' &&
      backgroundPlaybackRef.current &&
      (nativeOwnsRef.current || AppState.currentState !== 'active');
    const isAndroidReusablePlayer =
      Platform.OS === 'android' &&
      Boolean(nativeWebViewRef.current) &&
      Boolean(activeMediaRef.current);
    const isWebReusableIframe =
      Platform.OS === 'web' &&
      webAckRef.current &&
      Boolean(webIframeRef.current?.contentWindow);
    if ((isAndroidBackground || isAndroidReusablePlayer || isWebReusableIframe) && nextVideoId) {
      const current = activeMediaRef.current;
      pauseForExternalPlayback();
      endedKeyRef.current = null;
      if (isAndroidBackground) {
        lastBgAdvanceRef.current = Date.now();
        advancedInBackgroundRef.current = true;
      } else if (isAndroidReusablePlayer) {
        lastBgAdvanceRef.current = Date.now();
        nativeIntendedPlayingRef.current = true;
      } else {
        webIntendedPlayingRef.current = true;
        syncWebMediaSessionRef.current(true, nextItem);
      }
      setWvFreeze((prev) =>
        prev ?? (current ? { media: current, nonce: playNonceRef.current } : null)
      );
      setYtQueueIndex(nextIdx);
      setActiveMedia(nextItem);
      setHasStartedPlayback(true);
      if (isAndroidBackground && !nativeOwnsRef.current) {
        await startBackgroundSessionRef.current(nextItem);
      }
      sendYouTubeLoadVideo(nextVideoId);
      if (nextItem.subtitle && nextItem.subtitle !== 'Enlace guardado') {
        recordYouTubeSeed(nextItem.subtitle);
      }
      return;
    }

    pauseForExternalPlayback();
    endedKeyRef.current = null;
    webAckRef.current = false;
    setYtQueueIndex(nextIdx);
    setActiveMedia(nextItem);
    setHasStartedPlayback(true);
    setIsYoutubePlaying(false);
    setPlayNonce((n) => n + 1);
    if (nextItem.subtitle && nextItem.subtitle !== 'Enlace guardado') {
      recordYouTubeSeed(nextItem.subtitle);
    }
  }, [pauseForExternalPlayback, recordYouTubeSeed, refreshYouTubeMix, sendYouTubeLoadVideo, tasteAddedVideos]);

  const toggleFullscreenShuffle = () => {
    const current = activeMediaRef.current;
    const queue = ytQueueRef.current;
    if (!current || queue.length < 2) return;

    if (isQueueShuffled && originalYtQueueRef.current) {
      const restored = originalYtQueueRef.current;
      const restoredIndex = Math.max(0, restored.findIndex((item) => item.id === current.id));
      originalYtQueueRef.current = null;
      ytQueueRef.current = restored;
      ytQueueIndexRef.current = restoredIndex;
      setYtQueue(restored);
      setYtQueueIndex(restoredIndex);
      setIsQueueShuffled(false);
      return;
    }

    const rest = queue.filter((item) => item.id !== current.id);
    for (let index = rest.length - 1; index > 0; index -= 1) {
      const randomIndex = Math.floor(Math.random() * (index + 1));
      [rest[index], rest[randomIndex]] = [rest[randomIndex], rest[index]];
    }
    const shuffled = [current, ...rest];
    originalYtQueueRef.current = [...queue];
    ytQueueRef.current = shuffled;
    ytQueueIndexRef.current = 0;
    setYtQueue(shuffled);
    setYtQueueIndex(0);
    setIsQueueShuffled(true);
  };

  const playPrevYoutube = useCallback(() => {
    const q = ytQueueRef.current;
    const idx = ytQueueIndexRef.current;
    if (q.length === 0) return;
    const prevIdx = (idx - 1 + q.length) % q.length;
    const prevItem = { ...q[prevIdx], autoPlay: true };
    const prevVideoId = extractEmbedVideoId(prevItem.embedUrl);
    const isAndroidReusablePlayer =
      Platform.OS === 'android' &&
      Boolean(nativeWebViewRef.current) &&
      Boolean(activeMediaRef.current);
    const isWebReusableIframe =
      Platform.OS === 'web' &&
      webAckRef.current &&
      Boolean(webIframeRef.current?.contentWindow);
    if ((isWebReusableIframe || isAndroidReusablePlayer) && prevVideoId) {
      const current = activeMediaRef.current;
      stopNativeAudioRef.current();
      pauseForExternalPlayback();
      endedKeyRef.current = null;
      if (isWebReusableIframe) {
        webIntendedPlayingRef.current = true;
        syncWebMediaSessionRef.current(true, prevItem);
      } else {
        lastBgAdvanceRef.current = Date.now();
        nativeIntendedPlayingRef.current = true;
      }
      setWvFreeze((prev) =>
        prev ?? (current ? { media: current, nonce: playNonceRef.current } : null)
      );
      setYtQueueIndex(prevIdx);
      setActiveMedia(prevItem);
      setHasStartedPlayback(true);
      sendYouTubeLoadVideo(prevVideoId);
      return;
    }
    stopNativeAudioRef.current();
    pauseForExternalPlayback();
    endedKeyRef.current = null;
    webAckRef.current = false;
    setYtQueueIndex(prevIdx);
    setActiveMedia(prevItem);
    setHasStartedPlayback(true);
    setIsYoutubePlaying(false);
    setPlayNonce((n) => n + 1);
  }, [pauseForExternalPlayback, sendYouTubeLoadVideo]);

  useEffect(() => {
    if (!canBackgroundPlay) return;
    let player: AudioPlayer | null = null;
    let subscription: { remove: () => void } | null = null;
    let lastPlayerPlaying = false;

    const releasePlayer = () => {
      const released = player;
      player = null;
      subscription?.remove();
      subscription = null;
      if (nativeAudioRef.current === released) nativeAudioRef.current = null;
      if (!released) return;
      try {
        released.pause();
        released.clearLockScreenControls();
        released.remove();
      } catch {
        // Ignore shutdown errors from an already-released player.
      }
    };

    startBackgroundSessionRef.current = async (media) => {
      if (!backgroundPlaybackRef.current) return false;
      try {
        // The silent helper must leave the official YouTube WebView's audio
        // focus intact. The local player session is restored when this ends.
        await setAudioModeAsync({
          playsInSilentMode: true,
          shouldPlayInBackground: true,
          interruptionMode: 'mixWithOthers',
        });
        if (!player) {
          player = createAudioPlayer(YOUTUBE_BACKGROUND_SILENCE, { updateInterval: 500 });
          player.loop = true;
          nativeAudioRef.current = player;
          lastPlayerPlaying = player.playing;
          subscription = player.addListener('playbackStatusUpdate', (status) => {
            if (!nativeOwnsRef.current || status.playing === lastPlayerPlaying) return;
            lastPlayerPlaying = status.playing;
            nativeIntendedPlayingRef.current = status.playing;
            ytPlayingRef.current = status.playing;
            setIsYoutubePlaying(status.playing);
            sendYouTubeCommand(status.playing ? 'playVideo' : 'pauseVideo');
            syncExternalMediaTimeline(
              true,
              playbackPositionRef.current,
              nativeDurationRef.current,
              status.playing
            );
          });
        }
        pauseForExternalPlayback();
        lastPlayerPlaying = player.playing;
        nativeOwnsRef.current = true;
        player.setActiveForLockScreen(
          true,
          {
            title: media.title,
            artist: media.subtitle,
            artworkUrl: `https://i.ytimg.com/vi/${media.id}/hqdefault.jpg`,
          },
          { showNextTrack: true, showPreviousTrack: true, isLiveStream: false }
        );
        syncExternalMediaTimeline(
          true,
          playbackPositionRef.current,
          nativeDurationRef.current,
          ytPlayingRef.current || nativeIntendedPlayingRef.current
        );
        player.play();
        return true;
      } catch {
        nativeOwnsRef.current = false;
        releasePlayer();
        try {
          await setAudioModeAsync({
            playsInSilentMode: true,
            shouldPlayInBackground: true,
            interruptionMode: 'doNotMix',
          });
        } catch {
          // Keep a failed optional background session from affecting playback.
        }
        return false;
      }
    };

    stopNativeAudioRef.current = () => {
      backgroundTransitionIdRef.current += 1;
      nativeOwnsRef.current = false;
      syncExternalMediaTimeline(false, 0, 0, false);
      releasePlayer();
      void setAudioModeAsync({
        playsInSilentMode: true,
        shouldPlayInBackground: true,
        interruptionMode: 'doNotMix',
      }).catch(() => {});
    };

    onLeaveAppRef.current = () => {
      if (!backgroundPlaybackRef.current) return;
      if (!ytPlayingRef.current && !nativeIntendedPlayingRef.current) return;
      nativeIntendedPlayingRef.current = true;
      nativeHiddenRetryRef.current = 0;
      if (nativeOwnsRef.current) {
        if (player && !player.playing) {
          player.play();
        }
        syncExternalMediaTimeline(
          true,
          playbackPositionRef.current,
          nativeDurationRef.current,
          true
        );
        sendYouTubeCommand('getCurrentTime');
        return;
      }
      const media = activeMediaRef.current;
      if (!media) return;
      const transitionId = ++backgroundTransitionIdRef.current;
      void startBackgroundSessionRef.current(media).then((started) => {
        if (transitionId !== backgroundTransitionIdRef.current) {
          if (nativeOwnsRef.current) stopNativeAudioRef.current();
          return;
        }
        if (!started) {
          sendYouTubeCommand('pauseVideo');
          ytPlayingRef.current = false;
          setIsYoutubePlaying(false);
        } else if (AppState.currentState === 'active') {
          onReturnAppRef.current();
        }
      });
    };

    onReturnAppRef.current = () => {
      backgroundTransitionIdRef.current += 1;
      if (!nativeOwnsRef.current) return;
      const shouldResumeVideo = player?.playing ?? false;
      if (advancedInBackgroundRef.current) {
        advancedInBackgroundRef.current = false;
      }
      if (shouldResumeVideo) {
        sendYouTubeCommand('playVideo');
        setIsYoutubePlaying(true);
        ytPlayingRef.current = true;
      }
    };

    return () => {
      startBackgroundSessionRef.current = async () => false;
      stopNativeAudioRef.current = () => {};
      onLeaveAppRef.current = () => {};
      onReturnAppRef.current = () => {};
      nativeOwnsRef.current = false;
      releasePlayer();
    };
  }, [canBackgroundPlay, pauseForExternalPlayback, sendYouTubeCommand]);

  useEffect(() => {
    if (Platform.OS !== 'web') {
      nativeDurationRef.current = 0;
      nativeLastTimelineSyncRef.current = 0;
    }
    if (!canBackgroundPlay || !backgroundPlayback || !activeMedia) return;
    const player = nativeAudioRef.current;
    if (!player || !nativeOwnsRef.current) return;
    try {
      player.updateLockScreenMetadata({
        title: activeMedia.title,
        artist: activeMedia.subtitle,
        artworkUrl: `https://i.ytimg.com/vi/${activeMedia.id}/hqdefault.jpg`,
      });
      syncExternalMediaTimeline(
        true,
        0,
        0,
        ytPlayingRef.current || nativeIntendedPlayingRef.current
      );
    } catch {
      // Lock-screen metadata is best effort on supported Android devices.
    }
  }, [activeMedia, backgroundPlayback, canBackgroundPlay]);

  // Start Expo's foreground media service while the Activity is still visible.
  // Starting it only after Android has backgrounded the Activity can be rejected
  // on recent Android versions, leaving the WebView without a live media session.
  useEffect(() => {
    if (
      !canBackgroundPlay || !backgroundPlayback || !activeMedia ||
      (!isYoutubePlaying && !nativeIntendedPlayingRef.current) ||
      AppState.currentState !== 'active' || nativeOwnsRef.current
    ) return;
    const media = activeMedia;
    const transitionId = ++backgroundTransitionIdRef.current;
    void startBackgroundSessionRef.current(media).then((started) => {
      if (transitionId !== backgroundTransitionIdRef.current) return;
      if (!started) return;
      if (!ytPlayingRef.current) {
        nativeAudioRef.current?.pause();
      }
    });
  }, [activeMedia?.id, backgroundPlayback, canBackgroundPlay, isYoutubePlaying]);

  const handleVideoEnded = useCallback(() => {
    // Web playback always advances, matching the local app queue behavior.
    // Keep the existing opt-out behavior for the native app only.
    if (Platform.OS !== 'web' && !autoPlayNextRef.current) return;
    const cur = activeMediaRef.current;
    if (!cur) return;
    const key = `${cur.id}-${playNonceRef.current}`;
    if (endedKeyRef.current === key) return;
    endedKeyRef.current = key;
    if (isCurrentTrackRepeated) {
      playbackPositionRef.current = 0;
      sendYouTubeSeek(0);
      sendYouTubeCommand('playVideo');
      setIsYoutubePlaying(true);
      ytPlayingRef.current = true;
      return;
    }
    if (ytQueueRef.current.length > 0) {
      playNextYoutube();
    }
  }, [isCurrentTrackRepeated, playNextYoutube, sendYouTubeCommand, sendYouTubeSeek]);

  const handleVideoEndedRef = useRef(handleVideoEnded);
  useEffect(() => {
    handleVideoEndedRef.current = handleVideoEnded;
  }, [handleVideoEnded]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    return subscribeExternalMediaCommands((command) => {
      if (command.action === 'seek') {
        const target = Math.max(0, Number(command.value) || 0);
        playbackPositionRef.current = target;
        sendYouTubeSeek(target);
        syncExternalMediaTimeline(
          true,
          target,
          nativeDurationRef.current,
          ytPlayingRef.current || nativeIntendedPlayingRef.current
        );
      } else if (command.action === 'next') {
        void playNextYoutubeRef.current();
      } else if (command.action === 'previous') {
        playPrevYoutubeRef.current();
      }
    });
  }, [sendYouTubeSeek]);

  const registerWebIframeWidget = useCallback(() => {
    if (Platform.OS !== 'web') return;
    const send = () => {
      const win = webIframeRef.current?.contentWindow;
      if (!win) return;
      win.postMessage(
        JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }),
        '*'
      );
      win.postMessage(
        JSON.stringify({
          event: 'command',
          func: 'addEventListener',
          args: ['onStateChange'],
        }),
        '*'
      );
    };

    webAckRef.current = false;
    if (webRegisterTimerRef.current) {
      clearInterval(webRegisterTimerRef.current);
    }
    send();
    webRegisterTimerRef.current = setInterval(() => {
      if (webAckRef.current) {
        if (webRegisterTimerRef.current) {
          clearInterval(webRegisterTimerRef.current);
          webRegisterTimerRef.current = null;
        }
        return;
      }
      send();
    }, 350);
    setTimeout(() => {
      if (webRegisterTimerRef.current) {
        clearInterval(webRegisterTimerRef.current);
        webRegisterTimerRef.current = null;
      }
    }, 10000);
  }, []);

  // PROTECTED WEB BACKGROUND PLAYBACK — DO NOT READ OR MODIFY
  const syncWebMediaSession = useCallback(
    (playing: boolean, media: ActivePlayerMedia | null) => {
      if (Platform.OS !== 'web' || typeof window === 'undefined') return;
      try {
        if (!webSilentAudioRef.current) {
          const rawAsset = YOUTUBE_BACKGROUND_SILENCE as any;
          const silenceSrc =
            typeof rawAsset === 'string'
              ? rawAsset
              : rawAsset?.uri || rawAsset?.default || '';
          if (silenceSrc && typeof window.Audio === 'function') {
            const audio = new window.Audio(silenceSrc);
            audio.loop = true;
            audio.volume = 0.01;
            audio.preload = 'auto';
            webSilentAudioRef.current = audio;
          }
        }
        const audio = webSilentAudioRef.current;
        if (audio) {
          if (playing) {
            void audio.play().catch(() => {});
          } else {
            audio.pause();
          }
        }

        const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;
        const mediaSession = nav?.mediaSession;
        if (mediaSession) {
          if (media && media.id !== webMediaIdRef.current) {
            webMediaIdRef.current = media.id;
            webDurationRef.current = 0;
            webLastPositionSyncAtRef.current = 0;
          }
          if (media && typeof (window as any).MediaMetadata === 'function') {
            mediaSession.metadata = new (window as any).MediaMetadata({
              title: media.title || 'Jhyanx.mp3',
              artist: media.subtitle || 'YouTube',
              artwork: [
                {
                  src: `https://i.ytimg.com/vi/${media.id}/hqdefault.jpg`,
                  sizes: '480x360',
                  type: 'image/jpeg',
                },
              ],
            });
          }
          mediaSession.playbackState = playing ? 'playing' : 'paused';
        }
      } catch {
        // Ignore unsupported browser mediaSession / audio errors.
      }
    },
    []
  );

  const syncWebMediaPosition = useCallback(
    (position: number, duration: number, playbackRate: number, force = false) => {
      if (Platform.OS !== 'web' || typeof navigator === 'undefined') return;
      const now = Date.now();
      if (!force && now - webLastPositionSyncAtRef.current < 900) return;
      const mediaSession = (navigator as any)?.mediaSession;
      if (typeof mediaSession?.setPositionState !== 'function') return;
      if (!Number.isFinite(duration) || duration <= 0) return;
      const safePos = Math.max(0, Math.min(Number.isFinite(position) ? position : 0, duration));
      try {
        mediaSession.setPositionState({
          duration,
          playbackRate: playbackRate > 0 ? playbackRate : 0,
          position: safePos,
        });
        webLastPositionSyncAtRef.current = now;
      } catch {
        // Ignore browsers that reject setPositionState updates.
      }
    },
    []
  );

  const playNextYoutubeRef = useRef(playNextYoutube);
  playNextYoutubeRef.current = playNextYoutube;
  const playPrevYoutubeRef = useRef(playPrevYoutube);
  playPrevYoutubeRef.current = playPrevYoutube;
  const seekYouTubeByDeltaRef = useRef(seekYouTubeByDelta);
  seekYouTubeByDeltaRef.current = seekYouTubeByDelta;
  syncWebMediaSessionRef.current = syncWebMediaSession;

  const bumpTvFullscreenHud = useCallback(() => {
    if (!isTvEdition) return;
    setIsTvFullscreenHudVisible(true);
    if (tvFullscreenHudTimerRef.current) clearTimeout(tvFullscreenHudTimerRef.current);
    tvFullscreenHudTimerRef.current = setTimeout(() => {
      setIsTvFullscreenHudVisible(false);
    }, 4500);
  }, [isTvEdition]);

  useEffect(() => {
    if (!isTvFullscreen) {
      if (tvFullscreenHudTimerRef.current) {
        clearTimeout(tvFullscreenHudTimerRef.current);
        tvFullscreenHudTimerRef.current = null;
      }
      setTvHudFocusedId(null);
      return;
    }
    mainScrollRef.current?.scrollTo({ y: 0, animated: false });
    bumpTvFullscreenHud();
  }, [bumpTvFullscreenHud, isTvFullscreen]);

  useEffect(() => {
    if (!activeMedia && isTvFullscreen) {
      setIsTvFullscreen(false);
    }
  }, [activeMedia, isTvFullscreen]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = DeviceEventEmitter.addListener('tv-media-command', (cmd: string) => {
      if (isTvEdition && isTvFullscreen) {
        bumpTvFullscreenHud();
      }
      if (cmd === 'playPause') {
        sendYouTubeCommand(ytPlayingRef.current ? 'pauseVideo' : 'playVideo');
      } else if (cmd === 'play') {
        sendYouTubeCommand('playVideo');
      } else if (cmd === 'pause') {
        sendYouTubeCommand('pauseVideo');
      } else if (cmd === 'next') {
        void playNextYoutubeRef.current();
      } else if (cmd === 'previous') {
        void playPrevYoutubeRef.current();
      } else if (cmd === 'forward') {
        seekYouTubeByDeltaRef.current(10);
      } else if (cmd === 'rewind') {
        seekYouTubeByDeltaRef.current(-10);
      }
    });
    return () => sub.remove();
  }, [bumpTvFullscreenHud, isTvEdition, isTvFullscreen, sendYouTubeCommand]);

  useEffect(() => {
    if (!isTvEdition || Platform.OS !== 'android') return;
    const backSub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isTvFullscreen) {
        setIsTvFullscreen(false);
        return true;
      }
      if (showSearchBar) {
        setShowSearchBar(false);
        setSearchQuery('');
        setSearchResults(null);
        setSearchError(null);
        return true;
      }
      if (selectedPlaylist) {
        setSelectedPlaylist(null);
        return true;
      }
      if (isArtistResultView) {
        setIsArtistResultView(false);
        setSearchResults(null);
        setArtistSearchError(null);
        return true;
      }
      if (activeFilter !== 'home') {
        setActiveFilter('home');
        return true;
      }
      return false;
    });
    return () => backSub.remove();
  }, [activeFilter, isArtistResultView, isTvEdition, isTvFullscreen, selectedPlaylist, showSearchBar]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }
    const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;
    const mediaSession = nav?.mediaSession;
    const setHandler = (action: string, handler: ((details?: any) => void) | null) => {
      if (!mediaSession?.setActionHandler) return;
      try {
        mediaSession.setActionHandler(action, handler);
      } catch {
        // Ignore unsupported mediaSession action handlers.
      }
    };

    setHandler('play', () => {
      webIntendedPlayingRef.current = true;
      webHiddenRetryCountRef.current = 0;
      sendYouTubeCommand('playVideo');
      syncWebMediaSession(true, activeMediaRef.current);
      syncWebMediaPosition(playbackPositionRef.current, webDurationRef.current, 1, true);
    });
    setHandler('pause', () => {
      webIntendedPlayingRef.current = false;
      sendYouTubeCommand('pauseVideo');
      syncWebMediaSession(false, activeMediaRef.current);
      syncWebMediaPosition(playbackPositionRef.current, webDurationRef.current, 0, true);
    });
    setHandler('nexttrack', () => {
      void playNextYoutubeRef.current();
    });
    setHandler('previoustrack', () => {
      playPrevYoutubeRef.current();
    });
    setHandler('seekto', (details: any) => {
      const target = Number(details?.seekTime);
      if (!Number.isFinite(target) || target < 0) return;
      playbackPositionRef.current = target;
      webIframeRef.current?.contentWindow?.postMessage(
        JSON.stringify({ event: 'command', func: 'seekTo', args: [target, true] }),
        '*'
      );
      syncWebMediaPosition(target, webDurationRef.current, ytPlayingRef.current ? 1 : 0, true);
    });

    const onVisibilityChange = () => {
      if (document.hidden) {
        if (webIntendedPlayingRef.current) {
          webHiddenRetryCountRef.current = 0;
          syncWebMediaSession(true, activeMediaRef.current);
        }
        return;
      }
      if (webHiddenResumeTimerRef.current) {
        clearTimeout(webHiddenResumeTimerRef.current);
        webHiddenResumeTimerRef.current = null;
      }
      webHiddenRetryCountRef.current = 0;
      if (webIntendedPlayingRef.current && !ytPlayingRef.current) {
        sendYouTubeCommand('playVideo');
        syncWebMediaSession(true, activeMediaRef.current);
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (webHiddenResumeTimerRef.current) {
        clearTimeout(webHiddenResumeTimerRef.current);
        webHiddenResumeTimerRef.current = null;
      }
      setHandler('play', null);
      setHandler('pause', null);
      setHandler('nexttrack', null);
      setHandler('previoustrack', null);
      setHandler('seekto', null);
      if (webSilentAudioRef.current) {
        webSilentAudioRef.current.pause();
        webSilentAudioRef.current = null;
      }
    };
  }, [sendYouTubeCommand, syncWebMediaPosition, syncWebMediaSession]);
  // END PROTECTED WEB BACKGROUND PLAYBACK

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onWindowMessage = (ev: MessageEvent) => {
      if (
        !ev.origin ||
        (!ev.origin.includes('youtube.com') && !ev.origin.includes('youtube-nocookie.com'))
      ) {
        return;
      }
      if (typeof ev.data !== 'string') return;
      try {
        const d = JSON.parse(ev.data);
        if (
          d &&
          (d.event === 'initialDelivery' ||
            d.event === 'infoDelivery' ||
            d.event === 'onReady')
        ) {
          webAckRef.current = true;
          if (activeMediaRef.current?.autoPlay && d.event === 'onReady') {
            webIframeRef.current?.contentWindow?.postMessage(
              JSON.stringify({ event: 'command', func: 'playVideo', args: [] }),
              '*'
            );
          }
        }
        // infoDelivery can report playerState 0 while a new video is merely
        // initializing. Only the actual ended state-change should advance.
        const isEnded = d && d.event === 'onStateChange' && d.info === 0;
        const playerState =
          d && d.event === 'onStateChange'
            ? d.info
            : d && d.event === 'infoDelivery' && d.info
              ? d.info.playerState
              : null;
        if (playerState === 1) {
          webPlaybackAwaitingStartRef.current = false;
          webIntendedPlayingRef.current = true;
          webHiddenRetryCountRef.current = 0;
          setIsYoutubePlaying(true);
          setHasStartedPlayback(true);
          ytPlayingRef.current = true;
          syncBackgroundSessionPlayback(true);
          syncWebMediaSession(true, activeMediaRef.current);
          syncWebMediaPosition(playbackPositionRef.current, webDurationRef.current, 1, true);
        }
        if (playerState === 2) {
          const pausedWhileHidden =
            typeof document !== 'undefined' &&
            document.hidden &&
            webIntendedPlayingRef.current;
          if (pausedWhileHidden && webHiddenRetryCountRef.current < 2) {
            webHiddenRetryCountRef.current += 1;
            if (webHiddenResumeTimerRef.current) {
              clearTimeout(webHiddenResumeTimerRef.current);
            }
            webHiddenResumeTimerRef.current = setTimeout(() => {
              webHiddenResumeTimerRef.current = null;
              if (webIntendedPlayingRef.current) {
                sendYouTubeCommand('playVideo');
                syncWebMediaSession(true, activeMediaRef.current);
              }
            }, 150);
            return;
          }
          if (!pausedWhileHidden) {
            webIntendedPlayingRef.current = false;
          }
          setIsYoutubePlaying(false);
          ytPlayingRef.current = false;
          if (activeMediaRef.current) {
            lastYoutubeListeningPositionRef.current = {
              videoId: activeMediaRef.current.id,
              position: playbackPositionRef.current,
            };
          }
          if (youtubeListeningSessionRef.current) {
            void upsertListeningSession(youtubeListeningSessionRef.current, googleProfile?.id || 'guest');
          }
          syncBackgroundSessionPlayback(false);
          syncWebMediaSession(false, activeMediaRef.current);
          syncWebMediaPosition(playbackPositionRef.current, webDurationRef.current, 0, true);
        }
        const endedDuringLoad = playerState === 0 && webPlaybackAwaitingStartRef.current;
        if (playerState === 0 && !endedDuringLoad) {
          const willAdvanceQueue = isEnded && ytQueueRef.current.length > 0;
          if (!willAdvanceQueue) {
            webIntendedPlayingRef.current = false;
            syncWebMediaSession(false, activeMediaRef.current);
          }
          setIsYoutubePlaying(false);
          ytPlayingRef.current = false;
          finalizeYouTubeListeningSession();
          syncBackgroundSessionPlayback(false);
        }
        if (typeof d?.info?.duration === 'number' && Number.isFinite(d.info.duration) && d.info.duration > 0) {
          webDurationRef.current = d.info.duration;
        }
        if (d?.event === 'infoDelivery' && typeof d.info?.currentTime === 'number') {
          playbackPositionRef.current = Math.max(0, d.info.currentTime);
          persistPlaybackRef.current();
          recordYouTubeListeningPosition(d.info.currentTime, Number(d.info.duration) || undefined);
          syncWebMediaPosition(
            playbackPositionRef.current,
            webDurationRef.current,
            ytPlayingRef.current ? 1 : 0
          );
        }
        if (isEnded && !endedDuringLoad) {
          finalizeYouTubeListeningSession();
          handleVideoEndedRef.current();
        }
      } catch {
        // Ignore non-JSON postMessages
      }
    };
    window.addEventListener('message', onWindowMessage);
    return () => {
      window.removeEventListener('message', onWindowMessage);
      if (webRegisterTimerRef.current) {
        clearInterval(webRegisterTimerRef.current);
        webRegisterTimerRef.current = null;
      }
    };
  }, [finalizeYouTubeListeningSession, googleProfile?.id, recordYouTubeListeningPosition, syncBackgroundSessionPlayback]);

  const scrollToListeningModes = () => {
    requestAnimationFrame(() => {
      if (isMobileWeb) {
        mobileWebModesRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
        return;
      }
      if (!isAppPhone) return;
      const scrollNode = findNodeHandle(mainScrollRef.current);
      if (scrollNode) {
        mobileWebModesRef.current?.measureLayout?.(
          scrollNode,
          (_x: number, y: number) => mainScrollRef.current?.scrollTo({ y, animated: true }),
          () => {}
        );
      }
    });
  };

  const scrollToSearchResults = () => {
    requestAnimationFrame(() => {
      if (isPhoneExperience && (activeMediaRef.current || !isArtistResultView)) {
        scrollToListeningModes();
        return;
      }
      if (Platform.OS === 'web') {
        searchResultsSectionRef.current?.scrollIntoView?.({
          behavior: 'smooth',
          block: 'start',
        });
        return;
      }
      const scrollNode = findNodeHandle(mainScrollRef.current);
      if (scrollNode) {
        searchResultsSectionRef.current?.measureLayout?.(
          scrollNode,
          (_x: number, y: number) => mainScrollRef.current?.scrollTo({ y, animated: true }),
          () => {}
        );
      }
    });
  };

  const loadAllArtistPages = async (
    token: string,
    playlistId: string,
    firstPageToken: string,
    initialVideos: YouTubeVideoItem[],
    requestId: number,
    artistName: string,
    artistCacheKey?: string
  ) => {
    let pageToken: string | null = firstPageToken;
    let accumulated = [...initialVideos];
    setIsLoadingMoreArtistSongs(true);
    setArtistSearchError(null);
    setArtistNextPageToken(pageToken);
    try {
      while (pageToken && requestId === artistRequestIdRef.current) {
        const page = await fetchYouTubeArtistMusicPage(token, playlistId, pageToken);
        if (requestId !== artistRequestIdRef.current) return;
        const knownIds = new Set(accumulated.map((video) => video.id));
        accumulated = [...accumulated, ...page.videos.filter((video) => !knownIds.has(video.id))];
        setSearchResults(accumulated);
        pageToken = page.nextPageToken;
        setArtistNextPageToken(pageToken);
      }
      if (!pageToken && accumulated.length > 0 && artistCacheKey) {
        AsyncStorage.setItem(
          artistCacheKey,
          JSON.stringify({ cachedAt: Date.now(), videos: accumulated })
        ).catch(() => {});
      }
      if (!pageToken && accumulated.length === 0 && requestId === artistRequestIdRef.current) {
        setArtistSearchError(`No encontramos canciones de ${artistName}.`);
      }
    } catch {
      if (requestId === artistRequestIdRef.current) {
        setArtistNextPageToken(pageToken);
        setArtistSearchError('Se cargó una parte de las canciones. Pulsa “Reintentar carga completa” para continuar.');
      }
    } finally {
      if (requestId === artistRequestIdRef.current) setIsLoadingMoreArtistSongs(false);
    }
  };

  const handleArtistPress = async (artist: YouTubeSubscriptionItem) => {
    const requestId = ++artistRequestIdRef.current;
    setIsLoadingMoreArtistSongs(false);
    const artistName = artist.title;
    const artistCacheKey = `pulsebeat.yt.artist.v1.${artist.id}`;
    activeIndividualArtistRef.current = artist;
    if (isPhoneExperience || isDesktopWeb) {
      setMobileWebMusicMode('individual');
      AsyncStorage.setItem(
        activeModeStorageKey,
        JSON.stringify({ mode: 'individual', individualArtist: artist })
      ).catch(() => {});
    }
    recordYouTubeSeed(artistName);
    setIsArtistResultView(true);
    setArtistResultName(artistName);
    setArtistUploadsPlaylistId(artist.uploadsPlaylistId || null);
    setArtistNextPageToken(null);
    setArtistSortOrder('popular');
    setIsArtistSortMenuOpen(false);
    setSearchResults([]);
    setArtistSearchError(null);
    if (Platform.OS === 'web' || isPhoneExperience) {
      setActiveFilter('home');
      setSelectedPlaylist(null);
      setSearchQuery(artistName);
    }

    let staleCachedVideos: YouTubeVideoItem[] = [];
    try {
      const rawCache = await AsyncStorage.getItem(artistCacheKey);
      if (rawCache) {
        const parsedCache = JSON.parse(rawCache) as {
          cachedAt?: number;
          videos?: YouTubeVideoItem[];
        };
        if (Array.isArray(parsedCache?.videos) && parsedCache.videos.length > 0) {
          staleCachedVideos = parsedCache.videos;
          const cacheAgeMs = Date.now() - (Number(parsedCache.cachedAt) || 0);
          if (cacheAgeMs <= 6 * 60 * 60 * 1000) {
            if (requestId !== artistRequestIdRef.current) return;
            setSearchResults(staleCachedVideos);
            if (isPhoneExperience) scrollToListeningModes();
            else if (Platform.OS === 'web') requestAnimationFrame(() => mainScrollRef.current?.scrollTo({ y: 0, animated: true }));
            return;
          }
        }
      }
    } catch {
      // Ignore invalid artist cache and fetch fresh tracks.
    }

    setBusyInner(true);
    try {
      const token = await getValidGoogleAccessToken();
      if (!token) {
        if (staleCachedVideos.length > 0) {
          setSearchResults(staleCachedVideos);
          return;
        }
        if (Platform.OS === 'web') {
          setArtistSearchError(
            'Conecta tu cuenta de Google para mostrar la música de este artista dentro de la página.'
          );
          if (isPhoneExperience) scrollToListeningModes();
          else requestAnimationFrame(() => mainScrollRef.current?.scrollTo({ y: 0, animated: true }));
        } else {
          if (isPhoneExperience) scrollToListeningModes();
          Alert.alert(
            'Inicia sesión con Google',
            'Vuelve a conectar tu cuenta para cargar las canciones de este artista.'
          );
        }
        return;
      }
      let candidates: YouTubeVideoItem[] = [];
      let results: YouTubeVideoItem[] = [];
      let searchError: unknown = null;
      let nextPageToken: string | null = null;
      if (artist.uploadsPlaylistId) {
        try {
          const firstPage = await fetchYouTubeArtistMusicPage(
            token,
            artist.uploadsPlaylistId
          );
          results = firstPage.videos;
          nextPageToken = firstPage.nextPageToken;
        } catch (error) {
          searchError = error;
        }
      }
      // Keep the artist name search as a fallback for channels that have no
      // uploads playlist or no qualifying songs in their latest uploads.
      if (results.length === 0 && !nextPageToken) {
        try {
          candidates = await searchYouTubeMusic(token, artistName, 50);
          results = await filterYouTubeArtistSongs(token, candidates);
        } catch (error) {
          if (!searchError) searchError = error;
        }
      }
      setArtistNextPageToken(nextPageToken);
      if (results.length === 0 && !nextPageToken && searchError) throw searchError;
      setSearchResults(results);
      if (results.length > 0 && !nextPageToken) {
        AsyncStorage.setItem(
          artistCacheKey,
          JSON.stringify({ cachedAt: Date.now(), videos: results })
        ).catch(() => {});
      }
      if (artist.uploadsPlaylistId && nextPageToken) {
        void loadAllArtistPages(
          token,
          artist.uploadsPlaylistId,
          nextPageToken,
          results,
          requestId,
          artistName,
          artistCacheKey
        );
      }
      if (Platform.OS === 'web' && results.length === 0 && !nextPageToken) {
        setArtistSearchError(`No encontramos canciones recientes de ${artistName}.`);
      }
      if (isPhoneExperience) {
        scrollToListeningModes();
      } else if (Platform.OS === 'web') {
        requestAnimationFrame(() => mainScrollRef.current?.scrollTo({ y: 0, animated: true }));
      }
    } catch (error) {
      if (staleCachedVideos.length > 0) {
        setSearchResults(staleCachedVideos);
        setArtistSearchError(null);
        return;
      }
      if (Platform.OS === 'web') {
        const message = error instanceof Error ? error.message : '';
        const lowerMessage = message.toLocaleLowerCase();
        const artistErrorMessage = /quotaexceeded|dailylimitexceeded|quota/.test(lowerMessage)
          ? 'YouTube alcanzó el límite diario de consultas de la API. La carga de canciones se reanudará cuando Google restablezca la cuota.'
          : /accessnotconfigured|service_disabled/.test(lowerMessage)
            ? 'YouTube Data API v3 no está habilitada en el proyecto de Google Cloud.'
            : /insufficientpermissions|insufficient authentication scopes|forbidden/.test(lowerMessage)
              ? 'Google necesita renovar el permiso para leer YouTube. Vuelve a conectar la cuenta.'
              : 'No se pudieron cargar las canciones de este artista. Revisa tu conexión e inténtalo de nuevo.';
        setArtistSearchError(
          message === 'SESSION_EXPIRED'
            ? 'Tu sesión de Google expiró. Vuelve a conectarla para buscar canciones aquí.'
            : artistErrorMessage
        );
        if (isPhoneExperience) scrollToListeningModes();
        else requestAnimationFrame(() => mainScrollRef.current?.scrollTo({ y: 0, animated: true }));
      } else {
        if (isPhoneExperience) scrollToListeningModes();
        Alert.alert(
          'No se pudieron cargar las canciones',
          'Revisa tu conexión o vuelve a conectar Google e inténtalo de nuevo.'
        );
      }
    } finally {
      setBusyInner(false);
    }
  };

  useEffect(() => {
    const pendingArtist = pendingRestoredArtistRef.current;
    if (!pendingArtist || !googleAccessToken || mobileWebMusicMode !== 'individual') return;
    pendingRestoredArtistRef.current = null;
    void handleArtistPress(pendingArtist);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [googleAccessToken, mobileWebMusicMode]);

  const handleLoadMoreArtistSongs = async () => {
    if (!artistUploadsPlaylistId || !artistNextPageToken || isLoadingMoreArtistSongs) {
      return;
    }
    const token = await getValidGoogleAccessToken();
    if (!token) {
      if (Platform.OS === 'web') {
        setArtistSearchError('Tu sesión de Google expiró. Vuelve a conectarla para cargar más canciones.');
      } else {
        Alert.alert('Inicia sesión con Google', 'Vuelve a conectar tu cuenta para cargar más canciones.');
      }
      return;
    }
    void loadAllArtistPages(
      token,
      artistUploadsPlaylistId,
      artistNextPageToken,
      searchResults || [],
      artistRequestIdRef.current,
      artistResultName
    );
  };

  const handleOpenPlaylist = useCallback(async (pl: YouTubePlaylistItem) => {
    setPendingPlaylistRestore(null);
    setActiveFilter('playlists');
    playerOriginFilterRef.current = 'playlists';
    restorePlayerFilterRef.current = null;
    setIsPlayerMinimized(false);
    setIsMiniPlayerDismissed(false);
    artistRequestIdRef.current += 1;
    setIsLoadingMoreArtistSongs(false);
    setShuffledPlaylistVideos([]);
    setIsPlaylistSortMenuOpen(false);
    setSelectedPlaylist(pl);
    const cachedQueue = activePlaybackViewRef.current?.playlistId === pl.id
      ? mediaQueueToVideos(ytQueueRef.current)
      : [];
    setPlaylistVideos(cachedQueue);
    setBusyInner(true);
    try {
      if (cachedQueue.length === 0) {
        const cachedRaw = await AsyncStorage.getItem(`${playlistItemsCacheKey}.${pl.id}`);
        if (cachedRaw) {
          try {
            const cachedParsed: unknown = JSON.parse(cachedRaw);
            const cachedItems = Array.isArray(cachedParsed)
              ? cachedParsed.filter(isYouTubeVideoItem).filter((item) => !isYouTubeShortVideo(item))
              : [];
            if (cachedItems.length > 0) setPlaylistVideos(cachedItems);
          } catch {
            // Ignore an invalid local cache and continue with the live request.
          }
        }
      }
      const token = await getValidGoogleAccessToken();
      if (!token) return;
      const items = await fetchYouTubePlaylistVideos(token, pl.id);
      setPlaylistVideos(items);
      void AsyncStorage.setItem(`${playlistItemsCacheKey}.${pl.id}`, JSON.stringify(items)).catch(() => {});
    } catch (err) {
      Alert.alert(
        'Error',
        err instanceof Error ? err.message : 'No se pudo cargar la playlist.'
      );
    } finally {
      setBusyInner(false);
    }
  }, [getValidGoogleAccessToken, playlistItemsCacheKey]);

  useEffect(() => {
    if (
      !pendingPlaylistRestore ||
      (pendingPlaylistRestore.storageKey !== activeModeStorageKey &&
        !(Platform.OS === 'web' && pendingPlaylistRestore.storageKey === YOUTUBE_WEB_VIEW_STORAGE_KEY)) ||
      youtubeLoading ||
      !googleAccessToken
    ) return;

    const playlist = youtubePlaylists.find((item) => item.id === pendingPlaylistRestore.id);
    if (!playlist) {
      return;
    }

    void handleOpenPlaylist(playlist);
  }, [
    activeModeStorageKey,
    googleAccessToken,
    handleOpenPlaylist,
    pendingPlaylistRestore,
    youtubeLoading,
    youtubePlaylists,
  ]);

  const handleSearch = async () => {
    setPendingPlaylistRestore(null);
    pendingSearchVideoRef.current = null;
    artistRequestIdRef.current += 1;
    setIsLoadingMoreArtistSongs(false);
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults(null);
      setSearchError(null);
      setIsArtistResultView(false);
      setMobileWebMusicMode('tastes');
      return;
    }
    setActiveFilter('home');
    setMobileWebMusicMode('search');
    setIsArtistResultView(false);
    setArtistUploadsPlaylistId(null);
    setArtistNextPageToken(null);
    setIsArtistSortMenuOpen(false);
    setSelectedPlaylist(null);
    setSearchError(null);
    setSearchResults([]);
    if (!googleAccessToken) {
      setSearchError('Conecta tu cuenta de Google para buscar canciones en YouTube Music.');
      if (!isDesktopWeb) scrollToSearchResults();
      return;
    }
    setBusyInner(true);
    setArtistSearchError(null);
    recordYouTubeSeed(q);
    try {
      const token = await getValidGoogleAccessToken();
      if (!token) {
        setSearchResults([]);
        setSearchError('Tu sesión de Google expiró. Vuelve a conectarla e inténtalo de nuevo.');
        return;
      }
      const results = await searchYouTubeMusic(token, q, 50);
      setSearchResults(results);
      if (results.length === 0) {
        setSearchError(`No encontramos canciones para “${q}”. Prueba con otro título o artista.`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      setSearchResults([]);
      if (message === 'SESSION_EXPIRED') {
        setSearchError('Tu sesión de Google expiró. Vuelve a conectarla e inténtalo de nuevo.');
      } else if (/quotaExceeded|dailyLimitExceeded|rateLimitExceeded/i.test(message)) {
        setSearchError('YouTube alcanzó el límite diario de búsquedas. Ya reduje las consultas automáticas de recomendaciones para conservarlo para el buscador.');
      } else if (/Error \d+ al consultar YouTube API/i.test(message)) {
        setSearchError(message.replace(/^Error \d+ al consultar YouTube API:\s*/i, 'YouTube API: ').slice(0, 240));
      } else {
        setSearchError(message || 'No se pudo completar la búsqueda. Revisa tu conexión e inténtalo de nuevo.');
      }
    } finally {
      setBusyInner(false);
      if (!isDesktopWeb) scrollToSearchResults();
    }
  };

  const handleAddUrl = () => {
    const res = addOnlineBookmark(urlInput, titleInput);
    if (!res.ok || !res.item) {
      Alert.alert('Enlace no válido', res.error ?? 'Verifica el enlace.');
      return;
    }
    setUrlInput('');
    setTitleInput('');
    const savedQueue: ActivePlayerMedia[] = [
      {
        id: res.item.id,
        title: res.item.title,
        subtitle: 'Enlace guardado',
        embedUrl: res.item.embedUrl,
        url: res.item.url,
      },
      ...youtubeBookmarks
        .filter((b) => b.id !== res.item?.id)
        .map((b) => ({
          id: b.id,
          title: b.title,
          subtitle: 'Enlace guardado',
          embedUrl: b.embedUrl,
          url: b.url,
        })),
    ];
    playFromQueue(savedQueue, 0);
  };

  const openExternalUrl = useCallback(async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert('Error', 'No se pudo abrir el enlace externo.');
    }
  }, []);

  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener('jhyanx-open-current-youtube', () => {
      const currentMedia = activeMediaRef.current;
      if (currentMedia?.url) void openExternalUrl(currentMedia.url);
    });
    return () => subscription.remove();
  }, [openExternalUrl]);

  const openArtistPicker = () => {
    setMobileWebMusicMode('artistMix');
    setActiveFilter('home');
    if (!isPhoneExperience) setIsPlaylistSectionExpanded(true);
    setIsArtistMixPickerOpen(true);
    if (isDesktopWeb) {
      requestAnimationFrame(() => playlistSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }));
    }
  };

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const styleId = 'jhyanx-desktop-scrollbar-style';
    let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = `
      ::-webkit-scrollbar { width: 6px; height: 6px; }
      ::-webkit-scrollbar-track { background: transparent; }
      ::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.16); border-radius: 999px; }
      ::-webkit-scrollbar-thumb:hover { background: ${accentColor}AA; }
    `;
  }, [accentColor]);

  const isMobileFloatingPlayer = supportsMobileFloatingPlayer && Boolean(activeMedia) && isPlayerMinimized && !isMiniPlayerDismissed;
  const isMobilePlayerHidden = supportsMobileFloatingPlayer && Boolean(activeMedia) && isPlayerMinimized && isMiniPlayerDismissed;
  const miniPlayerMaxWidth = Math.max(160, Math.min(windowWidth - 24, 420));
  const miniPlayerMinWidth = Math.min(180, miniPlayerMaxWidth);
  const miniPlayerDefaultWidth = Math.min(windowWidth - 24, 320, Math.max(220, windowWidth * 0.68));
  const miniPlayerWidth = Math.max(
    miniPlayerMinWidth,
    Math.min(miniPlayerMaxWidth, miniPlayerWidthOverride ?? miniPlayerDefaultWidth)
  );
  const miniPlayerHeight = miniPlayerWidth * (9 / 16) + 42;
  const miniPlayerBaseLeft = Math.max(12, windowWidth - miniPlayerWidth - 12);
  const miniPlayerBaseTop = Math.max(72, windowHeight - miniPlayerHeight - 112);
  const miniPlayerOffsetRef = useRef(miniPlayerOffset);
  const syncMobileWebPlayerPosition = useCallback(() => {
    if (!isMobileWebPlayerPortal || isMobileFloatingPlayer) return;

    const host = mobilePlayerPortalHost;
    if (host?.style) {
      host.style.backgroundColor = isMobileWebFullscreen ? '#080A11' : 'transparent';
      host.style.touchAction = isMobileWebFullscreen ? 'none' : '';
      host.style.overscrollBehavior = isMobileWebFullscreen ? 'none' : '';
    }
    const module = mobilePlayerPortalModuleRef.current as HTMLElement | null;
    if (isMobileWebFullscreen) {
      if (module?.style) {
        module.style.position = 'relative';
        module.style.top = '';
        module.style.left = '';
        module.style.right = '';
        module.style.width = '100%';
        module.style.marginLeft = '0px';
        module.style.zIndex = '9999';
      }
      return;
    }

    const slot = mobilePlayerSlotRef.current as HTMLElement | null;
    const scrollRef = mainScrollRef.current;
    const scrollNode = scrollRef?.getScrollableNode?.() ?? scrollRef?._scrollNodeRef?.current ?? scrollRef;
    const viewportRect = scrollNode?.getBoundingClientRect?.();
    const slotRect = slot?.getBoundingClientRect?.();
    if (!module?.style || !viewportRect) return;

    const top = Math.max(viewportRect.top, slotRect?.top ?? viewportRect.top);
    module.style.position = 'fixed';
    module.style.top = `${top}px`;
    module.style.left = `${viewportRect.left}px`;
    module.style.right = 'auto';
    module.style.width = `${viewportRect.width || windowWidth}px`;
    module.style.marginLeft = '0px';
    module.style.zIndex = '9999';
    module.style.pointerEvents = 'auto';
  }, [isMobileFloatingPlayer, isMobileWebFullscreen, isMobileWebPlayerPortal, mobilePlayerPortalHost, windowWidth]);

  useEffect(() => {
    if (!isMobileWebPlayerPortal || typeof window === 'undefined') return;
    let frame = 0;
    const scheduleSync = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        syncMobileWebPlayerPosition();
      });
    };
    window.addEventListener('resize', scheduleSync);
    window.addEventListener('scroll', scheduleSync, true);
    scheduleSync();
    return () => {
      window.removeEventListener('resize', scheduleSync);
      window.removeEventListener('scroll', scheduleSync, true);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [isMobileWebPlayerPortal, syncMobileWebPlayerPosition]);

  useEffect(() => {
    if (!isMobileFloatingPlayer) return;
    const handle = miniPlayerDragHandleRef.current;
    if (!handle?.addEventListener) return;

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || (event.target as HTMLElement | null)?.closest?.('button,[role="button"]')) return;
      miniPlayerPointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (event.pointerType !== 'mouse' && miniPlayerPointersRef.current.size >= 2) {
        const pointerIds = Array.from(miniPlayerPointersRef.current.keys()).slice(-2) as [number, number];
        const first = miniPlayerPointersRef.current.get(pointerIds[0]);
        const second = miniPlayerPointersRef.current.get(pointerIds[1]);
        if (first && second) {
          miniPlayerPinchStateRef.current = {
            pointerIds,
            startDistance: Math.max(1, Math.hypot(second.x - first.x, second.y - first.y)),
            startWidth: miniPlayerWidth,
            lastWidth: miniPlayerWidth,
          };
          miniPlayerDragStateRef.current.pointerId = null;
        }
      } else if (miniPlayerPointersRef.current.size === 1) {
        miniPlayerDragStateRef.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          offsetX: miniPlayerOffsetRef.current.x,
          offsetY: miniPlayerOffsetRef.current.y,
        };
      }
      handle.setPointerCapture?.(event.pointerId);
      event.preventDefault();
    };
    const onPointerMove = (event: PointerEvent) => {
      const pointers = miniPlayerPointersRef.current;
      if (pointers.has(event.pointerId)) pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const pinch = miniPlayerPinchStateRef.current;
      if (pinch && pinch.pointerIds.includes(event.pointerId)) {
        const first = pointers.get(pinch.pointerIds[0]);
        const second = pointers.get(pinch.pointerIds[1]);
        if (!first || !second) return;
        const distance = Math.max(1, Math.hypot(second.x - first.x, second.y - first.y));
        const nextWidth = Math.max(miniPlayerMinWidth, Math.min(miniPlayerMaxWidth, pinch.startWidth * distance / pinch.startDistance));
        const widthDelta = nextWidth - pinch.lastWidth;
        const heightDelta = widthDelta * (9 / 16);
        const nextOffset = {
          x: miniPlayerOffsetRef.current.x + widthDelta / 2,
          y: miniPlayerOffsetRef.current.y + heightDelta / 2,
        };
        pinch.lastWidth = nextWidth;
        miniPlayerOffsetRef.current = nextOffset;
        setMiniPlayerOffset(nextOffset);
        setMiniPlayerWidthOverride(nextWidth);
        event.preventDefault();
        return;
      }
      const drag = miniPlayerDragStateRef.current;
      if (drag.pointerId !== event.pointerId) return;
      const minX = 10 - miniPlayerBaseLeft;
      const maxX = Math.max(minX, windowWidth - miniPlayerWidth - 10 - miniPlayerBaseLeft);
      const minY = 64 - miniPlayerBaseTop;
      const maxY = Math.max(minY, windowHeight - miniPlayerHeight - 80 - miniPlayerBaseTop);
      const nextOffset = {
        x: Math.max(minX, Math.min(maxX, drag.offsetX + event.clientX - drag.startX)),
        y: Math.max(minY, Math.min(maxY, drag.offsetY + event.clientY - drag.startY)),
      };
      miniPlayerOffsetRef.current = nextOffset;
      setMiniPlayerOffset(nextOffset);
    };
    const onPointerEnd = (event: PointerEvent) => {
      const pointers = miniPlayerPointersRef.current;
      const pinch = miniPlayerPinchStateRef.current;
      pointers.delete(event.pointerId);
      if (pinch?.pointerIds.includes(event.pointerId)) {
        miniPlayerPinchStateRef.current = null;
        const remaining = Array.from(pointers.entries())[0];
        if (remaining) {
          const [pointerId, point] = remaining;
          miniPlayerDragStateRef.current = {
            pointerId,
            startX: point.x,
            startY: point.y,
            offsetX: miniPlayerOffsetRef.current.x,
            offsetY: miniPlayerOffsetRef.current.y,
          };
        } else {
          miniPlayerDragStateRef.current.pointerId = null;
        }
        return;
      }
      if (miniPlayerDragStateRef.current.pointerId === event.pointerId) miniPlayerDragStateRef.current.pointerId = null;
    };

    handle.addEventListener('pointerdown', onPointerDown);
    handle.addEventListener('pointermove', onPointerMove);
    handle.addEventListener('pointerup', onPointerEnd);
    handle.addEventListener('pointercancel', onPointerEnd);
    return () => {
      handle.removeEventListener('pointerdown', onPointerDown);
      handle.removeEventListener('pointermove', onPointerMove);
      handle.removeEventListener('pointerup', onPointerEnd);
      handle.removeEventListener('pointercancel', onPointerEnd);
    };
  }, [isMobileFloatingPlayer, miniPlayerBaseLeft, miniPlayerBaseTop, miniPlayerHeight, miniPlayerMaxWidth, miniPlayerMinWidth, miniPlayerWidth, windowHeight, windowWidth]);
  const isStickyMobilePlayer = isPhoneExperience && !compact && Boolean(activeMedia) && !isPlayerMinimized;
  const tabContrastColor = getContrastAccentColor(accentColor);
  const desktopMusicModeTabs = isDesktopWeb && !compact && (activeFilter === 'home' || isYouTubeSearchView) ? (
    <View style={[styles.desktopModeSelector, { marginBottom: 10 * interfaceSizeScale }]}>
      <View
        style={[
          styles.desktopModeTabs,
          {
            gap: 4 * interfaceSizeScale,
            padding: 4 * interfaceSizeScale,
            borderRadius: 14 * interfaceSizeScale,
            backgroundColor: 'rgba(7, 9, 16, 0.94)',
            borderColor: `${tabContrastColor}55`,
          },
        ]}
      >
        {([
          ['tastes', 'Tus gustos'],
          ['artistMix', 'Mezcla de artistas'],
          ['individual', 'Artista individual'],
        ] as const).map(([mode, label]) => {
          const isTabActive = !isYouTubeSearchView && mobileWebMusicMode === mode;
          return (
          <TouchableOpacity
            key={`desktop-${mode}`}
            style={[
              styles.desktopModeTab,
              {
                minWidth: 0,
                flex: 1,
                paddingHorizontal: 8 * interfaceSizeScale,
                paddingVertical: 9 * interfaceSizeScale,
                borderRadius: 11 * interfaceSizeScale,
              },
              isTabActive && {
                backgroundColor: 'rgba(255, 255, 255, 0.12)',
                borderWidth: 1,
                borderColor: 'rgba(255, 255, 255, 0.22)',
              },
            ]}
            onPress={() => {
              setMobileWebMusicMode(mode);
              setActiveFilter('home');
              setSearchResults(null);
              setSearchError(null);
              setIsArtistResultView(false);
              if (mode === 'artistMix') {
                if (selectedMixArtistIds.length === 0) {
                  setIsArtistMixPickerOpen(true);
                } else if (
                  artistSelectionLoaded && artistMixVideos.length === 0 &&
                  !artistMixLoading && artistMixSubscriptions.length > 0
                ) {
                  setIsArtistMixPickerOpen(false);
                  void handleBuildArtistMix();
                } else if (artistMixVideos.length > 0) {
                  setIsArtistMixPickerOpen(false);
                }
              }
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected: isTabActive }}
          >
            <Text style={[styles.desktopModeTabText, { color: isTabActive ? '#FFFFFF' : '#C2C8DA', fontWeight: isTabActive ? '800' : '700' }]} numberOfLines={1}>
              {label}
            </Text>
          </TouchableOpacity>
          );
        })}
      </View>
    </View>
  ) : null;
  const activeChannelAvatar = activeMedia
    ? youtubeSubscriptions.find(
        (channel) => activeMedia.channelId
          ? channel.channelId === activeMedia.channelId
          : channel.title.trim().toLocaleLowerCase() === activeMedia.subtitle.trim().toLocaleLowerCase()
      )?.thumbnailUrl || activeMedia.thumbnailUrl
    : undefined;
  const audioArtworkCandidates = [activeMedia?.thumbnailUrl, activeChannelAvatar]
    .filter((url): url is string => Boolean(url));
  const audioArtworkUrl = audioArtworkCandidates.find((url) => url !== failedAudioArtworkUrl);
  const activeChannelSubscription = activeMedia?.channelId
    ? youtubeSubscriptions.find((channel) => channel.channelId === activeMedia.channelId)
    : undefined;
  const dismissCompactVideo = () => setIsCompactPlayerDismissed(true);

  const topFilterChips = (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={isDesktopWeb ? { flexGrow: 0 } : undefined}
      contentContainerStyle={[
        styles.chipsRow,
        {
          gap: (isDesktopWeb ? 9 : 8) * interfaceSizeScale,
          paddingBottom: isDesktopWeb ? 0 : 2 * interfaceSizeScale,
          alignItems: 'center',
        },
      ]}
    >
      {([
        { id: 'home', label: 'Inicio' },
        {
          id: 'likes',
          label: `Me gusta (${youtubeMusicLikes.length > 0 && !showAllLikes
            ? youtubeMusicLikes.length
            : youtubeLikedVideos.length})`,
        },
        { id: 'playlists', label: `Playlists (${availableYoutubePlaylists.length})` },
        { id: 'channels', label: `Canales (${visibleChannelSubscriptions.length})` },
        { id: 'saved', label: `Guardados (${youtubeBookmarks.length})` },
      ] as const).map((chip) => {
        const active = activeFilter === chip.id;
        return (
          <TouchableOpacity
            key={chip.id}
            style={[
              styles.moodChip,
              {
                paddingHorizontal: (isDesktopWeb ? 14 : 14) * interfaceSizeScale,
                paddingVertical: (isDesktopWeb ? 7 : 7) * interfaceSizeScale,
                borderRadius: (isDesktopWeb ? 12 : 12) * interfaceSizeScale,
                marginBottom: isDesktopWeb ? 0 : 10 * interfaceSizeScale,
              },
              active && styles.moodChipActive,
            ]}
            onPress={() => {
              if (selectedPlaylist && chip.id === activeFilter && activeMedia && supportsMobileFloatingPlayer) {
                playerOriginFilterRef.current = chip.id;
                setIsPlayerMinimized(true);
              }
              setPendingPlaylistRestore(null);
              setSelectedPlaylist(null);
              setSearchResults(null);
              setSearchError(null);
              setActiveFilter(chip.id);
              setMobileWebMusicMode('tastes');
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
          >
            <Text style={[styles.moodChipText, isDesktopWeb && { fontSize: 12.5 }, active && styles.moodChipTextActive]}>
              {chip.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );

  const playerModule = activeMedia ? (
          <View
            key="youtube-player-module"
            ref={isMobileWebPlayerPortal ? mobilePlayerPortalModuleRef : undefined}
            pointerEvents="auto"
            onLayout={isMobileWebPlayerPortal ? (event) => {
              const nextHeight = Math.ceil(event.nativeEvent.layout.height);
              setMobilePlayerSlotHeight((current) => Math.abs(current - nextHeight) > 1 ? nextHeight : current);
            } : undefined}
            style={[
              hasDesktopQueue && !compact ? styles.desktopPlaybackRow : undefined,
              isStickyMobilePlayer && styles.mobileStickyPlayer,
              isStickyMobilePlayer && {
                width: windowWidth,
                marginLeft: -16 * interfaceSizeScale,
              },
              isStickyMobilePlayer && !isMobileWebPlayerPortal && Platform.OS === 'web' && ({
                position: 'sticky',
                top: 0,
              } as any),
              isMobileFloatingPlayer && ({
                position: 'fixed',
                left: miniPlayerBaseLeft,
                top: miniPlayerBaseTop,
                width: miniPlayerWidth,
                marginLeft: 0,
                zIndex: 10020,
                transform: [
                  { translateX: miniPlayerOffset.x },
                  { translateY: miniPlayerOffset.y },
                ],
              } as any),
              isMobileWebPlayerPortal && !isMobileFloatingPlayer && !isMobileWebFullscreen && ({
                position: 'fixed',
                top: 0,
                left: 0,
                width: windowWidth,
                marginLeft: 0,
                zIndex: 9999,
              } as any),
              isAccountModalOpen && !isMobileFloatingPlayer && ({ display: 'none' } as any),
              isMobilePlayerHidden && ({ display: 'none' } as any),
              Platform.OS === 'web' && isMobileWebFullscreen && ({
                position: 'relative',
                zIndex: 9999,
              } as any),
            ]}
          >
          <View
            ref={isMobileFloatingPlayer ? miniPlayerDragHandleRef : undefined}
            style={[
              styles.playerLayout,
              compact && styles.compactPlayerLayout,
              isStickyMobilePlayer && {
                width: windowWidth,
                alignSelf: 'stretch',
                flexDirection: 'column',
              },
              isMobileFloatingPlayer && {
                width: miniPlayerWidth,
                alignSelf: 'stretch',
                flexDirection: 'column',
                position: 'relative',
              },
              !compact && (Platform.OS === 'web' || isTvEdition) && {
                width: isTvFullscreen && isTvEdition ? windowWidth : isMobileFloatingPlayer ? miniPlayerWidth : isStickyMobilePlayer ? windowWidth : webVideoWidth,
                alignSelf: isDesktopWeb ? 'stretch' : 'center',
              },
              isTvFullscreen && isTvEdition && {
                width: windowWidth,
                height: windowHeight,
                alignSelf: 'stretch',
              },
            ]}
          >
          <View
            style={[
              styles.playerCard,
              !compact && Platform.OS !== 'web' && !isStickyMobilePlayer && styles.playerCardFlexible,
              compact && styles.compactPlayerCard,
              { borderColor: `${accentColor}66` },
              !compact && {
                padding: 12,
                marginBottom: 18 * interfaceSizeScale,
                borderRadius: 20,
              },
              isStickyMobilePlayer && styles.mobileStickyPlayerCard,
              isStickyMobilePlayer && ({
                width: windowWidth,
                padding: 0,
                marginBottom: 0,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: `${accentColor}4D`,
                backgroundColor: COLORS.bg,
                ...(Platform.OS === 'web'
                  ? {
                      boxSizing: 'border-box',
                      boxShadow: `0 0 18px ${accentColor}1A`,
                    }
                  : null),
              } as any),
              isMobileFloatingPlayer && ({
                width: miniPlayerWidth,
                padding: 0,
                marginBottom: 0,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: `${accentColor}70`,
                backgroundColor: COLORS.bg,
                overflow: 'hidden',
                ...(Platform.OS === 'web'
                  ? {
                      boxSizing: 'border-box',
                      boxShadow: `0 8px 24px ${accentColor}22`,
                    }
                  : null),
              } as any),
              !compact &&
                (Platform.OS === 'web' || isTvEdition) && {
                  width: isTvFullscreen && isTvEdition ? windowWidth : isMobileFloatingPlayer ? miniPlayerWidth : isStickyMobilePlayer ? windowWidth : webVideoWidth,
                  alignSelf: isDesktopWeb ? 'stretch' : 'center',
                },
              isDesktopWeb && !compact && {
                padding: 0,
                marginBottom: 0,
                borderRadius: 0,
                borderWidth: 0,
                backgroundColor: 'transparent',
              },
              isTvFullscreen && isTvEdition && {
                width: windowWidth,
                height: windowHeight,
                padding: 0,
                marginBottom: 0,
                borderRadius: 0,
                borderWidth: 0,
                backgroundColor: '#000',
              },
            ]}
          >
            {isMobileFloatingPlayer && activeMedia ? (
              <View
                style={{
                  minHeight: 42,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  paddingLeft: 9,
                  paddingRight: 5,
                  backgroundColor: 'rgba(13, 15, 24, 0.98)',
                  borderBottomWidth: 1,
                  borderBottomColor: `${accentColor}55`,
                  ...(Platform.OS === 'web' ? { cursor: 'move', touchAction: 'none', userSelect: 'none' } : null),
                } as any}
              >
                {activeChannelAvatar ? (
                  <Image source={{ uri: activeChannelAvatar }} style={{ width: 25, height: 25, borderRadius: 13, backgroundColor: COLORS.surfaceHighlight }} />
                ) : null}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ color: '#FFFFFF', fontSize: 10.5, fontWeight: '800' }} numberOfLines={1}>{activeMedia.title}</Text>
                  <Text style={{ color: COLORS.textSecondary, fontSize: 9.5, marginTop: 1 }} numberOfLines={1}>{activeMedia.subtitle}</Text>
                </View>
                <TouchableOpacity
                  onPress={() => {
                    playerOriginFilterRef.current = activeFilter;
                    restorePlayerFilterRef.current = null;
                    setIsPlayerMinimized(false);
                    setIsMiniPlayerDismissed(false);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Anclar el reproductor en la página actual"
                  hitSlop={8}
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 8,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: 'rgba(255,255,255,0.08)',
                    borderWidth: 1,
                    borderColor: 'rgba(255,255,255,0.14)',
                  }}
                >
                  <Ionicons name="pin-outline" size={16} color={COLORS.textSecondary} />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setIsMiniPlayerDismissed(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Cerrar la ventana de video y continuar escuchando"
                  hitSlop={8}
                  style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Ionicons name="close" size={19} color={COLORS.textSecondary} />
                </TouchableOpacity>
              </View>
            ) : null}
            {(!isTvFullscreen || !isTvEdition) && (!isPhoneExperience || compact) ? (
            <View
              style={[
                styles.playerTop,
                { gap: 7 * interfaceSizeScale, marginBottom: 8 * interfaceSizeScale },
                isDesktopWeb &&
                  !compact && {
                    backgroundColor: 'rgba(14, 16, 24, 0.72)',
                    borderWidth: 1,
                    borderColor: 'rgba(255, 255, 255, 0.10)',
                    borderRadius: 14,
                    paddingHorizontal: 12 * interfaceSizeScale,
                    paddingVertical: 8 * interfaceSizeScale,
                    overflow: 'hidden',
                    position: 'relative',
                    backdropFilter: 'blur(22px)',
                  } as any,
              ]}
            >
              {isDesktopWeb && !compact && !isTvEdition ? (
                <View style={styles.desktopTitleGlowClip} pointerEvents="none">
                  <LinearGradient
                    colors={[`${accentColor}20`, 'rgba(14, 16, 24, 0.35)', 'transparent']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={StyleSheet.absoluteFill}
                  />
                </View>
              ) : null}
              {!isPhoneExperience || compact ? (
                <View style={styles.playerMeta}>
                  <Text style={styles.playerTitle} numberOfLines={1}>
                    {activeMedia.title}
                  </Text>
                  <Text style={styles.playerSub} numberOfLines={1}>
                    {activeMedia.subtitle}
                  </Text>
                </View>
              ) : null}
              {compact ? (
                <TouchableOpacity
                  style={[styles.closePlayerBtn, { padding: 4 * interfaceSizeScale }]}
                  onPress={dismissCompactVideo}
                  accessibilityRole="button"
                  accessibilityLabel="Ocultar minirreproductor sin detener el video"
                >
                  <Ionicons name="close" size={18 * interfaceSizeScale} color={COLORS.textSecondary} />
                </TouchableOpacity>
              ) : null}
              {!compact && ytQueue.length > 1 ? (
                <View style={[styles.playerNavGroup, { gap: 4 * interfaceSizeScale }]}>
                  <TouchableOpacity
                    style={[styles.playerNavBtn, { width: 30 * interfaceSizeScale, height: 30 * interfaceSizeScale, borderRadius: 15 * interfaceSizeScale }]}
                    onPress={playPrevYoutube}
                    accessibilityRole="button"
                    accessibilityLabel="Video anterior"
                  >
                    <Ionicons name="play-skip-back" size={16 * interfaceSizeScale} color="#FFFFFF" />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.playerNavBtn, { width: 30 * interfaceSizeScale, height: 30 * interfaceSizeScale, borderRadius: 15 * interfaceSizeScale }]}
                    onPress={playNextYoutube}
                    accessibilityRole="button"
                    accessibilityLabel="Siguiente video"
                  >
                    <Ionicons name="play-skip-forward" size={16 * interfaceSizeScale} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              ) : null}
              {compact && ytQueue.length > 1 ? (
                <>
                  <TouchableOpacity
                    style={styles.compactControlBtn}
                    onPress={playPrevYoutube}
                    accessibilityLabel="Video anterior"
                  >
                    <Ionicons name="play-skip-back" size={16} color="#FFFFFF" />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.compactControlBtn}
                    onPress={playNextYoutube}
                    accessibilityLabel="Siguiente video"
                  >
                    <Ionicons name="play-skip-forward" size={16} color="#FFFFFF" />
                  </TouchableOpacity>
                </>
              ) : null}
              {compact ? (
                <TouchableOpacity
                  style={styles.compactControlBtn}
                  onPress={() => {
                    const command = isYoutubePlaying ? 'pauseVideo' : 'playVideo';
                    const nextPlaying = !isYoutubePlaying;
                    webIntendedPlayingRef.current = nextPlaying;
                    sendYouTubeCommand(command);
                    setIsYoutubePlaying(nextPlaying);
                    ytPlayingRef.current = nextPlaying;
                    syncBackgroundSessionPlayback(nextPlaying);
                    syncWebMediaSession(nextPlaying, activeMediaRef.current);
                  }}
                >
                  <Ionicons
                    name={isYoutubePlaying ? 'pause' : 'play'}
                    size={20}
                    color="#FFFFFF"
                  />
                </TouchableOpacity>
              ) : null}
              {Platform.OS === 'web' && isDesktopWeb && !compact && !isTvEdition ? (
                <TouchableOpacity
                  style={[styles.playerNavBtn, { width: 34, height: 34, borderRadius: 17, marginLeft: 8 }]}
                  onPress={() => {
                    setPlayerViewMode('video');
                    setIsMobileWebFullscreen(true);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Abrir reproductor a pantalla completa"
                >
                  <Ionicons name="expand" size={17} color="#FFFFFF" />
                </TouchableOpacity>
              ) : null}
            </View>
            ) : null}

            <View
              ref={webPlayerWrapRef}
              style={[
                styles.webviewWrap,
                isTvEdition && {
                  borderRadius: 0,
                  overflow: 'visible',
                },
                isStickyMobilePlayer && {
                  width: '100%',
                  height: windowWidth * (9 / 16),
                  borderRadius: 0,
                  borderTopLeftRadius: 13,
                  borderTopRightRadius: 13,
                  alignSelf: 'stretch',
                },
                (Platform.OS === 'web' || isTvEdition) &&
                  !compact && {
                    width: isTvFullscreen && isTvEdition
                      ? windowWidth
                      : isMobileFloatingPlayer
                        ? '100%'
                        : isStickyMobilePlayer ? '100%' : webVideoWidth,
                    height: isTvFullscreen && isTvEdition
                      ? windowHeight
                      : isMobileFloatingPlayer
                        ? miniPlayerWidth * (9 / 16)
                        : isStickyMobilePlayer ? windowWidth * (9 / 16) : webVideoHeight,
                    alignSelf: isStickyMobilePlayer || isMobileFloatingPlayer ? 'stretch' : 'center',
                    borderRadius: isTvEdition || isStickyMobilePlayer || isMobileFloatingPlayer ? 0 : isDesktopWeb ? 12 : undefined,
                    ...(isStickyMobilePlayer
                      ? {
                          borderTopLeftRadius: 13,
                          borderTopRightRadius: 13,
                        }
                      : null),
                    ...(isDesktopWeb && !isTvEdition
                      ? {
                          borderWidth: 1,
                          borderColor: `${accentColor}4D`,
                          ...(Platform.OS === 'web'
                            ? {
                                boxSizing: 'border-box',
                                boxShadow: `0 0 18px ${accentColor}1A`,
                              }
                            : null),
                        }
                      : null),
                  } as any,
                Platform.OS === 'web' && ({
                  transition: 'top 240ms ease, right 240ms ease, bottom 240ms ease, left 240ms ease, width 240ms ease, height 240ms ease',
                } as any),
                Platform.OS === 'web' && isMobilePhoneFullscreen && ({
                  position: 'fixed',
                  top: mobileFullscreenVideoTop,
                  left: 0,
                  right: 0,
                  bottom: 'auto',
                  width: '100vw',
                  height: mobileFullscreenVideoHeight,
                  zIndex: 9999,
                  borderRadius: 0,
                  transition: 'none',
                  overflow: 'hidden',
                  backgroundColor: '#000000',
                  touchAction: 'none',
                  overscrollBehavior: 'none',
                } as any),
                Platform.OS === 'web' && isMobileWebFullscreen && !isMobilePhoneFullscreen && ({
                  position: 'fixed',
                  top: 52 * interfaceSizeScale,
                  left: 0,
                  right: 0,
                  bottom: 112 * interfaceSizeScale,
                  width: '100vw',
                  height: 'auto',
                  zIndex: 9999,
                  borderRadius: 0,
                  transition: 'none',
                  overscrollBehavior: 'none',
                } as any),
              ]}
            >
              {Platform.OS === 'web' ? (
                // PROTECTED WEB BACKGROUND PLAYBACK — DO NOT READ OR MODIFY (keeps iframe mounted via wvFreeze)
                React.createElement('iframe', {
                  ref: webIframeRef,
                  key: `${(wvFreeze?.media ?? activeMedia).id}-${wvFreeze?.nonce ?? playNonce}`,
                  src: buildPlayableEmbedUrl(
                    (wvFreeze?.media ?? activeMedia).embedUrl,
                    Boolean((wvFreeze?.media ?? activeMedia).autoPlay),
                    typeof window !== 'undefined'
                      ? window.location.origin
                      : 'http://localhost:8081',
                    (wvFreeze?.media ?? activeMedia).startAtSeconds ?? 0
                  ),
                  onLoad: registerWebIframeWidget,
                  style: {
                    position: 'absolute',
                    left: isMobileWebFullscreen ? 0 : '50%',
                    top: isMobileWebFullscreen ? 0 : '50%',
                    width: isMobileWebFullscreen ? '100%' : '125%',
                    height: isMobileWebFullscreen ? '100%' : '125%',
                    border: 'none',
                    transform: isMobileWebFullscreen ? 'none' : 'translate(-50%, -50%) scale(0.8)',
                    transformOrigin: 'center center',
                    backgroundColor: '#000',
                    pointerEvents: isMobilePhoneFullscreen ? 'none' : 'auto',
                  },
                  allow:
                    'autoplay; accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen',
                  allowFullScreen: true,
                })
              ) : (
                <UntypedWebView
                  ref={nativeWebViewRef}
                  key={isTvEdition ? 'tv-reusable-webview' : `${(wvFreeze?.media ?? activeMedia).id}-${wvFreeze?.nonce ?? playNonce}`}
                  source={nativeWebViewSource!}
                  originWhitelist={['*']}
                  style={styles.webview}
                  androidLayerType={isTvEdition ? 'none' : 'hardware'}
                  focusable={!isTvEdition}
                  allowsInlineMediaPlayback
                  allowsFullscreenVideo
                  mediaPlaybackRequiresUserAction={false}
                  javaScriptEnabled
                  domStorageEnabled
                  setSupportMultipleWindows={false}
                  onMessage={(event: any) => {
                    const message = event.nativeEvent.data;
                    if (message === 'YT_STATE:1') {
                      nativeIntendedPlayingRef.current = true;
                      nativeHiddenRetryRef.current = 0;
                      if (nativeHiddenResumeTimerRef.current) {
                        clearTimeout(nativeHiddenResumeTimerRef.current);
                        nativeHiddenResumeTimerRef.current = null;
                      }
                      setIsYoutubePlaying(true);
                      setHasStartedPlayback(true);
                      ytPlayingRef.current = true;
                    } else if (message === 'YT_STATE:2') {
                      nativeIntendedPlayingRef.current = false;
                      setIsYoutubePlaying(false);
                      ytPlayingRef.current = false;
                      if (activeMediaRef.current) {
                        lastYoutubeListeningPositionRef.current = {
                          videoId: activeMediaRef.current.id,
                          position: playbackPositionRef.current,
                        };
                      }
                      if (youtubeListeningSessionRef.current) {
                        void upsertListeningSession(youtubeListeningSessionRef.current, googleProfile?.id || 'guest');
                      }
                    } else if (message === 'YT_STATE:0') {
                      setIsYoutubePlaying(false);
                      ytPlayingRef.current = false;
                      finalizeYouTubeListeningSession();
                    } else if (message.startsWith('YT_TIME:')) {
                      const [rawPosition, rawDuration] = message.slice('YT_TIME:'.length).split(':');
                      const position = Number(rawPosition);
                      const duration = Number(rawDuration);
                      if (Number.isFinite(duration) && duration > 0) {
                        nativeDurationRef.current = duration;
                      }
                      if (Number.isFinite(position) && position >= 0) {
                        playbackPositionRef.current = position;
                        persistPlaybackRef.current();
                        recordYouTubeListeningPosition(position, Number.isFinite(duration) && duration > 0 ? duration : undefined);
                      }
                    } else if (message === 'YT_ENDED') {
                      // A just-loaded video can briefly report "ended"; ignore that.
                      if (Date.now() - lastBgAdvanceRef.current < 4000) return;
                      finalizeYouTubeListeningSession();
                      handleVideoEnded();
                    }
                  }}
                />
              )}
              {Platform.OS === 'web' && isMobileWebFullscreen && playerViewMode === 'audio' ? (
                <View
                  pointerEvents="auto"
                  style={{
                    position: 'absolute',
                    top: 0,
                    right: 0,
                    bottom: 0,
                    left: 0,
                    zIndex: 10,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: '#080A11',
                  }}
                >
                  {audioArtworkUrl ? (
                    React.createElement('img', {
                      src: audioArtworkUrl,
                      alt: `Portada de ${activeMedia.title}`,
                      loading: 'eager',
                      decoding: 'async',
                      onError: () => setFailedAudioArtworkUrl(audioArtworkUrl),
                      style: {
                        display: 'block',
                        width: Math.min(windowWidth * (isDesktopWeb ? 0.46 : 0.76), isMobilePhoneFullscreen ? mobileFullscreenVideoHeight * 0.84 : windowHeight * 0.58, 560),
                        aspectRatio: '1 / 1',
                        objectFit: 'cover',
                        borderRadius: `${20 * interfaceSizeScale}px`,
                        border: `1.5px solid ${accentColor}80`,
                        backgroundColor: COLORS.surfaceHighlight,
                      },
                    })
                  ) : (
                    <View
                      style={{
                        width: Math.min(windowWidth * (isDesktopWeb ? 0.46 : 0.76), isMobilePhoneFullscreen ? mobileFullscreenVideoHeight * 0.84 : windowHeight * 0.58, 560),
                        aspectRatio: 1,
                        alignItems: 'center',
                        justifyContent: 'center',
                        borderRadius: 20 * interfaceSizeScale,
                        borderWidth: 1.5,
                        borderColor: `${accentColor}80`,
                        backgroundColor: COLORS.surfaceHighlight,
                      }}
                    >
                      <Ionicons name="musical-notes" size={72 * interfaceSizeScale} color={accentColor} />
                    </View>
                  )}
                </View>
              ) : null}
              {!compact && isTvEdition && !isTvFullscreen ? (
                <TouchableOpacity
                  activeOpacity={0.92}
                  focusable
                  accessible
                  accessibilityRole="button"
                  accessibilityLabel="Ver video en pantalla completa"
                  onFocus={() => setIsTvVideoFocused(true)}
                  onBlur={() => setIsTvVideoFocused(false)}
                  onPress={() => setIsTvFullscreen(true)}
                  style={[
                    StyleSheet.absoluteFill,
                    {
                      zIndex: 6,
                      justifyContent: 'flex-end',
                      alignItems: 'flex-end',
                      padding: 10,
                      borderWidth: isTvVideoFocused ? 3 : 1,
                      borderColor: isTvVideoFocused ? '#FFFFFF' : `${accentColor}4D`,
                    },
                  ]}
                >
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 999,
                      backgroundColor: isTvVideoFocused ? 'rgba(0, 0, 0, 0.88)' : 'rgba(0, 0, 0, 0.56)',
                      borderWidth: 1,
                      borderColor: isTvVideoFocused ? '#FFFFFF' : 'rgba(255, 255, 255, 0.24)',
                    }}
                  >
                    <Ionicons name="expand" size={14} color="#FFFFFF" />
                    <Text style={{ color: '#FFFFFF', fontSize: 11.5, fontWeight: '800' }}>
                      {isTvVideoFocused ? 'OK: Pantalla completa' : 'Pantalla completa'}
                    </Text>
                  </View>
                </TouchableOpacity>
              ) : null}
              {!compact && isTvEdition && isTvFullscreen ? (
                !isTvFullscreenHudVisible ? (
                  <TouchableOpacity
                    activeOpacity={1}
                    focusable
                    hasTVPreferredFocus
                    accessibilityRole="button"
                    accessibilityLabel="Mostrar controles de reproducción"
                    onFocus={bumpTvFullscreenHud}
                    onPress={bumpTvFullscreenHud}
                    style={[StyleSheet.absoluteFill, { zIndex: 6 }]}
                  />
                ) : (
                  <View
                    style={{
                      position: 'absolute',
                      left: 24,
                      right: 24,
                      bottom: 24,
                      zIndex: 8,
                      backgroundColor: 'rgba(10, 12, 20, 0.88)',
                      borderRadius: 16,
                      borderWidth: 1,
                      borderColor: 'rgba(255, 255, 255, 0.2)',
                      paddingHorizontal: 18,
                      paddingVertical: 12,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 14,
                    }}
                  >
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '800' }} numberOfLines={1}>
                        {activeMedia.title}
                      </Text>
                      <Text style={{ color: COLORS.textSecondary, fontSize: 12, marginTop: 2 }} numberOfLines={1}>
                        {activeMedia.subtitle} • Volver para salir
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      {([
                        {
                          id: 'rewind',
                          icon: 'play-back',
                          label: 'Retroceder 10 segundos',
                          text: '-10s',
                          onPress: () => {
                            seekYouTubeByDelta(-10);
                            bumpTvFullscreenHud();
                          },
                        },
                        {
                          id: 'prev',
                          icon: 'play-skip-back',
                          label: 'Video anterior',
                          onPress: () => {
                            playPrevYoutube();
                            bumpTvFullscreenHud();
                          },
                        },
                        {
                          id: 'playPause',
                          icon: isYoutubePlaying ? 'pause' : 'play',
                          label: isYoutubePlaying ? 'Pausar' : 'Reproducir',
                          preferred: true,
                          onPress: () => {
                            sendYouTubeCommand(isYoutubePlaying ? 'pauseVideo' : 'playVideo');
                            bumpTvFullscreenHud();
                          },
                        },
                        {
                          id: 'next',
                          icon: 'play-skip-forward',
                          label: 'Siguiente video',
                          onPress: () => {
                            void playNextYoutube();
                            bumpTvFullscreenHud();
                          },
                        },
                        {
                          id: 'forward',
                          icon: 'play-forward',
                          label: 'Adelantar 10 segundos',
                          text: '+10s',
                          onPress: () => {
                            seekYouTubeByDelta(10);
                            bumpTvFullscreenHud();
                          },
                        },
                        {
                          id: 'exit',
                          icon: 'contract',
                          label: 'Salir de pantalla completa',
                          onPress: () => setIsTvFullscreen(false),
                        },
                      ] as Array<{
                        id: string;
                        icon: any;
                        label: string;
                        text?: string;
                        preferred?: boolean;
                        onPress: () => void;
                      }>).map((btn) => {
                        const focused = tvHudFocusedId === btn.id;
                        return (
                          <TouchableOpacity
                            key={btn.id}
                            focusable
                            hasTVPreferredFocus={Boolean(btn.preferred)}
                            onFocus={() => {
                              setTvHudFocusedId(btn.id);
                              bumpTvFullscreenHud();
                            }}
                            onBlur={() => setTvHudFocusedId((cur) => (cur === btn.id ? null : cur))}
                            onPress={btn.onPress}
                            accessibilityRole="button"
                            accessibilityLabel={btn.label}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 5,
                              paddingHorizontal: btn.text ? 12 : 11,
                              paddingVertical: 9,
                              borderRadius: 12,
                              backgroundColor: focused ? '#FFFFFF' : 'rgba(255, 255, 255, 0.14)',
                              borderWidth: 2,
                              borderColor: focused ? accentColor : 'transparent',
                            }}
                          >
                            <Ionicons name={btn.icon} size={18} color={focused ? '#061015' : '#FFFFFF'} />
                            {btn.text ? (
                              <Text style={{ color: focused ? '#061015' : '#FFFFFF', fontSize: 12, fontWeight: '800' }}>
                                {btn.text}
                              </Text>
                            ) : null}
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                )
              ) : null}
              {!compact && seekFeedback ? (
                <View
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    top: '50%',
                    left: seekFeedback === 'back' ? '14%' : undefined,
                    right: seekFeedback === 'forward' ? '14%' : undefined,
                    transform: [{ translateY: -18 }],
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                    borderRadius: 999,
                    backgroundColor: 'rgba(6, 10, 18, 0.86)',
                    borderWidth: 1,
                    borderColor: 'rgba(255, 255, 255, 0.24)',
                    zIndex: 9,
                  }}
                >
                  <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '800' }}>
                    {seekFeedback === 'forward' ? '+10s' : '-10s'}
                  </Text>
                </View>
              ) : null}
              {!compact && !isTvEdition ? (
                <>
                  <TouchableOpacity
                    activeOpacity={1}
                    onPress={() => handleVideoEdgeTap('back')}
                    accessibilityRole="button"
                    accessibilityLabel="Doble toque para retroceder 10 segundos"
                    style={{
                      position: 'absolute',
                      left: 0,
                      top: isPhoneExperience ? '12%' : '22%',
                      bottom: isPhoneExperience ? '14%' : '26%',
                      width: '24%',
                      zIndex: 4,
                      ...(Platform.OS === 'web' && isPhoneExperience ? { touchAction: 'none' } : null),
                    }}
                  />
                  <TouchableOpacity
                    activeOpacity={1}
                    onPress={() => handleVideoEdgeTap('forward')}
                    accessibilityRole="button"
                    accessibilityLabel="Doble toque para adelantar 10 segundos"
                    style={{
                      position: 'absolute',
                      right: 0,
                      top: isPhoneExperience ? '12%' : '22%',
                      bottom: isPhoneExperience ? '14%' : '26%',
                      width: '24%',
                      zIndex: 4,
                      ...(Platform.OS === 'web' && isPhoneExperience ? { touchAction: 'none' } : null),
                    }}
                  />
                </>
              ) : null}
            </View>
            {isMobileFloatingPlayer ? (
              <>
                <View
                  pointerEvents="auto"
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 42,
                    bottom: 0,
                    width: 18,
                    zIndex: 20,
                    backgroundColor: 'transparent',
                    ...(Platform.OS === 'web' ? { touchAction: 'none', cursor: 'ew-resize' } : null),
                  } as any}
                ><View pointerEvents="none" style={{ position: 'absolute', left: 3, top: '50%', width: 3, height: 30, marginTop: -15, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.38)' }} /></View>
                <View
                  pointerEvents="auto"
                  style={{
                    position: 'absolute',
                    right: 0,
                    top: 42,
                    bottom: 0,
                    width: 18,
                    zIndex: 20,
                    backgroundColor: 'transparent',
                    ...(Platform.OS === 'web' ? { touchAction: 'none', cursor: 'ew-resize' } : null),
                  } as any}
                ><View pointerEvents="none" style={{ position: 'absolute', right: 3, top: '50%', width: 3, height: 30, marginTop: -15, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.38)' }} /></View>
              </>
            ) : null}

            {isPhoneExperience && !compact ? (
              <View
                style={[
                  styles.playerDetails,
                  isMobileFloatingPlayer && ({ display: 'none' } as any),
                  isMobilePhoneFullscreen && ({ display: 'none' } as any),
                  {
                    paddingHorizontal: 14 * interfaceSizeScale,
                    paddingTop: 12 * interfaceSizeScale,
                    paddingBottom: 10 * interfaceSizeScale,
                    backgroundColor: 'rgba(14, 16, 24, 0.72)',
                    borderBottomLeftRadius: 13,
                    borderBottomRightRadius: 13,
                    overflow: 'hidden',
                    position: 'relative',
                    ...(Platform.OS === 'web' ? { backdropFilter: 'blur(22px)' } : null),
                  } as any,
                ]}
              >
                <LinearGradient
                  colors={[`${accentColor}1E`, 'rgba(14, 16, 24, 0.28)', 'transparent']}
                  start={{ x: 0.5, y: 0 }}
                  end={{ x: 0.5, y: 0.85 }}
                  style={StyleSheet.absoluteFill}
                  pointerEvents="none"
                />
                <View style={styles.playerDetailHeading}>
                  <Text style={[styles.playerDetailTitle, { flex: 1, fontSize: 17 * interfaceSizeScale, lineHeight: 22 * interfaceSizeScale }]} numberOfLines={2}>
                    {activeMedia.title}
                  </Text>
                  <View style={styles.playerDetailControls}>
                    {Platform.OS === 'web' ? (
                      <TouchableOpacity
                        style={[styles.playerNavBtn, { width: 32 * interfaceSizeScale, height: 32 * interfaceSizeScale, borderRadius: 16 * interfaceSizeScale }]}
                        onPress={toggleMobileWebFullscreen}
                        accessibilityRole="button"
                        accessibilityLabel="Agrandar pantalla"
                      >
                        <Ionicons name={isMobileWebFullscreen ? 'contract' : 'expand'} size={15 * interfaceSizeScale} color="#FFFFFF" />
                      </TouchableOpacity>
                    ) : null}
                    {ytQueue.length > 1 ? (
                      <>
                        <TouchableOpacity
                          style={[styles.playerNavBtn, { width: 32 * interfaceSizeScale, height: 32 * interfaceSizeScale, borderRadius: 16 * interfaceSizeScale }]}
                          onPress={playPrevYoutube}
                          accessibilityRole="button"
                          accessibilityLabel="Video anterior"
                        >
                          <Ionicons name="play-skip-back" size={16 * interfaceSizeScale} color="#FFFFFF" />
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.playerNavBtn, { width: 32 * interfaceSizeScale, height: 32 * interfaceSizeScale, borderRadius: 16 * interfaceSizeScale }]}
                          onPress={() => void playNextYoutube()}
                          accessibilityRole="button"
                          accessibilityLabel="Siguiente video"
                        >
                          <Ionicons name="play-skip-forward" size={16 * interfaceSizeScale} color="#FFFFFF" />
                        </TouchableOpacity>
                      </>
                    ) : null}
                  </View>
                </View>
                <View style={styles.playerChannelRow}>
                  {activeChannelAvatar ? (
                    <Image source={{ uri: activeChannelAvatar }} style={styles.playerChannelAvatar} />
                  ) : (
                    <View style={[styles.playerChannelAvatar, styles.playerChannelAvatarFallback]}>
                      <Ionicons name="person" size={16 * interfaceSizeScale} color={accentColor} />
                    </View>
                  )}
                  <Text style={styles.playerChannelTitle} numberOfLines={1}>
                    {activeMedia.subtitle}
                  </Text>
                  <TouchableOpacity
                    style={[
                      styles.youtubeSubscribeButton,
                      activeChannelSubscription && { backgroundColor: `${accentColor}24`, borderColor: `${accentColor}88` },
                      (!activeMedia.channelId || isYoutubeActionBusy || Platform.OS !== 'android') && styles.youtubeActionDisabled,
                    ]}
                    onPress={() => void toggleYouTubeSubscription()}
                    disabled={!activeMedia.channelId || isYoutubeActionBusy || Platform.OS !== 'android'}
                    accessibilityRole="button"
                    accessibilityLabel={activeChannelSubscription ? 'Dejar de seguir el canal' : 'Seguir canal'}
                  >
                    <Ionicons
                      name={activeChannelSubscription ? 'checkmark' : 'person-add-outline'}
                      size={14 * interfaceSizeScale}
                      color={activeChannelSubscription ? accentColor : '#FFFFFF'}
                    />
                    <Text style={[styles.youtubeSubscribeText, activeChannelSubscription && { color: accentColor }]} numberOfLines={1}>
                      {activeChannelSubscription ? 'Siguiendo' : 'Seguir'}
                    </Text>
                  </TouchableOpacity>
                  <View style={{ flex: 1 }} />
                  <TouchableOpacity
                    style={[styles.youtubeShareButton, { borderColor: `${accentColor}55` }]}
                    onPress={() => void shareActiveYouTubeVideo()}
                    accessibilityRole="button"
                    accessibilityLabel="Compartir video"
                  >
                    <Ionicons name="share-social-outline" size={18 * interfaceSizeScale} color="#FFFFFF" />
                    <Text style={styles.youtubeSubscribeText}>Compartir</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : null}

            {!compact && (!isTvFullscreen || !isTvEdition) && !isPhoneExperience && ytQueue.length > 1 && ytQueueIndex >= 0 ? (
              isDesktopWeb ? (
                <View
                  style={{
                    marginTop: 8 * interfaceSizeScale,
                    backgroundColor: 'rgba(14, 16, 24, 0.72)',
                    borderWidth: 1,
                    borderColor: 'rgba(255, 255, 255, 0.10)',
                    borderRadius: 14,
                    paddingHorizontal: 12 * interfaceSizeScale,
                    paddingVertical: 8 * interfaceSizeScale,
                    overflow: 'hidden',
                    position: 'relative',
                    backdropFilter: 'blur(22px)',
                  } as any}
                >
                  {!isTvEdition ? (
                    <View style={styles.desktopTitleGlowClip} pointerEvents="none">
                      <LinearGradient
                        colors={[`${accentColor}20`, 'rgba(14, 16, 24, 0.35)', 'transparent']}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={StyleSheet.absoluteFill}
                      />
                    </View>
                  ) : null}
                  <Text style={[styles.upNextText, { marginTop: 0, paddingHorizontal: 0 }]} numberOfLines={1}>
                    {ytQueueSource === 'mix' && ytQueueIndex >= ytQueue.length - 1
                      ? `Última del mix (${ytQueue.length}/${ytQueue.length}) • Al terminar se remezclará automáticamente`
                      : `Siguiente (${ytQueueIndex + 1}/${ytQueue.length}): ${
                          ytQueue[(ytQueueIndex + 1) % ytQueue.length]?.title
                        }`}
                  </Text>
                </View>
              ) : (
                <Text style={styles.upNextText} numberOfLines={1}>
                  {ytQueueSource === 'mix' && ytQueueIndex >= ytQueue.length - 1
                    ? `Última del mix (${ytQueue.length}/${ytQueue.length}) • Al terminar se remezclará automáticamente`
                    : `Siguiente (${ytQueueIndex + 1}/${ytQueue.length}): ${
                        ytQueue[(ytQueueIndex + 1) % ytQueue.length]?.title
                      }`}
                </Text>
              )
            ) : null}
          </View>
          </View>
          {isDesktopWeb && !compact && !isMobileWebFullscreen && (!isTvFullscreen || !isTvEdition) && (
            selectedPlaylist !== null ||
            (!isArtistResultView && searchResults !== null) ||
            mobileWebMusicMode === 'artistMix' ||
            (mobileWebMusicMode === 'individual' &&
              (visibleChannelSubscriptions.length > 0 || youtubeLoading || isArtistResultView)) ||
            (mobileWebMusicMode === 'tastes' && activeFilter === 'home')
          ) ? (
            <View
              style={[
                styles.desktopQueuePanel,
                {
                  height: Math.max(
                    300,
                    webVideoHeight + 66 + (ytQueue.length > 1 && ytQueueIndex >= 0 ? Math.round(44 * interfaceSizeScale) : 0)
                  ),
                  width: Math.min(windowWidth * 0.32, 440),
                  backgroundColor: 'rgba(14, 16, 24, 0.72)',
                  borderColor: 'rgba(255, 255, 255, 0.10)',
                  backdropFilter: 'blur(22px)',
                } as any,
              ]}
            >
              {!isTvEdition ? (
                <View style={styles.desktopQueueGlowClip} pointerEvents="none">
                  <LinearGradient
                    colors={[`${accentColor}1E`, 'rgba(14, 16, 24, 0.28)', 'transparent']}
                    start={{ x: 0.5, y: 0 }}
                    end={{ x: 0.5, y: 0.85 }}
                    style={StyleSheet.absoluteFill}
                  />
                </View>
              ) : null}
              {desktopMusicModeTabs}
              {selectedPlaylist && (isArtistResultView || searchResults === null) ? (
                <>
                  <View style={styles.desktopQueueHeader}>
                    <View style={styles.desktopQueueHeading}>
                      <Text style={styles.desktopQueueTitle} numberOfLines={1}>{selectedPlaylist.title}</Text>
                      <Text style={styles.desktopQueueSubtitle}>
                        {orderedPlaylistVideos.length} {orderedPlaylistVideos.length === 1 ? 'canción' : 'canciones'}
                      </Text>
                      <TouchableOpacity
                        onPress={() => setSelectedPlaylist(null)}
                        accessibilityRole="button"
                      >
                        <Text style={styles.linkAction}>← Volver a playlists</Text>
                      </TouchableOpacity>
                    </View>
                    <View style={styles.artistSortWrap}>
                      <TouchableOpacity
                        style={styles.artistSortButton}
                        onPress={() => setIsPlaylistSortMenuOpen((open) => !open)}
                        accessibilityRole="button"
                        accessibilityLabel="Ordenar playlist"
                      >
                        <Ionicons name="swap-vertical" size={14} color={COLORS.cyan} />
                        <Text style={styles.desktopSortLabel}>
                          {playlistSortMode === 'random' ? 'Lista aleatoria' : 'Por modificación'}
                        </Text>
                        <Ionicons name={isPlaylistSortMenuOpen ? 'chevron-up' : 'chevron-down'} size={12} color={COLORS.textSecondary} />
                      </TouchableOpacity>
                      {isPlaylistSortMenuOpen ? (
                        <View style={styles.artistSortMenu}>
                          {([
                            ['modified', 'Por modificación', 'time-outline'],
                            ['random', 'Lista aleatoria', 'shuffle'],
                          ] as const).map(([value, label, icon]) => (
                            <TouchableOpacity
                              key={value}
                              style={[styles.artistSortOption, playlistSortMode === value && styles.artistSortOptionActive]}
                              onPress={() => selectPlaylistSortMode(value)}
                            >
                              <Ionicons name={icon} size={15} color={playlistSortMode === value ? COLORS.cyan : COLORS.textSecondary} />
                              <Text style={[styles.artistSortOptionText, playlistSortMode === value && styles.artistSortOptionTextActive]}>{label}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      ) : null}
                    </View>
                  </View>
                  {busyInner && orderedPlaylistVideos.length === 0 ? (
                    <View style={styles.loadingRow}>
                      <ActivityIndicator size="small" color={COLORS.cyan} />
                      <Text style={styles.loadingText}>Cargando playlist…</Text>
                    </View>
                  ) : (
                    <ScrollView ref={desktopQueueScrollRef} style={styles.desktopQueueScroll} showsVerticalScrollIndicator>
                      {visiblePlaylistVideos.map((v, idx) => (
                        <VideoTrackRow
                          key={`desktop-playlist-${v.id}-${idx}`}
                          video={v}
                          isActive={activeMedia.id === v.id}
                          accentColor={accentColor}
                          onPress={() => playPlaylistVideo(v)}
                        />
                      ))}
                      {renderMoreYoutubeItems('playlist', orderedPlaylistVideos.length, visiblePlaylistVideos.length)}
                    </ScrollView>
                  )}
                </>
              ) : !isArtistResultView && searchResults !== null ? (
                <>
                  <View style={styles.desktopQueueHeader}>
                    <View style={styles.desktopQueueHeading}>
                      <Text style={styles.desktopQueueTitle}>Resultados de búsqueda</Text>
                      <Text style={styles.desktopQueueSubtitle}>
                        {searchResults.length} {searchResults.length === 1 ? 'canción' : 'canciones'}
                      </Text>
                    </View>
                  </View>
                  {busyInner && searchResults.length === 0 ? (
                    <View style={styles.loadingRow}>
                      <ActivityIndicator size="small" color={COLORS.cyan} />
                      <Text style={styles.loadingText}>Buscando “{searchQuery.trim()}”…</Text>
                    </View>
                  ) : searchError ? (
                    <Text style={styles.mobileWebEmptyText}>{searchError}</Text>
                  ) : searchResults.length === 0 ? (
                    <Text style={styles.mobileWebEmptyText}>No hay canciones para mostrar.</Text>
                  ) : (
                    <ScrollView style={styles.desktopQueueScroll} showsVerticalScrollIndicator>
                      {searchResults.map((video, index) => (
                        <VideoTrackRow
                          key={`desktop-search-${video.id}`}
                          video={video}
                          isActive={activeMedia.id === video.id}
                          accentColor={accentColor}
                          onPress={() => playFromQueue(
                            videosToMediaQueue(searchResults),
                            index,
                            video.channelTitle
                          )}
                        />
                      ))}
                    </ScrollView>
                  )}
                </>
              ) : mobileWebMusicMode === 'artistMix' && artistMixVideos.length > 0 && !isArtistMixPickerOpen ? (
                <>
                  <View style={styles.desktopQueueHeader}>
                    <View style={styles.desktopQueueHeading}>
                      <Text style={styles.desktopQueueTitle}>Mezcla de artistas</Text>
                      <Text style={styles.desktopQueueSubtitle} numberOfLines={1}>
                        {artistMixVideos.length} canciones • {artistMixChannelNames}
                      </Text>
                    </View>
                    <View style={styles.artistMixDesktopActions}>
                      <TouchableOpacity
                        style={styles.artistMixChangeButton}
                        onPress={() => { setIsArtistMixPickerOpen(true); setArtistMixError(null); }}
                        accessibilityRole="button"
                      >
                        <Text style={styles.artistMixChangeText}>Cambiar</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.artistMixRemixButton}
                        onPress={() => void handleRemixArtistMix()}
                        accessibilityRole="button"
                        accessibilityLabel="Remezclar la cola de artistas"
                      >
                        <Ionicons name="shuffle" size={14} color="#061015" />
                        <Text style={styles.artistMixRemixText}>Remezclar</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                  <ScrollView style={styles.desktopQueueScroll} showsVerticalScrollIndicator>
                    {visibleYoutubeItems('mix', artistMixVideos).map((video, index) => (
                      <VideoTrackRow
                        key={`artist-mix-queue-${video.id}`}
                        video={video}
                        isActive={activeMedia.id === video.id}
                        accentColor={accentColor}
                        onPress={() => playFromQueue(
                          videosToMediaQueue(artistMixVideos),
                          index,
                          video.channelTitle
                        )}
                      />
                    ))}
                    {renderMoreYoutubeItems(
                      'mix',
                      artistMixVideos.length,
                      visibleYoutubeItems('mix', artistMixVideos).length
                    )}
                  </ScrollView>
                </>
              ) : mobileWebMusicMode === 'artistMix' ? (
                <>
                  <View style={styles.desktopQueueHeader}>
                    <View style={styles.desktopQueueHeading}>
                      <Text style={styles.desktopQueueTitle}>Elige artistas</Text>
                      <Text style={styles.desktopQueueSubtitle}>
                        {selectedMixArtistIds.length} artistas seleccionados
                      </Text>
                    </View>
                    {artistMixVideos.length > 0 ? (
                      <TouchableOpacity
                        onPress={() => setIsArtistMixPickerOpen(false)}
                        accessibilityRole="button"
                      >
                        <Text style={styles.linkAction}>Volver a la mezcla</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                  <Text style={styles.artistMixHint}>
                    {artistSelectionLoaded
                      ? 'Se muestran todos tus canales visibles. Elige los artistas que quieras combinar.'
                      : 'Cargando tu selección guardada…'}
                  </Text>
                  <ScrollView style={styles.desktopQueueScroll} showsVerticalScrollIndicator>
                    {(youtubeLoading || !hiddenYouTubeChannelsLoaded) && artistMixSubscriptions.length === 0 ? (
                      <View style={styles.loadingRow}><ActivityIndicator size="small" color={COLORS.cyan} /><Text style={styles.loadingText}>Cargando canales…</Text></View>
                    ) : artistMixSubscriptions.length > 0 ? artistMixSubscriptions.map((channel) => {
                      const selected = selectedMixArtistIds.includes(channel.id);
                      return (
                        <TouchableOpacity
                          key={`desktop-artist-mix-${channel.id}`}
                          style={[styles.trackRow, selected && styles.artistMixChannelRowSelected]}
                          onPress={() => {
                            if (!artistSelectionLoaded) return;
                            if (selected) {
                              updateSelectedArtistIds((current) => current.filter((id) => id !== channel.id));
                              setArtistMixError(null);
                            } else {
                              updateSelectedArtistIds((current) => current.includes(channel.id)
                                ? current
                                : [...current.filter((id) => artistMixSubscriptions.some((item) => item.id === id)), channel.id]);
                              setArtistMixError(null);
                            }
                          }}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: selected, disabled: !artistSelectionLoaded }}
                          disabled={!artistSelectionLoaded}
                        >
                          {channel.thumbnailUrl ? (
                            <Image source={{ uri: channel.thumbnailUrl }} style={styles.rowThumb} />
                          ) : (
                            <View style={[styles.rowThumb, styles.thumbFallback]}><Ionicons name="person" size={20} color="#FFF" /></View>
                          )}
                          <View style={styles.rowMeta}>
                            <Text style={styles.rowTitle} numberOfLines={1}>{channel.title}</Text>
                          <Text style={styles.rowSub} numberOfLines={1}>Canal seguido y visible</Text>
                          </View>
                          <Ionicons name={selected ? 'checkbox' : 'square-outline'} size={19} color={selected ? COLORS.cyan : COLORS.textMuted} />
                        </TouchableOpacity>
                      );
                    }) : (
                      <Text style={styles.mobileWebEmptyText}>No hay canales seguidos disponibles en esta cuenta.</Text>
                    )}
                  </ScrollView>
                  {artistMixError ? <Text style={styles.artistMixError}>{artistMixError}</Text> : null}
                  <TouchableOpacity
                    style={[styles.artistMixBuildButton, (!artistSelectionLoaded || selectedMixArtistIds.length === 0 || artistMixLoading) && styles.artistMixBuildButtonDisabled]}
                    onPress={() => void handleBuildArtistMix()}
                    disabled={!artistSelectionLoaded || selectedMixArtistIds.length === 0 || artistMixLoading}
                    accessibilityRole="button"
                  >
                    {artistMixLoading ? <ActivityIndicator size="small" color="#061015" /> : <Ionicons name="play" size={15} color="#061015" />}
                    <Text style={styles.artistMixBuildButtonText}>
                      {artistMixLoading ? 'Buscando canciones…' : `Crear mezcla (${selectedMixArtistIds.length})`}
                    </Text>
                  </TouchableOpacity>
                </>
              ) : mobileWebMusicMode === 'individual' && isArtistResultView && searchResults ? (
                <>
                  <View style={styles.desktopQueueHeader}>
                    <View style={styles.desktopQueueHeading}>
                      <Text style={styles.desktopQueueTitle} numberOfLines={1}>{artistResultName}</Text>
                      <Text style={styles.desktopQueueSubtitle}>
                        {searchResults.length} {searchResults.length === 1 ? 'canción' : 'canciones'}
                      </Text>
                      <TouchableOpacity
                        onPress={() => { setIsArtistResultView(false); setSearchResults(null); setArtistSearchError(null); }}
                        accessibilityRole="button"
                      >
                        <Text style={styles.linkAction}>Cambiar artista</Text>
                      </TouchableOpacity>
                    </View>
                    <View style={styles.artistSortWrap}>
                      <TouchableOpacity
                        style={styles.artistSortButton}
                        onPress={() => setIsArtistSortMenuOpen((open) => !open)}
                        accessibilityRole="button"
                        accessibilityLabel="Ordenar canciones del artista"
                      >
                        <Ionicons name="swap-vertical" size={14} color={COLORS.cyan} />
                        <Text style={styles.desktopSortLabel}>
                          {artistSortOrder === 'popular' ? 'Popularidad' : artistSortOrder === 'newest' ? 'Recientes' : 'Antiguas'}
                        </Text>
                        <Ionicons name={isArtistSortMenuOpen ? 'chevron-up' : 'chevron-down'} size={12} color={COLORS.textSecondary} />
                      </TouchableOpacity>
                      {isArtistSortMenuOpen ? (
                        <View style={styles.artistSortMenu}>
                          {([
                            ['popular', 'Más populares', 'trending-up'],
                            ['newest', 'Más recientes', 'time-outline'],
                            ['oldest', 'Más antiguas', 'hourglass-outline'],
                          ] as const).map(([value, label, icon]) => (
                            <TouchableOpacity
                              key={value}
                              style={[styles.artistSortOption, artistSortOrder === value && styles.artistSortOptionActive]}
                              onPress={() => { setArtistSortOrder(value); setIsArtistSortMenuOpen(false); }}
                            >
                              <Ionicons name={icon} size={15} color={artistSortOrder === value ? COLORS.cyan : COLORS.textSecondary} />
                              <Text style={[styles.artistSortOptionText, artistSortOrder === value && styles.artistSortOptionTextActive]}>{label}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      ) : null}
                    </View>
                  </View>
                  {busyInner && searchResults.length === 0 ? (
                    <View style={styles.loadingRow}><ActivityIndicator size="small" color={COLORS.cyan} /><Text style={styles.loadingText}>Buscando canciones…</Text></View>
                  ) : null}
                  {artistSearchError ? <Text style={styles.artistSearchError}>{artistSearchError}</Text> : null}
                  <ScrollView style={styles.desktopQueueScroll} showsVerticalScrollIndicator>
                    {visibleSearchResults?.map((video) => (
                      <VideoTrackRow
                        key={video.id}
                        video={video}
                        isActive={activeMedia.id === video.id}
                        accentColor={accentColor}
                        onPress={() => playFromQueue(
                          videosToMediaQueue(orderedSearchResults || searchResults),
                          Math.max(0, (orderedSearchResults || searchResults).findIndex((item) => item.id === video.id)),
                          video.channelTitle
                        )}
                      />
                    ))}
                    {isLoadingMoreArtistSongs ? (
                      <View style={styles.loadingRow}><ActivityIndicator size="small" color={COLORS.cyan} /><Text style={styles.loadingText}>Cargando todas las canciones…</Text></View>
                    ) : null}
                    {artistNextPageToken && artistSearchError ? (
                      <TouchableOpacity style={styles.artistLoadMoreButton} onPress={() => void handleLoadMoreArtistSongs()}>
                        <Ionicons name="refresh" size={16} color={COLORS.cyan} />
                        <Text style={styles.artistLoadMoreText}>Reintentar carga completa</Text>
                      </TouchableOpacity>
                    ) : null}
                  </ScrollView>
                </>
              ) : mobileWebMusicMode === 'individual' ? (
                <>
                  <View style={styles.desktopQueueHeader}>
                    <View style={styles.desktopQueueHeading}>
                      <Text style={styles.desktopQueueTitle}>Artistas que sigues</Text>
                      <Text style={styles.desktopQueueSubtitle}>
                        {visibleChannelSubscriptions.length} canales seguidos • Elige uno
                      </Text>
                    </View>
                  </View>
                  <ScrollView style={styles.desktopQueueScroll} showsVerticalScrollIndicator>
                    {youtubeLoading && visibleChannelSubscriptions.length === 0 ? (
                      <View style={styles.loadingRow}><ActivityIndicator size="small" color={COLORS.cyan} /><Text style={styles.loadingText}>Cargando canales…</Text></View>
                    ) : visibleChannelSubscriptions.length > 0 ? visibleChannelSubscriptions.map((channel) => (
                      <TouchableOpacity
                        key={`desktop-artist-choice-${channel.id}`}
                        style={styles.trackRow}
                        onPress={() => void handleArtistPress(channel)}
                        {...({ onContextMenu: (event: any) => handleChannelContextMenu(event, channel) } as any)}
                        accessibilityRole="button"
                        accessibilityLabel={`Ver canciones de ${channel.title}`}
                      >
                        {channel.thumbnailUrl ? (
                          <Image source={{ uri: channel.thumbnailUrl }} style={styles.rowThumb} />
                        ) : (
                          <View style={[styles.rowThumb, styles.thumbFallback]}><Ionicons name="person" size={20} color="#FFF" /></View>
                        )}
                        <View style={styles.rowMeta}>
                          <Text style={styles.rowTitle} numberOfLines={1}>{channel.title}</Text>
                          <Text style={styles.rowSub} numberOfLines={1}>Canal seguido</Text>
                        </View>
                        <Ionicons name="chevron-forward" size={17} color={COLORS.cyan} />
                      </TouchableOpacity>
                    )) : (
                      <Text style={styles.mobileWebEmptyText}>No hay canales seguidos disponibles en esta cuenta.</Text>
                    )}
                  </ScrollView>
                </>
              ) : mobileWebMusicMode === 'tastes' && activeFilter === 'home' ? (
                <>
                  <View style={styles.desktopQueueHeader}>
                    <View style={styles.desktopQueueHeading}>
                      <Text style={styles.desktopQueueTitle}>Para ti</Text>
                      <Text style={styles.desktopQueueSubtitle}>Según tus gustos</Text>
                    </View>
                    <TouchableOpacity
                      style={styles.mixBtn}
                      onPress={() => refreshYouTubeMix(youtubeRecommended.map((v) => v.id))}
                      disabled={youtubeMixLoading}
                      accessibilityLabel="Mezclar recomendaciones"
                    >
                      {youtubeMixLoading ? <ActivityIndicator size="small" color="#030303" /> : <Ionicons name="shuffle" size={14} color="#030303" />}
                      <Text style={styles.mixBtnText}>{youtubeMixLoading ? '…' : 'Mezclar'}</Text>
                    </TouchableOpacity>
                  </View>
                  {!googleAccessToken ? (
                    isTvEdition ? (
                      <ScrollView style={styles.desktopQueueScroll} showsVerticalScrollIndicator>
                        <TvQrLoginPanel size={140} />
                        <GoogleSignInButton />
                      </ScrollView>
                    ) : (
                      <View style={[styles.mobileWebEmptyCard, { flex: 1, justifyContent: 'center' }]}>
                        <Text style={styles.mobileWebEmptyTitle}>Conecta tu cuenta</Text>
                        <Text style={styles.mobileWebEmptyText}>Inicia sesión para cargar canciones según tus gustos.</Text>
                        <TouchableOpacity style={styles.artistMixBuildButton} onPress={openAccountModal}>
                          <Ionicons name="logo-google" size={15} color="#061015" />
                          <Text style={styles.artistMixBuildButtonText}>Iniciar sesión</Text>
                        </TouchableOpacity>
                      </View>
                    )
                  ) : (
                    <ScrollView style={styles.desktopQueueScroll} showsVerticalScrollIndicator>
                      {visibleYoutubeItems('mix', visibleRecommended).map((video) => (
                        <VideoTrackRow
                          key={`desktop-mix-${video.id}`}
                          video={video}
                          isActive={activeMedia.id === video.id}
                          accentColor={accentColor}
                          onPress={() => {
                            const index = effectiveYoutubeRecommended.findIndex((item) => item.id === video.id);
                            playFromQueue(videosToMediaQueue(effectiveYoutubeRecommended), Math.max(0, index), video.channelTitle, 'mix');
                          }}
                        />
                      ))}
                      {renderMoreYoutubeItems(
                        'mix',
                        visibleRecommended.length,
                        visibleYoutubeItems('mix', visibleRecommended).length
                      )}
                      {youtubeMixLoading && effectiveYoutubeRecommended.length === 0 ? (
                        <View style={styles.loadingRow}><ActivityIndicator size="small" color={COLORS.cyan} /><Text style={styles.loadingText}>Armando tu mix…</Text></View>
                      ) : null}
                    </ScrollView>
                  )}
                </>
              ) : null}
              {Platform.OS === 'web' && activeMedia ? (
                <TouchableOpacity
                  onPress={handleLocateCurrentTrack}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel="Centrar canción actual en la lista"
                  style={[
                    styles.locateTrackCircleBtn,
                    {
                      borderColor: `${accentColor}4D`,
                      ...(Platform.OS === 'web'
                        ? {
                            backdropFilter: 'blur(14px)',
                            boxShadow: `0 0 8px ${accentColor}18`,
                          }
                        : null),
                    } as any,
                  ]}
                >
                  <View style={styles.locateTrackGlowClip} pointerEvents="none">
                    <LinearGradient
                      colors={[`${accentColor}1A`, 'rgba(13, 14, 23, 0.58)', 'transparent']}
                      start={{ x: 0.5, y: 0 }}
                      end={{ x: 0.5, y: 1 }}
                      style={StyleSheet.absoluteFill}
                    />
                  </View>
                  <Ionicons name="locate" size={20} color={accentColor} />
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}
          </View>
  ) : null;

  return (
    <InterfaceScaleContext.Provider value={interfaceSizeScale}>
    <View
      pointerEvents={compact && isCompactPlayerDismissed ? 'none' : 'auto'}
      style={[
        styles.container,
        compact && styles.compactContainer,
        compact && (!hasStartedPlayback || isCompactPlayerDismissed) && styles.hiddenCompactContainer,
      ]}
    >
      <View
        style={[
          styles.header,
          compact && styles.compactHeader,
          !compact && {
            paddingHorizontal: 16 * interfaceSizeScale,
            paddingTop: 8 * interfaceSizeScale,
            paddingBottom: (isStickyMobilePlayer ? 4 : 12) * interfaceSizeScale,
          },
          isTvEdition && { backgroundColor: '#0A0C14' },
          isTvFullscreen && isTvEdition && { display: 'none' },
        ]}
      >
        {!isTvEdition ? (
          <LinearGradient
            colors={['rgba(255, 0, 51, 0.16)', 'rgba(18, 19, 34, 0.2)', 'transparent']}
            locations={[0, 0.58, 1]}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
        ) : null}
        {!compact ? (
          <>
        <View style={[styles.topRow, { marginBottom: (isDesktopWeb ? 4 : 12) * interfaceSizeScale }]}>
          <View style={[styles.ytLogoRow, { gap: 8 * interfaceSizeScale }]}>
            <Image
              source={YOUTUBE_BRAND_LOGO}
              style={{
                width: 30 * interfaceSizeScale,
                height: 30 * interfaceSizeScale,
                borderRadius: 15 * interfaceSizeScale,
              }}
              resizeMode="cover"
            />
            <Text style={styles.ytMusicTitle}>Jhyanx</Text>
          </View>

          {isDesktopWeb ? (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 * interfaceSizeScale, minWidth: 0 }}>
              {topFilterChips}
            </View>
          ) : null}

          <View style={[styles.topActions, { gap: 8 * interfaceSizeScale }]}>
            <TouchableOpacity
              style={[styles.headerIconBtn, { width: 38 * interfaceSizeScale, height: 38 * interfaceSizeScale, borderRadius: 19 * interfaceSizeScale }]}
              onPress={() => {
                setShowSearchBar((prev) => !prev);
                if (showSearchBar) {
                  setSearchQuery('');
                  setSearchResults(null);
                  setSearchError(null);
                  setMobileWebMusicMode('tastes');
                }
              }}
            >
              <Ionicons
                name={showSearchBar ? 'close' : 'search'}
                size={20 * interfaceSizeScale}
                color="#FFFFFF"
              />
            </TouchableOpacity>
            <AccountAvatarButton sizeScale={interfaceSizeScale} />
          </View>
        </View>

        {showSearchBar ? (
          <View style={[styles.searchBarRow, { gap: 8 * interfaceSizeScale, marginBottom: 10 * interfaceSizeScale }]}>
            <TextInput
              style={[styles.searchInput, {
                fontSize: 13.5,
                borderRadius: 20 * interfaceSizeScale,
                paddingHorizontal: 15 * interfaceSizeScale,
                paddingVertical: 10 * interfaceSizeScale,
              }]}
              placeholder="Buscar canciones o artistas en YouTube Music..."
              placeholderTextColor={COLORS.textMuted}
              value={searchQuery}
              onChangeText={setSearchQuery}
              onSubmitEditing={handleSearch}
              returnKeyType="search"
              autoFocus
            />
            <TouchableOpacity style={[styles.searchGoBtn, { width: 40 * interfaceSizeScale, height: 40 * interfaceSizeScale, borderRadius: 20 * interfaceSizeScale }]} onPress={handleSearch}>
              <Ionicons name="arrow-forward" size={18 * interfaceSizeScale} color="#030303" />
            </TouchableOpacity>
          </View>
        ) : null}

          </>
        ) : null}
      </View>

      <ScrollView
        ref={mainScrollRef}
        style={styles.scroll}
        scrollEnabled={!isTvFullscreen && !isMobileWebFullscreen}
        contentContainerStyle={[styles.scrollContent, !compact && {
          paddingHorizontal: isTvFullscreen && isTvEdition ? 0 : 16 * interfaceSizeScale,
          paddingBottom: isTvFullscreen && isTvEdition ? 0 : isDesktopWeb && activeMedia ? 6 : 28 * interfaceSizeScale,
          ...(isTvFullscreen && isTvEdition ? { paddingTop: 0, flexGrow: 1, height: windowHeight } : null),
        }, compact && styles.compactScrollContent]}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={100}
        onScroll={(event) => {
          if (!compact) mainScrollOffsetRef.current = event.nativeEvent.contentOffset.y;
          syncMobileWebPlayerPosition();
        }}
        stickyHeaderIndices={isStickyMobilePlayer && !isMobileWebPlayerPortal ? [1] : undefined}
      >
        {Platform.OS === 'web' && isMobileWebFullscreen && activeMedia ? (
          <View
            pointerEvents="none"
            style={{
              position: 'fixed',
              top: 0,
              right: 0,
              bottom: 0,
              left: 0,
              zIndex: 1,
              backgroundColor: '#080A11',
            } as any}
          />
        ) : null}
        <View key="youtube-leading-sections" style={isTvFullscreen && isTvEdition ? { display: 'none' } : undefined}>
          {!compact ? (
            <>
              {!isDesktopWeb ? topFilterChips : null}
              {selectedPlaylistHero}
              {phonePlaylistSection}
              {youtubePlaylistSection}
              {youtubeArtistSection}
            </>
          ) : null}
          {!activeMedia ? desktopMusicModeTabs : null}
        </View>
        {supportsMobileFloatingPlayer && mobilePlayerPortalHost && activeMedia ? (
          <View
            ref={mobilePlayerSlotRef}
            pointerEvents="none"
            style={{
              width: '100%',
              height: isMobileWebFullscreen || isPlayerMinimized || isMiniPlayerDismissed
                ? 0
                : mobilePlayerSlotHeight || (windowWidth * (9 / 16) + 154 * interfaceSizeScale),
            }}
          />
        ) : null}
        {supportsMobileFloatingPlayer
          ? mobilePlayerPortalHost && playerModule
            ? createPortal(playerModule, mobilePlayerPortalHost, 'jhyanx-youtube-player')
            : null
          : playerModule}

        {isPhoneExperience && !compact && activeFilter === 'home' && (activeMedia || isYouTubeSearchView) ? (
          <View ref={mobileWebModesRef} style={[styles.mobileWebModes, { marginTop: 10 * interfaceSizeScale, marginBottom: 14 * interfaceSizeScale }]}>
            <View
              style={[
                styles.mobileWebModeTabs,
                {
                  gap: 4 * interfaceSizeScale,
                  padding: 4 * interfaceSizeScale,
                  borderRadius: 14 * interfaceSizeScale,
                  backgroundColor: 'rgba(7, 9, 16, 0.94)',
                  borderColor: `${tabContrastColor}55`,
                },
              ]}
            >
              {([
                ['tastes', 'Tus gustos'],
                ['artistMix', 'Mezcla de artistas'],
                ['individual', 'Artista individual'],
              ] as const).map(([mode, label]) => {
                const isTabActive = !isYouTubeSearchView && mobileWebMusicMode === mode;
                return (
                <TouchableOpacity
                  key={mode}
                  style={[
                    styles.mobileWebModeTab,
                    {
                      minHeight: 38 * interfaceSizeScale,
                      paddingHorizontal: 6 * interfaceSizeScale,
                      paddingVertical: 7 * interfaceSizeScale,
                      borderRadius: 11 * interfaceSizeScale,
                    },
                    isTabActive && {
                      backgroundColor: 'rgba(255, 255, 255, 0.12)',
                      borderWidth: 1,
                      borderColor: 'rgba(255, 255, 255, 0.22)',
                    },
                  ]}
                  onPress={() => {
                    handleMobileWebModePress(mode);
                  }}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: isTabActive }}
                >
                  <Text
                    style={[
                      styles.mobileWebModeTabText,
                      { color: isTabActive ? '#FFFFFF' : '#C2C8DA', fontWeight: isTabActive ? '800' : '700' },
                    ]}
                    numberOfLines={1}
                  >
                    {label}
                  </Text>
                </TouchableOpacity>
                );
              })}
            </View>

            {isYouTubeSearchView ? (
              <View style={[styles.mobileWebModeContent, { borderColor: `${accentColor}35` }]}>
                <View style={styles.mobileWebModeHeader}>
                  <View style={styles.artistMixReadyMeta}>
                    <Text style={styles.sectionTitle}>Lo que buscaste</Text>
                    <Text style={styles.sectionSubtitle} numberOfLines={2}>{searchQuery.trim()}</Text>
                  </View>
                  <TouchableOpacity
                    style={styles.mobileWebTextButton}
                    onPress={() => { pendingSearchVideoRef.current = null; setSearchResults(null); setSearchError(null); setSearchQuery(''); setMobileWebMusicMode('tastes'); }}
                    accessibilityRole="button"
                    accessibilityLabel="Cerrar resultados de búsqueda"
                  >
                    <Ionicons name="close" size={18} color={COLORS.textSecondary} />
                  </TouchableOpacity>
                </View>
                {busyInner && searchResults.length === 0 ? (
                  <View style={styles.loadingRow}><ActivityIndicator size="small" color={accentColor} /><Text style={styles.loadingText}>Buscando…</Text></View>
                ) : searchError ? (
                  <Text style={styles.mobileWebEmptyText}>{searchError}</Text>
                ) : searchResults.length === 0 ? (
                  <Text style={styles.mobileWebEmptyText}>No encontramos canciones para esta búsqueda.</Text>
                ) : (
                  searchResults.map((video, index) => (
                    <VideoTrackRow
                      key={`mobile-search-${video.id}`}
                      video={video}
                      isActive={activeMedia?.id === video.id}
                      accentColor={accentColor}
                      onPress={() => {
                        pendingSearchVideoRef.current = video;
                        playFromQueue(videosToMediaQueue(searchResults), index, video.channelTitle);
                      }}
                    />
                  ))
                )}
              </View>
            ) : mobileWebMusicMode === 'tastes' ? (
              <View style={[styles.mobileWebModeContent, { borderColor: `${accentColor}35` }]}>
                <View style={styles.mobileWebModeHeader}>
                  <View style={styles.artistMixReadyMeta}>
                    <Text style={styles.sectionTitle}>Para ti • Según tus gustos</Text>
                    <Text style={styles.sectionSubtitle}>
                      {effectiveYoutubeRecommended.length} canciones • Se remezcla al terminar
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.artistMixRemixButton}
                    onPress={() => void refreshYouTubeMix(youtubeRecommended.map((v) => v.id))}
                    disabled={youtubeMixLoading || !googleAccessToken}
                    accessibilityLabel="Remezclar tus gustos y preferencias"
                  >
                    {youtubeMixLoading ? <ActivityIndicator size="small" color="#061015" /> : <Ionicons name="shuffle" size={15} color="#061015" />}
                    <Text style={styles.artistMixRemixText}>Mezclar</Text>
                  </TouchableOpacity>
                </View>
                {!googleAccessToken ? (
                  <Text style={styles.mobileWebEmptyText}>Conecta Google para mostrar tu música según tus gustos y preferencias.</Text>
                ) : youtubeMixLoading && effectiveYoutubeRecommended.length === 0 ? (
                  <View style={styles.loadingRow}><ActivityIndicator size="small" color={COLORS.cyan} /><Text style={styles.loadingText}>Preparando tus gustos…</Text></View>
                ) : effectiveYoutubeRecommended.length > 0 ? (
                  visibleRecommended.map((video) => (
                    <VideoTrackRow
                      key={`mobile-tastes-${video.id}`}
                      video={video}
                      isActive={activeMedia?.id === video.id}
                      accentColor={accentColor}
                      onPress={() => {
                        const index = effectiveYoutubeRecommended.findIndex((item) => item.id === video.id);
                        playFromQueue(videosToMediaQueue(effectiveYoutubeRecommended), Math.max(0, index), video.channelTitle, 'mix');
                      }}
                    />
                  ))
                ) : (
                  <Text style={styles.mobileWebEmptyText}>Todavía no hay suficientes canciones para armar tus recomendaciones.</Text>
                )}
              </View>
            ) : null}

            {mobileWebMusicMode === 'artistMix' ? (
              <View style={[styles.mobileWebModeContent, { borderColor: `${accentColor}35` }]}>
                {isArtistMixPickerOpen ? (
                  <>
                    <View style={styles.mobileWebModeHeader}>
                      <View style={styles.artistMixReadyMeta}>
                        <Text style={styles.sectionTitle}>Elige artistas</Text>
                        <Text style={styles.sectionSubtitle}>
                          {selectedMixArtistIds.length} seleccionados • {artistMixSubscriptions.length} visibles
                        </Text>
                      </View>
                      {artistMixVideos.length > 0 ? (
                        <TouchableOpacity
                          style={styles.mobileWebTextButton}
                          onPress={() => { setIsArtistMixPickerOpen(false); setArtistMixError(null); }}
                          accessibilityRole="button"
                          accessibilityLabel="Volver a la mezcla actual"
                        >
                          <Text style={styles.linkAction}>Volver</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                    <Text style={styles.mobileWebEmptyText}>
                      Se muestran todos los artistas visibles que sigues. Marca los que quieres incluir.
                    </Text>
                    {!artistSelectionLoaded || (youtubeLoading && artistMixSubscriptions.length === 0) ? (
                      <View style={styles.loadingRow}>
                        <ActivityIndicator size="small" color={accentColor} />
                        <Text style={styles.loadingText}>Cargando artistas visibles…</Text>
                      </View>
                    ) : artistMixSubscriptions.length > 0 ? (
                      <ScrollView
                        style={styles.mobileArtistPickerList}
                        nestedScrollEnabled
                        showsVerticalScrollIndicator
                      >
                        {artistMixSubscriptions.map((channel) => {
                          const selected = selectedMixArtistIds.includes(channel.id);
                          return (
                            <TouchableOpacity
                              key={`mobile-artist-mix-${channel.id}`}
                              style={[
                                styles.trackRow,
                                selected && styles.artistMixChannelRowSelected,
                                {
                                  paddingVertical: 7 * interfaceSizeScale,
                                  paddingHorizontal: 9 * interfaceSizeScale,
                                  marginBottom: 6 * interfaceSizeScale,
                                  borderRadius: 13 * interfaceSizeScale,
                                  borderColor: selected ? `${accentColor}AA` : `${accentColor}26`,
                                },
                              ]}
                              onPress={() => {
                                if (!artistSelectionLoaded) return;
                                updateSelectedArtistIds((current) => selected
                                  ? current.filter((id) => id !== channel.id)
                                  : [...current.filter((id) => artistMixSubscriptions.some((item) => item.id === id)), channel.id]);
                                setArtistMixError(null);
                              }}
                              accessibilityRole="checkbox"
                              accessibilityState={{ checked: selected, disabled: !artistSelectionLoaded }}
                              disabled={!artistSelectionLoaded}
                            >
                              {channel.thumbnailUrl ? (
                                <Image
                                  source={{ uri: channel.thumbnailUrl }}
                                  style={[styles.rowThumb, {
                                    width: 42 * interfaceSizeScale,
                                    height: 42 * interfaceSizeScale,
                                    borderRadius: 21 * interfaceSizeScale,
                                  }]}
                                />
                              ) : (
                                <View style={[styles.rowThumb, styles.thumbFallback, {
                                  width: 42 * interfaceSizeScale,
                                  height: 42 * interfaceSizeScale,
                                  borderRadius: 21 * interfaceSizeScale,
                                }]}>
                                  <Ionicons name="person" size={17 * interfaceSizeScale} color="#FFF" />
                                </View>
                              )}
                              <View style={styles.rowMeta}>
                                <Text style={styles.rowTitle} numberOfLines={1}>{channel.title}</Text>
                                <Text style={styles.rowSub} numberOfLines={1}>Artista seguido y visible</Text>
                              </View>
                              <Ionicons
                                name={selected ? 'checkbox' : 'square-outline'}
                                size={20 * interfaceSizeScale}
                                color={selected ? accentColor : COLORS.textMuted}
                              />
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>
                    ) : (
                      <Text style={styles.mobileWebEmptyText}>No hay artistas visibles seguidos disponibles.</Text>
                    )}
                    {artistMixError ? <Text style={styles.artistMixError}>{artistMixError}</Text> : null}
                    <View style={styles.mobileArtistPickerActions}>
                      <TouchableOpacity
                        style={[styles.mobileArtistPickerDone, { borderColor: `${accentColor}55` }]}
                        onPress={() => { setIsArtistMixPickerOpen(false); setArtistMixError(null); }}
                        accessibilityRole="button"
                      >
                        <Text style={[styles.linkAction, { color: accentColor }]}>Listo</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[
                          styles.artistMixBuildButton,
                          (!artistSelectionLoaded || selectedMixArtistIds.length === 0 || artistMixLoading) && styles.artistMixBuildButtonDisabled,
                        ]}
                        onPress={() => void handleBuildArtistMix()}
                        disabled={!artistSelectionLoaded || selectedMixArtistIds.length === 0 || artistMixLoading}
                        accessibilityRole="button"
                        accessibilityLabel={`Crear mezcla con ${selectedMixArtistIds.length} artistas`}
                      >
                        {artistMixLoading ? <ActivityIndicator size="small" color="#061015" /> : <Ionicons name="play" size={15} color="#061015" />}
                        <Text style={styles.artistMixBuildButtonText}>
                          {artistMixLoading ? 'Buscando…' : `Crear mezcla (${selectedMixArtistIds.length})`}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </>
                ) : !artistSelectionLoaded ? (
                  <View style={styles.loadingRow}><ActivityIndicator size="small" color={COLORS.cyan} /><Text style={styles.loadingText}>Cargando tu selección guardada…</Text></View>
                ) : selectedMixArtistIds.length === 0 ? (
                  <View style={styles.mobileWebEmptyCard}>
                    <Ionicons name="people-outline" size={27} color={COLORS.cyan} />
                    <Text style={styles.mobileWebEmptyTitle}>Elige tus artistas</Text>
                    <Text style={styles.mobileWebEmptyText}>Selecciona canales que sigues para crear una mezcla con sus canciones.</Text>
                    <TouchableOpacity style={styles.artistMixBuildButton} onPress={openArtistPicker}>
                      <Ionicons name="checkbox-outline" size={16} color="#061015" />
                      <Text style={styles.artistMixBuildButtonText}>Elegir artistas</Text>
                    </TouchableOpacity>
                  </View>
                ) : artistMixVideos.length === 0 ? (
                  <View style={styles.mobileWebEmptyCard}>
                    <Text style={styles.mobileWebEmptyTitle}>Mezcla guardada</Text>
                    <Text style={styles.mobileWebEmptyText}>
                      {selectedMixArtistIds.length} artistas elegidos. Carga sus canciones para reproducirlas al azar.
                    </Text>
                    {artistMixError ? <Text style={styles.artistMixError}>{artistMixError}</Text> : null}
                    <TouchableOpacity
                      style={styles.artistMixBuildButton}
                      onPress={() => void handleBuildArtistMix()}
                      disabled={artistMixLoading || artistMixSubscriptions.length === 0 || !artistSelectionLoaded}
                    >
                      {artistMixLoading ? <ActivityIndicator size="small" color="#061015" /> : <Ionicons name="play" size={15} color="#061015" />}
                      <Text style={styles.artistMixBuildButtonText}>
                        {artistMixLoading ? 'Cargando canciones…' : artistMixSubscriptions.length === 0 ? 'Cargando artistas…' : 'Crear mezcla'}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.mobileWebTextButton} onPress={openArtistPicker}>
                      <Text style={styles.linkAction}>Cambiar artistas seleccionados</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <>
                    <View style={styles.mobileWebModeHeader}>
                      <View style={styles.artistMixReadyMeta}>
                        <Text style={styles.sectionTitle} numberOfLines={1}>Mezcla de artistas</Text>
                        <Text style={styles.sectionSubtitle} numberOfLines={1}>
                          {artistMixVideos.length} canciones • {artistMixChannelNames}
                        </Text>
                      </View>
                      <View style={[styles.artistMixDesktopActions, { gap: 6 * interfaceSizeScale }]}>
                        <TouchableOpacity
                          style={[styles.artistMixChangeButton, { paddingHorizontal: 10 * interfaceSizeScale, paddingVertical: 7 * interfaceSizeScale }]}
                          onPress={openArtistPicker}
                          accessibilityRole="button"
                        >
                          <Text style={styles.artistMixChangeText}>Cambiar</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.artistMixRemixButton, { paddingHorizontal: 10 * interfaceSizeScale, paddingVertical: 7 * interfaceSizeScale }]}
                          onPress={() => void handleRemixArtistMix()}
                          disabled={artistMixLoading}
                          accessibilityRole="button"
                        >
                          {artistMixLoading ? <ActivityIndicator size="small" color="#061015" /> : <Ionicons name="shuffle" size={14} color="#061015" />}
                          <Text style={styles.artistMixRemixText}>Remezclar</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                    {artistMixVideos.map((video, index) => (
                      <VideoTrackRow
                        key={`mobile-artist-mix-${video.id}`}
                        video={video}
                        isActive={activeMedia?.id === video.id}
                        accentColor={accentColor}
                        onPress={() => playFromQueue(videosToMediaQueue(artistMixVideos), index, video.channelTitle)}
                      />
                    ))}
                  </>
                )}
              </View>
            ) : null}

            {mobileWebMusicMode === 'individual' ? (
              <View style={styles.mobileWebModeContent}>
                {isArtistResultView ? (
                  <>
                    <View style={styles.mobileWebModeHeader}>
                      <View style={styles.artistMixReadyMeta}>
                        <Text style={styles.sectionTitle} numberOfLines={1}>{artistResultName || 'Artista individual'}</Text>
                        <Text style={styles.sectionSubtitle}>
                          {searchResults?.length || 0} canciones cargadas
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={styles.mobileWebTextButton}
                        onPress={() => { setIsArtistResultView(false); setSearchResults(null); setArtistSearchError(null); }}
                      >
                        <Text style={styles.linkAction}>Cambiar</Text>
                      </TouchableOpacity>
                    </View>
                    <View style={styles.artistResultsToolbar}>
                      <Text style={styles.artistResultCount}>Ordenar por:</Text>
                      <View style={styles.artistSortWrap}>
                        <TouchableOpacity style={styles.artistSortButton} onPress={() => setIsArtistSortMenuOpen((open) => !open)}>
                          <Ionicons name="swap-vertical" size={14} color={COLORS.cyan} />
                          <Text style={styles.artistSortButtonText}>
                            {artistSortOrder === 'popular' ? 'Popularidad' : artistSortOrder === 'newest' ? 'Recientes' : 'Antiguas'}
                          </Text>
                          <Ionicons name={isArtistSortMenuOpen ? 'chevron-up' : 'chevron-down'} size={12} color={COLORS.textSecondary} />
                        </TouchableOpacity>
                        {isArtistSortMenuOpen ? (
                          <View style={styles.artistSortMenu}>
                            {([
                              ['popular', 'Más populares', 'trending-up'],
                              ['newest', 'Más recientes', 'time-outline'],
                              ['oldest', 'Más antiguas', 'hourglass-outline'],
                            ] as const).map(([value, label, icon]) => (
                              <TouchableOpacity
                                key={`mobile-sort-${value}`}
                                style={[styles.artistSortOption, artistSortOrder === value && styles.artistSortOptionActive]}
                                onPress={() => { setArtistSortOrder(value); setIsArtistSortMenuOpen(false); }}
                              >
                                <Ionicons name={icon} size={15} color={artistSortOrder === value ? COLORS.cyan : COLORS.textSecondary} />
                                <Text style={[styles.artistSortOptionText, artistSortOrder === value && styles.artistSortOptionTextActive]}>{label}</Text>
                              </TouchableOpacity>
                            ))}
                          </View>
                        ) : null}
                      </View>
                    </View>
                    {busyInner && (!searchResults || searchResults.length === 0) ? (
                      <View style={styles.loadingRow}><ActivityIndicator size="small" color={COLORS.cyan} /><Text style={styles.loadingText}>Buscando canciones…</Text></View>
                    ) : null}
                    {artistSearchError ? <Text style={styles.artistSearchError}>{artistSearchError}</Text> : null}
                    {visibleSearchResults?.map((video, index) => (
                      <VideoTrackRow
                        key={`mobile-individual-${video.id}`}
                        video={video}
                        isActive={activeMedia?.id === video.id}
                        accentColor={accentColor}
                        onPress={() => playFromQueue(
                          videosToMediaQueue(orderedSearchResults || []),
                          Math.max(0, (orderedSearchResults || []).findIndex((item) => item.id === video.id)),
                          video.channelTitle
                        )}
                      />
                    ))}
                    {isLoadingMoreArtistSongs ? (
                      <View style={styles.loadingRow}><ActivityIndicator size="small" color={COLORS.cyan} /><Text style={styles.loadingText}>Cargando todas las canciones…</Text></View>
                    ) : null}
                    {artistNextPageToken && artistSearchError ? (
                      <TouchableOpacity style={styles.artistLoadMoreButton} onPress={() => void handleLoadMoreArtistSongs()}>
                        <Ionicons name="refresh" size={16} color={COLORS.cyan} />
                        <Text style={styles.artistLoadMoreText}>Reintentar carga completa</Text>
                      </TouchableOpacity>
                    ) : null}
                  </>
                ) : visibleChannelSubscriptions.map((channel) => (
                  <TouchableOpacity
                    key={`mobile-individual-channel-${channel.id}`}
                    style={styles.trackRow}
                    onPress={() => void handleArtistPress(channel)}
                    {...({ onContextMenu: (event: any) => handleChannelContextMenu(event, channel) } as any)}
                    accessibilityRole="button"
                  >
                    {channel.thumbnailUrl ? (
                      <Image source={{ uri: channel.thumbnailUrl }} style={styles.rowThumb} />
                    ) : (
                      <View style={[styles.rowThumb, styles.thumbFallback]}><Ionicons name="person" size={20} color="#FFF" /></View>
                    )}
                    <View style={styles.rowMeta}>
                      <Text style={styles.rowTitle} numberOfLines={1}>{channel.title}</Text>
                      <Text style={styles.rowSub}>Ver canciones del canal</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}

        {!compact && !isDesktopWeb && !isPhoneExperience && artistMixVideos.length > 0 ? (
          <View style={styles.section}>
            <View style={styles.artistMixTracksHeader}>
              <View style={styles.artistMixReadyMeta}>
                <Text style={styles.sectionTitle}>Mezcla de artistas</Text>
                <Text style={styles.sectionSubtitle} numberOfLines={1}>
                  {artistMixVideos.length} canciones • {artistMixChannelNames}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.artistMixRemixButton}
                onPress={() => void handleRemixArtistMix()}
                accessibilityRole="button"
                accessibilityLabel="Remezclar canciones de los artistas elegidos"
              >
                <Ionicons name="shuffle" size={15} color="#061015" />
                <Text style={styles.artistMixRemixText}>Remezclar</Text>
              </TouchableOpacity>
            </View>
            {artistMixVideos.map((video, index) => (
              <VideoTrackRow
                key={`artist-mix-mobile-${video.id}`}
                video={video}
                isActive={activeMedia?.id === video.id}
                accentColor={accentColor}
                onPress={() => playFromQueue(
                  videosToMediaQueue(artistMixVideos),
                  index,
                  video.channelTitle
                )}
              />
            ))}
          </View>
        ) : null}

        {!compact ? <>
        {!googleAccessToken ? (
          <View style={styles.authCard}>
            <View style={styles.authHeader}>
              <Ionicons name="person-circle-outline" size={34} color="#FF3B5C" />
              <View style={{ flex: 1 }}>
                <Text style={styles.authTitle}>Conecta tu cuenta de Google</Text>
                <Text style={styles.authSub}>
                  Tu sesión de Google guarda tus preferencias en toda la app y muestra aquí tus playlists, Me gusta y canales de YouTube.
                </Text>
              </View>
            </View>

            {youtubeError ? <Text style={styles.errorText}>{youtubeError}</Text> : null}

            <TvQrLoginPanel size={156} />

            <View style={styles.authButtons}>
              <View style={{ flex: 1 }}>
                <GoogleSignInButton />
              </View>
              <TouchableOpacity
                style={styles.setupSecondaryBtn}
                onPress={openAccountModal}
              >
                <Text style={styles.setupSecondaryText}>Guía / IDs</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}

        {youtubeLoading || busyInner ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color="#FF3B5C" />
            <Text style={styles.loadingText}>Cargando tu YouTube Music...</Text>
          </View>
        ) : null}

        {searchResults && !(isDesktopWeb && !isArtistResultView) && !(isDesktopWeb && activeMedia && isArtistResultView) && !(isPhoneExperience && isArtistResultView) && !(isPhoneExperience && !isArtistResultView) ? (
          <View ref={searchResultsSectionRef} style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>
                {isArtistResultView
                  ? `Canciones de ${artistResultName}`
                  : 'Resultados en YouTube Music'}
              </Text>
              <TouchableOpacity
                onPress={() => {
                  setSearchResults(null);
                  setSearchError(null);
                  setArtistSearchError(null);
                  setIsArtistResultView(false);
                  setArtistUploadsPlaylistId(null);
                  setArtistNextPageToken(null);
                  setIsArtistSortMenuOpen(false);
                }}
              >
                <Text style={styles.linkAction}>Cerrar</Text>
              </TouchableOpacity>
            </View>
            {isArtistResultView ? (
              <View style={styles.artistResultsToolbar}>
                <Text style={styles.artistResultCount}>
                  {searchResults.length} {searchResults.length === 1 ? 'canción cargada' : 'canciones cargadas'}
                </Text>
                <View style={styles.artistSortWrap}>
                  <TouchableOpacity
                    style={styles.artistSortButton}
                    onPress={() => setIsArtistSortMenuOpen((open) => !open)}
                    accessibilityRole="button"
                    accessibilityLabel="Ordenar canciones del artista"
                  >
                    <Ionicons name="swap-vertical" size={15} color={COLORS.cyan} />
                    <Text style={styles.artistSortButtonText}>
                      {artistSortOrder === 'popular'
                        ? 'Popularidad'
                        : artistSortOrder === 'newest'
                          ? 'Más recientes'
                          : 'Más antiguas'}
                    </Text>
                    <Ionicons
                      name={isArtistSortMenuOpen ? 'chevron-up' : 'chevron-down'}
                      size={13}
                      color={COLORS.textSecondary}
                    />
                  </TouchableOpacity>
                  {isArtistSortMenuOpen ? (
                    <View style={styles.artistSortMenu}>
                      {([
                        ['popular', 'Más populares', 'trending-up'],
                        ['newest', 'Más recientes', 'time-outline'],
                        ['oldest', 'Más antiguas', 'hourglass-outline'],
                      ] as const).map(([value, label, icon]) => (
                        <TouchableOpacity
                          key={value}
                          style={[
                            styles.artistSortOption,
                            artistSortOrder === value && styles.artistSortOptionActive,
                          ]}
                          onPress={() => {
                            setArtistSortOrder(value);
                            setIsArtistSortMenuOpen(false);
                          }}
                        >
                          <Ionicons
                            name={icon}
                            size={15}
                            color={artistSortOrder === value ? COLORS.cyan : COLORS.textSecondary}
                          />
                          <Text
                            style={[
                              styles.artistSortOptionText,
                              artistSortOrder === value && styles.artistSortOptionTextActive,
                            ]}
                          >
                            {label}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  ) : null}
                </View>
              </View>
            ) : null}
            {artistSearchError ? (
              <Text style={styles.artistSearchError}>{artistSearchError}</Text>
            ) : null}
            {searchError ? (
              <Text style={styles.artistSearchError}>{searchError}</Text>
            ) : searchResults.length === 0 ? (
              <Text style={styles.mobileWebEmptyText}>No hay resultados para mostrar.</Text>
            ) : null}
            {visibleSearchResults?.map((v, idx) => (
              <VideoTrackRow
                key={v.id}
                video={v}
                isActive={activeMedia?.id === v.id}
                accentColor={accentColor}
                onPress={() =>
                  playFromQueue(
                    videosToMediaQueue(orderedSearchResults || searchResults),
                    idx,
                    v.channelTitle
                  )
                }
              />
            ))}
            {renderMoreYoutubeItems('search', orderedSearchResults?.length ?? 0, visibleSearchResults?.length ?? 0)}
            {isArtistResultView && isLoadingMoreArtistSongs ? (
              <View style={styles.loadingRow}><ActivityIndicator size="small" color={COLORS.cyan} /><Text style={styles.loadingText}>Cargando todas las canciones…</Text></View>
            ) : null}
            {isArtistResultView && artistNextPageToken && artistSearchError ? (
              <TouchableOpacity
                style={styles.artistLoadMoreButton}
                onPress={() => void handleLoadMoreArtistSongs()}
              >
                <Ionicons name="refresh" size={16} color={COLORS.cyan} />
                <Text style={styles.artistLoadMoreText}>Reintentar carga completa</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : selectedPlaylist && !(isDesktopWeb && activeMedia && !compact) ? (
          <View style={styles.section}>
            <TouchableOpacity
              style={styles.backRow}
              onPress={() => setSelectedPlaylist(null)}
            >
              <Ionicons name="arrow-back" size={18} color="#FFFFFF" />
              <Text style={styles.backText}>Volver</Text>
            </TouchableOpacity>
            <Text style={styles.sectionTitle}>{selectedPlaylist.title}</Text>
            <View style={styles.artistResultsToolbar}>
              <Text style={styles.artistResultCount}>
                {orderedPlaylistVideos.length} {orderedPlaylistVideos.length === 1 ? 'canción' : 'canciones'}
              </Text>
              <View style={styles.artistSortWrap}>
                <TouchableOpacity
                  style={styles.artistSortButton}
                  onPress={() => setIsPlaylistSortMenuOpen((open) => !open)}
                  accessibilityRole="button"
                  accessibilityLabel="Ordenar canciones de la playlist"
                >
                  <Ionicons name="swap-vertical" size={14} color={COLORS.cyan} />
                  <Text style={styles.artistSortButtonText}>
                    {playlistSortMode === 'random' ? 'Lista aleatoria' : 'Por modificación'}
                  </Text>
                  <Ionicons
                    name={isPlaylistSortMenuOpen ? 'chevron-up' : 'chevron-down'}
                    size={12}
                    color={COLORS.textSecondary}
                  />
                </TouchableOpacity>
                {isPlaylistSortMenuOpen ? (
                  <View style={styles.artistSortMenu}>
                    {([
                      ['modified', 'Por modificación', 'time-outline'],
                      ['random', 'Lista aleatoria', 'shuffle'],
                    ] as const).map(([value, label, icon]) => (
                      <TouchableOpacity
                        key={`mobile-playlist-sort-${value}`}
                        style={[styles.artistSortOption, playlistSortMode === value && styles.artistSortOptionActive]}
                        onPress={() => selectPlaylistSortMode(value)}
                      >
                        <Ionicons name={icon} size={15} color={playlistSortMode === value ? COLORS.cyan : COLORS.textSecondary} />
                        <Text style={[styles.artistSortOptionText, playlistSortMode === value && styles.artistSortOptionTextActive]}>{label}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                ) : null}
              </View>
            </View>
            {visiblePlaylistVideos.map((v, idx) => (
              <VideoTrackRow
                key={`${v.id}-${idx}`}
                video={v}
                isActive={activeMedia?.id === v.id}
                accentColor={accentColor}
                onPress={() => playPlaylistVideo(v)}
              />
            ))}
            {renderMoreYoutubeItems('playlist', orderedPlaylistVideos.length, visiblePlaylistVideos.length)}
          </View>
        ) : (
          <>
            {false && (activeFilter === 'home' || activeFilter === 'playlists') &&
            youtubePlaylists.length > 0 ? (
              <View style={styles.section}>
                <TouchableOpacity
                  style={styles.sectionHeader}
                  onPress={() => setIsPlaylistSectionExpanded((expanded) => !expanded)}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: isPlaylistSectionExpanded }}
                  accessibilityLabel={
                    isPlaylistSectionExpanded
                      ? 'Ocultar sección Tus Playlists'
                      : 'Mostrar sección Tus Playlists'
                  }
                >
                  <Text style={[styles.sectionTitle, styles.playlistSectionTitle]}>
                    Tus Playlists
                  </Text>
                  <Ionicons
                    name={isPlaylistSectionExpanded ? 'chevron-up' : 'chevron-down'}
                    size={20}
                    color={COLORS.textMuted}
                  />
                </TouchableOpacity>
                {isPlaylistSectionExpanded && activeFilter === 'home' ? (
                  <>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.carouselRow}
                  >
                    {visibleYoutubePlaylists.map((pl) => (
                      <TouchableOpacity
                        key={pl.id}
                        style={styles.playlistCard}
                        onPress={() => handleOpenPlaylist(pl)}
                        accessibilityRole="button"
                        accessibilityLabel={`Abrir playlist ${pl.title}`}
                      >
                        {pl.thumbnailUrl ? (
                          <Image
                            source={{ uri: pl.thumbnailUrl }}
                            style={styles.playlistThumb}
                          />
                        ) : (
                          <View style={[styles.playlistThumb, styles.thumbFallback]}>
                            <Ionicons name="musical-notes" size={30} color="#FFF" />
                          </View>
                        )}
                        <Text style={styles.playlistTitle} numberOfLines={2}>
                          {pl.title}
                        </Text>
                        <Text style={styles.playlistCount}>
                          {pl.itemCount} canciones
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                  {renderMoreYoutubeItems(
                    'playlists',
                    availableYoutubePlaylists.length,
                    visibleYoutubePlaylists.length
                  )}
                  </>
                ) : null}
                {isPlaylistSectionExpanded && activeFilter === 'playlists' ? (
                  visibleYoutubePlaylists.map((pl) => (
                    <TouchableOpacity
                      key={pl.id}
                      style={styles.trackRow}
                      onPress={() => handleOpenPlaylist(pl)}
                      accessibilityRole="button"
                      accessibilityLabel={`Abrir playlist ${pl.title}`}
                    >
                      {pl.thumbnailUrl ? (
                        <Image source={{ uri: pl.thumbnailUrl }} style={styles.rowThumb} />
                      ) : (
                        <View style={[styles.rowThumb, styles.thumbFallback]}>
                          <Ionicons name="albums" size={20} color="#FFF" />
                        </View>
                      )}
                      <View style={styles.rowMeta}>
                        <Text style={styles.rowTitle} numberOfLines={1}>
                          {pl.title}
                        </Text>
                        <Text style={styles.rowSub}>
                          Playlist • {pl.itemCount} elementos
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
                    </TouchableOpacity>
                  ))
                ) : null}
                {isPlaylistSectionExpanded && activeFilter === 'playlists'
                  ? renderMoreYoutubeItems(
                      'playlists',
                      availableYoutubePlaylists.length,
                      visibleYoutubePlaylists.length
                    )
                  : null}
              </View>
            ) : null}

            {false && (activeFilter === 'home' || activeFilter === 'channels') &&
            musicSubscriptions.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Artistas que sigues</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.carouselRow}
                >
                  {visibleSubscriptions.map((sub) => (
                    <TouchableOpacity
                      key={sub.id}
                      style={styles.channelCard}
                      onPress={() => void handleArtistPress(sub)}
                    >
                      {sub.thumbnailUrl ? (
                        <Image
                          source={{ uri: sub.thumbnailUrl }}
                          style={styles.channelAvatar}
                        />
                      ) : (
                        <View style={[styles.channelAvatar, styles.thumbFallback]}>
                          <Ionicons name="person" size={24} color="#FFF" />
                        </View>
                      )}
                      <Text style={styles.channelName} numberOfLines={2}>
                        {sub.title}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
                {renderMoreYoutubeItems(
                  'channels',
                  musicSubscriptions.length,
                  visibleSubscriptions.length
                )}
              </View>
            ) : null}

            {!isPhoneExperience &&
            !(isDesktopWeb && activeMedia) &&
            activeFilter === 'home' &&
            googleAccessToken &&
            (effectiveYoutubeRecommended.length > 0 || youtubeMixLoading) ? (
              <View style={styles.section}>
                <View style={styles.sectionHeader}>
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <Text style={[styles.sectionTitle, { marginBottom: 2 }]}>
                      Para ti • Según tus gustos
                    </Text>
                    <Text style={styles.sectionSubtitle}>
                      {effectiveYoutubeRecommended.length > 0
                        ? `${effectiveYoutubeRecommended.length} canciones ${Platform.OS === 'web' ? 'según tus gustos' : 'según tus artistas'} • Se remezcla al terminar`
                        : 'Armando tu mix personalizado...'}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.mixBtn}
                    onPress={() => refreshYouTubeMix()}
                    disabled={youtubeMixLoading}
                  >
                    {youtubeMixLoading ? (
                      <ActivityIndicator size="small" color="#030303" />
                    ) : (
                      <Ionicons name="shuffle" size={15} color="#030303" />
                    )}
                    <Text style={styles.mixBtnText}>
                      {youtubeMixLoading ? 'Mezclando' : 'Mezclar'}
                    </Text>
                  </TouchableOpacity>
                </View>

                {visibleRecommended.map((v) => (
                  <VideoTrackRow
                    key={`mix-${v.id}`}
                    video={v}
                    isActive={activeMedia?.id === v.id}
                    accentColor={accentColor}
                    onPress={() => {
                      const index = effectiveYoutubeRecommended.findIndex((item) => item.id === v.id);
                      playFromQueue(videosToMediaQueue(effectiveYoutubeRecommended), Math.max(0, index), v.channelTitle, 'mix');
                    }}
                  />
                ))}
                {renderMoreYoutubeItems(
                  'mix',
                  effectiveYoutubeRecommended.length,
                  visibleRecommended.length
                )}
              </View>
            ) : null}

            {activeFilter === 'likes' ? (
              <View style={styles.section}>
                <View style={styles.sectionHeader}>
                  <Text style={[styles.sectionTitle, { marginBottom: 0, flex: 1 }]}>
                    Tus Me gusta de YouTube
                  </Text>
                  {youtubeMusicLikes.length > 0 &&
                  youtubeLikedVideos.length > youtubeMusicLikes.length ? (
                    <TouchableOpacity
                      style={[
                        styles.filterPillBtn,
                        !showAllLikes && styles.filterPillBtnActive,
                      ]}
                      onPress={() => setShowAllLikes((prev) => !prev)}
                    >
                      <Text
                        style={[
                          styles.filterPillText,
                          !showAllLikes && styles.filterPillTextActive,
                        ]}
                      >
                        {showAllLikes
                          ? `Todos (${youtubeLikedVideos.length})`
                          : `Solo música (${youtubeMusicLikes.length})`}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
                {visibleLikes.map((v, idx) => (
                  <VideoTrackRow
                    key={v.id}
                    video={v}
                    isActive={activeMedia?.id === v.id}
                    accentColor={accentColor}
                    onPress={() =>
                      playFromQueue(
                        videosToMediaQueue(displayedLikes),
                        idx,
                        v.isMusic ? v.channelTitle : undefined
                      )
                    }
                  />
                ))}
                {visibleLikes.length === 0 ? (
                  <Text style={styles.mobileWebEmptyText}>
                    {youtubeLoading ? 'Cargando tus Me gusta…' : 'Todavía no hay videos con Me gusta para mostrar.'}
                  </Text>
                ) : null}
                {renderMoreYoutubeItems('likes', displayedLikes.length, visibleLikes.length)}
              </View>
            ) : null}

            {activeFilter === 'saved' ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Enlaces guardados</Text>
                <View style={styles.pasteCard}>
                  <TextInput
                    style={styles.pasteInput}
                    placeholder="Pega enlace de YouTube o YouTube Music..."
                    placeholderTextColor={COLORS.textMuted}
                    autoCapitalize="none"
                    keyboardType="url"
                    value={urlInput}
                    onChangeText={setUrlInput}
                  />
                  <View style={styles.pasteBottom}>
                    <TextInput
                      style={[styles.pasteInput, { flex: 1, marginBottom: 0 }]}
                      placeholder="Nombre (opcional)"
                      placeholderTextColor={COLORS.textMuted}
                      value={titleInput}
                      onChangeText={setTitleInput}
                    />
                    <TouchableOpacity style={styles.saveLinkBtn} onPress={handleAddUrl}>
                      <Ionicons name="add" size={18} color="#030303" />
                      <Text style={styles.saveLinkText}>Agregar</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {visibleBookmarks.map((b, idx) => {
                  const isCurrent = activeMedia?.id === b.id;
                  return (
                    <TouchableOpacity
                      key={b.id}
                      style={[styles.trackRow, isCurrent && styles.trackRowActive]}
                      onPress={() =>
                        playFromQueue(
                          youtubeBookmarks.map((item) => ({
                            id: item.id,
                            title: item.title,
                            subtitle: 'Enlace guardado',
                            embedUrl: item.embedUrl,
                            url: item.url,
                          })),
                          idx
                        )
                      }
                    >
                      <View style={styles.ytThumbSquare}>
                        <Ionicons name="logo-youtube" size={22} color="#FF3B5C" />
                      </View>
                      <View style={styles.rowMeta}>
                        <Text
                          style={[styles.rowTitle, isCurrent && { color: '#FFFFFF' }]}
                          numberOfLines={1}
                        >
                          {b.title}
                        </Text>
                        <Text style={styles.rowSub} numberOfLines={1}>
                          {b.url}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={styles.trashBtn}
                        onPress={() => removeOnlineBookmark(b.id)}
                      >
                        <Ionicons
                          name="trash-outline"
                          size={18}
                          color={COLORS.textMuted}
                        />
                      </TouchableOpacity>
                    </TouchableOpacity>
                  );
                })}
                {renderMoreYoutubeItems(
                  'saved',
                  youtubeBookmarks.length,
                  visibleBookmarks.length
                )}
              </View>
            ) : null}
          </>
        )}
        </> : null}
        {!isMobileWebFullscreen ? playlistFollowedArtistsSection : null}
      </ScrollView>
      {Platform.OS === 'web' && isMobileWebFullscreen && activeMedia && !isAccountModalOpen && typeof document !== 'undefined' ? createPortal(
        <View
          pointerEvents="box-none"
          style={{
            position: 'fixed',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            zIndex: 10001,
            overscrollBehavior: 'none',
          } as any}
        >
          <View
            pointerEvents="auto"
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              height: (isDesktopWeb ? 52 : 62) * interfaceSizeScale,
              paddingHorizontal: 14 * interfaceSizeScale,
              paddingTop: (isDesktopWeb ? 8 : 12) * interfaceSizeScale,
              paddingBottom: (isDesktopWeb ? 8 : 10) * interfaceSizeScale,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: 'rgba(8, 10, 17, 0.88)',
              borderBottomWidth: 1,
              borderBottomColor: `${accentColor}55`,
              backdropFilter: 'blur(18px)',
            } as any}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: isDesktopWeb ? 2 * interfaceSizeScale : 5 * interfaceSizeScale,
                padding: isDesktopWeb ? 3 * interfaceSizeScale : 0,
                borderRadius: 999,
                backgroundColor: isDesktopWeb ? 'rgba(255,255,255,0.11)' : 'transparent',
              }}
            >
              {(isDesktopWeb
                ? [['audio', 'Canción'], ['video', 'Video']] as const
                : [['video', 'Video'], ['audio', 'Audio']] as const
              ).map(([mode, label]) => {
                const selected = playerViewMode === mode;
                return (
                  <TouchableOpacity
                    key={mode}
                    onPress={() => setPlayerViewMode(mode)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={label}
                    style={{
                      paddingHorizontal: (isDesktopWeb ? 15 : 10) * interfaceSizeScale,
                      paddingVertical: (isDesktopWeb ? 6 : 8) * interfaceSizeScale,
                      borderRadius: isDesktopWeb ? 999 : 11 * interfaceSizeScale,
                      borderWidth: isDesktopWeb ? 0 : 1,
                      borderColor: selected ? `${accentColor}CC` : 'rgba(255,255,255,0.16)',
                      backgroundColor: selected
                        ? isDesktopWeb ? 'rgba(255,255,255,0.2)' : `${accentColor}25`
                        : isDesktopWeb ? 'transparent' : 'rgba(255,255,255,0.06)',
                    }}
                  >
                    <Text style={{ color: '#FFFFFF', fontSize: 12 * interfaceSizeScale, fontWeight: selected ? '800' : '700' }}>
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <TouchableOpacity
              onPress={() => setIsMobileWebFullscreen(false)}
              accessibilityRole="button"
              accessibilityLabel="Salir de pantalla completa"
              style={{
                position: 'absolute',
                left: isDesktopWeb ? undefined : 12 * interfaceSizeScale,
                right: isDesktopWeb ? 12 * interfaceSizeScale : undefined,
                top: 12 * interfaceSizeScale,
                width: 38 * interfaceSizeScale,
                height: 38 * interfaceSizeScale,
                borderRadius: 19 * interfaceSizeScale,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: 'rgba(255,255,255,0.1)',
                borderWidth: 1,
                borderColor: 'rgba(255,255,255,0.18)',
              } as any}
            >
              <Ionicons name={isDesktopWeb ? 'close' : 'chevron-down'} size={isDesktopWeb ? 19 : 25} color="#FFFFFF" />
            </TouchableOpacity>
            {!isDesktopWeb ? <View pointerEvents="none" style={{ position: 'absolute', right: 12 * interfaceSizeScale, top: 12 * interfaceSizeScale, width: 38 * interfaceSizeScale, height: 38 * interfaceSizeScale }} /> : null}
          </View>

          {isMobilePhoneFullscreen ? (
            <>
              <View
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  top: mobileFullscreenDetailsTop,
                  left: 26 * interfaceSizeScale,
                  right: 26 * interfaceSizeScale,
                }}
              >
                <Text style={{ color: '#FFFFFF', fontSize: 25 * interfaceSizeScale, lineHeight: 31 * interfaceSizeScale, fontWeight: '700' }} numberOfLines={1}>
                  {activeMedia.title}
                </Text>
                <Text style={{ color: '#A9ACB8', fontSize: 20 * interfaceSizeScale, lineHeight: 25 * interfaceSizeScale, marginTop: 3 * interfaceSizeScale }} numberOfLines={1}>
                  {activeMedia.subtitle}
                </Text>
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{
                  position: 'absolute',
                  top: mobileFullscreenActionsTop,
                  left: 0,
                  right: 0,
                  maxHeight: 54 * interfaceSizeScale,
                  touchAction: 'pan-x',
                } as any}
                contentContainerStyle={{ paddingHorizontal: 26 * interfaceSizeScale, alignItems: 'center', gap: 9 * interfaceSizeScale }}
              >
                {(['like', 'dislike'] as const).map((rating) => {
                  const selected = activeYouTubeRating === rating;
                  return (
                    <TouchableOpacity
                      key={rating}
                      onPress={() => void rateActiveYouTubeVideo(rating)}
                      disabled={isRatingActiveVideo}
                      accessibilityRole="button"
                      accessibilityState={{ selected, disabled: isRatingActiveVideo }}
                      accessibilityLabel={rating === 'like' ? 'Me gusta' : 'No me gusta'}
                      style={{
                        height: 46 * interfaceSizeScale,
                        minWidth: 58 * interfaceSizeScale,
                        paddingHorizontal: 15 * interfaceSizeScale,
                        borderRadius: 24 * interfaceSizeScale,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: selected ? `${accentColor}2E` : 'rgba(255,255,255,0.1)',
                        borderWidth: 1,
                        borderColor: selected ? `${accentColor}88` : 'rgba(255,255,255,0.06)',
                        opacity: isRatingActiveVideo ? 0.58 : 1,
                      }}
                    >
                      <Ionicons name={rating === 'like' ? (selected ? 'thumbs-up' : 'thumbs-up-outline') : (selected ? 'thumbs-down' : 'thumbs-down-outline')} size={21 * interfaceSizeScale} color={selected ? accentColor : '#FFFFFF'} />
                    </TouchableOpacity>
                  );
                })}
                <TouchableOpacity
                  onPress={() => {
                    const videoId = encodeURIComponent(activeMedia.id);
                    void Linking.openURL(`https://music.youtube.com/watch?v=${videoId}`);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Abrir letra en YouTube Music"
                  style={{ height: 46 * interfaceSizeScale, paddingHorizontal: 17 * interfaceSizeScale, borderRadius: 24 * interfaceSizeScale, flexDirection: 'row', alignItems: 'center', gap: 8 * interfaceSizeScale, backgroundColor: 'rgba(255,255,255,0.1)' }}
                >
                  <Ionicons name="text" size={20 * interfaceSizeScale} color="#FFFFFF" />
                  <Text style={{ color: '#FFFFFF', fontSize: 16 * interfaceSizeScale, fontWeight: '600' }}>Letra</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => void Linking.openURL(activeMedia.url)}
                  accessibilityRole="button"
                  accessibilityLabel="Abrir comentarios del video"
                  style={{ height: 46 * interfaceSizeScale, paddingHorizontal: 17 * interfaceSizeScale, borderRadius: 24 * interfaceSizeScale, flexDirection: 'row', alignItems: 'center', gap: 8 * interfaceSizeScale, backgroundColor: 'rgba(255,255,255,0.1)' }}
                >
                  <Ionicons name="chatbubble-ellipses-outline" size={20 * interfaceSizeScale} color="#FFFFFF" />
                  <Text style={{ color: '#FFFFFF', fontSize: 16 * interfaceSizeScale, fontWeight: '600' }}>Comentarios</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    handleLocateCurrentTrack();
                    setIsMobileWebFullscreen(false);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Mostrar la cola de reproducción"
                  style={{ height: 46 * interfaceSizeScale, paddingHorizontal: 17 * interfaceSizeScale, borderRadius: 24 * interfaceSizeScale, flexDirection: 'row', alignItems: 'center', gap: 8 * interfaceSizeScale, backgroundColor: 'rgba(255,255,255,0.1)' }}
                >
                  <Ionicons name="list-outline" size={20 * interfaceSizeScale} color="#FFFFFF" />
                  <Text style={{ color: '#FFFFFF', fontSize: 16 * interfaceSizeScale, fontWeight: '600' }}>Cola</Text>
                </TouchableOpacity>
              </ScrollView>
            </>
          ) : null}

          <View
            pointerEvents="auto"
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: isMobilePhoneFullscreen ? mobileFullscreenControlsHeight : undefined,
              paddingHorizontal: (isMobilePhoneFullscreen ? 27 : 18) * interfaceSizeScale,
              paddingTop: (isMobilePhoneFullscreen ? 15 : 11) * interfaceSizeScale,
              paddingBottom: (isMobilePhoneFullscreen ? 18 : 14) * interfaceSizeScale,
              justifyContent: isMobilePhoneFullscreen ? 'space-between' : undefined,
              backgroundColor: 'rgba(8, 10, 17, 0.92)',
              borderTopWidth: 1,
              borderTopColor: `${accentColor}44`,
              backdropFilter: 'blur(18px)',
            } as any}
          >
            <View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 5 * interfaceSizeScale }}>
              <Text style={{ color: COLORS.textSecondary, fontSize: (isMobilePhoneFullscreen ? 15 : 11) * interfaceSizeScale }}>{formatPlaybackTime(expandedPlayerPosition)}</Text>
              <Text style={{ color: COLORS.textSecondary, fontSize: 11 * interfaceSizeScale }}>
                {activeMedia.durationSeconds ? formatPlaybackTime(activeMedia.durationSeconds) : '--:--'}
              </Text>
            </View>
            <View
              onLayout={(event) => setProgressTrackWidth(event.nativeEvent.layout.width)}
              style={{ height: isMobilePhoneFullscreen ? 25 : 20, justifyContent: 'center', marginBottom: 5 * interfaceSizeScale }}
            >
              <TouchableOpacity
                activeOpacity={1}
                onPress={(event: any) => {
                  const duration = activeMedia.durationSeconds || 0;
                  if (!duration) return;
                  const x = Math.max(0, Math.min(progressTrackWidth, event.nativeEvent.locationX || 0));
                  const target = duration * (x / Math.max(1, progressTrackWidth));
                  setExpandedPlayerPosition(target);
                  sendYouTubeSeek(target);
                }}
                accessibilityRole="adjustable"
                accessibilityLabel="Posición de reproducción"
                style={{ height: isMobilePhoneFullscreen ? 25 : 20, justifyContent: 'center' }}
              >
                <View style={{ height: isMobilePhoneFullscreen ? 5 : 4, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.27)' }} />
                <View style={{ position: 'absolute', left: 0, height: isMobilePhoneFullscreen ? 5 : 4, width: `${activeMedia.durationSeconds ? Math.min(100, (expandedPlayerPosition / activeMedia.durationSeconds) * 100) : 0}%`, borderRadius: 3, backgroundColor: accentColor }} />
              </TouchableOpacity>
            </View>
            </View>
            {isMobilePhoneFullscreen ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', width: '100%', maxWidth: 460 * interfaceSizeScale, alignSelf: 'center' }}>
                <TouchableOpacity
                  onPress={toggleFullscreenShuffle}
                  disabled={ytQueue.length < 2}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isQueueShuffled, disabled: ytQueue.length < 2 }}
                  accessibilityLabel={isQueueShuffled ? 'Desactivar reproducción aleatoria' : 'Activar reproducción aleatoria'}
                  style={{ width: 42 * interfaceSizeScale, height: 48 * interfaceSizeScale, alignItems: 'center', justifyContent: 'center', opacity: ytQueue.length < 2 ? 0.35 : 1 }}
                >
                  <Ionicons name="shuffle" size={23 * interfaceSizeScale} color={isQueueShuffled ? accentColor : '#FFFFFF'} />
                </TouchableOpacity>
                <TouchableOpacity onPress={playPrevYoutube} disabled={ytQueue.length < 2} accessibilityRole="button" accessibilityLabel="Canción anterior" style={{ width: 44 * interfaceSizeScale, height: 48 * interfaceSizeScale, alignItems: 'center', justifyContent: 'center', opacity: ytQueue.length < 2 ? 0.35 : 1 }}>
                  <Ionicons name="play-skip-back" size={27 * interfaceSizeScale} color="#FFFFFF" />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    const nextPlaying = !isYoutubePlaying;
                    sendYouTubeCommand(nextPlaying ? 'playVideo' : 'pauseVideo');
                    setIsYoutubePlaying(nextPlaying);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={isYoutubePlaying ? 'Pausar' : 'Reproducir'}
                  style={{ width: 62 * interfaceSizeScale, height: 62 * interfaceSizeScale, borderRadius: 31 * interfaceSizeScale, alignItems: 'center', justifyContent: 'center', backgroundColor: accentColor }}
                >
                  <Ionicons name={isYoutubePlaying ? 'pause' : 'play'} size={29 * interfaceSizeScale} color="#071117" />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => void playNextYoutube()} disabled={ytQueue.length < 2} accessibilityRole="button" accessibilityLabel="Siguiente canción" style={{ width: 44 * interfaceSizeScale, height: 48 * interfaceSizeScale, alignItems: 'center', justifyContent: 'center', opacity: ytQueue.length < 2 ? 0.35 : 1 }}>
                  <Ionicons name="play-skip-forward" size={27 * interfaceSizeScale} color="#FFFFFF" />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setIsCurrentTrackRepeated((previous) => !previous)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isCurrentTrackRepeated }}
                  accessibilityLabel={isCurrentTrackRepeated ? 'Desactivar repetir canción' : 'Repetir canción'}
                  style={{ width: 42 * interfaceSizeScale, height: 48 * interfaceSizeScale, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Ionicons name="repeat" size={23 * interfaceSizeScale} color={isCurrentTrackRepeated ? accentColor : '#FFFFFF'} />
                </TouchableOpacity>
              </View>
            ) : (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 16 * interfaceSizeScale }}>
              <TouchableOpacity onPress={() => seekYouTubeByDelta(-10)} accessibilityRole="button" accessibilityLabel="Retroceder 10 segundos" style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="play-back" size={20} color="#FFFFFF" />
              </TouchableOpacity>
              {ytQueue.length > 1 ? (
                <TouchableOpacity onPress={playPrevYoutube} accessibilityRole="button" accessibilityLabel="Canción anterior" style={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="play-skip-back" size={21} color="#FFFFFF" />
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                onPress={() => {
                  const nextPlaying = !isYoutubePlaying;
                  sendYouTubeCommand(nextPlaying ? 'playVideo' : 'pauseVideo');
                  setIsYoutubePlaying(nextPlaying);
                }}
                accessibilityRole="button"
                accessibilityLabel={isYoutubePlaying ? 'Pausar' : 'Reproducir'}
                style={{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: accentColor }}
              >
                <Ionicons name={isYoutubePlaying ? 'pause' : 'play'} size={22} color="#071117" />
              </TouchableOpacity>
              {ytQueue.length > 1 ? (
                <TouchableOpacity onPress={() => void playNextYoutube()} accessibilityRole="button" accessibilityLabel="Siguiente canción" style={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="play-skip-forward" size={21} color="#FFFFFF" />
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity onPress={() => seekYouTubeByDelta(10)} accessibilityRole="button" accessibilityLabel="Adelantar 10 segundos" style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="play-forward" size={20} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
            )}
            {isMobilePhoneFullscreen ? (
              <TouchableOpacity
                onPress={() => {
                  handleLocateCurrentTrack();
                  setIsMobileWebFullscreen(false);
                }}
                accessibilityRole="button"
                accessibilityLabel={`Volver a la lista: ${selectedPlaylist?.title || 'reproducción actual'}`}
                style={{ alignItems: 'center', justifyContent: 'center', minHeight: 42 * interfaceSizeScale }}
              >
                <View style={{ width: 35 * interfaceSizeScale, height: 4 * interfaceSizeScale, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.4)', marginBottom: 9 * interfaceSizeScale }} />
                <Text style={{ color: '#FFFFFF', fontSize: 15 * interfaceSizeScale, fontWeight: '500' }} numberOfLines={1}>
                  {selectedPlaylist?.title || (activePlaybackViewRef.current?.filter === 'likes' ? 'Tus Me gusta' : ytQueueSource === 'mix' ? 'Mezcla de artistas' : 'Reproducción actual')}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>,
        document.body,
        'jhyanx-youtube-fullscreen-controls'
      ) : null}
      {Platform.OS === 'web' && isPhoneExperience && !compact && activeMedia && !isMobileWebFullscreen ? (
        <TouchableOpacity
          onPress={handleLocateCurrentTrack}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={isPlayerMinimized ? 'Volver al video y centrar canción actual' : 'Centrar canción actual en la lista'}
          style={[
            styles.locateTrackCircleBtnMobile,
            {
              borderColor: `${accentColor}4D`,
              ...(Platform.OS === 'web'
                ? {
                    backdropFilter: 'blur(14px)',
                    boxShadow: `0 0 8px ${accentColor}18`,
                  }
                : null),
            } as any,
          ]}
        >
          <View style={styles.locateTrackGlowClip} pointerEvents="none">
            <LinearGradient
              colors={[`${accentColor}1A`, 'rgba(13, 14, 23, 0.58)', 'transparent']}
              start={{ x: 0.5, y: 0 }}
              end={{ x: 0.5, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
          </View>
          <Ionicons name="locate" size={19} color={accentColor} />
        </TouchableOpacity>
      ) : null}
      <Modal
        transparent
        visible={Platform.OS === 'web' && (channelContextMenu !== null || playlistContextMenu !== null)}
        animationType="fade"
        onRequestClose={() => { setChannelContextMenu(null); setPlaylistContextMenu(null); }}
      >
        <View style={styles.channelMenuOverlay}>
          <TouchableOpacity
            style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
            onPress={() => { setChannelContextMenu(null); setPlaylistContextMenu(null); }}
            accessibilityRole="button"
            accessibilityLabel="Cerrar menú de canal"
          />
          <View style={styles.channelMenuCard}>
            <Text style={styles.channelMenuEyebrow}>{playlistContextMenu ? 'OPCIONES DE LA PLAYLIST' : 'OPCIONES DEL CANAL'}</Text>
            <Text style={styles.channelMenuTitle} numberOfLines={2}>{playlistContextMenu?.title || channelContextMenu?.title}</Text>
            <TouchableOpacity
              style={styles.channelMenuHideButton}
              onPress={playlistContextMenu ? hidePlaylist : hideChannelFromWeb}
            >
              <Ionicons name="eye-off-outline" size={18} color="#FFFFFF" />
              <Text style={styles.channelMenuHideText}>{playlistContextMenu ? 'Ocultar playlist' : 'Ocultar de esta web'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.channelMenuCancelButton} onPress={() => { setChannelContextMenu(null); setPlaylistContextMenu(null); }}>
              <Text style={styles.channelMenuCancelText}>Cancelar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
    </InterfaceScaleContext.Provider>
  );
}

const VideoTrackRow = React.memo(function VideoTrackRow({
  video,
  isActive,
  accentColor = COLORS.cyan,
  onPress,
}: {
  video: YouTubeVideoItem;
  isActive: boolean;
  accentColor?: string;
  onPress: () => void;
}) {
  const [focused, setFocused] = useState(false);
  const { appPrefs } = useAuth();
  const sizeScale = getInterfaceScale(appPrefs);
  const thumbSize = Math.round(54 * sizeScale);

  return (
    <TouchableOpacity
      {...(Platform.OS === 'web' && isActive ? ({ dataSet: { activeTrack: 'true' } } as any) : null)}
      style={[
        styles.trackRow,
        {
          paddingVertical: Math.round(9 * sizeScale),
          paddingHorizontal: Math.round(10 * sizeScale),
          borderRadius: Math.round(16 * sizeScale),
          marginBottom: Math.round(10 * sizeScale),
          borderWidth: 1.15 * sizeScale,
        },
        (Platform.isTV || IS_TV_EDITION) && focused && styles.trackRowFocused,
        { borderColor: isActive ? `${accentColor}AA` : `${accentColor}26` },
        isActive &&
          (Platform.isTV || IS_TV_EDITION
            ? styles.trackRowActiveTv
            : [styles.trackRowActive, { shadowColor: accentColor }]),
      ]}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      accessibilityRole="button"
      accessibilityLabel={`${video.title}, ${video.channelTitle}`}
      activeOpacity={0.82}
    >
      {video.thumbnailUrl && !Platform.isTV && !IS_TV_EDITION ? (
        <>
          <Image
            source={{ uri: video.thumbnailUrl }}
            style={styles.rowBgPhoto}
            resizeMode="cover"
            blurRadius={2}
          />
          <LinearGradient
            colors={['rgba(5, 5, 10, 0.58)', 'rgba(5, 5, 10, 0.58)', 'rgba(5, 5, 10, 0.58)']}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={styles.rowBgScrim}
          />
        </>
      ) : null}

      {video.thumbnailUrl ? (
        <View
          style={[
            styles.songThumbFrame,
            {
              width: thumbSize,
              height: thumbSize,
              borderRadius: Math.round(10 * sizeScale),
            },
          ]}
        >
          <Image
            source={{ uri: video.thumbnailUrl }}
            style={styles.songThumbImage}
            resizeMode="cover"
            fadeDuration={0}
          />
        </View>
      ) : (
        <View
          style={[
            styles.songThumbFrame,
            styles.thumbFallback,
            {
              width: thumbSize,
              height: thumbSize,
              borderRadius: Math.round(10 * sizeScale),
            },
          ]}
        >
          <Ionicons name="musical-note" size={20 * sizeScale} color="#FFF" />
        </View>
      )}
      <View
        style={[
          styles.rowMeta,
          { marginLeft: Math.round(12 * sizeScale), marginRight: Math.round(8 * sizeScale) },
        ]}
      >
        <Text
          style={[styles.rowTitle, isActive && { color: accentColor }]}
          numberOfLines={1}
        >
          {video.title}
        </Text>
        <Text
          style={[styles.rowSub, { marginTop: 2 * sizeScale }]}
          numberOfLines={1}
        >
          {video.channelTitle}
        </Text>
      </View>
      <Ionicons
        name={isActive ? 'volume-high' : 'play-circle-outline'}
        size={22 * sizeScale}
        color={isActive ? accentColor : COLORS.textSecondary}
      />
    </TouchableOpacity>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  compactContainer: {
    backgroundColor: '#11121B',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 0, 51, 0.55)',
    overflow: 'hidden',
  },
  hiddenCompactContainer: {
    opacity: 0,
  },
  channelMenuOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.68)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 22,
  },
  channelMenuCard: {
    width: '100%',
    maxWidth: 360,
    padding: 20,
    borderRadius: 20,
    backgroundColor: '#11121B',
    borderWidth: 1,
    borderColor: 'rgba(255, 0, 51, 0.46)',
  },
  channelMenuEyebrow: {
    color: COLORS.cyan,
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 1.8,
  },
  channelMenuTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
    marginTop: 7,
    marginBottom: 18,
  },
  channelMenuHideButton: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    borderRadius: 13,
    backgroundColor: 'rgba(255, 0, 51, 0.76)',
  },
  channelMenuHideText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  channelMenuCancelButton: {
    alignItems: 'center',
    paddingTop: 14,
    paddingBottom: 2,
  },
  channelMenuCancelText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  header: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 12,
  },
  compactHeader: {
    height: 0,
    padding: 0,
    overflow: 'hidden',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  ytLogoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  ytCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#FF0033',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#FF0033',
    shadowOpacity: 0.45,
    shadowRadius: 8,
    elevation: 4,
  },
  ytMusicTitle: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '900',
    letterSpacing: -0.6,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.09)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBarRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    backgroundColor: 'rgba(19, 21, 36, 0.9)',
    borderRadius: 20,
    paddingHorizontal: 15,
    paddingVertical: 10,
    color: '#FFFFFF',
    fontSize: 13.5,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
  },
  searchGoBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipsRow: {
    gap: 8,
    paddingBottom: 2,
  },
  moodChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
  },
  moodChipActive: {
    backgroundColor: '#FFFFFF',
    borderColor: '#FFFFFF',
  },
  moodChipText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  moodChipTextActive: {
    color: '#05050A',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 28,
  },
  compactScrollContent: {
    paddingHorizontal: 0,
    paddingBottom: 0,
  },
  mobilePlayerOptionsDock: {
    height: 42,
    alignItems: 'flex-end',
    justifyContent: 'center',
    overflow: 'visible',
    zIndex: 1,
    elevation: 1,
  },
  mobileDockOptionsRow: {
    alignSelf: 'flex-end',
    marginLeft: 0,
    marginTop: 0,
    zIndex: 1,
    elevation: 1,
  },
  mobileDockOptionsMenu: {
    zIndex: 1,
    elevation: 1,
  },
  mobileStickyPlayer: {
    backgroundColor: COLORS.bg,
    paddingTop: 0,
    paddingBottom: 0,
    zIndex: 100,
    elevation: 100,
  },
  mobileStickyPlayerCard: {
    marginBottom: 0,
  },
  playerCard: {
    position: 'relative',
    backgroundColor: COLORS.bgElevated,
    borderRadius: 20,
    padding: 12,
    marginBottom: 18,
    borderWidth: 1,
    borderColor: 'rgba(255, 0, 51, 0.28)',
  },
  playerLayout: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'flex-start',
    overflow: 'visible',
  },
  compactPlayerLayout: {
    width: '100%',
  },
  playerCardFlexible: {
    flex: 1,
    minWidth: 0,
  },
  playerOptionsRow: {
    position: 'relative',
    width: 32,
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginLeft: 6,
    marginTop: 12,
    zIndex: 30,
    elevation: 30,
  },
  playerOptionsButton: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.09)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  playerOptionsMenu: {
    position: 'absolute',
    top: 36,
    right: 0,
    zIndex: 40,
    elevation: 40,
    padding: 6,
    borderRadius: 13,
    backgroundColor: '#151722',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    shadowColor: '#000000',
    shadowOpacity: 0.35,
    shadowRadius: 12,
  },
  playerOption: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 9,
    borderRadius: 9,
  },
  playerOptionActive: {
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  playerOptionText: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  desktopPlaybackRow: {
    width: '100%',
    maxWidth: 1500,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'center',
    gap: 16,
    marginBottom: 0,
  },
  desktopQueuePanel: {
    flexShrink: 0,
    padding: 10,
    borderRadius: 18,
    backgroundColor: COLORS.bgElevated,
    borderWidth: 1,
    borderColor: 'rgba(255, 0, 51, 0.28)',
    overflow: 'visible',
    position: 'relative',
  },
  desktopQueueGlowClip: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 17,
    overflow: 'hidden',
  },
  desktopQueueGlowOrbTop: {
    position: 'absolute',
    top: -45,
    right: -35,
    width: 190,
    height: 190,
    borderRadius: 95,
  },
  desktopQueueGlowOrbBottom: {
    position: 'absolute',
    bottom: -55,
    left: -40,
    width: 210,
    height: 210,
    borderRadius: 105,
  },
  desktopTitleGlowClip: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 13,
    overflow: 'hidden',
  },
  desktopTitleGlowOrbLeft: {
    position: 'absolute',
    top: -35,
    left: -25,
    width: 140,
    height: 140,
    borderRadius: 70,
  },
  desktopTitleGlowOrbRight: {
    position: 'absolute',
    bottom: -40,
    right: -25,
    width: 150,
    height: 150,
    borderRadius: 75,
  },
  desktopQueueHeader: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 6,
    zIndex: 10,
  },
  desktopQueueHeading: {
    flex: 1,
    minWidth: 0,
  },
  desktopQueueTitle: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  desktopQueueSubtitle: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  desktopQueueScroll: {
    flex: 1,
  },
  locateTrackCircleBtn: {
    position: 'absolute',
    right: 12,
    bottom: 20,
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 1,
    backgroundColor: 'rgba(13, 14, 23, 0.90)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 25,
    overflow: 'hidden',
  },
  locateTrackCircleBtnMobile: {
    position: 'absolute',
    right: 16,
    bottom: 76,
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    backgroundColor: 'rgba(13, 14, 23, 0.90)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 55,
    overflow: 'hidden',
  },
  locateTrackGlowClip: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 19,
    overflow: 'hidden',
  },
  compactPlayerCard: {
    width: '100%',
    padding: 8,
    marginBottom: 0,
    borderRadius: 16,
    borderWidth: 1,
    backgroundColor: COLORS.bgElevated,
  },
  playerDetails: {
    marginTop: 0,
    gap: 10,
    backgroundColor: '#101117',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  playerDetailHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  playerDetailControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  playerDetailTitle: {
    color: COLORS.text,
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '800',
  },
  playerChannelRow: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  playerChannelAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.surfaceHighlight,
  },
  playerChannelAvatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
  },
  playerChannelTitle: {
    color: COLORS.textSecondary,
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '700',
  },
  youtubeSubscribeButton: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 8,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  youtubeSubscribeText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '800',
  },
  youtubeShareButton: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 8,
    borderRadius: 17,
    borderWidth: 1,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  playerAccentLine: {
    width: '100%',
    height: 2,
    opacity: 0.58,
  },
  youtubeActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  youtubeActionButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  youtubeActionDisabled: {
    opacity: 0.48,
  },
  youtubeActionText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  playerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  playerMeta: {
    flex: 1,
  },
  playerTitle: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  playerSub: {
    color: COLORS.textSecondary,
    fontSize: 12,
  },
  openYtBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,0,51,0.2)',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
  },
  openYtText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  closePlayerBtn: {
    padding: 4,
  },
  playerNavGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  playerNavBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  autoPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  autoPillBtnActive: {
    backgroundColor: 'rgba(29, 185, 84, 0.25)',
    borderWidth: 1,
    borderColor: 'rgba(29, 185, 84, 0.6)',
  },
  autoPillText: {
    color: COLORS.textMuted,
    fontSize: 11.5,
    fontWeight: '700',
  },
  autoPillTextActive: {
    color: '#FFFFFF',
  },
  upNextText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 8,
    paddingHorizontal: 2,
  },
  webviewWrap: {
    position: 'relative',
    height: 205,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#000',
  },
  compactControlBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  webview: {
    flex: 1,
    backgroundColor: '#000',
  },
  authCard: {
    backgroundColor: '#121218',
    borderRadius: 16,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 0, 51, 0.35)',
    gap: 10,
  },
  authHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  authTitle: {
    color: '#FFFFFF',
    fontSize: 15.5,
    fontWeight: '700',
  },
  authSub: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 2,
  },
  errorText: {
    color: COLORS.red,
    fontSize: 12.5,
  },
  artistSearchError: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    padding: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.045)',
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 12,
  },
  artistResultsToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 12,
    zIndex: 10,
  },
  behindStickyYoutubePlayer: {
    zIndex: 0,
    elevation: 0,
  },
  artistResultCount: {
    color: COLORS.textMuted,
    fontSize: 12,
    flex: 1,
  },
  artistSortWrap: {
    position: 'relative',
    zIndex: 20,
  },
  artistSortButton: {
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: `${COLORS.cyan}55`,
    backgroundColor: 'rgba(13, 18, 28, 0.96)',
  },
  artistSortButtonText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  desktopSortLabel: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '700',
  },
  artistSortMenu: {
    position: 'absolute',
    top: 40,
    right: 0,
    minWidth: 166,
    padding: 5,
    borderRadius: 12,
    backgroundColor: '#151720',
    borderWidth: 1,
    borderColor: COLORS.border,
    zIndex: 30,
    elevation: 12,
    shadowColor: '#000000',
    shadowOpacity: 0.32,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
  },
  artistSortOption: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 9,
    borderRadius: 8,
  },
  artistSortOptionActive: {
    backgroundColor: 'rgba(0, 229, 255, 0.1)',
  },
  artistSortOptionText: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
  },
  artistSortOptionTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  artistLoadMoreButton: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    marginTop: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: `${COLORS.cyan}55`,
    backgroundColor: 'rgba(0, 229, 255, 0.06)',
  },
  artistLoadMoreText: {
    color: COLORS.cyan,
    fontSize: 12.5,
    fontWeight: '700',
  },
  authButtons: {
    flexDirection: 'row',
    gap: 8,
  },
  setupSecondaryBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.1)',
    justifyContent: 'center',
  },
  setupSecondaryText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
  },
  loadingText: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  section: {
    marginBottom: 20,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  channelSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  sectionTitle: {
    color: '#FFFFFF',
    fontSize: 19,
    fontWeight: '800',
    marginBottom: 10,
  },
  playlistSectionTitle: {
    flex: 1,
    marginBottom: 0,
  },
  artistMixCard: {
    marginTop: 12,
    padding: 11,
    borderRadius: 15,
    backgroundColor: 'rgba(17, 20, 31, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(55, 221, 231, 0.24)',
  },
  artistMixToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 42,
  },
  artistMixToggleIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(55, 221, 231, 0.12)',
  },
  artistMixToggleTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  artistMixToggleTitle: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  artistMixToggleSubtitle: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  artistMixPicker: {
    marginTop: 9,
    paddingTop: 9,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
  },
  artistMixHint: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginBottom: 6,
  },
  artistMixChannelList: {
    maxHeight: 260,
  },
  artistMixChannelRow: {
    minHeight: 43,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 7,
    borderRadius: 10,
  },
  artistMixChannelRowSelected: {
    backgroundColor: 'rgba(55, 221, 231, 0.1)',
  },
  artistMixAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  artistMixChannelName: {
    flex: 1,
    color: COLORS.text,
    fontSize: 12,
  },
  artistMixError: {
    color: '#FF7389',
    fontSize: 11,
    marginTop: 7,
  },
  artistMixBuildButton: {
    minHeight: 38,
    marginTop: 9,
    paddingHorizontal: 13,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: COLORS.cyan,
  },
  artistMixBuildButtonDisabled: {
    opacity: 0.48,
  },
  artistMixBuildButtonText: {
    color: '#061015',
    fontSize: 12,
    fontWeight: '800',
  },
  artistMixReadyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    paddingTop: 9,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
  },
  artistMixReadyMeta: {
    flex: 1,
    minWidth: 0,
  },
  artistMixReadyTitle: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  artistMixReadySubtitle: {
    color: COLORS.textMuted,
    fontSize: 10,
    marginTop: 2,
  },
  artistMixRemixButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 15,
    backgroundColor: '#FFFFFF',
  },
  artistMixDesktopActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  artistMixChangeButton: {
    minHeight: 30,
    paddingHorizontal: 9,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  artistMixChangeText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '700',
  },
  artistMixRemixText: {
    color: '#061015',
    fontSize: 11,
    fontWeight: '800',
  },
  artistMixTracksHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 9,
  },
  desktopModeSelector: {
    width: '100%',
    maxWidth: 1500,
    alignSelf: 'center',
    marginBottom: 12,
  },
  desktopModeTabs: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    gap: 8,
    padding: 5,
    borderRadius: 16,
    backgroundColor: 'rgba(12, 13, 21, 0.96)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
  },
  desktopModeTab: {
    minWidth: 132,
    paddingHorizontal: 15,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
  },
  desktopModeTabActive: {
    backgroundColor: 'rgba(255, 59, 92, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255, 59, 92, 0.42)',
  },
  desktopModeTabText: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: '700',
  },
  desktopModeTabTextActive: {
    color: '#FFFFFF',
  },
  desktopModePrompt: {
    maxWidth: 430,
    alignItems: 'stretch',
    gap: 10,
    marginTop: 8,
    padding: 9,
    borderRadius: 12,
    backgroundColor: 'rgba(13, 14, 23, 0.76)',
    borderWidth: 1,
    borderColor: 'rgba(55, 221, 231, 0.2)',
  },
  mobileWebModes: {
    marginTop: 10,
    marginBottom: 14,
  },
  mobileWebModeTabs: {
    flexDirection: 'row',
    gap: 6,
    padding: 5,
    borderRadius: 15,
    backgroundColor: 'rgba(12, 13, 21, 0.96)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
  },
  mobileWebModeTab: {
    flex: 1,
    minHeight: 40,
    paddingHorizontal: 5,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 11,
  },
  mobileWebModeTabActive: {
    backgroundColor: 'rgba(255, 59, 92, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255, 59, 92, 0.42)',
  },
  mobileWebModeTabText: {
    color: COLORS.textMuted,
    fontSize: 10.5,
    fontWeight: '700',
    textAlign: 'center',
  },
  mobileWebModeTabTextActive: {
    color: '#FFFFFF',
  },
  mobileWebModeContent: {
    marginTop: 12,
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
  },
  mobileWebModeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  mobileArtistPickerList: {
    maxHeight: 280,
    marginTop: 8,
  },
  mobileArtistPickerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  mobileArtistPickerDone: {
    minHeight: 38,
    minWidth: 68,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mobileWebEmptyCard: {
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 12,
  },
  mobileWebEmptyTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
    marginTop: 7,
    textAlign: 'center',
  },
  mobileWebEmptyText: {
    color: COLORS.textMuted,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 5,
    textAlign: 'center',
  },
  mobileWebTextButton: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionSubtitle: {
    color: COLORS.textMuted,
    fontSize: 12,
  },
  mixBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 18,
  },
  mixBtnText: {
    color: '#030303',
    fontSize: 12.5,
    fontWeight: '800',
  },
  filterPillBtn: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  filterPillBtnActive: {
    backgroundColor: 'rgba(255, 59, 92, 0.22)',
    borderColor: '#FF3B5C',
  },
  filterPillText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  filterPillTextActive: {
    color: '#FFFFFF',
  },
  linkAction: {
    color: COLORS.cyan,
    fontSize: 13,
    fontWeight: '700',
  },
  carouselRow: {
    gap: 12,
  },
  playlistCard: {
    width: 142,
  },
  playlistGrid: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
  },
  playlistGridCard: {
    backgroundColor: 'rgba(18, 20, 30, 0.82)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
    overflow: 'hidden',
  },
  playlistThumb: {
    width: 142,
    height: 142,
    borderRadius: 14,
    marginBottom: 8,
  },
  thumbFallback: {
    backgroundColor: '#21212C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playlistTitle: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
  },
  playlistOwner: {
    color: COLORS.textSecondary,
    marginTop: 3,
  },
  playlistCount: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  channelCard: {
    width: 90,
    alignItems: 'center',
  },
  channelAvatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    marginBottom: 6,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  channelName: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  trackRow: {
    position: 'relative',
    width: '100%',
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 16,
    marginBottom: 7,
    backgroundColor: 'rgba(13, 14, 23, 0.85)',
    borderWidth: 1.15,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  trackRowFocused: {
    borderColor: COLORS.red,
    borderWidth: 2.5,
    backgroundColor: 'rgba(255,255,255,0.1)',
    transform: [{ scale: 1.015 }],
  },
  trackRowActiveTv: {
    backgroundColor: COLORS.surfaceHighlight,
  },
  tvLoadMoreBtn: {
    minHeight: 52,
    marginTop: 8,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: `${COLORS.cyan}55`,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  tvLoadMoreText: {
    color: COLORS.cyan,
    fontSize: 14,
    fontWeight: '700',
  },
  trackRowActive: {
    backgroundColor: COLORS.surfaceHighlight,
    shadowOpacity: 0.16,
    shadowRadius: 8,
    elevation: 3,
  },
  rowBgPhoto: {
    ...StyleSheet.absoluteFill,
    opacity: 0.64,
  },
  rowBgScrim: {
    ...StyleSheet.absoluteFill,
  },
  rowThumb: {
    width: 54,
    height: 54,
    borderRadius: 10,
  },
  songThumbFrame: {
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    backgroundColor: 'rgba(255,255,255,0.06)',
    flexShrink: 0,
  },
  songThumbImage: {
    width: '100%',
    height: '100%',
  },
  ytThumbSquare: {
    width: 48,
    height: 48,
    borderRadius: 8,
    backgroundColor: 'rgba(255,0,51,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowMeta: {
    flex: 1,
    marginLeft: 12,
    marginRight: 8,
  },
  rowTitle: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '700',
    textShadowColor: 'rgba(0, 0, 0, 0.75)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  rowSub: {
    color: '#CBD0EB',
    fontSize: 12.5,
    marginTop: 2,
  },
  trashBtn: {
    padding: 6,
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
  },
  backText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  pasteCard: {
    backgroundColor: '#121218',
    borderRadius: 14,
    padding: 10,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  pasteInput: {
    backgroundColor: '#1B1B24',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: '#FFFFFF',
    fontSize: 13.5,
    marginBottom: 8,
  },
  pasteBottom: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  saveLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  saveLinkText: {
    color: '#030303',
    fontSize: 13,
    fontWeight: '800',
  },
});
