import { entityToRecord, type Entity } from "@/server/entity";
import { prepareEntity } from "@/server/query";
import { getTableClient } from "@/server/storage";

const DEFAULT_TTL_MS = 10 * 60 * 1000;

type CacheEntry<T> = { value: T; expiresAt: number };

function ttlMs(): number {
  const raw = Number(process.env.CACHE_TTL_MS || DEFAULT_TTL_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_TTL_MS;
}

function fresh<T>(entry: CacheEntry<T> | null | undefined): entry is CacheEntry<T> {
  return Boolean(entry && Date.now() < entry.expiresAt);
}

let mainDataCache: CacheEntry<Entity[]> | null = null;
let mainDataLoad: Promise<Entity[]> | null = null;

let filtersCache: CacheEntry<{
  rows: Entity[];
  catalog: Record<string, string[]>;
  bundles: Record<string, Record<string, string[]>>;
}> | null = null;

const tagCache = new Map<string, CacheEntry<string[]>>();

let journalCache: CacheEntry<Entity[]> | null = null;
let albumsCache: CacheEntry<Entity[]> | null = null;
let albumImagesCache: CacheEntry<Entity[]> | null = null;

async function listAll(tableName: string): Promise<Entity[]> {
  const client = getTableClient(tableName);
  const rows: Entity[] = [];
  for await (const entity of client.listEntities()) {
    rows.push(entityToRecord(entity as Entity));
  }
  return rows;
}

export function invalidateMainData(): void {
  mainDataCache = null;
}

export function invalidateFilters(): void {
  filtersCache = null;
}

export function invalidateJournal(): void {
  journalCache = null;
}

export function invalidateTags(): void {
  tagCache.clear();
}

export function invalidateAlbums(): void {
  albumsCache = null;
  albumImagesCache = null;
}

export async function getMainDataSnapshot(skipCache = false): Promise<Entity[] | null> {
  if (!skipCache && fresh(mainDataCache)) return mainDataCache.value;
  if (!skipCache && mainDataLoad) return mainDataLoad;

  const load = (async () => {
    const rows = (await listAll("mainData")).map((row) => prepareEntity(row));
    rows.sort((a, b) =>
      String(a.RowKey ?? "").localeCompare(String(b.RowKey ?? "")),
    );
    if (!skipCache) {
      mainDataCache = { value: rows, expiresAt: Date.now() + ttlMs() };
    }
    return rows;
  })();

  if (!skipCache) mainDataLoad = load;
  try {
    return await load;
  } catch (err) {
    console.error("Failed to load mainData snapshot", err);
    return null;
  } finally {
    if (mainDataLoad === load) mainDataLoad = null;
  }
}

export function setCachedFilters(payload: {
  rows: Entity[];
  catalog: Record<string, string[]>;
  bundles: Record<string, Record<string, string[]>>;
}): void {
  filtersCache = { value: payload, expiresAt: Date.now() + ttlMs() };
}

export function getCachedFiltersPayload(): {
  rows: Entity[];
  catalog: Record<string, string[]>;
  bundles: Record<string, Record<string, string[]>>;
} | null {
  return fresh(filtersCache) ? filtersCache.value : null;
}

export async function getCachedTagRowKeys(
  tag: string,
  skipCache: boolean,
  loader: () => Promise<string[]>,
): Promise<string[]> {
  const key = tag.toLowerCase();
  if (!skipCache) {
    const hit = tagCache.get(key);
    if (fresh(hit)) return hit.value;
  }
  const keys = await loader();
  if (!skipCache) {
    tagCache.set(key, { value: keys, expiresAt: Date.now() + ttlMs() });
  }
  return keys;
}

export async function getJournalSnapshot(skipCache = false): Promise<Entity[]> {
  if (!skipCache && fresh(journalCache)) return journalCache.value;
  const rows = await listAll("journal");
  if (!skipCache) {
    journalCache = { value: rows, expiresAt: Date.now() + ttlMs() };
  }
  return rows;
}

export async function getAlbumsSnapshot(skipCache = false): Promise<Entity[]> {
  if (!skipCache && fresh(albumsCache)) return albumsCache.value;
  const rows = await listAll("albums");
  if (!skipCache) {
    albumsCache = { value: rows, expiresAt: Date.now() + ttlMs() };
  }
  return rows;
}

export async function getAlbumImagesSnapshot(
  skipCache = false,
): Promise<Entity[]> {
  if (!skipCache && fresh(albumImagesCache)) return albumImagesCache.value;
  const rows = await listAll("albumImages");
  if (!skipCache) {
    albumImagesCache = { value: rows, expiresAt: Date.now() + ttlMs() };
  }
  return rows;
}

export async function listTableEntities(tableName: string): Promise<Entity[]> {
  return listAll(tableName);
}
