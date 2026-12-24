import { RestError } from "@azure/data-tables";
import {
  getAlbumImagesSnapshot,
  getAlbumsSnapshot,
  getMainDataSnapshot,
  invalidateAlbums,
} from "@/server/cache";
import { partitionKeyOf, rowKeyOf, type Entity } from "@/server/entity";
import { compressedBlobName, slimImageItem } from "@/server/image-urls";
import { getMainEntity } from "@/server/image-tags";
import { prepareEntity } from "@/server/query";
import { getTableClient, getTableService } from "@/server/storage";

export const ALBUMS_TABLE = "albums";
export const ALBUM_IMAGES_TABLE = "albumImages";
export const ALBUM_PARTITION = "album";
export const ROOT_PARENT = "root";
export const MAX_ALBUM_NAME = 120;
export const DEFAULT_ALBUM_PAGE_LIMIT = 50;
export const MAX_ALBUM_PAGE_LIMIT = 100;

export type AlbumRecord = {
  id: string;
  name: string;
  parentId: string;
  createdAt: string;
  updatedAt: string;
  coverImage: string | null;
};

export type AlbumImageRecord = {
  albumId: string;
  imageName: string;
  addedAt: string;
};

export type AlbumTreeNode = {
  id: string;
  name: string;
  parentId: string;
  childCount: number;
  photoCount: number;
  coverBlobName: string | null;
  children: AlbumTreeNode[];
};

export type AlbumPathItem = {
  id: string;
  name: string;
};

export class AlbumError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "AlbumError";
    this.status = status;
  }
}

let tablesReady: Promise<void> | null = null;

function isAlreadyExists(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const status = (err as { statusCode?: number }).statusCode;
  const code = String((err as { code?: string }).code || "");
  return status === 409 || code === "TableAlreadyExists";
}

function isNotFound(err: unknown): boolean {
  if (err instanceof RestError && err.statusCode === 404) return true;
  if (!err || typeof err !== "object") return false;
  return (err as { statusCode?: number }).statusCode === 404;
}

export async function ensureAlbumTables(): Promise<void> {
  if (!tablesReady) {
    tablesReady = (async () => {
      const service = getTableService();
      for (const name of [ALBUMS_TABLE, ALBUM_IMAGES_TABLE]) {
        try {
          await service.createTable(name);
        } catch (err) {
          if (!isAlreadyExists(err)) throw err;
        }
      }
    })().catch((err) => {
      tablesReady = null;
      throw err;
    });
  }
  await tablesReady;
}

function asIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string" && value.trim()) return value.trim();
  return "";
}

export function parseAlbum(entity: Entity): AlbumRecord | null {
  const id = rowKeyOf(entity);
  const name = String(entity.name ?? "").trim();
  if (!id || !name) return null;
  const parentRaw = String(entity.parentId ?? ROOT_PARENT).trim();
  return {
    id,
    name,
    parentId: parentRaw || ROOT_PARENT,
    createdAt: asIso(entity.createdAt),
    updatedAt: asIso(entity.updatedAt),
    coverImage: String(entity.coverImage ?? "").trim() || null,
  };
}

export function parseAlbumImage(entity: Entity): AlbumImageRecord | null {
  const albumId = partitionKeyOf(entity);
  const imageName = rowKeyOf(entity) || String(entity.imageName ?? "").trim();
  if (!albumId || !imageName) return null;
  return {
    albumId,
    imageName,
    addedAt: asIso(entity.addedAt),
  };
}

export function normalizeParentId(parentId: unknown): string {
  const value = String(parentId ?? "").trim();
  if (!value || value.toLowerCase() === ROOT_PARENT) return ROOT_PARENT;
  return value;
}

export function normalizeAlbumName(name: unknown): string {
  return String(name ?? "").trim();
}

export function coverBlobNameOf(coverImage: string | null | undefined): string | null {
  const name = String(coverImage ?? "").trim();
  if (!name) return null;
  return compressedBlobName(name);
}

export function albumsById(albums: AlbumRecord[]): Map<string, AlbumRecord> {
  return new Map(albums.map((album) => [album.id, album]));
}

export function childrenOf(
  albums: AlbumRecord[],
  parentId: string,
): AlbumRecord[] {
  return albums
    .filter((album) => album.parentId === parentId)
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export function photoCountsByAlbum(
  images: AlbumImageRecord[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const image of images) {
    counts.set(image.albumId, (counts.get(image.albumId) ?? 0) + 1);
  }
  return counts;
}

export function imagesInAlbum(
  images: AlbumImageRecord[],
  albumId: string,
): AlbumImageRecord[] {
  return images
    .filter((image) => image.albumId === albumId)
    .sort(
      (a, b) =>
        a.addedAt.localeCompare(b.addedAt) ||
        a.imageName.localeCompare(b.imageName),
    );
}

/** Walk parents; true if `albumId` is `ancestorId` or nested under it. */
export function isSelfOrDescendant(
  albums: AlbumRecord[],
  albumId: string,
  ancestorId: string,
): boolean {
  if (albumId === ancestorId) return true;
  const byId = albumsById(albums);
  const seen = new Set<string>();
  let current = byId.get(albumId);
  while (current) {
    if (seen.has(current.id)) return false;
    seen.add(current.id);
    if (current.parentId === ancestorId) return true;
    if (current.parentId === ROOT_PARENT) return false;
    current = byId.get(current.parentId);
  }
  return false;
}

export function parentChainHasCycle(
  albums: AlbumRecord[],
  parentId: string,
): boolean {
  if (parentId === ROOT_PARENT) return false;
  const byId = albumsById(albums);
  const seen = new Set<string>();
  let current = byId.get(parentId);
  while (current) {
    if (seen.has(current.id)) return true;
    seen.add(current.id);
    if (current.parentId === ROOT_PARENT) return false;
    current = byId.get(current.parentId);
  }
  return false;
}

export function collectDescendantIds(
  albums: AlbumRecord[],
  albumId: string,
): string[] {
  const ids: string[] = [];
  const stack = [albumId];
  const seen = new Set<string>();
  while (stack.length) {
    const current = stack.pop()!;
    if (seen.has(current)) continue;
    seen.add(current);
    ids.push(current);
    for (const child of childrenOf(albums, current)) {
      stack.push(child.id);
    }
  }
  return ids;
}

export function breadcrumbPath(
  albums: AlbumRecord[],
  albumId: string,
): AlbumPathItem[] {
  const path: AlbumPathItem[] = [{ id: ROOT_PARENT, name: "Albums" }];
  if (!albumId || albumId === ROOT_PARENT) return path;
  const byId = albumsById(albums);
  const chain: AlbumPathItem[] = [];
  const seen = new Set<string>();
  let current = byId.get(albumId);
  while (current) {
    if (seen.has(current.id)) break;
    seen.add(current.id);
    chain.push({ id: current.id, name: current.name });
    if (current.parentId === ROOT_PARENT) break;
    current = byId.get(current.parentId);
  }
  chain.reverse();
  return path.concat(chain);
}

export function buildAlbumTree(
  albums: AlbumRecord[],
  photoCounts: Map<string, number>,
  parentId = ROOT_PARENT,
  trail: Set<string> = new Set(),
): AlbumTreeNode[] {
  return childrenOf(albums, parentId).map((album) => {
    if (trail.has(album.id)) {
      return {
        id: album.id,
        name: album.name,
        parentId: album.parentId,
        childCount: 0,
        photoCount: photoCounts.get(album.id) ?? 0,
        coverBlobName: coverBlobNameOf(album.coverImage),
        children: [],
      };
    }
    const nextTrail = new Set(trail);
    nextTrail.add(album.id);
    const children = buildAlbumTree(albums, photoCounts, album.id, nextTrail);
    return {
      id: album.id,
      name: album.name,
      parentId: album.parentId,
      childCount: children.length,
      photoCount: photoCounts.get(album.id) ?? 0,
      coverBlobName: coverBlobNameOf(album.coverImage),
      children,
    };
  });
}

export function albumTile(album: AlbumRecord, albums: AlbumRecord[], photoCounts: Map<string, number>) {
  return {
    id: album.id,
    name: album.name,
    parentId: album.parentId,
    childCount: childrenOf(albums, album.id).length,
    photoCount: photoCounts.get(album.id) ?? 0,
    coverBlobName: coverBlobNameOf(album.coverImage),
  };
}

export function paginateList<T>(
  items: T[],
  page: number,
  limit: number,
): {
  pageItems: T[];
  pagination: {
    currentPage: number;
    itemsPerPage: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
  };
} {
  const safePage = Math.max(page, 1);
  const safeLimit = Math.max(limit, 0);
  const skip = (safePage - 1) * safeLimit;
  const pageItems = safeLimit === 0 ? [] : items.slice(skip, skip + safeLimit);
  return {
    pageItems,
    pagination: {
      currentPage: safePage,
      itemsPerPage: safeLimit,
      hasNextPage: skip + safeLimit < items.length,
      hasPreviousPage: safePage > 1,
    },
  };
}

export function resolveLibraryImageName(
  requested: string,
  libraryKeys: Iterable<string>,
): string | null {
  const wanted = requested.trim();
  if (!wanted) return null;
  const keys = [...libraryKeys];
  if (keys.includes(wanted)) return wanted;
  const lower = wanted.toLowerCase();
  const exactIgnoreCase = keys.find((key) => key.toLowerCase() === lower);
  if (exactIgnoreCase) return exactIgnoreCase;

  const stem = wanted.replace(/\.(heic|webp)$/i, "").toLowerCase();
  const stemHits = keys.filter(
    (key) => key.replace(/\.(heic|webp)$/i, "").toLowerCase() === stem,
  );
  return stemHits.length === 1 ? stemHits[0] : null;
}

export function membershipKey(albumId: string, imageName: string): string {
  return `${albumId}\t${imageName}`;
}

export function splitNewMemberships(
  existing: Iterable<string>,
  albumId: string,
  imageNames: string[],
): { added: string[]; skipped: string[] } {
  const have = new Set(existing);
  const added: string[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  for (const imageName of imageNames) {
    if (seen.has(imageName)) {
      skipped.push(imageName);
      continue;
    }
    seen.add(imageName);
    if (have.has(membershipKey(albumId, imageName))) skipped.push(imageName);
    else added.push(imageName);
  }
  return { added, skipped };
}

async function loadAlbums(skipCache = false): Promise<AlbumRecord[]> {
  await ensureAlbumTables();
  const rows = await getAlbumsSnapshot(skipCache);
  return rows.map(parseAlbum).filter((row): row is AlbumRecord => Boolean(row));
}

async function loadAlbumImages(skipCache = false): Promise<AlbumImageRecord[]> {
  await ensureAlbumTables();
  const rows = await getAlbumImagesSnapshot(skipCache);
  return rows
    .map(parseAlbumImage)
    .filter((row): row is AlbumImageRecord => Boolean(row));
}

async function libraryKeys(): Promise<string[]> {
  const snapshot = await getMainDataSnapshot(false);
  if (snapshot) {
    return snapshot.map((row) => rowKeyOf(row)).filter(Boolean);
  }
  const client = getTableClient("mainData");
  const keys: string[] = [];
  for await (const entity of client.listEntities({
    queryOptions: { select: ["RowKey"] },
  })) {
    const rk = rowKeyOf(entity as Entity);
    if (rk) keys.push(rk);
  }
  return keys;
}

export async function getAlbumTree(skipCache = false): Promise<AlbumTreeNode[]> {
  const [albums, images] = await Promise.all([
    loadAlbums(skipCache),
    loadAlbumImages(skipCache),
  ]);
  return buildAlbumTree(albums, photoCountsByAlbum(images));
}

export async function getAlbumContents(opts: {
  albumId?: string | null;
  page?: number;
  limit?: number;
  skipCache?: boolean;
}): Promise<{
  album: AlbumRecord | null;
  path: AlbumPathItem[];
  albums: ReturnType<typeof albumTile>[];
  data: Record<string, unknown>[];
  pagination: {
    currentPage: number;
    itemsPerPage: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
  };
}> {
  const albumId = normalizeParentId(opts.albumId);
  const page = Math.max(Number(opts.page ?? 1) || 1, 1);
  const limit = Math.min(
    Math.max(Number(opts.limit ?? DEFAULT_ALBUM_PAGE_LIMIT) || DEFAULT_ALBUM_PAGE_LIMIT, 0),
    MAX_ALBUM_PAGE_LIMIT,
  );
  const skipCache = Boolean(opts.skipCache);
  const [albums, images] = await Promise.all([
    loadAlbums(skipCache),
    loadAlbumImages(skipCache),
  ]);
  const photoCounts = photoCountsByAlbum(images);

  let current: AlbumRecord | null = null;
  if (albumId !== ROOT_PARENT) {
    current = albums.find((album) => album.id === albumId) ?? null;
    if (!current) throw new AlbumError("Album not found.", 404);
  }

  const childAlbums = childrenOf(albums, albumId).map((album) =>
    albumTile(album, albums, photoCounts),
  );
  const members =
    albumId === ROOT_PARENT ? [] : imagesInAlbum(images, albumId);
  const { pageItems, pagination } = paginateList(members, page, limit);

  const data: Record<string, unknown>[] = [];
  for (const member of pageItems) {
    const entity = await getMainEntity(member.imageName);
    if (entity) {
      data.push(slimImageItem(prepareEntity(entity)));
    } else {
      data.push(
        slimImageItem({
          RowKey: member.imageName,
          filename: member.imageName,
          imageName: member.imageName,
        }),
      );
    }
  }

  return {
    album: current,
    path: breadcrumbPath(albums, albumId),
    albums: childAlbums,
    data,
    pagination,
  };
}

export async function createAlbum(opts: {
  name: unknown;
  parentId?: unknown;
}): Promise<AlbumRecord> {
  const name = normalizeAlbumName(opts.name);
  if (!name) throw new AlbumError("Please provide an album name.");
  if (name.length > MAX_ALBUM_NAME) {
    throw new AlbumError(`Album name must be ${MAX_ALBUM_NAME} characters or fewer.`);
  }

  const parentId = normalizeParentId(opts.parentId);
  const albums = await loadAlbums(true);
  if (parentId !== ROOT_PARENT) {
    const parent = albums.find((album) => album.id === parentId);
    if (!parent) throw new AlbumError("Parent album not found.", 404);
    if (parentChainHasCycle(albums, parentId)) {
      throw new AlbumError("Parent album hierarchy is invalid.");
    }
  }

  const now = new Date();
  const album: AlbumRecord = {
    id: crypto.randomUUID(),
    name,
    parentId,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    coverImage: null,
  };

  await getTableClient(ALBUMS_TABLE).createEntity({
    partitionKey: ALBUM_PARTITION,
    rowKey: album.id,
    name: album.name,
    parentId: album.parentId,
    createdAt: now,
    updatedAt: now,
    coverImage: "",
  });
  invalidateAlbums();
  return album;
}

export async function addImagesToAlbum(opts: {
  albumId: unknown;
  images: unknown;
}): Promise<{ added: string[]; skipped: string[]; missing: string[] }> {
  const albumId = String(opts.albumId ?? "").trim();
  if (!albumId || albumId === ROOT_PARENT) {
    throw new AlbumError("Please provide an albumId.");
  }
  if (!Array.isArray(opts.images) || opts.images.length === 0) {
    throw new AlbumError("Please provide an images array.");
  }

  const albums = await loadAlbums(true);
  const album = albums.find((row) => row.id === albumId);
  if (!album) throw new AlbumError("Album not found.", 404);

  const requested = opts.images
    .map((value) => String(value ?? "").trim())
    .filter(Boolean);
  if (!requested.length) throw new AlbumError("Please provide an images array.");

  const keys = await libraryKeys();
  const resolved: string[] = [];
  const missing: string[] = [];
  for (const name of requested) {
    const match = resolveLibraryImageName(name, keys);
    if (match) resolved.push(match);
    else missing.push(name);
  }
  if (!resolved.length) {
    throw new AlbumError("None of the images were found in the library.");
  }

  const existingImages = await loadAlbumImages(true);
  const existingKeys = existingImages.map((row) =>
    membershipKey(row.albumId, row.imageName),
  );
  const { added, skipped } = splitNewMemberships(existingKeys, albumId, resolved);

  const client = getTableClient(ALBUM_IMAGES_TABLE);
  const now = new Date();
  for (const imageName of added) {
    try {
      await client.createEntity({
        partitionKey: albumId,
        rowKey: imageName,
        imageName,
        addedAt: now,
      });
    } catch (err) {
      if (!isAlreadyExists(err)) throw err;
      skipped.push(imageName);
    }
  }

  if (!album.coverImage && added.length) {
    await getTableClient(ALBUMS_TABLE).updateEntity(
      {
        partitionKey: ALBUM_PARTITION,
        rowKey: album.id,
        coverImage: added[0],
        updatedAt: now,
      },
      "Merge",
    );
  }

  invalidateAlbums();
  return {
    added: added.filter((name) => !skipped.includes(name)),
    skipped: [...new Set(skipped)],
    missing,
  };
}

export async function removeImagesFromAlbum(opts: {
  albumId: unknown;
  images: unknown;
}): Promise<{ removed: string[] }> {
  const albumId = String(opts.albumId ?? "").trim();
  if (!albumId || albumId === ROOT_PARENT) {
    throw new AlbumError("Please provide an albumId.");
  }
  if (!Array.isArray(opts.images) || opts.images.length === 0) {
    throw new AlbumError("Please provide an images array.");
  }

  const albums = await loadAlbums(true);
  const album = albums.find((row) => row.id === albumId);
  if (!album) throw new AlbumError("Album not found.", 404);

  const keys = await libraryKeys();
  const requested = opts.images
    .map((value) => String(value ?? "").trim())
    .filter(Boolean)
    .map((name) => resolveLibraryImageName(name, keys) ?? name);

  const existing = imagesInAlbum(await loadAlbumImages(true), albumId);
  const existingNames = new Set(existing.map((row) => row.imageName));
  const client = getTableClient(ALBUM_IMAGES_TABLE);
  const removed: string[] = [];
  for (const imageName of requested) {
    if (!existingNames.has(imageName)) continue;
    try {
      await client.deleteEntity(albumId, imageName);
      removed.push(imageName);
    } catch (err) {
      if (!isNotFound(err)) throw err;
    }
  }

  if (album.coverImage && removed.includes(album.coverImage)) {
    const remaining = existing
      .map((row) => row.imageName)
      .filter((name) => !removed.includes(name));
    await getTableClient(ALBUMS_TABLE).updateEntity(
      {
        partitionKey: ALBUM_PARTITION,
        rowKey: album.id,
        coverImage: remaining[0] ?? "",
        updatedAt: new Date(),
      },
      "Merge",
    );
  }

  invalidateAlbums();
  return { removed };
}

export async function deleteAlbum(albumIdRaw: unknown): Promise<{
  deletedAlbumIds: string[];
}> {
  const albumId = String(albumIdRaw ?? "").trim();
  if (!albumId || albumId === ROOT_PARENT) {
    throw new AlbumError("Please provide an albumId.");
  }

  const albums = await loadAlbums(true);
  if (!albums.some((album) => album.id === albumId)) {
    throw new AlbumError("Album not found.", 404);
  }

  const deletedAlbumIds = collectDescendantIds(albums, albumId);
  const images = await loadAlbumImages(true);
  const imageClient = getTableClient(ALBUM_IMAGES_TABLE);
  const albumClient = getTableClient(ALBUMS_TABLE);

  for (const id of deletedAlbumIds) {
    for (const image of imagesInAlbum(images, id)) {
      try {
        await imageClient.deleteEntity(id, image.imageName);
      } catch (err) {
        if (!isNotFound(err)) throw err;
      }
    }
    try {
      await albumClient.deleteEntity(ALBUM_PARTITION, id);
    } catch (err) {
      if (!isNotFound(err)) throw err;
    }
  }

  invalidateAlbums();
  return { deletedAlbumIds };
}
