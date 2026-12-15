import { getGradientForSeed, parseAudioFilename } from './formatters';
import type { StoredTrackRecord } from './musicStorage';
import type { Track } from '../types/music';

export interface ParsedAudioInfo {
  title: string;
  artist: string;
  album: string;
  artworkBlob?: Blob;
  artworkUri?: string;
}

function decodeSynchsafe(b0: number, b1: number, b2: number, b3: number): number {
  return ((b0 & 0x7f) << 21) | ((b1 & 0x7f) << 14) | ((b2 & 0x7f) << 7) | (b3 & 0x7f);
}

function readUint32BE(data: Uint8Array, offset: number): number {
  return (
    ((data[offset] << 24) |
      (data[offset + 1] << 16) |
      (data[offset + 2] << 8) |
      data[offset + 3]) >>>
    0
  );
}

function readUint32LE(data: Uint8Array, offset: number): number {
  return (
    (data[offset] |
      (data[offset + 1] << 8) |
      (data[offset + 2] << 16) |
      (data[offset + 3] << 24)) >>>
    0
  );
}

function hashStableId(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i << 1);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `dev-${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}`;
}

function deUnsync(bytes: Uint8Array): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < bytes.length; i += 1) {
    out.push(bytes[i]);
    if (bytes[i] === 0xff && i + 1 < bytes.length && bytes[i + 1] === 0x00) {
      i += 1;
    }
  }
  return new Uint8Array(out);
}

function cleanDecodedText(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (
      code <= 0x1f ||
      code === 0xfeff ||
      code === 0xfffe ||
      code === 0xffff ||
      code === 0xfffd
    ) {
      continue;
    }
    out += code === 0x2000 ? ' ' : raw[i];
  }
  return out.trim();
}

function maybeFixByteSwappedString(text: string): string {
  if (!text) return text;
  let swappedAsciiCount = 0;
  let normalAsciiCount = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 0x20 && code <= 0xff) {
      normalAsciiCount += 1;
    } else if ((code & 0xff) === 0 && (code >> 8) >= 0x20 && (code >> 8) <= 0xff) {
      swappedAsciiCount += 1;
    }
  }

  if (swappedAsciiCount >= 2 && swappedAsciiCount > normalAsciiCount) {
    let fixed = '';
    for (let i = 0; i < text.length; i += 1) {
      const code = text.charCodeAt(i);
      const swapped = ((code & 0xff) << 8) | (code >> 8);
      fixed += String.fromCharCode(swapped);
    }
    return cleanDecodedText(fixed);
  }
  return cleanDecodedText(text);
}

function decodeUtf16Smart(
  payload: Uint8Array,
  defaultEndian: 'le' | 'be'
): string {
  let start = 0;
  let bomEndian: 'le' | 'be' | null = null;

  // Strip one or more BOM pairs at the start (e.g. FE FF or FF FE)
  while (start + 1 < payload.length) {
    const b0 = payload[start];
    const b1 = payload[start + 1];
    if (b0 === 0xff && b1 === 0xfe) {
      bomEndian = 'le';
      start += 2;
    } else if (b0 === 0xfe && b1 === 0xff) {
      bomEndian = 'be';
      start += 2;
    } else {
      break;
    }
  }

  let body = payload.slice(start);
  // Stop at UTF-16 double-null terminator if present
  for (let i = 0; i + 1 < body.length; i += 2) {
    if (body[i] === 0x00 && body[i + 1] === 0x00) {
      body = body.slice(0, i);
      break;
    }
  }
  if (body.length < 2) return '';

  // Ensure even length for 16-bit decoding
  if (body.length % 2 === 1) {
    body = body.slice(0, body.length - 1);
  }

  // Score byte distribution to detect BE vs LE regardless of wrong BOM/tag
  let beHits = 0;
  let leHits = 0;
  let hasNullBytes = false;
  for (let i = 0; i + 1 < body.length; i += 2) {
    const b0 = body[i];
    const b1 = body[i + 1];
    if (b0 === 0x00 || b1 === 0x00) hasNullBytes = true;
    if (b0 === 0x00 && b1 >= 0x09) beHits += 1;
    if (b1 === 0x00 && b0 >= 0x09) leHits += 1;
  }

  // Some taggers set encoding=1 on plain UTF-8/ASCII bytes without BOM or null bytes
  if (!hasNullBytes && !bomEndian) {
    try {
      const asUtf8 = new TextDecoder('utf-8', { fatal: true }).decode(body);
      if (/^[\x20-\x7E\u00A0-\u024F]+$/.test(asUtf8)) {
        return cleanDecodedText(asUtf8);
      }
    } catch {
      // Not strict UTF-8; continue with UTF-16
    }
  }

  const chosenEndian: 'le' | 'be' =
    beHits > leHits
      ? 'be'
      : leHits > beHits
        ? 'le'
        : bomEndian ?? defaultEndian;

  const decoded = new TextDecoder(chosenEndian === 'be' ? 'utf-16be' : 'utf-16le').decode(body);
  return maybeFixByteSwappedString(decoded);
}

function decodeLatinOrUtf8(payload: Uint8Array): string {
  const nullIdx = payload.indexOf(0);
  const body = nullIdx >= 0 ? payload.slice(0, nullIdx) : payload;
  if (body.length === 0) return '';

  let hasHighBit = false;
  for (let i = 0; i < body.length; i += 1) {
    if (body[i] >= 0x80) {
      hasHighBit = true;
      break;
    }
  }

  if (hasHighBit) {
    try {
      const utf8Text = new TextDecoder('utf-8', { fatal: true }).decode(body);
      return cleanDecodedText(utf8Text);
    } catch {
      // Fallback to Windows-1252 / ISO-8859-1 below
    }
  }

  try {
    return cleanDecodedText(new TextDecoder('windows-1252').decode(body));
  } catch {
    return cleanDecodedText(new TextDecoder('iso-8859-1').decode(body));
  }
}

function decodeTextFrame(bytes: Uint8Array): string {
  if (bytes.length < 2) return '';

  // Handle malformed frames that start directly with a UTF-16 BOM without an encoding byte
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) {
    return decodeUtf16Smart(bytes, bytes[0] === 0xfe ? 'be' : 'le');
  }

  const encoding = bytes[0];
  const payload = bytes.slice(1);
  try {
    if (encoding === 0) {
      return decodeLatinOrUtf8(payload);
    }
    if (encoding === 1) {
      return decodeUtf16Smart(payload, 'le');
    }
    if (encoding === 2) {
      return decodeUtf16Smart(payload, 'be');
    }
    // encoding === 3 (UTF-8) — still stop at NUL and sanitize
    const nullIdx = payload.indexOf(0);
    const body = nullIdx >= 0 ? payload.slice(0, nullIdx) : payload;
    return cleanDecodedText(new TextDecoder('utf-8').decode(body));
  } catch {
    return '';
  }
}

function makeArtworkFromBytes(
  imageBytes: Uint8Array,
  mime?: string
): { blob: Blob; uri: string } | undefined {
  if (imageBytes.length < 16) return undefined;
  let safeMime = mime && mime.includes('/') ? mime : 'image/jpeg';
  if (imageBytes[0] === 0x89 && imageBytes[1] === 0x50) safeMime = 'image/png';
  else if (imageBytes[0] === 0xff && imageBytes[1] === 0xd8) safeMime = 'image/jpeg';
  else if (imageBytes[0] === 0x52 && imageBytes[1] === 0x49) safeMime = 'image/webp';
  const copy = new Uint8Array(imageBytes.byteLength);
  copy.set(imageBytes);
  const blob = new Blob([copy.buffer], { type: safeMime });
  return { blob, uri: URL.createObjectURL(blob) };
}

function parseApicFrame(bytes: Uint8Array): { blob: Blob; uri: string } | undefined {
  if (bytes.length < 6) return undefined;
  const encoding = bytes[0];
  let idx = 1;
  let mime = '';
  while (idx < bytes.length && bytes[idx] !== 0) {
    mime += String.fromCharCode(bytes[idx]);
    idx += 1;
  }
  idx += 1;
  if (idx >= bytes.length) return undefined;
  idx += 1; // picture type

  if (encoding === 1 || encoding === 2) {
    while (idx + 1 < bytes.length && !(bytes[idx] === 0 && bytes[idx + 1] === 0)) {
      idx += 2;
    }
    idx += 2;
  } else {
    while (idx < bytes.length && bytes[idx] !== 0) {
      idx += 1;
    }
    idx += 1;
  }

  if (idx >= bytes.length) return undefined;
  return makeArtworkFromBytes(bytes.slice(idx), mime);
}

function parseId3v22PicFrame(bytes: Uint8Array): { blob: Blob; uri: string } | undefined {
  if (bytes.length < 7) return undefined;
  const encoding = bytes[0];
  const fmt = String.fromCharCode(bytes[1], bytes[2], bytes[3]).toUpperCase();
  const mime = fmt === 'PNG' ? 'image/png' : 'image/jpeg';
  let idx = 5;
  if (encoding === 1 || encoding === 2) {
    while (idx + 1 < bytes.length && !(bytes[idx] === 0 && bytes[idx + 1] === 0)) {
      idx += 2;
    }
    idx += 2;
  } else {
    while (idx < bytes.length && bytes[idx] !== 0) {
      idx += 1;
    }
    idx += 1;
  }
  if (idx >= bytes.length) return undefined;
  return makeArtworkFromBytes(bytes.slice(idx), mime);
}

async function parseId3v2(file: File, header: Uint8Array): Promise<Partial<ParsedAudioInfo>> {
  const version = header[3];
  if (version < 2 || version > 4) return {};
  const flags = header[5];
  const tagUnsync = (flags & 0x80) !== 0;
  const hasExtendedHeader = version >= 3 && (flags & 0x40) !== 0;

  const tagSize = decodeSynchsafe(header[6], header[7], header[8], header[9]);
  const readSize = Math.min(tagSize, 4 * 1024 * 1024);
  const bodyBuf = await file.slice(10, 10 + readSize).arrayBuffer();
  let data = new Uint8Array(bodyBuf);

  if (version <= 3 && tagUnsync) {
    data = deUnsync(data);
  }

  const result: Partial<ParsedAudioInfo> = {};
  let offset = 0;

  if (hasExtendedHeader && data.length >= 4) {
    const extSize =
      version === 4 ? decodeSynchsafe(data[0], data[1], data[2], data[3]) : readUint32BE(data, 0);
    if (extSize > 0 && extSize < data.length) {
      offset = version === 4 ? extSize : extSize + 4;
    }
  }

  if (version === 2) {
    while (offset + 6 <= data.length) {
      const frameId = String.fromCharCode(data[offset], data[offset + 1], data[offset + 2]);
      if (!/^[A-Z0-9]{3}$/.test(frameId)) break;
      const frameSize = (data[offset + 3] << 16) | (data[offset + 4] << 8) | data[offset + 5];
      offset += 6;
      if (frameSize <= 0 || offset + frameSize > data.length) break;
      const payload = data.slice(offset, offset + frameSize);
      if (frameId === 'TT2') result.title = decodeTextFrame(payload) || result.title;
      else if (frameId === 'TP1') result.artist = decodeTextFrame(payload) || result.artist;
      else if (frameId === 'TAL') result.album = decodeTextFrame(payload) || result.album;
      else if (frameId === 'PIC' && !result.artworkUri) {
        const art = parseId3v22PicFrame(payload);
        if (art) {
          result.artworkBlob = art.blob;
          result.artworkUri = art.uri;
        }
      }
      offset += frameSize;
    }
    return result;
  }

  while (offset + 10 <= data.length) {
    const frameId = String.fromCharCode(
      data[offset],
      data[offset + 1],
      data[offset + 2],
      data[offset + 3]
    );
    if (!/^[A-Z0-9]{4}$/.test(frameId)) break;

    const frameSize =
      version === 4
        ? decodeSynchsafe(data[offset + 4], data[offset + 5], data[offset + 6], data[offset + 7])
        : readUint32BE(data, offset + 4);
    const frameFlags1 = data[offset + 9];

    offset += 10;
    if (frameSize <= 0 || offset + frameSize > data.length) break;

    let payload = data.slice(offset, offset + frameSize);
    if (version === 4) {
      if ((frameFlags1 & 0x02) !== 0 || tagUnsync) {
        payload = deUnsync(payload);
      }
      if ((frameFlags1 & 0x01) !== 0 && payload.length > 4) {
        payload = payload.slice(4); // skip Data Length Indicator
      }
    }

    if (frameId === 'TIT2') {
      const t = decodeTextFrame(payload);
      if (t) result.title = t;
    } else if (frameId === 'TPE1') {
      const a = decodeTextFrame(payload);
      if (a) result.artist = a;
    } else if (frameId === 'TALB') {
      const al = decodeTextFrame(payload);
      if (al) result.album = al;
    } else if (frameId === 'APIC' && !result.artworkUri) {
      const art = parseApicFrame(payload);
      if (art) {
        result.artworkBlob = art.blob;
        result.artworkUri = art.uri;
      }
    }

    offset += frameSize;
  }

  return result;
}

function parseFlacPictureBlock(data: Uint8Array): { blob: Blob; uri: string } | undefined {
  if (data.length < 32) return undefined;
  let offset = 4;
  const mimeLen = readUint32BE(data, offset);
  offset += 4;
  if (offset + mimeLen > data.length) return undefined;
  const mime = new TextDecoder('ascii').decode(data.slice(offset, offset + mimeLen));
  offset += mimeLen;
  if (offset + 4 > data.length) return undefined;
  const descLen = readUint32BE(data, offset);
  offset += 4 + descLen + 16;
  if (offset + 4 > data.length) return undefined;
  const imgLen = readUint32BE(data, offset);
  offset += 4;
  if (imgLen <= 0 || offset + imgLen > data.length) return undefined;
  return makeArtworkFromBytes(data.slice(offset, offset + imgLen), mime);
}

function parseVorbisCommentPayload(data: Uint8Array, result: Partial<ParsedAudioInfo>) {
  let offset = 0;
  if (offset + 4 > data.length) return;
  const vendorLen = readUint32LE(data, offset);
  offset += 4 + vendorLen;
  if (offset + 4 > data.length) return;
  const count = readUint32LE(data, offset);
  offset += 4;

  const utf8 = new TextDecoder('utf-8');
  for (let i = 0; i < count && offset + 4 <= data.length; i += 1) {
    const len = readUint32LE(data, offset);
    offset += 4;
    if (len === 0 || offset + len > data.length) break;
    const entry = utf8.decode(data.slice(offset, offset + len));
    offset += len;
    const eq = entry.indexOf('=');
    if (eq <= 0) continue;
    const key = entry.slice(0, eq).toUpperCase();
    const val = cleanDecodedText(entry.slice(eq + 1));
    if (!val) continue;
    if (key === 'TITLE' && !result.title) result.title = val;
    else if (key === 'ARTIST' && !result.artist) result.artist = val;
    else if (key === 'ALBUM' && !result.album) result.album = val;
    else if (key === 'METADATA_BLOCK_PICTURE' && !result.artworkUri && val.length < 4 * 1024 * 1024) {
      try {
        const bin = atob(val);
        const bytes = new Uint8Array(bin.length);
        for (let b = 0; b < bin.length; b += 1) {
          bytes[b] = bin.charCodeAt(b);
        }
        const art = parseFlacPictureBlock(bytes);
        if (art) {
          result.artworkBlob = art.blob;
          result.artworkUri = art.uri;
        }
      } catch {
        // Ignore malformed base64 artwork
      }
    }
  }
}

async function parseFlacTags(file: File): Promise<Partial<ParsedAudioInfo>> {
  const maxRead = Math.min(file.size, 4 * 1024 * 1024);
  const buf = new Uint8Array(await file.slice(0, maxRead).arrayBuffer());
  const result: Partial<ParsedAudioInfo> = {};
  let offset = 4;

  while (offset + 4 <= buf.length) {
    const headerByte = buf[offset];
    const isLast = (headerByte & 0x80) !== 0;
    const blockType = headerByte & 0x7f;
    const blockLen = (buf[offset + 1] << 16) | (buf[offset + 2] << 8) | buf[offset + 3];
    offset += 4;
    if (offset + blockLen > buf.length) break;

    const payload = buf.slice(offset, offset + blockLen);
    if (blockType === 4) {
      parseVorbisCommentPayload(payload, result);
    } else if (blockType === 6 && !result.artworkUri) {
      const art = parseFlacPictureBlock(payload);
      if (art) {
        result.artworkBlob = art.blob;
        result.artworkUri = art.uri;
      }
    }

    offset += blockLen;
    if (isLast) break;
  }

  return result;
}

async function parseOggTags(file: File): Promise<Partial<ParsedAudioInfo>> {
  const maxRead = Math.min(file.size, 512 * 1024);
  const buf = new Uint8Array(await file.slice(0, maxRead).arrayBuffer());
  const result: Partial<ParsedAudioInfo> = {};

  for (let i = 0; i + 8 < buf.length; i += 1) {
    if (
      buf[i] === 0x03 &&
      buf[i + 1] === 0x76 &&
      buf[i + 2] === 0x6f &&
      buf[i + 3] === 0x72 &&
      buf[i + 4] === 0x62 &&
      buf[i + 5] === 0x69 &&
      buf[i + 6] === 0x73
    ) {
      parseVorbisCommentPayload(buf.slice(i + 7), result);
      return result;
    }
    if (
      buf[i] === 0x4f &&
      buf[i + 1] === 0x70 &&
      buf[i + 2] === 0x75 &&
      buf[i + 3] === 0x73 &&
      buf[i + 4] === 0x54 &&
      buf[i + 5] === 0x61 &&
      buf[i + 6] === 0x67 &&
      buf[i + 7] === 0x73
    ) {
      parseVorbisCommentPayload(buf.slice(i + 8), result);
      return result;
    }
  }
  return result;
}

function readAtomName(buf: Uint8Array, offset: number): string {
  return String.fromCharCode(buf[offset], buf[offset + 1], buf[offset + 2], buf[offset + 3]);
}

function decodeMp4TextData(dataPayload: Uint8Array, dataType: number): string {
  if (dataType === 2) {
    return decodeUtf16Smart(dataPayload, 'be');
  }
  return cleanDecodedText(new TextDecoder('utf-8').decode(dataPayload));
}

function parseMp4Ilst(buf: Uint8Array, start: number, end: number, result: Partial<ParsedAudioInfo>) {
  let offset = start;
  while (offset + 8 <= end) {
    const size = readUint32BE(buf, offset);
    if (size < 8 || offset + size > end) break;
    const b0 = buf[offset + 4];
    const b1 = buf[offset + 5];
    const b2 = buf[offset + 6];
    const b3 = buf[offset + 7];
    const tagSuffix = String.fromCharCode(b1, b2, b3);

    let inner = offset + 8;
    while (inner + 16 <= offset + size) {
      const childSize = readUint32BE(buf, inner);
      if (childSize < 16 || inner + childSize > offset + size) break;
      const childName = readAtomName(buf, inner + 4);
      if (childName === 'data') {
        const dataType = buf[inner + 11];
        const dataPayload = buf.slice(inner + 16, inner + childSize);
        if (b0 === 0xa9 && tagSuffix === 'nam') {
          const val = decodeMp4TextData(dataPayload, dataType);
          if (val) result.title = val;
        } else if (b0 === 0xa9 && tagSuffix === 'ART') {
          const val = decodeMp4TextData(dataPayload, dataType);
          if (val) result.artist = val;
        } else if (b0 === 0xa9 && tagSuffix === 'alb') {
          const val = decodeMp4TextData(dataPayload, dataType);
          if (val) result.album = val;
        } else if (b0 === 0x63 && tagSuffix === 'ovr' && !result.artworkUri) {
          const art = makeArtworkFromBytes(dataPayload);
          if (art) {
            result.artworkBlob = art.blob;
            result.artworkUri = art.uri;
          }
        }
      }
      inner += childSize;
    }

    offset += size;
  }
}

function scanMp4Container(
  buf: Uint8Array,
  start: number,
  end: number,
  result: Partial<ParsedAudioInfo>
) {
  let offset = start;
  while (offset + 8 <= end) {
    let size = readUint32BE(buf, offset);
    if (size === 0) size = end - offset;
    if (size < 8 || offset + size > end) break;
    const name = readAtomName(buf, offset + 4);
    const bodyStart = name === 'meta' ? offset + 12 : offset + 8;
    if (name === 'ilst') {
      parseMp4Ilst(buf, bodyStart, offset + size, result);
    } else if (name === 'moov' || name === 'udta' || name === 'meta') {
      scanMp4Container(buf, bodyStart, offset + size, result);
    }
    offset += size;
  }
}

async function parseMp4Tags(file: File): Promise<Partial<ParsedAudioInfo>> {
  const maxRead = Math.min(file.size, 4 * 1024 * 1024);
  const headBuf = new Uint8Array(await file.slice(0, maxRead).arrayBuffer());
  const result: Partial<ParsedAudioInfo> = {};
  scanMp4Container(headBuf, 0, headBuf.length, result);

  if (!result.title && !result.artist && !result.artworkUri && file.size > maxRead) {
    const tailStart = Math.max(0, file.size - 4 * 1024 * 1024);
    const tailBuf = new Uint8Array(await file.slice(tailStart).arrayBuffer());
    const moovIdx = (() => {
      for (let i = 0; i + 8 < tailBuf.length; i += 1) {
        if (
          tailBuf[i + 4] === 0x6d &&
          tailBuf[i + 5] === 0x6f &&
          tailBuf[i + 6] === 0x6f &&
          tailBuf[i + 7] === 0x76
        ) {
          const sz = readUint32BE(tailBuf, i);
          if (sz >= 8 && i + sz <= tailBuf.length) return i;
        }
      }
      return -1;
    })();
    if (moovIdx >= 0) {
      scanMp4Container(tailBuf, moovIdx, tailBuf.length, result);
    }
  }

  return result;
}

export async function parseAudioMetadata(file: Blob): Promise<Partial<ParsedAudioInfo>> {
  try {
    const asFile = file as File;
    const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    if (header.length < 4) return {};

    if (header[0] === 0x49 && header[1] === 0x44 && header[2] === 0x33) {
      return await parseId3v2(asFile, header);
    }
    if (
      header[0] === 0x66 &&
      header[1] === 0x4c &&
      header[2] === 0x61 &&
      header[3] === 0x43
    ) {
      return await parseFlacTags(asFile);
    }
    if (
      header[0] === 0x4f &&
      header[1] === 0x67 &&
      header[2] === 0x67 &&
      header[3] === 0x53
    ) {
      return await parseOggTags(asFile);
    }
    if (
      header.length >= 8 &&
      header[4] === 0x66 &&
      header[5] === 0x74 &&
      header[6] === 0x79 &&
      header[7] === 0x70
    ) {
      return await parseMp4Tags(asFile);
    }
    return {};
  } catch {
    return {};
  }
}

export function extractFolderNameFromPath(relativePath: string, fallbackLabel: string): string {
  const normalized = relativePath.replace(/\\/g, '/');
  const parts = normalized.split('/').filter(Boolean);
  if (parts.length >= 2) {
    return parts[parts.length - 2];
  }
  return fallbackLabel;
}

function readAudioDuration(url: string): Promise<number> {
  return new Promise((resolve) => {
    const audio = new Audio();
    let settled = false;
    const finish = (val: number) => {
      if (settled) return;
      settled = true;
      audio.src = '';
      resolve(Number.isFinite(val) && val > 0 ? val : 0);
    };
    const timer = window.setTimeout(() => finish(0), 2500);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      window.clearTimeout(timer);
      finish(audio.duration);
    };
    audio.onerror = () => {
      window.clearTimeout(timer);
      finish(0);
    };
    audio.src = url;
  });
}

export async function buildTrackFromFile(
  file: File,
  fallbackFolder = 'Música del dispositivo',
  relativePathOverride?: string
): Promise<{ track: Track; record: StoredTrackRecord }> {
  const relativePath =
    relativePathOverride ||
    (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
    file.name ||
    'audio.mp3';

  const objectUrl = URL.createObjectURL(file);
  const fallback = parseAudioFilename(file.name || 'Audio');
  const [tags, duration] = await Promise.all([
    parseAudioMetadata(file),
    readAudioDuration(objectUrl),
  ]);

  const title = tags.title || fallback.title;
  const artist = tags.artist || fallback.artist;
  const album = tags.album || extractFolderNameFromPath(relativePath, fallbackFolder);
  const addedAt = file.lastModified || Date.now();
  const id = hashStableId(`${relativePath}:${file.size}:${file.lastModified}`);
  const gradientColors = getGradientForSeed(title + relativePath);

  const track: Track = {
    id,
    title,
    artist,
    album,
    uri: objectUrl,
    duration,
    artworkUri: tags.artworkUri,
    gradientColors,
    source: 'device',
    addedAt,
    relativePath,
  };

  const record: StoredTrackRecord = {
    id,
    title,
    artist,
    album,
    duration,
    gradientColors,
    addedAt,
    relativePath,
    audioBlob: file,
    artworkBlob: tags.artworkBlob,
  };

  return { track, record };
}

export async function buildTracksInBatches(
  entries: { file: File; relativePath?: string }[],
  fallbackFolder: string,
  concurrency = 5,
  onProgress?: (done: number, total: number) => void
): Promise<{ track: Track; record: StoredTrackRecord }[]> {
  const results: { track: Track; record: StoredTrackRecord }[] = new Array(entries.length);
  let cursor = 0;
  let completed = 0;

  async function worker() {
    while (cursor < entries.length) {
      const idx = cursor;
      cursor += 1;
      const item = entries[idx];
      results[idx] = await buildTrackFromFile(item.file, fallbackFolder, item.relativePath);
      completed += 1;
      onProgress?.(completed, entries.length);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, entries.length) }, () => worker());
  await Promise.all(workers);
  return results;
}
