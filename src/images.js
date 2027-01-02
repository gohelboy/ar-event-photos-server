import sharp from "sharp";
import { httpError } from "./errors.js";

const PHOTO_EDGE = 2048;
const THUMB_EDGE = 480;

// Re-encoding turns the photo upright and drops hidden data such as location.
export async function savePhoto(source, photoFile, thumbFile) {
  try {
    const upright = await sharp(source, { failOn: "error" })
      .rotate()
      .flatten({ background: "#ffffff" })
      .resize(PHOTO_EDGE, PHOTO_EDGE, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 88, mozjpeg: true })
      .toFile(photoFile);
    await saveThumb(photoFile, thumbFile);
    return { width: upright.width, height: upright.height };
  } catch {
    throw httpError(400, "This photo could not be read. Use a JPG, PNG, or WebP file.");
  }
}

export function saveThumb(photoFile, thumbFile) {
  return sharp(photoFile)
    .rotate()
    .resize(THUMB_EDGE, THUMB_EDGE, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 78 })
    .toFile(thumbFile);
}

// Chat apps skip large preview pictures, so this one is small, and a JPG.
export function previewImage(photoFile) {
  return sharp(photoFile).resize(1000, 1000, { fit: "inside" }).jpeg({ quality: 76 }).toBuffer();
}
