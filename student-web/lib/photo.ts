import { MAX_PHOTO_BYTES } from "./chat.ts";

export const MAX_ORIGINAL_PHOTO_BYTES = 25 * 1024 * 1024;
const MAX_PHOTO_SIDE = 2000;
const JPEG_QUALITIES = [0.9, 0.8, 0.65, 0.5];

export function photoDimensions(width: number, height: number) {
  const scale = Math.min(1, MAX_PHOTO_SIDE / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export async function encodePhotoToFit(encode: (quality: number) => Promise<Blob>) {
  for (const quality of JPEG_QUALITIES) {
    const jpeg = await encode(quality);
    if (jpeg.size <= MAX_PHOTO_BYTES) return jpeg;
  }
  return undefined;
}

export async function preparePhoto(original: Blob) {
  const bitmap = await createImageBitmap(original, { imageOrientation: "from-image" });
  const canvas = document.createElement("canvas");
  try {
    const { width, height } = photoDimensions(bitmap.width, bitmap.height);
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not draw the photo.");
    // Keep transparent work readable against white when converting to JPEG.
    context.fillStyle = "white";
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
  } finally {
    bitmap.close();
  }

  return encodePhotoToFit((quality) => new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((jpeg) => {
      if (jpeg?.type === "image/jpeg") resolve(jpeg);
      else reject(new Error("Could not save the photo as a JPEG."));
    }, "image/jpeg", quality);
  }));
}
