import { sanitizeForJson } from "@/server/json-safe";

export const COMPRESSED_CONTAINER = "compressedimages";
export const THUMBNAIL_CONTAINER = "thumbnailimages";

const URL_FIELDS = ["compressedUrl", "thumbnailUrl", "url", "blobUrl"] as const;

function storageAccountName(): string {
  const account = (process.env.AZURE_STORAGE_ACCOUNT || "").trim();
  if (account) return account;
  const conn = (
    process.env.AZURE_STORAGE_CONNECTION_STRING ||
    process.env.AzureWebJobsStorage ||
    ""
  ).trim();
  const match = /AccountName=([^;]+)/i.exec(conn);
  return match?.[1]?.trim() || "";
}

export function sharedSasToken(): string {
  const raw = (process.env.SAS_TOKEN || "").trim();
  if (!raw) return "";
  return raw.startsWith("?") ? raw : `?${raw}`;
}

export function compressedBlobName(sourceName: string): string {
  const name = sourceName.trim();
  if (name.toLowerCase().endsWith(".heic")) {
    return `${name.slice(0, -5)}.webp`;
  }
  return name;
}

export function blobBasename(entity: Record<string, unknown>): string | null {
  for (const key of ["filename", "imageName", "RowKey", "rowKey"]) {
    const value = entity[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function blobUrl(container: string, sourceName: string): string | null {
  const account = storageAccountName();
  const sas = sharedSasToken();
  if (!account || !sas || !sourceName) {
    if (sourceName && (!account || !sas)) {
      console.warn(
        "Cannot build image URL: missing AZURE_STORAGE_ACCOUNT and/or SAS_TOKEN.",
      );
    }
    return null;
  }
  const blob = compressedBlobName(sourceName);
  const encoded = blob
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `https://${account}.blob.core.windows.net/${container}/${encoded}${sas}`;
}

export function compressedImageUrl(sourceName: string): string | null {
  return blobUrl(COMPRESSED_CONTAINER, sourceName);
}

export function thumbnailImageUrl(sourceName: string): string | null {
  return blobUrl(THUMBNAIL_CONTAINER, sourceName);
}

export function slimImageItem(
  entity: Record<string, unknown>,
): Record<string, unknown> {
  const record = sanitizeForJson({ ...entity });
  for (const key of URL_FIELDS) {
    delete record[key];
  }
  const basename = blobBasename(record);
  if (basename) {
    record.blobName = compressedBlobName(basename);
  }
  return record;
}

export function enrichImageUrls(
  entity: Record<string, unknown>,
): Record<string, unknown> {
  const record = sanitizeForJson({ ...entity });
  const basename = blobBasename(record);
  if (!basename) return record;

  const compressed = compressedImageUrl(basename);
  const thumbnail = thumbnailImageUrl(basename);
  if (compressed) {
    record.compressedUrl = compressed;
    record.url = compressed;
    record.blobUrl = compressed;
  }
  if (thumbnail) {
    record.thumbnailUrl = thumbnail;
  }
  return record;
}
