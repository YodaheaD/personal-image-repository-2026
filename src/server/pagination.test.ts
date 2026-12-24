import { beforeEach, describe, expect, it, vi } from "vitest";
import { prepareEntity } from "@/server/query";
import { TableStore } from "@/server/table-store";

vi.mock("@/server/cache", () => ({
  getMainDataSnapshot: vi.fn(async () => null),
}));

vi.mock("@/server/image-tags", () => ({
  unionRowKeysForTags: vi.fn(async () => []),
  getMainEntity: vi.fn(async () => null),
}));

function sampleRows() {
  return [
    prepareEntity({
      RowKey: "2020-01-01_00-00-00_000.HEIC",
      dateTaken: "2020-01-01T00:00:00Z",
      country: "Mexico",
      countryCode: "MX",
      state: "Jalisco",
      city: "Guadalajara",
      area: "Centro",
    }),
    prepareEntity({
      RowKey: "2021-01-01_00-00-00_000.HEIC",
      dateTaken: "2021-01-01T00:00:00Z",
      country: "Spain",
      countryCode: "ES",
      state: "Madrid",
      city: "Madrid",
      area: "Centro",
    }),
    prepareEntity({
      RowKey: "2022-01-01_00-00-00_000.HEIC",
      dateTaken: "2022-01-01T00:00:00Z",
      country: "Mexico",
      countryCode: "MX",
      state: "Jalisco",
      city: "Puerto Vallarta",
      area: "Hotel Zone",
    }),
  ];
}

describe("paginated table store", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("slims only the returned page slice", async () => {
    const store = new TableStore("mainData");
    const sample = [1, 2, 3].map((i) =>
      prepareEntity({
        RowKey: `2020-01-0${i}_00-00-00_000.HEIC`,
        dateTaken: `2020-01-0${i}T00:00:00Z`,
        country: "Mexico",
      }),
    );
    vi.spyOn(store, "fetchForPagination").mockImplementation(async function* () {
      for (const row of sample) yield row;
    });

    const result = await store.getPaginatedData({
      page: 2,
      limit: 1,
      skipCache: true,
    });
    const data = result.data as Array<Record<string, unknown>>;
    expect(data.map((row) => row.RowKey)).toEqual([
      "2020-01-02_00-00-00_000.HEIC",
    ]);
    expect(data[0].blobName).toBe("2020-01-02_00-00-00_000.webp");
    expect(data[0].compressedUrl).toBeUndefined();
    expect(result.pagination).toMatchObject({
      totalItems: null,
      totalPages: null,
      hasNextPage: true,
      hasPreviousPage: true,
    });
  });

  it("filters by country and pages oldest first", async () => {
    const store = new TableStore("mainData");
    const sample = sampleRows();
    vi.spyOn(store, "fetchForPagination").mockImplementation(async function* (query) {
      const countries = Array.isArray(query.country)
        ? query.country
        : query.country
          ? [String(query.country)]
          : [];
      const rows = countries.length
        ? sample.filter(
            (row) =>
              countries.includes(String(row.countryCode)) ||
              countries.includes(String(row.country)),
          )
        : sample;
      for (const row of rows) yield row;
    });

    const result = await store.getPaginatedData({
      page: 1,
      limit: 10,
      country: ["MX"],
      skipCache: true,
    });
    expect((result.data as Array<{ RowKey: string }>).map((row) => row.RowKey)).toEqual([
      "2020-01-01_00-00-00_000.HEIC",
      "2022-01-01_00-00-00_000.HEIC",
    ]);

    const paged = await store.getPaginatedData({
      page: 2,
      limit: 1,
      country: "MX",
      skipCache: true,
    });
    expect((paged.data as Array<{ RowKey: string }>)[0].RowKey).toBe(
      "2022-01-01_00-00-00_000.HEIC",
    );
  });

  it("early-stops without draining the iterator", async () => {
    const store = new TableStore("mainData");
    let yielded = 0;
    vi.spyOn(store, "fetchForPagination").mockImplementation(async function* () {
      let i = 0;
      while (true) {
        i += 1;
        yielded = i;
        yield prepareEntity({
          RowKey: `2020-01-01_${String(i).padStart(6, "0")}_000.HEIC`,
          dateTaken: "2020-01-01T00:00:00Z",
          country: "Mexico",
        });
      }
    });

    const result = await store.getPaginatedData({
      page: 2,
      limit: 3,
      skipCache: true,
    });
    expect(yielded).toBe(7);
    expect((result.data as unknown[]).length).toBe(3);
    expect(result.pagination).toMatchObject({
      hasNextPage: true,
      hasPreviousPage: true,
    });
  });

  it("search uses token AND and early-stops", async () => {
    const store = new TableStore("mainData");
    const sample = [
      prepareEntity({
        RowKey: "1",
        dateTaken: "2020-01-01T00:00:00Z",
        country: "Mexico",
        city: "Guadalajara",
      }),
      prepareEntity({
        RowKey: "2",
        dateTaken: "2020-01-01T00:00:00Z",
        country: "Spain",
        city: "Madrid",
      }),
      prepareEntity({
        RowKey: "3",
        dateTaken: "2020-01-01T00:00:00Z",
        country: "Mexico",
        city: "Guadalajara",
      }),
      prepareEntity({
        RowKey: "4",
        dateTaken: "2020-01-01T00:00:00Z",
        country: "Mexico",
        city: "Guadalajara",
      }),
    ];
    let yielded = 0;
    vi.spyOn(store, "fetchForPagination").mockImplementation(async function* () {
      for (const row of sample) {
        yielded += 1;
        yield row;
      }
    });

    const result = await store.getPaginatedData({
      page: 1,
      limit: 1,
      searchQuery: "mexico guad",
      skipCache: true,
    });
    expect((result.data as Array<{ RowKey: string }>).map((row) => row.RowKey)).toEqual([
      "1",
    ]);
    expect(result.pagination).toMatchObject({ hasNextPage: true });
    expect(yielded).toBe(3);
  });

  it("passes date range and location filters through to fetch", async () => {
    const store = new TableStore("mainData");
    let captured: Record<string, unknown> = {};
    vi.spyOn(store, "fetchForPagination").mockImplementation(async function* (query) {
      captured = { ...query };
      yield prepareEntity({
        RowKey: "1",
        dateTaken: "2020-06-01T00:00:00Z",
        country: "Mexico",
      });
    });

    const startDateMs = 1577836800000;
    const endDateMs = 1609459199000;
    await store.getPaginatedData({
      page: 1,
      limit: 10,
      startDateMs,
      endDateMs,
      skipCache: true,
    });
    expect(captured.startDateMs).toBe(startDateMs);
    expect(captured.endDateMs).toBe(endDateMs);

    await store.getPaginatedData({
      page: 1,
      limit: 10,
      country: ["Japan", "France"],
      country2: ["Tokyo"],
      neighborhood: ["Shibuya"],
      skipCache: true,
    });
    expect(captured.country).toEqual(["Japan", "France"]);
    expect(captured.country2).toEqual(["Tokyo"]);
    expect(captured.neighborhood).toEqual(["Shibuya"]);
  });
});

