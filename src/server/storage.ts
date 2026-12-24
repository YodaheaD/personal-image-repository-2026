import { TableClient, TableServiceClient } from "@azure/data-tables";
import { BlobServiceClient, ContainerClient } from "@azure/storage-blob";

export class StorageNotConfiguredError extends Error {
  constructor(message = "Missing AZURE_STORAGE_CONNECTION_STRING.") {
    super(message);
    this.name = "StorageNotConfiguredError";
  }
}

export function getStorageConnectionString(): string {
  const dedicated = (process.env.AZURE_STORAGE_CONNECTION_STRING || "").trim();
  if (dedicated) return dedicated;
  const fallback = (process.env.AzureWebJobsStorage || "").trim();
  if (fallback) return fallback;
  throw new StorageNotConfiguredError(
    "Missing AZURE_STORAGE_CONNECTION_STRING (or AzureWebJobsStorage).",
  );
}

export function getTableClient(tableName: string): TableClient {
  return TableClient.fromConnectionString(getStorageConnectionString(), tableName);
}

export function getTableService(): TableServiceClient {
  return TableServiceClient.fromConnectionString(getStorageConnectionString());
}

export function getBlobService(): BlobServiceClient {
  return BlobServiceClient.fromConnectionString(getStorageConnectionString());
}

export function getContainerClient(containerName: string): ContainerClient {
  return getBlobService().getContainerClient(containerName);
}

export function isAzureError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = (err as { name?: string }).name || "";
  const code = (err as { code?: string }).code || "";
  return (
    name === "RestError" ||
    Boolean(code) ||
    name.includes("Azure") ||
    name === "StorageNotConfiguredError"
  );
}
