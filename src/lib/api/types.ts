/** Location hierarchy for FiltersTable cascade (parent → child). */
export const FILTER_LEVELS = [
  "country",
  "state",
  "country2",
  "city",
  "area",
  "neighborhood",
] as const;

export type FilterLevel = (typeof FILTER_LEVELS)[number];

/** Accordion display order on /images (per redesign). */
export const FILTER_ACCORDION_ORDER: FilterLevel[] = [
  "country",
  "state",
  "city",
  "area",
  "country2",
  "neighborhood",
];

export const FILTER_LEVEL_LABELS: Record<FilterLevel, string> = {
  country: "Country",
  state: "State",
  country2: "Country 2",
  city: "City",
  area: "Area",
  neighborhood: "Neighborhood",
};

export interface FilterRow {
  PartitionKey?: string;
  RowKey?: string;
  name: string;
  parentLevel?: string | null;
  parentName?: string | null;
  [key: string]: unknown;
}

export interface FilterBundle {
  PartitionKey?: string;
  RowKey?: string;
  name?: string;
  level?: string;
  children?: string[];
  [key: string]: unknown;
}

/**
 * getFilters (Functions PR #7): flat level → string[] plus optional
 * `bundles: { country: { Spain: string[] }, state: {...}, ... }`.
 * Do not treat `bundles` as a filter level.
 */
export type FiltersResponse = Partial<Record<FilterLevel, string[]>> & {
  bundles?: Partial<
    Record<FilterLevel, Record<string, string[]>>
  >;
  filters?: FilterRow[] | Record<string, string[]>;
  filterbundles?: FilterBundle[] | Record<string, string[]>;
  returnedFilters?: FilterRow[] | Record<string, string[]>;
  [key: string]: unknown;
};

export interface ImageRecord {
  PartitionKey?: string;
  RowKey?: string;
  name?: string;
  /**
   * Slim paginated API: webp basename in compressedimages / thumbnailimages.
   * Full URLs are built client-side with response `sasToken` + Blob_Container_locations.
   */
  blobName?: string;
  /** @deprecated Prefer blobName + response sasToken. */
  thumbnailUrl?: string;
  /** @deprecated Prefer blobName + response sasToken. */
  compressedUrl?: string;
  /** Remapped server-side to compressed; UI should not prefer these. */
  blobUrl?: string;
  url?: string;
  dateTaken?: number | string;
  /** Server-normalized dateTaken as epoch ms UTC; 0 when unparseable. */
  dateTakenMs?: number;
  country?: string | null;
  state?: string | null;
  city?: string | null;
  /** May be null after Functions NaN → null serialization. */
  area?: string | null;
  /** May be null after Functions NaN → null serialization. */
  neighborhood?: string | null;
  country2?: string | null;
  /** Client-only resolved display URL (never HEIC). */
  _displayUrl?: string;
  [key: string]: unknown;
}

/**
 * Paginated query params.
 * Location fields: multi-select as comma-separated values
 * (OR within a level, AND across levels) — Functions IRF-8.
 */
export interface PaginatedParams {
  page?: number;
  limit?: number;
  country?: string | string[];
  state?: string | string[];
  city?: string | string[];
  area?: string | string[];
  country2?: string | string[];
  neighborhood?: string | string[];
  searchQuery?: string;
  /**
   * Visual tags from imageTags (OR within selection).
   * Repeated `tag=` query params; combines with location or date via API AND.
   */
  tag?: string | string[];
  /** Inclusive lower bound on dateTaken — epoch ms UTC */
  startDate?: number;
  /** Inclusive upper bound on dateTaken — epoch ms UTC */
  endDate?: number;
  /** Debug: bypass the in-process RAM cache (`skipCache=1` / `true`). */
  skipCache?: boolean | string | number;
}

/** Nested nav envelope used by some Functions paginated responses. */
export interface PaginationMeta {
  page?: number;
  limit?: number;
  total?: number;
  totalPages?: number;
  hasNextPage?: boolean;
  hasPreviousPage?: boolean;
  [key: string]: unknown;
}

export interface PaginatedResponse {
  data?: ImageRecord[];
  images?: ImageRecord[];
  items?: ImageRecord[];
  /**
   * Shared SAS for this page — attach to hardcoded container URLs + item blobName.
   * Not stored in Functions cache payloads.
   */
  sasToken?: string;
  page?: number;
  limit?: number;
  /** May be omitted under early-stop pagination. */
  total?: number;
  /** May be omitted under early-stop pagination. */
  totalPages?: number;
  hasNextPage?: boolean;
  hasPreviousPage?: boolean;
  /** Prefer reading nav from here when present; UI also flattens to top-level. */
  pagination?: PaginationMeta;
  returnedFilters?: FilterRow[];
  [key: string]: unknown;
}

export interface JournalEntry {
  name: string;
  folder?: string;
  foldername?: string;
  tripName?: string;
  tripNumber?: number;
  text?: string;
  story?: string;
  images?: string[];
  [key: string]: unknown;
}

/** Raw returnList envelope — prefer parseJournalHierarchy(). */
export interface JournalListResponse {
  trips?: unknown;
  Trips?: unknown;
  data?: unknown;
  folders?: string[];
  names?: string[];
  entries?: JournalEntry[];
  [key: string]: unknown;
}

export interface JournalReturnTextParams {
  name: string;
  folder?: string;
  tripName?: string;
  tripNumber?: number;
}

export interface AlbumTreeNode {
  id: string;
  name: string;
  parentId: string;
  childCount: number;
  photoCount: number;
  coverBlobName?: string | null;
  children: AlbumTreeNode[];
}

export interface AlbumPathItem {
  id: string;
  name: string;
}

export interface AlbumSummary {
  id: string;
  name: string;
  parentId: string;
  childCount: number;
  photoCount: number;
  coverBlobName?: string | null;
}

export interface AlbumRecord {
  id: string;
  name: string;
  parentId: string;
  createdAt?: string;
  updatedAt?: string;
  coverImage?: string | null;
}

export interface AlbumTreeResponse {
  albums: AlbumTreeNode[];
}

export interface AlbumContentsResponse {
  album: AlbumRecord | null;
  path: AlbumPathItem[];
  albums: AlbumSummary[];
  data: ImageRecord[];
  sasToken?: string;
  pagination?: PaginationMeta;
}
