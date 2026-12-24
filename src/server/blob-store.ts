import { BlobHTTPHeaders } from "@azure/storage-blob";
import { getContainerClient } from "@/server/storage";

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export class BlobStore {
  constructor(public readonly containerName: string) {}

  private blobClient(name: string) {
    return getContainerClient(this.containerName).getBlobClient(name);
  }

  private blockBlobClient(name: string) {
    return getContainerClient(this.containerName).getBlockBlobClient(name);
  }

  private async retry<T>(operation: () => Promise<T>, maxRetries = 3): Promise<T> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
      try {
        return await operation();
      } catch (err) {
        lastError = err;
        if (attempt === maxRetries) break;
        const delay = 2 ** attempt * 1000;
        console.warn(
          `Blob retry ${attempt}/${maxRetries} for container=${this.containerName} after ${delay}ms`,
          err,
        );
        await sleep(delay);
      }
    }
    throw lastError;
  }

  exists(name: string): Promise<boolean> {
    return this.retry(() => this.blobClient(name).exists());
  }

  download(name: string): Promise<Buffer> {
    return this.retry(async () => {
      const downloader = await this.blobClient(name).download();
      const body = downloader.readableStreamBody;
      if (!body) {
        const buf = await this.blobClient(name).downloadToBuffer();
        return buf;
      }
      const chunks: Buffer[] = [];
      for await (const chunk of body) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      return Buffer.concat(chunks);
    });
  }

  uploadBuffer(
    name: string,
    buffer: Buffer | Uint8Array | string,
    options?: { contentType?: string; cacheControl?: string },
  ): Promise<void> {
    return this.retry(async () => {
      let contentType = options?.contentType;
      let cacheControl = options?.cacheControl;
      if (!contentType) {
        if (this.containerName === "journal") contentType = "text/plain";
        else if (
          this.containerName === "compressiontable" ||
          this.containerName === "compressedimages" ||
          this.containerName === "thumbnailimages"
        ) {
          contentType = "image/webp";
        }
      }
      if (!cacheControl && this.containerName === "thumbnailimages") {
        cacheControl = "public, max-age=31536000, immutable";
      }
      const data = typeof buffer === "string" ? Buffer.from(buffer) : Buffer.from(buffer);
      const headers: BlobHTTPHeaders = {};
      if (contentType) headers.blobContentType = contentType;
      if (cacheControl) headers.blobCacheControl = cacheControl;
      await this.blockBlobClient(name).uploadData(data, {
        blobHTTPHeaders: Object.keys(headers).length ? headers : undefined,
      });
    });
  }

  deleteBlob(name: string): Promise<void> {
    return this.retry(async () => {
      await this.blobClient(name).delete();
    });
  }
}

export const journalBucket = new BlobStore("journal");
export const compressedImages = new BlobStore("compressedimages");
export const thumbnailImages = new BlobStore("thumbnailimages");
