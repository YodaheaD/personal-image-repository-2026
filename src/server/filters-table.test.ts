import { describe, expect, it } from "vitest";
import {
  bundlesFromFilterParents,
  cascadeOptions,
  catalogFromFilterRows,
  collectDescendantsAt,
  type FilterRow,
} from "@/server/filters-table";

const CATALOG = {
  country: ["Spain", "France", "Japan"],
  state: ["Andalusia", "Madrid", "Ile-de-France", "Tokyo"],
  country2: ["X"],
  city: ["Seville", "Granada", "Madrid", "Paris", "Tokyo", "Osaka"],
  area: ["Centro", "Shibuya"],
  neighborhood: ["Alfalfa", "Jinnan"],
};

const BUNDLES = {
  country: {
    Spain: ["Andalusia", "Madrid"],
    France: ["Ile-de-France"],
    Japan: ["Tokyo"],
  },
  state: {
    Andalusia: ["Seville", "Granada"],
    Madrid: ["Madrid"],
    "Ile-de-France": ["Paris"],
    Tokyo: ["Tokyo", "Osaka"],
  },
  country2: {},
  city: {
    Seville: ["Centro"],
    Tokyo: ["Shibuya"],
  },
  area: {
    Centro: ["Alfalfa"],
    Shibuya: ["Jinnan"],
  },
};

const SPAIN_FILTER_ROWS: FilterRow[] = [
  { level: "country", name: "Spain", parentLevel: null, parentName: null },
  {
    level: "state",
    name: "Andalusia",
    parentLevel: "country",
    parentName: "Spain",
  },
  { level: "state", name: "Madrid", parentLevel: "country", parentName: "Spain" },
  {
    level: "country2",
    name: "Provincia de Granada",
    parentLevel: "state",
    parentName: "Andalusia",
  },
  {
    level: "country2",
    name: "Provincia de Madrid",
    parentLevel: "state",
    parentName: "Madrid",
  },
  {
    level: "city",
    name: "Granada",
    parentLevel: "country2",
    parentName: "Provincia de Granada",
  },
  {
    level: "city",
    name: "Armilla",
    parentLevel: "country2",
    parentName: "Provincia de Granada",
  },
  {
    level: "city",
    name: "Madrid",
    parentLevel: "country2",
    parentName: "Provincia de Madrid",
  },
];

describe("filter cascade", () => {
  it("walks descendants from country to city", () => {
    const cities = collectDescendantsAt(
      "country",
      "Spain",
      "city",
      BUNDLES,
      CATALOG,
    );
    expect(cities).toEqual(new Set(["Seville", "Granada", "Madrid"]));
  });

  it("returns the full catalog when nothing is selected", () => {
    const result = cascadeOptions({}, CATALOG, BUNDLES);
    expect(result.country).toEqual(CATALOG.country);
    expect(result.city).toEqual(CATALOG.city);
  });

  it("unions multi-country selections", () => {
    const result = cascadeOptions(
      { country: ["Spain", "France"] },
      CATALOG,
      BUNDLES,
    );
    expect(new Set(result.state)).toEqual(
      new Set(["Andalusia", "Madrid", "Ile-de-France"]),
    );
    expect(new Set(result.city)).toEqual(
      new Set(["Seville", "Granada", "Madrid", "Paris"]),
    );
  });

  it("narrows by the nearest ancestor", () => {
    const result = cascadeOptions(
      { country: ["Spain", "France"], state: ["Andalusia"] },
      CATALOG,
      BUNDLES,
    );
    expect(new Set(result.city)).toEqual(new Set(["Seville", "Granada"]));
    expect(result.city).not.toContain("Paris");
  });

  it("builds bundles from filters parent links", () => {
    const bundles = bundlesFromFilterParents(SPAIN_FILTER_ROWS);
    expect(new Set(bundles.country.Spain)).toEqual(new Set(["Andalusia", "Madrid"]));
    expect(bundles.state.Andalusia).toContain("Provincia de Granada");
    expect(bundles.country2["Provincia de Granada"]).toContain("Granada");
  });

  it("lists Spain cities when filterbundles are empty", () => {
    const catalog = catalogFromFilterRows(SPAIN_FILTER_ROWS);
    const bundles = bundlesFromFilterParents(SPAIN_FILTER_ROWS);
    const result = cascadeOptions({ country: ["Spain"] }, catalog, bundles);
    expect(new Set(result.state)).toEqual(new Set(["Andalusia", "Madrid"]));
    expect(new Set(result.city)).toEqual(new Set(["Granada", "Armilla", "Madrid"]));
  });
});
