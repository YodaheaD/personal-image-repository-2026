import { NextRequest, NextResponse } from "next/server";
import {
  AlbumError,
  addImagesToAlbum,
  createAlbum,
  deleteAlbum,
  getAlbumContents,
  getAlbumTree,
  removeImagesFromAlbum,
} from "@/server/albums";
import { jsonResponse, parseSkipCache, qp, readJsonBody } from "@/server/http";
import { sharedSasToken } from "@/server/image-urls";
import { StorageNotConfiguredError } from "@/server/storage";

function storageError(err: unknown): NextResponse {
  if (err instanceof StorageNotConfiguredError) {
    return jsonResponse(
      { error: "Storage is not configured.", details: err.message },
      500,
    );
  }
  if (err instanceof AlbumError) {
    return jsonResponse({ error: err.message }, err.status);
  }
  console.error("Storage error in album route", err);
  return jsonResponse({ error: "Internal server error" }, 500);
}

async function bodyRecord(req: NextRequest): Promise<Record<string, unknown>> {
  const body = await readJsonBody(req);
  if (body && typeof body === "object" && !Array.isArray(body)) {
    return body as Record<string, unknown>;
  }
  return {};
}

export async function handleAlbumTree(req: NextRequest): Promise<NextResponse> {
  try {
    const skipCache = parseSkipCache(qp(req, "skipCache"));
    return jsonResponse({ albums: await getAlbumTree(skipCache) });
  } catch (err) {
    return storageError(err);
  }
}

export async function handleAlbumContents(
  req: NextRequest,
): Promise<NextResponse> {
  const pageRaw = qp(req, "page") || "1";
  const limitRaw = qp(req, "limit") || "50";
  const page = Number(pageRaw);
  const limit = Number(limitRaw);
  if (!Number.isInteger(page) || !Number.isInteger(limit)) {
    return jsonResponse(
      {
        error: "Invalid page or limit parameter. Must be numbers.",
        received: { page: pageRaw, limit: limitRaw },
      },
      400,
    );
  }

  try {
    const skipCache = parseSkipCache(qp(req, "skipCache"));
    const result = await getAlbumContents({
      albumId: qp(req, "albumId"),
      page,
      limit,
      skipCache,
    });
    return jsonResponse({
      ...result,
      sasToken: sharedSasToken(),
    });
  } catch (err) {
    return storageError(err);
  }
}

export async function handleAlbumCreate(req: NextRequest): Promise<NextResponse> {
  const body = await bodyRecord(req);
  try {
    const album = await createAlbum({
      name: body.name,
      parentId: body.parentId,
    });
    return jsonResponse({ album }, 201);
  } catch (err) {
    return storageError(err);
  }
}

export async function handleAlbumAddImages(
  req: NextRequest,
): Promise<NextResponse> {
  const body = await bodyRecord(req);
  try {
    const result = await addImagesToAlbum({
      albumId: body.albumId,
      images: body.images,
    });
    return jsonResponse(result);
  } catch (err) {
    return storageError(err);
  }
}

export async function handleAlbumRemoveImages(
  req: NextRequest,
): Promise<NextResponse> {
  const body = await bodyRecord(req);
  try {
    const result = await removeImagesFromAlbum({
      albumId: body.albumId,
      images: body.images,
    });
    return jsonResponse(result);
  } catch (err) {
    return storageError(err);
  }
}

export async function handleAlbumDelete(req: NextRequest): Promise<NextResponse> {
  const body = await bodyRecord(req);
  try {
    const result = await deleteAlbum(body.albumId ?? qp(req, "albumId"));
    return jsonResponse(result);
  } catch (err) {
    return storageError(err);
  }
}
