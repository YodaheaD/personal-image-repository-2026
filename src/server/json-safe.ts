/** Recursively replace NaN/Infinity with null so JSON stays browser-parseable. */

export function sanitizeForJson<T>(value: T): T {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      return null as T;
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForJson(item)) as T;
  }
  if (value && typeof value === "object") {
    if (value instanceof Date) {
      return value;
    }
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = sanitizeForJson(item);
    }
    return out as T;
  }
  return value;
}
