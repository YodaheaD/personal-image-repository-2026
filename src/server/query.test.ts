import { describe, expect, it } from "vitest";
import {
  MIN_DATE_TAKEN_MS,
  msToOdataDatetime,
  normalizeValues,
  odataCountryClause,
  odataOrEq,
  parseDateTakenMs,
  prepareEntity,
} from "@/server/query";
import { sanitizeForJson } from "@/server/json-safe";
import { slimImageItem } from "@/server/image-urls";

describe("query helpers", () => {
  it("parses ISO dateTaken to epoch ms", () => {
    expect(parseDateTakenMs("2020-08-29T16:24:28Z")).toBeGreaterThan(0);
  });

  it("formats OData datetime literals", () => {
    expect(msToOdataDatetime(1577836800000)).toBe("datetime'2020-01-01T00:00:00Z'");
    expect(MIN_DATE_TAKEN_MS).toBe(946684800000);
  });

  it("normalizes multi-select values", () => {
    expect(normalizeValues("Japan,France")).toEqual(["Japan", "France"]);
    expect(normalizeValues(["Japan", "France", "japan"])).toEqual([
      "Japan",
      "France",
    ]);
    expect(normalizeValues(null)).toEqual([]);
  });

  it("builds OR/AND OData clauses", () => {
    expect(odataOrEq("city", ["Tokyo"])).toBe("city eq 'Tokyo'");
    expect(odataOrEq("city", ["Tokyo", "Osaka"])).toBe(
      "(city eq 'Tokyo' or city eq 'Osaka')",
    );
    expect(odataCountryClause(["Japan", "France"])).toBe(
      "((countryCode eq 'Japan' or country eq 'Japan') or (countryCode eq 'France' or country eq 'France'))",
    );
  });

  it("prepares search location and drops etag", () => {
    const entity = prepareEntity({
      RowKey: "a.HEIC",
      dateTaken: "2020-08-29T16:24:28Z",
      country: "Mexico",
      countryCode: "MX",
      state: "Jalisco",
      city: "Guadalajara",
      etag: "drop-me",
    });
    expect(entity.etag).toBeUndefined();
    expect(Number(entity.dateTakenMs)).toBeGreaterThan(0);
    expect(String(entity.searchLocation)).toContain("mexico");
    expect(String(entity.searchLocation)).toContain("guadalajara");
    expect(entity.compressedUrl).toBeUndefined();
  });
});

describe("json sanitize", () => {
  it("replaces NaN and Infinity with null", () => {
    const cleaned = sanitizeForJson({
      area: Number.NaN,
      neighborhood: Number.NaN,
      lat: Number.POSITIVE_INFINITY,
      lng: Number.NEGATIVE_INFINITY,
      ok: 1.5,
      nested: { x: Number.NaN, y: [Number.POSITIVE_INFINITY, 2] },
    });
    expect(cleaned.area).toBeNull();
    expect(cleaned.neighborhood).toBeNull();
    expect(cleaned.lat).toBeNull();
    expect(cleaned.lng).toBeNull();
    expect(cleaned.ok).toBe(1.5);
    expect(cleaned.nested.x).toBeNull();
    expect(cleaned.nested.y).toEqual([null, 2]);
  });

  it("slims HEIC rows to webp blobName and nulls NaN", () => {
    const row = slimImageItem({
      RowKey: "a.HEIC",
      filename: "a.HEIC",
      area: Number.NaN,
      neighborhood: Number.NaN,
    });
    expect(row.area).toBeNull();
    expect(row.neighborhood).toBeNull();
    expect(row.blobName).toBe("a.webp");
  });
});
