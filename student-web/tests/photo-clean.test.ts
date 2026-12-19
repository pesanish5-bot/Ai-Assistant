import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { crc32, deflateSync } from "node:zlib";
import { POST } from "../app/api/chat/route.ts";
import type { PhotoType } from "../lib/chat.ts";
import { cleanPhoto } from "../lib/photo-clean.ts";
import { mockPreviewFetch } from "./preview-store.ts";

function jpegSegment(marker: number, data: Buffer) {
  const header = Buffer.alloc(4);
  header[0] = 0xff;
  header[1] = marker;
  header.writeUInt16BE(data.length + 2, 2);
  return Buffer.concat([header, data]);
}

const soi = Buffer.from([0xff, 0xd8]);
const app0 = jpegSegment(0xe0, Buffer.from("JFIF\0"));
const jpegScan = Buffer.concat([
  jpegSegment(0xda, Buffer.from([1, 1, 0, 0, 63, 0])),
  Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd9]),
]);

function jpeg(width = 1, height = 1, metadata: Buffer[] = []) {
  const frame = Buffer.from([8, 0, 0, 0, 0, 1, 1, 0x11, 0]);
  frame.writeUInt16BE(height, 1);
  frame.writeUInt16BE(width, 3);
  return Buffer.concat([soi, app0, ...metadata, jpegSegment(0xc0, frame), jpegScan]);
}

const jpegMetadata = [
  jpegSegment(0xe1, Buffer.from("Exif\0\0Made-up GPS location")),
  jpegSegment(0xe1, Buffer.from("http://ns.adobe.com/xap/1.0/\0Made-up XMP")),
  ...Array.from({ length: 14 }, (_, i) => jpegSegment(0xe2 + i, Buffer.from("Private app data"))),
  jpegSegment(0xfe, Buffer.from("Private comment")),
];

function pngChunk(type: string, data: Buffer = Buffer.alloc(0)) {
  const chunk = Buffer.alloc(data.length + 12);
  chunk.writeUInt32BE(data.length, 0);
  chunk.write(type, 4, "ascii");
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, chunk.length - 4)), chunk.length - 4);
  return chunk;
}

function png(width = 1, height = 1, metadata: Buffer[] = []) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // 8-bit grayscale.
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    pngChunk("IHDR", header),
    ...metadata,
    pngChunk("IDAT", deflateSync(Buffer.from([0, 128]))),
    pngChunk("IEND"),
  ]);
}

const pngMetadata = [
  pngChunk("tEXt", Buffer.from("Location\0Made-up GPS location")),
  pngChunk("eXIf", Buffer.from("Made-up EXIF")),
  pngChunk("iTXt", Buffer.from("Made-up international text")),
  pngChunk("zTXt", Buffer.from("Made-up compressed text")),
  pngChunk("tIME", Buffer.alloc(7)),
  pngChunk("vpAg", Buffer.from("Unknown data")),
];

function webpChunk(type: string, data: Buffer) {
  const chunk = Buffer.alloc(8 + data.length + (data.length % 2));
  chunk.write(type, 0, "ascii");
  chunk.writeUInt32LE(data.length, 4);
  data.copy(chunk, 8);
  return chunk;
}

function riff(chunks: Buffer[]) {
  const bytes = Buffer.concat([Buffer.from("RIFF\0\0\0\0WEBP"), ...chunks]);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  return bytes;
}

function vp8x(width: number, height: number, flags = 0) {
  const data = Buffer.alloc(10);
  data[0] = flags;
  data.writeUIntLE(width - 1, 4, 3);
  data.writeUIntLE(height - 1, 7, 3);
  return webpChunk("VP8X", data);
}

function vp8(width: number, height: number) {
  const data = Buffer.from("0000009d012a0000000042", "hex");
  data.writeUInt16LE(width, 6);
  data.writeUInt16LE(height, 8);
  return webpChunk("VP8 ", data);
}

function vp8l(width: number, height: number) {
  const data = Buffer.from([0x2f, 0, 0, 0, 0, 0x42]);
  data.writeUInt32LE((width - 1) | ((height - 1) << 14), 1);
  return webpChunk("VP8L", data);
}

const webpMetadata = [
  webpChunk("EXIF", Buffer.from("Made-up GPS EXIF")),
  webpChunk("XMP ", Buffer.from("Made-up XMP")),
];
const webpPixels = vp8l(1, 1);
const cleanWebp = riff([vp8x(1, 1), webpPixels]);
const dirtyWebp = riff([vp8x(1, 1, 0x0c), webpPixels, ...webpMetadata]);

test("JPEG drops all APP1 through APP15 and COM, preserving APP0 and the scan bytes", () => {
  const original = jpeg(1, 1, jpegMetadata);
  const cleaned = cleanPhoto("image/jpeg", original);
  assert.deepEqual(cleaned, jpeg());
  assert.deepEqual(cleaned?.subarray(-jpegScan.length), jpegScan);
  assert.deepEqual(original, jpeg(1, 1, jpegMetadata));
});

test("JPEG preserves later scans and intervening decode tables byte for byte", () => {
  const firstScan = jpegScan.subarray(0, -2);
  const tables = jpegSegment(0xc4, Buffer.from([0, 1, 2]));
  const tail = Buffer.concat([firstScan, tables, jpegScan]);
  const header = jpeg().subarray(0, -jpegScan.length);
  const dirtyHeader = jpeg(1, 1, jpegMetadata).subarray(0, -jpegScan.length);
  assert.deepEqual(cleanPhoto("image/jpeg", Buffer.concat([dirtyHeader, tail])),
    Buffer.concat([header, tail]));
});

test("PNG drops text, EXIF, time and unknown chunks, preserving image and colour chunks", () => {
  const colour = pngChunk("gAMA", Buffer.from([0, 0, 0xb1, 0x8f]));
  const original = png(1, 1, [colour, ...pngMetadata]);
  assert.deepEqual(cleanPhoto("image/png", original), png(1, 1, [colour]));
});

test("WebP drops EXIF and XMP, fixes RIFF size and clears only their VP8X flags", () => {
  const icc = webpChunk("ICCP", Buffer.from("Colour profile"));
  const original = riff([vp8x(1, 1, 0x2c), icc, webpPixels, ...webpMetadata]);
  const cleaned = cleanPhoto("image/webp", original);
  assert.deepEqual(cleaned, riff([vp8x(1, 1, 0x20), icc, webpPixels]));
  assert.equal(cleaned?.readUInt32LE(4), (cleaned?.length ?? 0) - 8);
  assert.equal(cleaned?.[20], 0x20);
  assert.equal(original[20], 0x2c);
});

test("both simple WebP image header formats and the maximum dimensions are accepted", () => {
  for (const image of [riff([vp8(4096, 4096)]), riff([vp8l(4096, 4096)])]) {
    assert.deepEqual(cleanPhoto("image/webp", image), image);
  }
  assert.deepEqual(cleanPhoto("image/jpeg", jpeg(4096, 4096)), jpeg(4096, 4096));
  assert.deepEqual(cleanPhoto("image/png", png(4096, 4096)), png(4096, 4096));
  assert.deepEqual(cleanPhoto("image/webp", cleanWebp), cleanWebp);
});

test("animated WebP retains frames but strips its top-level metadata", () => {
  const animation = webpChunk("ANIM", Buffer.alloc(6));
  const frame = webpChunk("ANMF", Buffer.concat([Buffer.alloc(16), webpPixels]));
  assert.deepEqual(
    cleanPhoto("image/webp", riff([vp8x(1, 1, 0x0e), animation, frame, ...webpMetadata])),
    riff([vp8x(1, 1, 0x02), animation, frame]),
  );
  const nestedMetadata = webpChunk("ANMF", Buffer.concat([Buffer.alloc(16), webpPixels, ...webpMetadata]));
  assert.equal(cleanPhoto("image/webp", riff([vp8x(1, 1, 0x02), animation, nestedMetadata])), undefined);
});

const invalidPhotos: [PhotoType, Buffer][] = [
  ["image/jpeg", jpeg().subarray(0, -1)],
  ["image/jpeg", Buffer.concat([soi, Buffer.from([0xff, 0xe1, 0xff, 0xff]), jpegScan])],
  ["image/jpeg", Buffer.concat([soi, jpegScan])],
  ["image/jpeg", jpeg(4097, 1)],
  ["image/jpeg", jpeg(1, 4097)],
  ["image/jpeg", jpeg(0, 1)],
  ["image/jpeg", Buffer.concat([jpeg().subarray(0, -2), jpegMetadata[0], Buffer.from([0xff, 0xd9])])],
  ["image/png", png().subarray(0, -1)],
  ["image/png", png(4097, 1)],
  ["image/png", png(1, 4097)],
  ["image/png", png(0, 1)],
  ["image/png", Buffer.concat([png().subarray(0, 33), Buffer.from("ffffffff74455874", "hex"), pngChunk("IEND")])],
  ["image/png", Buffer.concat([png().subarray(0, 33), pngChunk("IEND")])],
  ["image/png", Buffer.concat([png(), Buffer.from("Trailing metadata")])],
  ["image/webp", dirtyWebp.subarray(0, -1)],
  ["image/webp", riff([vp8x(4097, 1), webpPixels])],
  ["image/webp", riff([vp8x(1, 4097), webpPixels])],
  ["image/webp", riff([vp8(4097, 1)])],
  ["image/webp", riff([vp8l(1, 4097)])],
  ["image/webp", riff([vp8x(1, 1), vp8l(4097, 1)])],
  ["image/webp", riff([vp8x(1, 1), ...webpMetadata])],
  ["image/webp", riff([Buffer.from("45584946ffffffff", "hex")])],
  ["image/png", jpeg()],
];

test("malformed, truncated, mislabelled and oversized containers are refused", () => {
  for (const [mimeType, bytes] of invalidPhotos) {
    assert.equal(cleanPhoto(mimeType, bytes), undefined, mimeType);
  }
});

function configureRoute(t: TestContext) {
  const settings = {
    STUDENT_PREVIEW_PASSWORD: "sample-preview-password",
    ANTHROPIC_API_KEY: "sample-anthropic-credential",
    KV_REST_API_URL: "https://fake-store.example",
    KV_REST_API_TOKEN: "sample-store-credential",
    STUDENT_PROVIDER: "anthropic",
    STUDENT_MODEL: "claude-haiku-5-5",
  };
  for (const [name, value] of Object.entries(settings)) {
    const previous = process.env[name];
    process.env[name] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }
}

function request(mimeType: PhotoType, bytes: Buffer) {
  return new Request("http://localhost/api/chat", {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from("owner:sample-preview-password").toString("base64")}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ messages: [
      { role: "user", text: "CHECK ANSWER", photo: { mimeType, data: bytes.toString("base64") } },
      { role: "assistant", text: "Try the last step." },
      { role: "user", text: "Can you explain?" },
    ] }),
  });
}

test("the chat route sends cleaned base64 for each format, including photos in earlier turns", async (t) => {
  configureRoute(t);
  t.mock.method(console, "info", () => {});
  const examples: [PhotoType, Buffer, Buffer][] = [
    ["image/jpeg", jpeg(1, 1, jpegMetadata), jpeg()],
    ["image/png", png(1, 1, pngMetadata), png()],
    ["image/webp", dirtyWebp, cleanWebp],
  ];
  const received: unknown[] = [];
  const { fetch } = mockPreviewFetch(t, async (input, init) => {
    assert.equal(input, "https://api.anthropic.com/v1/messages");
    received.push(JSON.parse(String(init?.body)).messages[0].content[0]);
    return Response.json({ stop_reason: "end_turn", content: [{ type: "text", text: "Try again." }] });
  });
  for (const [mimeType, original] of examples) {
    assert.equal((await POST(request(mimeType, original))).status, 200);
  }
  assert.equal(fetch.mock.callCount(), examples.length);
  assert.deepEqual(received, examples.map(([mimeType, , cleaned]) => ({
    type: "image",
    source: { type: "base64", media_type: mimeType, data: cleaned.toString("base64") },
  })));
});

test("the chat route refuses bad photos with the existing 400 response", async (t) => {
  configureRoute(t);
  const { fetch } = mockPreviewFetch(t);
  for (const [mimeType, bytes] of invalidPhotos) {
    const response = await POST(request(mimeType, bytes));
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {
      error: "Check the message or attach a JPEG, PNG or WebP up to 2 MB.",
    });
  }
  assert.equal(fetch.mock.callCount(), 0);
});
