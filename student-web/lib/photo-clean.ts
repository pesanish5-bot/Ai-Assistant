import type { PhotoType } from "./chat.ts";

const MAX_DIMENSION = 4096;

function validDimensions(width: number, height: number): boolean {
  return width > 0 && height > 0 && width <= MAX_DIMENSION && height <= MAX_DIMENSION;
}

function cleanJpeg(bytes: Buffer): Buffer | undefined {
  if (bytes.length < 2 || bytes.readUInt16BE(0) !== 0xffd8) return;
  const kept = [bytes.subarray(0, 2)];
  let offset = 2;
  let hasFrame = false;
  let scanStart = -1;
  let inScan = false;

  while (offset < bytes.length) {
    if (inScan) {
      offset = bytes.indexOf(0xff, offset);
      if (offset === -1) return;
    }
    const start = offset;
    if (bytes[offset++] !== 0xff) return;
    while (offset < bytes.length && bytes[offset] === 0xff) offset++;
    if (offset === bytes.length) return;
    const marker = bytes[offset++];
    // Entropy-coded data can contain stuffed FF bytes and restart markers.
    if (inScan && (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7))) continue;
    inScan = false;
    if (marker === 0xd9) {
      if (scanStart === -1 || offset !== bytes.length) return;
      return Buffer.concat([...kept, bytes.subarray(scanStart)]);
    }
    if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd8)) return;
    if (marker === 0x01) { // TEM is a standalone marker.
      if (scanStart === -1) kept.push(bytes.subarray(start, offset));
      continue;
    }
    if (offset + 2 > bytes.length) return;
    const length = bytes.readUInt16BE(offset);
    const end = offset + length;
    if (length < 2 || end > bytes.length) return;

    // SOF markers exclude DHT, JPG and DAC.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (length < 11 || length !== 8 + 3 * bytes[offset + 7] ||
          !validDimensions(bytes.readUInt16BE(offset + 5), bytes.readUInt16BE(offset + 3))) return;
      hasFrame = true;
    }
    const metadata = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (marker === 0xda) {
      if (!hasFrame || length < 8 || length !== 6 + 2 * bytes[offset + 2]) return;
      if (scanStart === -1) scanStart = start;
      inScan = true;
    } else if (scanStart !== -1 && metadata) {
      // Preserve the scan bytes as received. Refuse metadata between scans.
      return;
    } else if (scanStart === -1 && !metadata) {
      kept.push(bytes.subarray(start, end));
    }
    offset = end;
  }
}

const PNG_SIGNATURE = Buffer.from("89504e470d0a1a0a", "hex");
const PNG_CHUNKS = new Set(["IHDR", "PLTE", "tRNS", "gAMA", "cHRM", "sRGB", "iCCP", "IDAT", "IEND"]);

function cleanPng(bytes: Buffer): Buffer | undefined {
  if (!bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return;
  const kept: Buffer[] = [PNG_SIGNATURE];
  let hasData = false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("latin1", offset + 4, offset + 8);
    const end = offset + 12 + length; // Includes the chunk CRC.
    if (end > bytes.length) return;
    if (offset === 8 && type !== "IHDR") return;
    if (type === "IHDR") {
      if (offset !== 8 || length !== 13 ||
          !validDimensions(bytes.readUInt32BE(offset + 8), bytes.readUInt32BE(offset + 12))) return;
    }
    if (type === "IDAT" && length > 0) hasData = true;
    if (PNG_CHUNKS.has(type)) kept.push(bytes.subarray(offset, end));
    if (type === "IEND") {
      if (length !== 0 || !hasData || end !== bytes.length) return;
      return Buffer.concat(kept);
    }
    offset = end;
  }
}

type Dimensions = { width: number; height: number };

function webpDimensions(type: string, data: Buffer): Dimensions | undefined {
  if (type === "VP8X") {
    if (data.length !== 10) return;
    return { width: 1 + data.readUIntLE(4, 3), height: 1 + data.readUIntLE(7, 3) };
  }
  if (type === "VP8 ") {
    if (data.length < 10 || (data[0] & 1) || !data.subarray(3, 6).equals(Buffer.from("9d012a", "hex"))) return;
    return { width: data.readUInt16LE(6) & 0x3fff, height: data.readUInt16LE(8) & 0x3fff };
  }
  if (type === "VP8L") {
    if (data.length < 5 || data[0] !== 0x2f) return;
    const bits = data.readUInt32LE(1);
    if (bits >>> 29) return; // Unsupported version.
    return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) };
  }
}

function webpChunk(bytes: Buffer, offset: number) {
  if (offset + 8 > bytes.length) return;
  const type = bytes.toString("latin1", offset, offset + 4);
  const length = bytes.readUInt32LE(offset + 4);
  const dataEnd = offset + 8 + length;
  const end = dataEnd + (length % 2);
  if (end > bytes.length || (length % 2 && bytes[dataEnd] !== 0)) return;
  return { type, data: bytes.subarray(offset + 8, dataEnd), end };
}

// An animated WebP frame contains its own image chunks within the canvas.
function validWebpFrame(data: Buffer, canvas: Dimensions): boolean {
  if (data.length < 16) return false;
  const x = 2 * data.readUIntLE(0, 3);
  const y = 2 * data.readUIntLE(3, 3);
  const width = 1 + data.readUIntLE(6, 3);
  const height = 1 + data.readUIntLE(9, 3);
  if (x + width > canvas.width || y + height > canvas.height) return false;
  let hasImage = false;
  for (let offset = 16; offset < data.length;) {
    const chunk = webpChunk(data, offset);
    if (!chunk || chunk.type === "EXIF" || chunk.type === "XMP ") return false;
    if (chunk.type === "VP8 " || chunk.type === "VP8L") {
      const dimensions = webpDimensions(chunk.type, chunk.data);
      if (hasImage || dimensions?.width !== width || dimensions.height !== height) return false;
      hasImage = true;
    }
    offset = chunk.end;
  }
  return hasImage;
}

function cleanWebp(bytes: Buffer): Buffer | undefined {
  if (bytes.length < 12 || bytes.toString("latin1", 0, 4) !== "RIFF" ||
      bytes.toString("latin1", 8, 12) !== "WEBP" || bytes.readUInt32LE(4) !== bytes.length - 8) return;
  const kept = [bytes.subarray(0, 12)];
  let canvas: Dimensions | undefined;
  let animated = false;
  let hasAnimationHeader = false;
  let hasImage = false;
  for (let offset = 12; offset < bytes.length;) {
    const chunk = webpChunk(bytes, offset);
    if (!chunk) return;
    const { type, data, end } = chunk;
    if (type === "VP8X" || type === "VP8 " || type === "VP8L") {
      const dimensions = webpDimensions(type, data);
      if (!dimensions || !validDimensions(dimensions.width, dimensions.height)) return;
      if (type === "VP8X") {
        if (offset !== 12) return;
        canvas = dimensions;
        animated = Boolean(data[0] & 0x02);
        const header = Buffer.from(bytes.subarray(offset, end));
        header[8] &= ~0x0c; // Clear EXIF and XMP presence flags.
        kept.push(header);
        offset = end;
        continue;
      }
      if (animated || hasImage || (canvas &&
          (dimensions.width !== canvas.width || dimensions.height !== canvas.height))) return;
      hasImage = true;
    } else if (type === "ANIM") {
      if (!animated || hasAnimationHeader || data.length !== 6) return;
      hasAnimationHeader = true;
    } else if (type === "ANMF") {
      if (!canvas || !hasAnimationHeader || !validWebpFrame(data, canvas)) return;
      hasImage = true;
    }
    if (type !== "EXIF" && type !== "XMP ") kept.push(bytes.subarray(offset, end));
    offset = end;
  }
  if (!hasImage) return;
  const cleaned = Buffer.concat(kept);
  cleaned.writeUInt32LE(cleaned.length - 8, 4);
  return cleaned;
}

/** Strip container metadata and check structural bounds without decoding pixels. */
export function cleanPhoto(mimeType: PhotoType, bytes: Buffer): Buffer | undefined {
  switch (mimeType) {
    case "image/jpeg": return cleanJpeg(bytes);
    case "image/png": return cleanPng(bytes);
    case "image/webp": return cleanWebp(bytes);
  }
}
