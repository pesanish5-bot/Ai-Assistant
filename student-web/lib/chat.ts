export const MAX_MESSAGE_LENGTH = 4000;
export const MAX_REPLY_LENGTH = 16000;
export const MAX_TURNS = 25;
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export type PhotoType = typeof PHOTO_TYPES[number];

export type Message = {
  role: "user" | "assistant";
  text: string;
  photo?: { mimeType: PhotoType; data: string };
};

export function acceptsPhotoType(type: string): type is PhotoType {
  return PHOTO_TYPES.some((allowed) => allowed === type);
}
