import axios, { type AxiosInstance } from "axios";
import type {
  AlbumContentsResponse,
  AlbumRecord,
  AlbumTreeResponse,
  FiltersResponse,
  PaginatedParams,
  PaginatedResponse,
} from "@/lib/api/types";
import {
  parseFilterCatalog,
  type FilterCatalog,
  type SelectedFilters,
} from "@/lib/filters";
import { parseReturnTextBody } from "@/lib/journal-hierarchy";
import { normalizePaginatedResponse } from "@/lib/pagination";

/** Browser Axios client → in-process Next.js API at /api/functions. */
export const api: AxiosInstance = axios.create({
  baseURL: "/api/functions",
  headers: { Accept: "application/json" },
  timeout: 60_000,
});

const LOCATION_KEYS = [
  "country",
  "state",
  "country2",
  "city",
  "area",
  "neighborhood",
] as const;

/**
 * Serialize paginated params for `/main/paginated`:
 * location multi-select as repeated keys (also accepts comma-separated server-side).
 * OR within level, AND across levels. No `sortOrder` (RowKey / oldest-first).
 */
export function buildPaginatedSearchParams(
  params: PaginatedParams,
): URLSearchParams {
  const qs = new URLSearchParams();
  qs.set("page", String(params.page ?? 1));
  qs.set("limit", String(params.limit ?? 50));
  if (params.searchQuery) qs.set("searchQuery", params.searchQuery);
  if (params.startDate != null) qs.set("startDate", String(params.startDate));
  if (params.endDate != null) qs.set("endDate", String(params.endDate));
  // Debug passthrough to bypass the in-process RAM cache (skipCache=1 / true).
  if (params.skipCache != null && params.skipCache !== false && params.skipCache !== "") {
    const v = params.skipCache;
    qs.set(
      "skipCache",
      v === true || v === 1 || v === "1" || String(v).toLowerCase() === "true"
        ? "1"
        : String(v),
    );
  }

  for (const key of LOCATION_KEYS) {
    const raw = params[key];
    if (raw == null || raw === "") continue;
    const values = Array.isArray(raw)
      ? raw
      : String(raw)
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
    for (const v of values) qs.append(key, v);
  }

  // Tags: always append when selected (alongside location XOR date).
  if (params.tag != null && params.tag !== "") {
    const tags = Array.isArray(params.tag)
      ? params.tag
      : String(params.tag)
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
    for (const t of tags) qs.append("tag", t);
  }
  return qs;
}

export async function fetchFilters(): Promise<FiltersResponse> {
  const { data } = await api.get<FiltersResponse>("/main/utils/getFilters");
  return data;
}

/**
 * Cascade options for lower levels given current location multi-select.
 * GET /main/utils/cascadeFilters?country=Spain&city=Madrid…
 * → { state?: string[], country2?: string[], city?: string[], … }
 * (descendants under selected parents; OR within level).
 * Returns null if the endpoint is unavailable (404) so UI can fall back to bundles.
 */
export async function fetchCascadeFilters(
  selected: SelectedFilters,
): Promise<FilterCatalog | null> {
  const qs = new URLSearchParams();
  for (const key of LOCATION_KEYS) {
    const values = selected[key];
    if (!values?.length) continue;
    for (const v of values) qs.append(key, v);
  }
  if ([...qs.keys()].length === 0) return {};

  try {
    const { data, status } = await api.get<unknown>(
      `/main/utils/cascadeFilters?${qs.toString()}`,
      { validateStatus: (s) => (s >= 200 && s < 300) || s === 404 },
    );
    if (status === 404 || data == null) return null;
    return parseFilterCatalog(data);
  } catch {
    return null;
  }
}

export async function fetchPaginated(
  params: PaginatedParams,
): Promise<PaginatedResponse> {
  const qs = buildPaginatedSearchParams(params);
  const { data } = await api.get<unknown>(`/main/paginated?${qs.toString()}`);
  // Axios leaves a string when Functions returns invalid JSON (e.g. NaN).
  // Normalize once: lenient parse, nested `pagination` → top-level nav fields.
  return normalizePaginatedResponse(data);
}

export function imagesFromPaginated(res: PaginatedResponse) {
  return res.data ?? res.images ?? res.items ?? [];
}

/** Journal paths — Functions PR #5 contract. */
export async function journalReturnList(): Promise<unknown> {
  const { data } = await api.get<unknown>("/journal/returnList");
  return data;
}

/**
 * GET /journal/returnText?foldername&name → [text, images] or 204.
 */
export async function journalReturnText(params: {
  foldername: string;
  name: string;
}): Promise<{ text: string; images: string[]; empty: boolean }> {
  const { data, status } = await api.get<unknown>("/journal/returnText", {
    params: { foldername: params.foldername, name: params.name },
    validateStatus: (s) => (s >= 200 && s < 300) || s === 204,
  });
  if (status === 204 || data == null || data === "") {
    return { text: "", images: [], empty: true };
  }
  const parsed = parseReturnTextBody(data);
  return { ...parsed, empty: false };
}

export async function journalEditStory(payload: {
  foldername: string;
  name: string;
  data: string;
}): Promise<unknown> {
  const { data } = await api.post("/journal/editStory", payload);
  return data;
}

export async function journalAddName(payload: {
  name: string;
  folder?: string;
  foldername?: string;
}): Promise<unknown> {
  const { data } = await api.post("/journal/addname", {
    name: payload.name,
    folder: payload.foldername ?? payload.folder,
    foldername: payload.foldername ?? payload.folder,
  });
  return data;
}

export async function journalDeleteName(payload: {
  name: string;
  foldername?: string;
}): Promise<unknown> {
  const { data } = await api.post("/journal/deleteName", payload);
  return data;
}

export async function journalMakeFolder(payload: {
  folder: string;
}): Promise<unknown> {
  const { data } = await api.post("/journal/makefolder", payload);
  return data;
}

export async function journalAddImages(payload: {
  name: string;
  images: string[];
}): Promise<unknown> {
  const { data } = await api.post("/journal/addImages", payload);
  return data;
}

export async function journalRemoveImages(payload: {
  name: string;
  images: string[];
}): Promise<unknown> {
  const { data } = await api.post("/journal/removeImages", payload);
  return data;
}

export async function fetchAlbumTree(): Promise<AlbumTreeResponse> {
  const { data } = await api.get<AlbumTreeResponse>("/albums/tree");
  return data;
}

export async function fetchAlbumContents(params: {
  albumId?: string;
  page?: number;
  limit?: number;
}): Promise<AlbumContentsResponse> {
  const { data } = await api.get<AlbumContentsResponse>("/albums/contents", {
    params: {
      albumId: params.albumId || "root",
      page: params.page ?? 1,
      limit: params.limit ?? 50,
    },
  });
  return data;
}

export async function createAlbum(payload: {
  name: string;
  parentId?: string;
}): Promise<{ album: AlbumRecord }> {
  const { data } = await api.post<{ album: AlbumRecord }>(
    "/albums/create",
    payload,
  );
  return data;
}

export async function addImagesToAlbum(payload: {
  albumId: string;
  images: string[];
}): Promise<{ added: string[]; skipped: string[]; missing: string[] }> {
  const { data } = await api.post<{
    added: string[];
    skipped: string[];
    missing: string[];
  }>("/albums/addImages", payload);
  return data;
}

export async function removeImagesFromAlbum(payload: {
  albumId: string;
  images: string[];
}): Promise<{ removed: string[] }> {
  const { data } = await api.post<{ removed: string[] }>(
    "/albums/removeImages",
    payload,
  );
  return data;
}

export async function deleteAlbum(payload: {
  albumId: string;
}): Promise<{ deletedAlbumIds: string[] }> {
  const { data } = await api.post<{ deletedAlbumIds: string[] }>(
    "/albums/delete",
    payload,
  );
  return data;
}
