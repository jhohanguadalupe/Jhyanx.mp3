import type { LyricLine } from '../types/music';

const LRC_TAG_REGEX = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

export function parseLyrics(raw: string): { synced: boolean; lines: LyricLine[] } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { synced: false, lines: [] };
  }

  const rawLines = trimmed.split(/\r?\n/);
  const syncedLines: LyricLine[] = [];
  let hasTimestamps = false;

  for (const line of rawLines) {
    const matches = [...line.matchAll(LRC_TAG_REGEX)];
    if (matches.length > 0) {
      hasTimestamps = true;
      const text = line.replace(LRC_TAG_REGEX, '').trim();
      for (const match of matches) {
        const mins = parseInt(match[1], 10);
        const secs = parseInt(match[2], 10);
        const msRaw = match[3] || '0';
        const frac =
          msRaw.length === 3
            ? parseInt(msRaw, 10) / 1000
            : msRaw.length === 2
              ? parseInt(msRaw, 10) / 100
              : parseInt(msRaw, 10) / 10;
        syncedLines.push({
          timeSec: mins * 60 + secs + frac,
          text: text || '♪',
        });
      }
    } else {
      const clean = line.trim();
      // Ignore metadata tags like [ar:Artist] or [ti:Title]
      if (/^\[(ti|ar|al|by|offset):.*\]$/i.test(clean)) {
        continue;
      }
      if (clean) {
        syncedLines.push({ timeSec: null, text: clean });
      }
    }
  }

  if (hasTimestamps) {
    syncedLines.sort((a, b) => (a.timeSec ?? 999999) - (b.timeSec ?? 999999));
    return { synced: true, lines: syncedLines };
  }

  return {
    synced: false,
    lines: rawLines
      .map((text) => text.trim())
      .filter(Boolean)
      .map((text) => ({ timeSec: null, text })),
  };
}

export function getActiveLyricIndex(lines: LyricLine[], currentTimeSec: number): number {
  let active = -1;
  for (let i = 0; i < lines.length; i += 1) {
    const t = lines[i].timeSec;
    if (t !== null && t <= currentTimeSec + 0.25) {
      active = i;
    }
  }
  return active;
}
