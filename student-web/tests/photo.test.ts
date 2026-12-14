import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_PHOTO_BYTES } from "../lib/chat.ts";
import { encodePhotoToFit, photoDimensions } from "../lib/photo.ts";

test("landscape photos shrink to 2000 pixels wide", () => {
  assert.deepEqual(photoDimensions(4032, 3024), { width: 2000, height: 1500 });
});

test("portrait photos shrink to 2000 pixels tall", () => {
  assert.deepEqual(photoDimensions(3024, 4032), { width: 1500, height: 2000 });
});

test("already-small photos keep their dimensions", () => {
  assert.deepEqual(photoDimensions(640, 480), { width: 640, height: 480 });
});

test("an already-small JPEG needs only one encode", async () => {
  const small = new Blob(["sample"]);
  const encode = test.mock.fn(async (_quality: number) => small);
  assert.equal(await encodePhotoToFit(encode), small);
  assert.equal(encode.mock.callCount(), 1);
});

test("JPEG quality drops until the photo fits, including exactly 2 MB", async () => {
  const oversized = new Blob([new Uint8Array(MAX_PHOTO_BYTES + 1)]);
  const fits = new Blob([new Uint8Array(MAX_PHOTO_BYTES)]);
  const qualities: number[] = [];
  const result = await encodePhotoToFit(async (quality) => {
    qualities.push(quality);
    return qualities.length < 3 ? oversized : fits;
  });
  assert.equal(result, fits);
  assert.equal(qualities.length, 3);
  assert.ok(qualities[0] > qualities[1] && qualities[1] > qualities[2]);
});

test("a photo still over 2 MB after the last quality step is rejected", async () => {
  const oversized = new Blob([new Uint8Array(MAX_PHOTO_BYTES + 1)]);
  const encode = test.mock.fn(async (_quality: number) => oversized);
  assert.equal(await encodePhotoToFit(encode), undefined);
  assert.equal(encode.mock.callCount(), 4);
});
