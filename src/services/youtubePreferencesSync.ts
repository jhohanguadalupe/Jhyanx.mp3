export interface YouTubePreferencesSnapshot {
  hiddenChannelIds: string[];
  hiddenPlaylistIds: string[];
  channelOrderIds: string[];
  playlistSortMode: YouTubePlaylistSortMode;
  updatedAt: number;
}

export type YouTubePlaylistSortMode = 'modified' | 'random';

const YOUTUBE_PREFERENCES_FILE_NAME = 'jhyanx_youtube_preferences_v1.json';
const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';

interface DriveFileListResponse {
  files?: { id?: string; name?: string }[];
}

async function driveRequest<T>(url: string, accessToken: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers || {}),
    },
  });
  if (!response.ok) {
    const responseText = await response.text().catch(() => '');
    throw new Error(`No se pudieron sincronizar las preferencias de YouTube (Drive ${response.status}${responseText ? `: ${responseText.slice(0, 100)}` : ''}).`);
  }
  return response.json() as Promise<T>;
}

export async function syncYouTubePreferences(
  accessToken: string,
  localPreferences: YouTubePreferencesSnapshot
): Promise<YouTubePreferencesSnapshot> {
  const listParams = new URLSearchParams({
    spaces: 'appDataFolder',
    pageSize: '100',
    fields: 'files(id,name)',
  });
  const fileList = await driveRequest<DriveFileListResponse>(
    `${DRIVE_FILES_URL}?${listParams.toString()}`,
    accessToken
  );
  let fileId = fileList.files?.find((file) => file.name === YOUTUBE_PREFERENCES_FILE_NAME)?.id;
  let remotePreferences: YouTubePreferencesSnapshot | null = null;

  if (fileId) {
    try {
      const content = await driveRequest<unknown>(
        `${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}?alt=media`,
        accessToken
      );
      remotePreferences = normalizeSnapshot(content);
    } catch (error) {
      if (error instanceof Error && /Drive 404/.test(error.message)) fileId = undefined;
      else throw error;
    }
  }

  const local = normalizeSnapshot(localPreferences) || {
    hiddenChannelIds: [],
    hiddenPlaylistIds: [],
    channelOrderIds: [],
    playlistSortMode: 'modified' as const,
    updatedAt: 0,
  };
  const remoteIsSelected = Boolean(remotePreferences && remotePreferences.updatedAt >= local.updatedAt);
  const selected = remotePreferences && remotePreferences.updatedAt >= local.updatedAt
    ? remotePreferences
    : local;
  const merged: YouTubePreferencesSnapshot = {
    ...selected,
    updatedAt: selected.updatedAt || Date.now(),
  };

  if (fileId && remoteIsSelected && remotePreferences?.updatedAt) return merged;

  if (!fileId) {
    const created = await driveRequest<{ id?: string }>(
      `${DRIVE_FILES_URL}?fields=id`,
      accessToken,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: YOUTUBE_PREFERENCES_FILE_NAME,
          mimeType: 'application/json',
          parents: ['appDataFolder'],
        }),
      }
    );
    fileId = created.id;
  }
  if (!fileId) throw new Error('Google Drive no devolvió el identificador de preferencias.');

  const uploadParams = new URLSearchParams({ uploadType: 'media' });
  await driveRequest<Record<string, unknown>>(
    `${DRIVE_UPLOAD_URL}/${encodeURIComponent(fileId)}?${uploadParams.toString()}`,
    accessToken,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify(merged),
    }
  );
  return merged;
}

/** Read the pre-account-sync Drive snapshot without overwriting it. */
export async function readYouTubePreferences(
  accessToken: string
): Promise<YouTubePreferencesSnapshot | null> {
  const listParams = new URLSearchParams({ spaces: 'appDataFolder', pageSize: '100', fields: 'files(id,name)' });
  const fileList = await driveRequest<DriveFileListResponse>(`${DRIVE_FILES_URL}?${listParams.toString()}`, accessToken);
  const fileId = fileList.files?.find((file) => file.name === YOUTUBE_PREFERENCES_FILE_NAME)?.id;
  if (!fileId) return null;
  const content = await driveRequest<unknown>(`${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}?alt=media`, accessToken);
  return normalizeSnapshot(content);
}

function normalizeSnapshot(value: unknown): YouTubePreferencesSnapshot | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const candidate = value as Partial<YouTubePreferencesSnapshot>;
  if (!Array.isArray(candidate.hiddenChannelIds) || !Array.isArray(candidate.channelOrderIds)) return null;
  const hiddenChannelIds = [...new Set(candidate.hiddenChannelIds.filter(isChannelId))].slice(0, 5000);
  const hiddenPlaylistIds = Array.isArray(candidate.hiddenPlaylistIds)
    ? [...new Set(candidate.hiddenPlaylistIds.filter(isChannelId))].slice(0, 5000)
    : [];
  const channelOrderIds = [...new Set(candidate.channelOrderIds.filter(isChannelId))].slice(0, 5000);
  const updatedAt = Number(candidate.updatedAt);
  return {
    hiddenChannelIds,
    hiddenPlaylistIds,
    channelOrderIds,
    playlistSortMode: candidate.playlistSortMode === 'random' ? 'random' : 'modified',
    updatedAt: Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : 0,
  };
}

function isChannelId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}
