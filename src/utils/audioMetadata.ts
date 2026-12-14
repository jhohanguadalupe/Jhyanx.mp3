import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

export interface ExtractedAudioMetadata {
  artworkUri?: string;
  title?: string;
  artist?: string;
  album?: string;
}

interface ExtractedImage {
  bytes: Uint8Array;
  mimeType: string;
  ext: 'jpg' | 'png' | 'webp';
}

const MAX_TAG_READ_BYTES = 2 * 1024 * 1024; // 2 MB cap for embedded art headers

function readUint32BE(buf: Uint8Array, offset: number): number {
  if (offset + 4 > buf.length) return 0;
  return (
    ((buf[offset] << 24) |
      (buf[offset + 1] << 16) |
      (buf[offset + 2] << 8) |
      buf[offset + 3]) >>>
    0
  );
}

function readUint24BE(buf: Uint8Array, offset: number): number {
  if (offset + 3 > buf.length) return 0;
  return ((buf[offset] << 16) | (buf[offset + 1] << 8) | buf[offset + 2]) >>> 0;
}

function readSyncsafe32(buf: Uint8Array, offset: number): number {
  if (offset + 4 > buf.length) return 0;
  return (
    ((buf[offset] & 0x7f) << 21) |
    ((buf[offset + 1] & 0x7f) << 14) |
    ((buf[offset + 2] & 0x7f) << 7) |
    (buf[offset + 3] & 0x7f)
  );
}

function readAscii(buf: Uint8Array, start: number, len: number): string {
  let out = '';
  const end = Math.min(buf.length, start + len);
  for (let i = start; i < end; i += 1) {
    out += String.fromCharCode(buf[i]);
  }
  return out;
}

function decodeId3Text(buf: Uint8Array, encoding: number): string {
  if (buf.length === 0) return '';
  let text = '';
  if (encoding === 0) {
    // ISO-8859-1 / Latin-1
    for (let i = 0; i < buf.length; i += 1) {
      if (buf[i] === 0) break;
      text += String.fromCharCode(buf[i]);
    }
  } else if (encoding === 3) {
    // UTF-8
    const slice = (() => {
      const zero = buf.indexOf(0);
      return zero >= 0 ? buf.subarray(0, zero) : buf;
    })();
    if (typeof TextDecoder !== 'undefined') {
      try {
        text = new TextDecoder('utf-8').decode(slice);
      } catch {
        for (let i = 0; i < slice.length; i += 1) {
          text += String.fromCharCode(slice[i]);
        }
      }
    } else {
      for (let i = 0; i < slice.length; i += 1) {
        text += String.fromCharCode(slice[i]);
      }
    }
  } else if (encoding === 1 || encoding === 2) {
    // UTF-16 (1 = with BOM, 2 = UTF-16BE)
    let start = 0;
    let littleEndian = false;
    if (encoding === 1 && buf.length >= 2) {
      if (buf[0] === 0xff && buf[1] === 0xfe) {
        littleEndian = true;
        start = 2;
      } else if (buf[0] === 0xfe && buf[1] === 0xff) {
        littleEndian = false;
        start = 2;
      }
    }
    for (let i = start; i + 1 < buf.length; i += 2) {
      const code = littleEndian
        ? buf[i] | (buf[i + 1] << 8)
        : (buf[i] << 8) | buf[i + 1];
      if (code === 0) break;
      text += String.fromCharCode(code);
    }
  }
  return text.trim();
}

function detectImageType(
  bytes: Uint8Array,
  hintMime = ''
): { mimeType: string; ext: 'jpg' | 'png' | 'webp'; offset: number } | null {
  // Scan first 16 bytes for image magic numbers in case description termination left padding
  const scanLimit = Math.min(16, Math.max(0, bytes.length - 4));
  for (let i = 0; i <= scanLimit; i += 1) {
    // JPEG: FF D8 FF
    if (bytes[i] === 0xff && bytes[i + 1] === 0xd8 && bytes[i + 2] === 0xff) {
      return { mimeType: 'image/jpeg', ext: 'jpg', offset: i };
    }
    // PNG: 89 50 4E 47
    if (
      bytes[i] === 0x89 &&
      bytes[i + 1] === 0x50 &&
      bytes[i + 2] === 0x4e &&
      bytes[i + 3] === 0x47
    ) {
      return { mimeType: 'image/png', ext: 'png', offset: i };
    }
    // WebP: RIFF....WEBP
    if (
      i + 11 < bytes.length &&
      bytes[i] === 0x52 &&
      bytes[i + 1] === 0x49 &&
      bytes[i + 2] === 0x46 &&
      bytes[i + 3] === 0x46 &&
      bytes[i + 8] === 0x57 &&
      bytes[i + 9] === 0x45 &&
      bytes[i + 10] === 0x42 &&
      bytes[i + 11] === 0x50
    ) {
      return { mimeType: 'image/webp', ext: 'webp', offset: i };
    }
  }

  if (hintMime.includes('png')) {
    return { mimeType: 'image/png', ext: 'png', offset: 0 };
  }
  if (hintMime.includes('jpeg') || hintMime.includes('jpg')) {
    return { mimeType: 'image/jpeg', ext: 'jpg', offset: 0 };
  }
  return null;
}

function parseApicFrame(frameData: Uint8Array): { image?: ExtractedImage; isFrontCover: boolean } {
  if (frameData.length < 8) return { isFrontCover: false };
  const encoding = frameData[0];
  let pos = 1;

  // Null-terminated MIME string
  let mimeEnd = pos;
  while (mimeEnd < frameData.length && frameData[mimeEnd] !== 0) {
    mimeEnd += 1;
  }
  const mimeHint = readAscii(frameData, pos, mimeEnd - pos).toLowerCase();
  pos = mimeEnd + 1;
  if (pos >= frameData.length) return { isFrontCover: false };

  const pictureType = frameData[pos];
  pos += 1;

  // Null-terminated description (2-byte null if UTF-16)
  if (encoding === 1 || encoding === 2) {
    while (pos + 1 < frameData.length) {
      if (frameData[pos] === 0 && frameData[pos + 1] === 0) {
        pos += 2;
        break;
      }
      pos += 2;
    }
  } else {
    while (pos < frameData.length && frameData[pos] !== 0) {
      pos += 1;
    }
    pos += 1;
  }

  if (pos >= frameData.length) return { isFrontCover: false };
  const rawImg = frameData.subarray(pos);
  const detected = detectImageType(rawImg, mimeHint);
  if (!detected) return { isFrontCover: false };
  const cleanBytes = detected.offset > 0 ? rawImg.subarray(detected.offset) : rawImg;
  if (cleanBytes.length < 64) return { isFrontCover: false };

  return {
    isFrontCover: pictureType === 3,
    image: {
      bytes: cleanBytes,
      mimeType: detected.mimeType,
      ext: detected.ext,
    },
  };
}

function parsePicV22Frame(frameData: Uint8Array): { image?: ExtractedImage; isFrontCover: boolean } {
  if (frameData.length < 8) return { isFrontCover: false };
  const encoding = frameData[0];
  const imgFormat = readAscii(frameData, 1, 3).toLowerCase();
  const pictureType = frameData[4];
  let pos = 5;

  if (encoding === 1 || encoding === 2) {
    while (pos + 1 < frameData.length) {
      if (frameData[pos] === 0 && frameData[pos + 1] === 0) {
        pos += 2;
        break;
      }
      pos += 2;
    }
  } else {
    while (pos < frameData.length && frameData[pos] !== 0) {
      pos += 1;
    }
    pos += 1;
  }

  if (pos >= frameData.length) return { isFrontCover: false };
  const rawImg = frameData.subarray(pos);
  const detected = detectImageType(rawImg, imgFormat);
  if (!detected) return { isFrontCover: false };
  const cleanBytes = detected.offset > 0 ? rawImg.subarray(detected.offset) : rawImg;
  if (cleanBytes.length < 64) return { isFrontCover: false };

  return {
    isFrontCover: pictureType === 3,
    image: {
      bytes: cleanBytes,
      mimeType: detected.mimeType,
      ext: detected.ext,
    },
  };
}

function parseId3v2Tag(buf: Uint8Array): {
  image?: ExtractedImage;
  title?: string;
  artist?: string;
  album?: string;
} {
  if (buf.length < 10 || readAscii(buf, 0, 3) !== 'ID3') {
    return {};
  }
  const major = buf[3];
  const flags = buf[5];
  const tagSize = readSyncsafe32(buf, 6);
  const tagEnd = Math.min(buf.length, 10 + tagSize);

  let pos = 10;
  // Skip extended header if present (v2.3 / v2.4)
  if ((flags & 0x40) !== 0 && major >= 3 && pos + 4 <= tagEnd) {
    const extSize = major === 4 ? readSyncsafe32(buf, pos) : readUint32BE(buf, pos);
    pos += major === 4 ? extSize : 4 + extSize;
  }

  let bestImage: ExtractedImage | undefined;
  let foundFront = false;
  let title: string | undefined;
  let artist: string | undefined;
  let album: string | undefined;

  const isFrameChar = (c: number) =>
    (c >= 65 && c <= 90) || (c >= 48 && c <= 57);

  if (major === 2) {
    while (pos + 6 <= tagEnd) {
      if (buf[pos] === 0) break;
      const id = readAscii(buf, pos, 3);
      const size = readUint24BE(buf, pos + 3);
      pos += 6;
      if (size <= 0 || pos + size > tagEnd) break;
      const data = buf.subarray(pos, pos + size);

      if (id === 'PIC' && !foundFront) {
        const parsed = parsePicV22Frame(data);
        if (parsed.image) {
          bestImage = parsed.image;
          foundFront = parsed.isFrontCover;
        }
      } else if (id === 'TT2' && data.length > 1) {
        title = decodeId3Text(data.subarray(1), data[0]) || title;
      } else if (id === 'TP1' && data.length > 1) {
        artist = decodeId3Text(data.subarray(1), data[0]) || artist;
      } else if (id === 'TAL' && data.length > 1) {
        album = decodeId3Text(data.subarray(1), data[0]) || album;
      }
      pos += size;
    }
  } else if (major === 3 || major === 4) {
    while (pos + 10 <= tagEnd) {
      if (buf[pos] === 0) break;
      if (
        !isFrameChar(buf[pos]) ||
        !isFrameChar(buf[pos + 1]) ||
        !isFrameChar(buf[pos + 2]) ||
        !isFrameChar(buf[pos + 3])
      ) {
        break;
      }
      const id = readAscii(buf, pos, 4);
      let size = major === 4 ? readSyncsafe32(buf, pos + 4) : readUint32BE(buf, pos + 4);
      // Some v2.4 writers mistakenly store uint32 BE instead of syncsafe
      if (major === 4 && size > tagEnd - (pos + 10)) {
        size = readUint32BE(buf, pos + 4);
      }
      pos += 10;
      if (size <= 0 || pos + size > tagEnd) break;
      const data = buf.subarray(pos, pos + size);

      if (id === 'APIC' && !foundFront) {
        const parsed = parseApicFrame(data);
        if (parsed.image) {
          bestImage = parsed.image;
          foundFront = parsed.isFrontCover;
        }
      } else if (id === 'TIT2' && data.length > 1) {
        title = decodeId3Text(data.subarray(1), data[0]) || title;
      } else if (id === 'TPE1' && data.length > 1) {
        artist = decodeId3Text(data.subarray(1), data[0]) || artist;
      } else if (id === 'TALB' && data.length > 1) {
        album = decodeId3Text(data.subarray(1), data[0]) || album;
      }
      pos += size;
    }
  }

  return { image: bestImage, title, artist, album };
}

function parseFlacMetadata(buf: Uint8Array): { image?: ExtractedImage } {
  if (buf.length < 8 || readAscii(buf, 0, 4) !== 'fLaC') {
    return {};
  }
  let pos = 4;
  while (pos + 4 <= buf.length) {
    const header = buf[pos];
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const length = readUint24BE(buf, pos + 1);
    pos += 4;
    if (pos + length > buf.length) break;

    if (blockType === 6 && length > 32) {
      const block = buf.subarray(pos, pos + length);
      let p = 4; // skip picture type
      const mimeLen = readUint32BE(block, p);
      p += 4;
      const mimeHint = readAscii(block, p, mimeLen).toLowerCase();
      p += mimeLen;
      const descLen = readUint32BE(block, p);
      p += 4 + descLen + 16; // skip description + width/height/depth/colors
      const dataLen = readUint32BE(block, p);
      p += 4;
      if (p + dataLen <= block.length && dataLen > 64) {
        const raw = block.subarray(p, p + dataLen);
        const detected = detectImageType(raw, mimeHint);
        if (detected) {
          return {
            image: {
              bytes: detected.offset > 0 ? raw.subarray(detected.offset) : raw,
              mimeType: detected.mimeType,
              ext: detected.ext,
            },
          };
        }
      }
    }

    pos += length;
    if (isLast) break;
  }
  return {};
}

function parseMp4IlstCovr(
  buf: Uint8Array,
  start: number,
  end: number
): ExtractedImage | undefined {
  let pos = start;
  while (pos + 8 <= end) {
    const boxSize = readUint32BE(buf, pos);
    const boxType = readAscii(buf, pos + 4, 4);
    if (boxSize < 8 || pos + boxSize > end) break;

    if (
      boxType === 'moov' ||
      boxType === 'udta' ||
      boxType === 'ilst' ||
      boxType === 'covr'
    ) {
      const found = parseMp4IlstCovr(buf, pos + 8, pos + boxSize);
      if (found) return found;
    } else if (boxType === 'meta') {
      // 'meta' is a full box: 4 bytes version+flags after box header
      const found = parseMp4IlstCovr(buf, pos + 12, pos + boxSize);
      if (found) return found;
    } else if (boxType === 'data' && boxSize > 16) {
      const raw = buf.subarray(pos + 16, pos + boxSize);
      const detected = detectImageType(raw);
      if (detected) {
        return {
          bytes: detected.offset > 0 ? raw.subarray(detected.offset) : raw,
          mimeType: detected.mimeType,
          ext: detected.ext,
        };
      }
    }
    pos += boxSize;
  }
  return undefined;
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chars =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let result = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    result += chars[(triplet >> 18) & 0x3f];
    result += chars[(triplet >> 12) & 0x3f];
    result += i + 1 < bytes.length ? chars[(triplet >> 6) & 0x3f] : '=';
    result += i + 2 < bytes.length ? chars[triplet & 0x3f] : '=';
  }
  return result;
}

function hashString(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

let coverDirReady = false;
function getCoverCacheDir(): Directory {
  // Artwork URIs are saved with each track in AsyncStorage. Store the image
  // beside persistent app data so Android's "clear cache" action cannot leave
  // those saved URIs pointing at deleted files.
  const dir = new Directory(Paths.document, 'jhyanx_covers');
  if (!coverDirReady) {
    try {
      dir.create({ idempotent: true, intermediates: true });
      coverDirReady = true;
    } catch {
      // Ignore if already exists
    }
  }
  return dir;
}

export function isArtworkUriAvailable(uri?: string): boolean {
  if (!uri) return false;
  if (Platform.OS === 'web' || !/^file:\/\//i.test(uri)) return true;
  try {
    return new File(uri).exists;
  } catch {
    return false;
  }
}

async function persistCoverImage(
  image: ExtractedImage,
  cacheKey: string
): Promise<string | undefined> {
  try {
    if (Platform.OS === 'web') {
      if (image.bytes.length <= 750 * 1024) {
        return `data:${image.mimeType};base64,${uint8ToBase64(image.bytes)}`;
      }
      if (typeof URL !== 'undefined' && typeof Blob !== 'undefined') {
        const copy = new Uint8Array(image.bytes);
        return URL.createObjectURL(new Blob([copy], { type: image.mimeType }));
      }
      return undefined;
    }

    const dir = getCoverCacheDir();
    const outFile = new File(dir, `cov_${hashString(cacheKey)}.${image.ext}`);
    if (!outFile.exists) {
      outFile.create({ overwrite: true, intermediates: true });
      outFile.writeSync(image.bytes);
    }
    return outFile.uri;
  } catch {
    return undefined;
  }
}

async function readAudioHeaderBytes(uri: string): Promise<Uint8Array | null> {
  if (Platform.OS === 'web') {
    const res = await fetch(uri);
    const arr = await res.arrayBuffer();
    const view = new Uint8Array(arr);
    return view.length > MAX_TAG_READ_BYTES
      ? view.subarray(0, MAX_TAG_READ_BYTES)
      : view;
  }

  const file = new File(uri);
  const handle = file.open(FileMode.ReadOnly);
  try {
    const probe = await handle.readBytes(16);
    if (probe.length < 10) return null;

    // MP3 / ID3v2
    if (readAscii(probe, 0, 3) === 'ID3') {
      const tagSize = readSyncsafe32(probe, 6);
      const wantBytes = Math.min(MAX_TAG_READ_BYTES, 10 + tagSize);
      handle.offset = 0;
      return await handle.readBytes(wantBytes);
    }

    // FLAC
    if (readAscii(probe, 0, 4) === 'fLaC') {
      handle.offset = 0;
      return await handle.readBytes(Math.min(MAX_TAG_READ_BYTES, 768 * 1024));
    }

    // M4A / MP4: jump over mdat if moov is placed at the end
    if (readAscii(probe, 4, 4) === 'ftyp') {
      const totalSize = handle.size ?? 0;
      let offset = 0;
      let steps = 0;
      while (steps < 24 && (totalSize === 0 || offset + 8 <= totalSize)) {
        handle.offset = offset;
        const boxHdr = await handle.readBytes(8);
        if (boxHdr.length < 8) break;
        const boxSize = readUint32BE(boxHdr, 0);
        const boxType = readAscii(boxHdr, 4, 4);
        if (boxSize < 8) break;
        if (boxType === 'moov') {
          const readLen = Math.min(boxSize, MAX_TAG_READ_BYTES);
          handle.offset = offset;
          return await handle.readBytes(readLen);
        }
        offset += boxSize;
        steps += 1;
      }
    }

    return null;
  } finally {
    try {
      handle.close();
    } catch {
      // Ignore close error
    }
  }
}

/**
 * Extracts embedded album cover artwork (and ID3 title/artist/album when present)
 * from local MP3, FLAC, or M4A/MP4 audio files.
 */
export async function extractAudioMetadata(
  uri: string,
  cacheKey: string
): Promise<ExtractedAudioMetadata> {
  try {
    const buf = await readAudioHeaderBytes(uri);
    if (!buf || buf.length < 16) return {};

    let image: ExtractedImage | undefined;
    let title: string | undefined;
    let artist: string | undefined;
    let album: string | undefined;

    if (readAscii(buf, 0, 3) === 'ID3') {
      const parsed = parseId3v2Tag(buf);
      image = parsed.image;
      title = parsed.title;
      artist = parsed.artist;
      album = parsed.album;
    } else if (readAscii(buf, 0, 4) === 'fLaC') {
      const parsed = parseFlacMetadata(buf);
      image = parsed.image;
    } else if (readAscii(buf, 4, 4) === 'ftyp' || readAscii(buf, 4, 4) === 'moov') {
      image = parseMp4IlstCovr(buf, 0, buf.length);
    }

    const artworkUri = image ? await persistCoverImage(image, cacheKey) : undefined;
    return { artworkUri, title, artist, album };
  } catch {
    return {};
  }
}
