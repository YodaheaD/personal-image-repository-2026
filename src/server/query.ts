import { entityToRecord, type Entity } from "@/server/entity";
import { sanitizeForJson } from "@/server/json-safe";

const SEARCH_LOCATION_FIELDS = [
  "area",
  "city",
  "country",
  "country2",
  "countryCode",
  "state",
] as const;

export const MIN_DATE_TAKEN_YEAR = 2000;
export const MIN_DATE_TAKEN_MS = Date.UTC(MIN_DATE_TAKEN_YEAR, 0, 1);

export function parseDateTakenMs(value: unknown): number {
  if (value == null) return 0;
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (value instanceof Date) return value.getTime();
  const text = String(value).trim();
  if (!text) return 0;
  const iso = Date.parse(text);
  if (!Number.isNaN(iso)) return iso;
  return 0;
}

function buildSearchLocation(record: Entity): string {
  const parts: string[] = [];
  for (const field of SEARCH_LOCATION_FIELDS) {
    const val = record[field];
    if (typeof val === "string" && val.trim()) parts.push(val.trim().toLowerCase());
  }
  return parts.join(" ");
}

export function prepareEntity(entity: Entity): Entity {
  const record = sanitizeForJson(entityToRecord(entity));
  delete record.etag;
  record.dateTakenMs = parseDateTakenMs(record.dateTaken);
  record.searchLocation = buildSearchLocation(record);
  return record;
}

export function escapeOdataString(value: string): string {
  return value.replace(/'/g, "''");
}

export function msToOdataDatetime(ms: number): string {
  const iso = new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
  return `datetime'${iso}'`;
}

export function normalizeValues(raw: unknown): string[] {
  if (raw == null) return [];
  let parts: string[] = [];
  if (typeof raw === "string") {
    parts = raw
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
  } else if (Array.isArray(raw)) {
    for (const item of raw) parts.push(...normalizeValues(item));
  } else {
    const text = String(raw).trim();
    if (text) parts = [text];
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of parts) {
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

export function odataOrEq(field: string, values: string[]): string | null {
  if (!values.length) return null;
  const parts = values.map((v) => `${field} eq '${escapeOdataString(v)}'`);
  if (parts.length === 1) return parts[0];
  return `(${parts.join(" or ")})`;
}

export function odataCountryClause(values: string[]): string | null {
  if (!values.length) return null;
  const parts = values.map((value) => {
    const escaped = escapeOdataString(value);
    return `(countryCode eq '${escaped}' or country eq '${escaped}')`;
  });
  if (parts.length === 1) return parts[0];
  return `(${parts.join(" or ")})`;
}

export function entityMatchesLocation(
  entity: Entity,
  filters: {
    country?: unknown;
    state?: unknown;
    country2?: unknown;
    city?: unknown;
    area?: unknown;
    neighborhood?: unknown;
  },
): boolean {
  const countryVals = normalizeValues(filters.country);
  if (countryVals.length) {
    const code = String(entity.countryCode || "").trim();
    const name = String(entity.country || "").trim();
    if (!countryVals.some((v) => v === code || v === name)) return false;
  }

  for (const field of [
    "state",
    "country2",
    "city",
    "area",
    "neighborhood",
  ] as const) {
    const values = normalizeValues(filters[field]);
    if (!values.length) continue;
    const actual = String(entity[field] || "").trim();
    if (!values.includes(actual)) return false;
  }
  return true;
}

export function entityMatchesDateRange(
  entity: Entity,
  range: { startDateMs?: number | null; endDateMs?: number | null },
): boolean {
  if (range.startDateMs == null && range.endDateMs == null) return true;
  const ms = Number(entity.dateTakenMs || 0);
  if (range.startDateMs != null && ms < range.startDateMs) return false;
  if (range.endDateMs != null && ms > range.endDateMs) return false;
  return true;
}
