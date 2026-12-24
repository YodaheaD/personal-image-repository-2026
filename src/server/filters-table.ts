import fallbackCatalog from "@/server/filters-fallback.json";
import {
  getCachedFiltersPayload,
  listTableEntities,
  setCachedFilters,
} from "@/server/cache";
import { partitionKeyOf, rowKeyOf, type Entity } from "@/server/entity";

export const FILTERS_TABLE = "filters";
export const FILTERBUNDLES_TABLE = "filterbundles";
export const LEVELS = [
  "country",
  "state",
  "country2",
  "city",
  "area",
  "neighborhood",
] as const;

export const CHILD_LEVEL: Record<string, string> = {
  country: "state",
  state: "country2",
  country2: "city",
  city: "area",
  area: "neighborhood",
};

export type FilterRow = {
  level: string;
  name: string;
  parentLevel: string | null;
  parentName: string | null;
};

export function normalize(value: unknown): string {
  if (value == null) return "";
  const text = String(value).trim().toLowerCase();
  if (text === "nan") return "";
  return text.replace(/ /g, "_");
}

function parseChildren(raw: unknown): string[] {
  if (raw == null) return [];
  if (Array.isArray(raw)) {
    return raw.map(String).filter((c) => c.trim());
  }
  if (typeof raw === "string") {
    const text = raw.trim();
    if (!text) return [];
    try {
      const parsed = JSON.parse(text) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.map(String).filter((c) => c.trim());
      }
    } catch {
      /* comma-separated fallback */
    }
    return text
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
  }
  return [];
}

function emptyBundles(): Record<string, Record<string, string[]>> {
  const out: Record<string, Record<string, string[]>> = {};
  for (const level of LEVELS.slice(0, -1)) out[level] = {};
  return out;
}

function bundlesHaveChildren(
  bundles: Record<string, Record<string, string[]>>,
): boolean {
  for (const levelMap of Object.values(bundles)) {
    for (const children of Object.values(levelMap)) {
      if (children.length) return true;
    }
  }
  return false;
}

export async function loadAllFilterRows(): Promise<FilterRow[]> {
  const entities = await listTableEntities(FILTERS_TABLE);
  return entities.map((entity) => {
    const parentLevel = entity.parentLevel;
    const parentName = entity.parentName;
    return {
      level: partitionKeyOf(entity),
      name: String(entity.name || "").trim(),
      parentLevel:
        parentLevel != null && String(parentLevel).trim()
          ? String(parentLevel).trim()
          : null,
      parentName:
        parentName != null && String(parentName).trim()
          ? String(parentName).trim()
          : null,
    };
  });
}

export function catalogFromFilterRows(
  rows: FilterRow[],
): Record<string, string[]> {
  const catalog: Record<string, string[]> = {};
  for (const level of LEVELS) catalog[level] = [];
  for (const row of rows) {
    if (!(row.level in catalog) || !row.name || row.name === "X") continue;
    catalog[row.level].push(row.name);
  }
  for (const level of LEVELS) {
    catalog[level] = [...new Set(catalog[level])].sort();
  }
  return catalog;
}

export function bundlesFromFilterParents(
  rows: FilterRow[],
): Record<string, Record<string, string[]>> {
  const bundles = emptyBundles();
  for (const row of rows) {
    if (!row.parentLevel || !row.parentName || !row.name) continue;
    if (row.name === "X" || row.parentName === "X") continue;
    if (!bundles[row.parentLevel]) bundles[row.parentLevel] = {};
    const kids = bundles[row.parentLevel][row.parentName] ?? [];
    if (!kids.includes(row.name)) kids.push(row.name);
    bundles[row.parentLevel][row.parentName] = kids;
  }
  for (const levelMap of Object.values(bundles)) {
    for (const [parent, kids] of Object.entries(levelMap)) {
      levelMap[parent] = [...new Set(kids)].sort();
    }
  }
  return bundles;
}

export async function loadAllBundles(): Promise<
  Record<string, Record<string, string[]>>
> {
  const entities = await listTableEntities(FILTERBUNDLES_TABLE);
  const bundles = emptyBundles();
  for (const entity of entities) {
    const parentLevel = partitionKeyOf(entity);
    if (!bundles[parentLevel]) bundles[parentLevel] = {};
    let parentName = entity.parentName;
    if (!parentName) parentName = rowKeyOf(entity);
    const name = String(parentName || "").trim();
    if (!name) continue;
    bundles[parentLevel][name] = [...new Set(parseChildren(entity.children))].sort();
  }
  return bundles;
}

export async function loadEffectiveBundles(
  filterRows?: FilterRow[],
): Promise<Record<string, Record<string, string[]>>> {
  let bundles = emptyBundles();
  try {
    bundles = await loadAllBundles();
  } catch (err) {
    console.error("Failed to load filterbundles; will try filters parents", err);
  }
  if (bundlesHaveChildren(bundles)) return bundles;
  const rows = filterRows ?? (await loadAllFilterRows());
  console.warn(
    `filterbundles empty or missing; building children map from filters parentLevel/parentName (${rows.length} filter rows)`,
  );
  return bundlesFromFilterParents(rows);
}

export function getBundleChildren(
  parentLevel: string,
  parentName: string,
  bundles: Record<string, Record<string, string[]>>,
): string[] {
  const levelMap = bundles[parentLevel] || {};
  if (parentName in levelMap) return [...levelMap[parentName]];
  const needle = normalize(parentName);
  for (const [name, kids] of Object.entries(levelMap)) {
    if (normalize(name) === needle || name === parentName) return [...kids];
  }
  return [];
}

function catalogSets(
  catalog: Record<string, string[]>,
): Record<string, Set<string>> {
  const out: Record<string, Set<string>> = {};
  for (const [level, names] of Object.entries(catalog)) {
    out[level] = new Set(names);
  }
  return out;
}

function classifyChildLevel(
  child: string,
  parentLevel: string,
  sets: Record<string, Set<string>>,
): string | undefined {
  const start = LEVELS.indexOf(parentLevel as (typeof LEVELS)[number]) + 1;
  const expected = CHILD_LEVEL[parentLevel];
  if (expected && sets[expected]?.has(child)) return expected;
  for (const level of LEVELS.slice(Math.max(start, 0))) {
    if (sets[level]?.has(child)) return level;
  }
  return expected;
}

export function collectDescendantsAt(
  parentLevel: string,
  parentName: string,
  targetLevel: string,
  bundles: Record<string, Record<string, string[]>>,
  catalog: Record<string, string[]>,
): Set<string> {
  if (parentLevel === targetLevel) return new Set([parentName]);
  const parentIdx = LEVELS.indexOf(parentLevel as (typeof LEVELS)[number]);
  const targetIdx = LEVELS.indexOf(targetLevel as (typeof LEVELS)[number]);
  if (parentIdx >= 0 && targetIdx >= 0 && parentIdx >= targetIdx) {
    return new Set();
  }

  const sets = catalogSets(catalog);
  const children = getBundleChildren(parentLevel, parentName, bundles);
  const out = new Set<string>();
  for (const child of children) {
    if (!child || child === "X") continue;
    const childLevel = classifyChildLevel(child, parentLevel, sets);
    if (!childLevel) continue;
    if (childLevel === targetLevel) out.add(child);
    else {
      for (const name of collectDescendantsAt(
        childLevel,
        child,
        targetLevel,
        bundles,
        catalog,
      )) {
        out.add(name);
      }
    }
  }
  return out;
}

export function cascadeOptions(
  selections: Record<string, string[]>,
  catalog: Record<string, string[]>,
  bundles: Record<string, Record<string, string[]>>,
): Record<string, string[]> {
  const cleaned: Record<string, string[]> = {};
  for (const level of LEVELS) {
    const values = (selections[level] || [])
      .map((v) => String(v).trim())
      .filter(Boolean);
    const seen = new Set<string>();
    const uniq: string[] = [];
    for (const v of values) {
      const key = v.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      uniq.push(v);
    }
    cleaned[level] = uniq;
  }

  const result: Record<string, string[]> = {};
  LEVELS.forEach((level, idx) => {
    const ancestorIdxs = LEVELS.slice(0, idx)
      .map((ancestor, i) => (cleaned[ancestor]?.length ? i : -1))
      .filter((i) => i >= 0);
    if (!ancestorIdxs.length) {
      result[level] = [...(catalog[level] || [])];
      return;
    }
    const nearestLevel = LEVELS[Math.max(...ancestorIdxs)];
    const allowed = new Set<string>();
    for (const parent of cleaned[nearestLevel]) {
      for (const name of collectDescendantsAt(
        nearestLevel,
        parent,
        level,
        bundles,
        catalog,
      )) {
        allowed.add(name);
      }
    }
    result[level] = [...allowed].sort();
  });
  return result;
}

async function resolveCountryNameForBundle(
  countryValue: string,
  catalog: Record<string, string[]>,
  bundles: Record<string, Record<string, string[]>>,
): Promise<string> {
  const raw = countryValue.trim();
  if (raw.includes(",")) return raw.split(",", 1)[0].trim();
  if (getBundleChildren("country", raw, bundles).length) return raw;
  const needle = raw.toLowerCase();
  for (const name of catalog.country || []) {
    if (name.toLowerCase() === needle) return name;
  }
  return raw;
}

export async function returnRemainingFiltersFromTable(
  filterLevel: string,
  filterValue: string,
): Promise<Record<string, string[]>> {
  if (!(filterLevel in CHILD_LEVEL) || !filterValue) return {};
  const payload = await getFiltersPayload();
  const catalog = Object.fromEntries(
    LEVELS.map((level) => [level, (payload[level] as string[]) || []]),
  ) as Record<string, string[]>;
  const bundles = (payload.bundles || {}) as Record<
    string,
    Record<string, string[]>
  >;
  let parentName = filterValue;
  if (filterLevel === "country") {
    parentName = await resolveCountryNameForBundle(
      filterValue,
      catalog,
      bundles,
    );
  }
  const children = getBundleChildren(filterLevel, parentName, bundles);
  if (!children.length) return {};
  return { [CHILD_LEVEL[filterLevel]]: children };
}

export async function tryInitialFilters(
  fallback: Record<string, string[]> = fallbackCatalog as Record<string, string[]>,
): Promise<Record<string, string[]>> {
  try {
    const catalog = catalogFromFilterRows(await loadAllFilterRows());
    if (Object.values(catalog).some((names) => names.length)) return catalog;
  } catch (err) {
    console.error("Failed to load filters from FiltersTable", err);
  }
  return fallback || {};
}

export async function getFiltersPayload(
  skipCache = false,
): Promise<Record<string, unknown>> {
  if (!skipCache) {
    const cached = getCachedFiltersPayload();
    if (cached) {
      const payload: Record<string, unknown> = {};
      for (const level of LEVELS) payload[level] = [...(cached.catalog[level] || [])];
      payload.bundles = cached.bundles;
      return payload;
    }
  }

  let rows: FilterRow[] = [];
  try {
    rows = await loadAllFilterRows();
  } catch (err) {
    console.error("Failed to load filters table", err);
  }

  const catalog = rows.length
    ? catalogFromFilterRows(rows)
    : await tryInitialFilters();
  const bundles = rows.length ? await loadEffectiveBundles(rows) : emptyBundles();
  if (!skipCache) {
    setCachedFilters({
      rows: rows as unknown as Entity[],
      catalog,
      bundles,
    });
  }

  const payload: Record<string, unknown> = {};
  for (const level of LEVELS) payload[level] = [...(catalog[level] || [])];
  payload.bundles = bundles;
  return payload;
}

export async function cascadeFiltersPayload(
  selections: Record<string, string[]>,
  skipCache = false,
): Promise<Record<string, string[]>> {
  const payload = await getFiltersPayload(skipCache);
  const catalog = Object.fromEntries(
    LEVELS.map((level) => [level, (payload[level] as string[]) || []]),
  ) as Record<string, string[]>;
  const bundles = (payload.bundles || {}) as Record<
    string,
    Record<string, string[]>
  >;
  return cascadeOptions(selections, catalog, bundles);
}
