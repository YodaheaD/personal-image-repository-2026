import { describe, expect, it } from "vitest";
import { prepareEntity } from "@/server/query";
import { TableStore } from "@/server/table-store";
import { getMainDataSnapshot } from "@/server/cache";
import { vi } from "vitest";

vi.mock("@/server/cache", async () => {
  const actual = await vi.importActual<typeof import("@/server/cache")>(
    "@/server/cache",
  );
  return {
    ...actual,
    getMainDataSnapshot: vi.fn(),
  };
});

describe("RAM snapshot pagination", () => {
  it("pages from the in-memory mainData snapshot", async () => {
    const snapshot = [1, 2, 3, 4].map((i) =>
      prepareEntity({
        RowKey: `2020-01-0${i}_00-00-00_000.HEIC`,
        dateTaken: `2020-01-0${i}T00:00:00Z`,
        country: "Mexico",
      }),
    );
    vi.mocked(getMainDataSnapshot).mockResolvedValue(snapshot);

    const store = new TableStore("mainData");
    const fetchSpy = vi.spyOn(store, "fetchForPagination");
    const result = await store.getPaginatedData({ page: 2, limit: 1 });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect((result.data as Array<{ RowKey: string }>)[0].RowKey).toBe(
      "2020-01-02_00-00-00_000.HEIC",
    );
    expect(result.pagination).toMatchObject({
      hasNextPage: true,
      hasPreviousPage: true,
    });
  });
});
