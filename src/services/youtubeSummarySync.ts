import type { ListeningSessionRecord, ListeningSource } from './listeningStats';
import { mergeListeningSessions } from './listeningStats';

const YOUTUBE_SUMMARY_FILE_NAME = 'jhyanx_youtube_listening_summary_v1.json';
const LOCAL_SUMMARY_FILE_NAME = 'jhyanx_local_listening_summary_v1.json';
const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';

interface DriveFileListResponse {
  files?: Array<{ id?: string; name?: string }>;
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
    if (response.status === 401) throw new Error('La autorización de Drive venció. Vuelve a sincronizar.');
    if (response.status === 403) {
      throw new Error('Google Drive no autorizó el resumen. Confirma el permiso de almacenamiento de Jhyanx.mp3.');
    }
    throw new Error(`No se pudo sincronizar el resumen de YouTube (Drive ${response.status}${responseText ? `: ${responseText.slice(0, 100)}` : ''}).`);
  }
  return response.json() as Promise<T>;
}

async function syncDriveListeningSummary(
  accessToken: string,
  localSessions: ListeningSessionRecord[],
  fileName: string,
  source: ListeningSource
): Promise<ListeningSessionRecord[]> {
  const listParams = new URLSearchParams({
    spaces: 'appDataFolder',
    pageSize: '100',
    fields: 'files(id,name)',
  });
  const fileList = await driveRequest<DriveFileListResponse>(
    `${DRIVE_FILES_URL}?${listParams.toString()}`,
    accessToken
  );
  let fileId = fileList.files?.find((file) => file.name === fileName)?.id;
  let remoteSessions: ListeningSessionRecord[] = [];

  if (fileId) {
    try {
      const content = await driveRequest<unknown>(
        `${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}?alt=media`,
        accessToken
      );
      if (Array.isArray(content)) {
        remoteSessions = content.filter((record) => isSessionRecord(record, source));
      }
    } catch (error) {
      if (error instanceof Error && /Drive 404/.test(error.message)) fileId = undefined;
      else throw error;
    }
  }

  const merged = mergeListeningSessions(localSessions, remoteSessions);
  if (!fileId) {
    const created = await driveRequest<{ id?: string }>(
      `${DRIVE_FILES_URL}?fields=id`,
      accessToken,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: fileName,
          mimeType: 'application/json',
          parents: ['appDataFolder'],
        }),
      }
    );
    fileId = created.id;
  }
  if (!fileId) throw new Error('Google Drive no devolvió el identificador del resumen.');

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

async function readDriveListeningSummary(
  accessToken: string,
  fileName: string,
  source: ListeningSource
): Promise<ListeningSessionRecord[]> {
  const params = new URLSearchParams({ spaces: 'appDataFolder', pageSize: '100', fields: 'files(id,name)' });
  const files = await driveRequest<DriveFileListResponse>(`${DRIVE_FILES_URL}?${params.toString()}`, accessToken);
  const fileId = files.files?.find((file) => file.name === fileName)?.id;
  if (!fileId) return [];
  const content = await driveRequest<unknown>(`${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}?alt=media`, accessToken);
  return Array.isArray(content) ? content.filter((record) => isSessionRecord(record, source)) : [];
}

/** Read legacy Drive records for a one-time, non-destructive import into account sync. */
export function readYouTubeListeningSummary(accessToken: string): Promise<ListeningSessionRecord[]> {
  return readDriveListeningSummary(accessToken, YOUTUBE_SUMMARY_FILE_NAME, 'youtube');
}

export function readLocalListeningSummary(accessToken: string): Promise<ListeningSessionRecord[]> {
  return readDriveListeningSummary(accessToken, LOCAL_SUMMARY_FILE_NAME, 'local');
}

export async function syncYouTubeListeningSummary(
  accessToken: string,
  localSessions: ListeningSessionRecord[]
): Promise<ListeningSessionRecord[]> {
  return syncDriveListeningSummary(accessToken, localSessions, YOUTUBE_SUMMARY_FILE_NAME, 'youtube');
}

export async function syncLocalListeningSummary(
  accessToken: string,
  localSessions: ListeningSessionRecord[]
): Promise<ListeningSessionRecord[]> {
  return syncDriveListeningSummary(accessToken, localSessions, LOCAL_SUMMARY_FILE_NAME, 'local');
}

function isSessionRecord(value: unknown, expectedSource: ListeningSource): value is ListeningSessionRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Partial<ListeningSessionRecord>;
  return typeof record.id === 'string' && record.source === expectedSource &&
    typeof record.trackId === 'string' && typeof record.title === 'string' &&
    typeof record.artist === 'string' && typeof record.listenedMs === 'number' &&
    (record.durationMs === undefined || (typeof record.durationMs === 'number' && Number.isFinite(record.durationMs))) &&
    (record.completed === undefined || typeof record.completed === 'boolean') &&
    (record.playCounted === undefined || typeof record.playCounted === 'boolean') &&
    typeof record.startedAt === 'number' && typeof record.updatedAt === 'number';
}
