import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { dispatchApi } from "@/server/dispatch";

function req(path: string, init?: ConstructorParameters<typeof NextRequest>[1]) {
  return new NextRequest(`http://localhost/api/functions/${path}`, init);
}

describe("local API dispatcher", () => {
  it("serves health and main/test without Azure", async () => {
    const health = await dispatchApi(req("health"), ["health"]);
    expect(health.status).toBe(200);
    const body = (await health.json()) as { status: string };
    expect(body.status).toBe("ok");

    const test = await dispatchApi(req("main/test"), ["main", "test"]);
    expect(test.status).toBe(200);
    expect(await test.text()).toBe("Data route is working");
  });

  it("returns 404 for unknown paths and 405 for wrong methods", async () => {
    const missing = await dispatchApi(req("nope"), ["nope"]);
    expect(missing.status).toBe(404);

    const wrong = await dispatchApi(req("health", { method: "POST" }), ["health"]);
    expect(wrong.status).toBe(405);
  });

  it("accepts POST journal/deleteName with the UI JSON payload", async () => {
    const missing = await dispatchApi(
      req("journal/deleteName", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Sunny" }),
      }),
      ["journal", "deleteName"],
    );
    expect(missing.status).toBe(400);

    const response = await dispatchApi(
      req("journal/deleteName", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Sunny", foldername: "CDMX" }),
      }),
      ["journal", "deleteName"],
    );
    expect(response.status).not.toBe(405);
    expect(response.status).not.toBe(400);
  });

  it("returns a storage error for gallery and journal reads without Azure config", async () => {
    const previous = process.env.AZURE_STORAGE_CONNECTION_STRING;
    const previousJobs = process.env.AzureWebJobsStorage;
    delete process.env.AZURE_STORAGE_CONNECTION_STRING;
    delete process.env.AzureWebJobsStorage;
    try {
      const filters = await dispatchApi(req("main/utils/getFilters"), [
        "main",
        "utils",
        "getFilters",
      ]);
      expect(filters.status).toBe(200);
      const catalog = (await filters.json()) as { country?: string[] };
      expect(catalog.country?.length).toBeGreaterThan(0);

      const paginated = await dispatchApi(req("main/paginated?page=1&limit=2"), [
        "main",
        "paginated",
      ]);
      expect(paginated.status).toBe(500);

      const journal = await dispatchApi(req("journal/returnList"), [
        "journal",
        "returnList",
      ]);
      expect(journal.status).toBe(500);

      const albums = await dispatchApi(req("albums/tree"), ["albums", "tree"]);
      expect(albums.status).toBe(500);
    } finally {
      if (previous == null) delete process.env.AZURE_STORAGE_CONNECTION_STRING;
      else process.env.AZURE_STORAGE_CONNECTION_STRING = previous;
      if (previousJobs == null) delete process.env.AzureWebJobsStorage;
      else process.env.AzureWebJobsStorage = previousJobs;
    }
  });
});
