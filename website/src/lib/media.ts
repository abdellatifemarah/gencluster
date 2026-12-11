import "server-only";
import sharp from "sharp";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ALLOWED = new Set(["jpeg", "png", "webp"]);

export type ProcessedImage = { data: Buffer; width: number; height: number; contentType: "image/webp" };

/**
 * Validates an uploaded image by its actual content (not its file name or declared
 * type) and re-encodes it to WebP. Re-encoding drops EXIF, GPS position, ICC and every
 * other embedded metadata block; orientation is applied to the pixels first.
 * Returns null for anything that is not a JPEG, PNG or WebP within the size limits.
 */
export async function processImageUpload(input: Uint8Array): Promise<ProcessedImage | null> {
  if (input.byteLength === 0 || input.byteLength > MAX_UPLOAD_BYTES) return null;
  try {
    const image = sharp(input, { limitInputPixels: 40_000_000, failOn: "error", animated: false });
    const meta = await image.metadata();
    if (!meta.format || !ALLOWED.has(meta.format)) return null;
    const { data, info } = await image
      .rotate()
      .resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 84 })
      .toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height, contentType: "image/webp" };
  } catch {
    return null;
  }
}
