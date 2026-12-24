import { afterEach, describe, expect, it } from "vitest";
import {
  compressedBlobName,
  compressedImageUrl,
  enrichImageUrls,
  sharedSasToken,
  slimImageItem,
  thumbnailImageUrl,
} from "@/server/image-urls";

const ORIGINAL = {
  SAS_TOKEN: process.env.SAS_TOKEN,
  AZURE_STORAGE_ACCOUNT: process.env.AZURE_STORAGE_ACCOUNT,
  AZURE_STORAGE_CONNECTION_STRING: process.env.AZURE_STORAGE_CONNECTION_STRING,
  AzureWebJobsStorage: process.env.AzureWebJobsStorage,
};

afterEach(() => {
  for (const [key, value] of Object.entries(ORIGINAL)) {
    if (value == null) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("image urls", () => {
  it("maps HEIC names to webp blobs", () => {
    expect(compressedBlobName("2020-08-29_16-24-28_680.HEIC")).toBe(
      "2020-08-29_16-24-28_680.webp",
    );
    expect(compressedBlobName("photo.heic")).toBe("photo.webp");
    expect(compressedBlobName("already.webp")).toBe("already.webp");
  });

  it("normalizes a leading question mark on the SAS token", () => {
    process.env.SAS_TOKEN = "?sv=2024-01-01&sig=abc";
    expect(sharedSasToken()).toBe("?sv=2024-01-01&sig=abc");
    process.env.SAS_TOKEN = "sv=2024-01-01&sig=abc";
    expect(sharedSasToken()).toBe("?sv=2024-01-01&sig=abc");
    delete process.env.SAS_TOKEN;
    expect(sharedSasToken()).toBe("");
  });

  it("appends the shared SAS token to compressed URLs", () => {
    process.env.AZURE_STORAGE_ACCOUNT = "imagerepostorage";
    process.env.SAS_TOKEN = "?sv=2024-01-01&sig=shared";
    const url = compressedImageUrl("trip/photo.HEIC");
    expect(url).toBe(
      "https://imagerepostorage.blob.core.windows.net/compressedimages/trip/photo.webp?sv=2024-01-01&sig=shared",
    );
    expect(url?.toLowerCase()).not.toContain(".heic");
  });

  it("builds thumbnail URLs in the thumbnailimages container", () => {
    process.env.AZURE_STORAGE_ACCOUNT = "imagerepostorage";
    process.env.SAS_TOKEN = "?sv=2024-01-01&sig=shared";
    expect(thumbnailImageUrl("2018-07-06_10-43-08_027.webp")).toBe(
      "https://imagerepostorage.blob.core.windows.net/thumbnailimages/2018-07-06_10-43-08_027.webp?sv=2024-01-01&sig=shared",
    );
  });

  it("infers the account name from the connection string", () => {
    delete process.env.AZURE_STORAGE_ACCOUNT;
    process.env.AZURE_STORAGE_CONNECTION_STRING =
      "DefaultEndpointsProtocol=https;AccountName=imagerepostorage;AccountKey=dGVzdGtleQ==;EndpointSuffix=core.windows.net";
    process.env.SAS_TOKEN = "sig=fromenv";
    expect(compressedImageUrl("a.HEIC")).toBe(
      "https://imagerepostorage.blob.core.windows.net/compressedimages/a.webp?sig=fromenv",
    );
  });

  it("slims rows to blobName without SAS URLs", () => {
    const row = slimImageItem({
      RowKey: "a.HEIC",
      filename: "a.HEIC",
      country: "Japan",
      compressedUrl: "https://example/should-drop",
      thumbnailUrl: "https://example/should-drop-too",
      url: "drop",
      blobUrl: "drop",
    });
    expect(row.blobName).toBe("a.webp");
    expect(row.country).toBe("Japan");
    expect(row.compressedUrl).toBeUndefined();
    expect(row.thumbnailUrl).toBeUndefined();
    expect(row.url).toBeUndefined();
    expect(row.blobUrl).toBeUndefined();
    expect(row.sasToken).toBeUndefined();
  });

  it("enriches distinct compressed and thumbnail URLs", () => {
    process.env.AZURE_STORAGE_ACCOUNT = "imagerepostorage";
    process.env.SAS_TOKEN = "?sig=x";
    const row = enrichImageUrls({
      RowKey: "a.HEIC",
      filename: "a.HEIC",
      country: "Japan",
    });
    expect(String(row.compressedUrl)).toMatch(/\/compressedimages\/a\.webp\?sig=x$/);
    expect(String(row.thumbnailUrl)).toMatch(/\/thumbnailimages\/a\.webp\?sig=x$/);
    expect(row.thumbnailUrl).not.toBe(row.compressedUrl);
    expect(row.url).toBe(row.compressedUrl);
  });

  it("returns null when SAS or account is missing", () => {
    process.env.AZURE_STORAGE_ACCOUNT = "imagerepostorage";
    delete process.env.SAS_TOKEN;
    expect(compressedImageUrl("a.HEIC")).toBeNull();
    expect(thumbnailImageUrl("a.HEIC")).toBeNull();

    process.env.SAS_TOKEN = "?sig=x";
    delete process.env.AZURE_STORAGE_ACCOUNT;
    delete process.env.AZURE_STORAGE_CONNECTION_STRING;
    delete process.env.AzureWebJobsStorage;
    expect(compressedImageUrl("a.HEIC")).toBeNull();
    expect(thumbnailImageUrl("a.HEIC")).toBeNull();
  });
});
