import sharp from "sharp";
import { compressedImages, thumbnailImages } from "@/server/blob-store";
import { compressedBlobName } from "@/server/image-urls";

export const THUMB_MAX_EDGE = 400;
export const WEBP_QUALITY = 75;
export const CACHE_CONTROL = "public, max-age=31536000, immutable";
export const MAX_ENSURE_PER_REQUEST = 20;

export async function makeThumbnailWebp(
  data: Buffer,
  maxEdge = THUMB_MAX_EDGE,
  quality = WEBP_QUALITY,
): Promise<Buffer> {
  return sharp(data)
    .rotate()
    .resize({
      width: maxEdge,
      height: maxEdge,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality })
    .toBuffer();
}

export function parseEnsureNames(body: unknown): string[] | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const names = (body as { names?: unknown }).names;
  if (!Array.isArray(names)) return null;
  return names.filter((n): n is string => typeof n === "string");
}

export async function ensureThumbnails(
  names: string[],
  maxEnsure = MAX_ENSURE_PER_REQUEST,
): Promise<{ created: string[]; skipped: string[]; failed: string[] }> {
  const created: string[] = [];
  const skipped: string[] = [];
  const failed: string[] = [];
  const seen = new Set<string>();
  const work: string[] = [];

  for (const raw of names) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    const blob = compressedBlobName(raw);
    if (seen.has(blob)) continue;
    seen.add(blob);
    work.push(blob);
    if (work.length >= maxEnsure) break;
  }

  for (const blob of work) {
    try {
      if (await thumbnailImages.exists(blob)) {
        skipped.push(blob);
        continue;
      }
      const source = await compressedImages.download(blob);
      const thumb = await makeThumbnailWebp(source);
      await thumbnailImages.uploadBuffer(blob, thumb, {
        contentType: "image/webp",
        cacheControl: CACHE_CONTROL,
      });
      created.push(blob);
    } catch (err) {
      console.error(`Failed to ensure thumbnail for ${blob}`, err);
      failed.push(blob);
    }
  }

  return { created, skipped, failed };
}
