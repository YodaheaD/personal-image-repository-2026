import { NextRequest, NextResponse } from "next/server";
import {
  cascadeFiltersPayload,
  getFiltersPayload,
  LEVELS,
  returnRemainingFiltersFromTable,
  tryInitialFilters,
} from "@/server/filters-table";
import {
  jsonResponse,
  parseSkipCache,
  qp,
  qpMulti,
  readJsonBody,
  textResponse,
} from "@/server/http";
import { enrichImageUrls, sharedSasToken } from "@/server/image-urls";
import { UnknownTagError, validateTags } from "@/server/keywords";
import { MIN_DATE_TAKEN_MS, MIN_DATE_TAKEN_YEAR } from "@/server/query";
import { StorageNotConfiguredError } from "@/server/storage";
import { imageDataTable } from "@/server/table-store";
import { ensureThumbnails, parseEnsureNames } from "@/server/thumbnails";
import { getTableClient } from "@/server/storage";
import { entityToRecord } from "@/server/entity";

const DATA_MAIN_DEFAULT_LIMIT = 20;
const DATA_MAIN_MAX_LIMIT = 100;
const PAGINATED_MAX_LIMIT = 150;

function storageError(err: unknown, fallback: Record<string, unknown>): NextResponse {
  if (err instanceof StorageNotConfiguredError) {
    return jsonResponse(
      { error: "Storage is not configured.", details: err.message },
      500,
    );
  }
  return jsonResponse(fallback, 500);
}

async function legacyReturnedFilters(opts: {
  country: string[];
  state: string[];
  country2: string[];
  city: string[];
  area: string[];
  neighborhood: string[];
}): Promise<Record<string, string[]>> {
  try {
    if (
      opts.country.length === 1 &&
      !(opts.state.length || opts.country2.length || opts.city.length || opts.area.length || opts.neighborhood.length)
    ) {
      return await returnRemainingFiltersFromTable("country", opts.country[0]);
    }
    if (
      opts.state.length === 1 &&
      !(opts.country2.length || opts.city.length || opts.area.length || opts.neighborhood.length)
    ) {
      return await returnRemainingFiltersFromTable("state", opts.state[0]);
    }
    if (opts.city.length === 1 && !(opts.area.length || opts.neighborhood.length)) {
      return await returnRemainingFiltersFromTable("city", opts.city[0]);
    }
    if (opts.area.length === 1 && !opts.neighborhood.length) {
      return await returnRemainingFiltersFromTable("area", opts.area[0]);
    }
  } catch (err) {
    console.error("FiltersTable lookup failed for returnedFilters", err);
  }
  return {};
}

export async function handleHealth(): Promise<NextResponse> {
  return jsonResponse({
    status: "ok",
    timestampUtc: new Date().toISOString(),
  });
}

export async function handleMainTest(): Promise<NextResponse> {
  return textResponse("Data route is working");
}

export async function handleGetFilters(req: NextRequest): Promise<NextResponse> {
  try {
    const skipCache = parseSkipCache(qp(req, "skipCache"));
    return jsonResponse(await getFiltersPayload(skipCache));
  } catch (err) {
    console.error("Failed to read FiltersTable", err);
    return storageError(err, {
      error: "Failed to load filters.",
      details: "FiltersTable unavailable.",
    });
  }
}

export async function handleCascadeFilters(req: NextRequest): Promise<NextResponse> {
  const selections = Object.fromEntries(
    LEVELS.map((level) => [level, qpMulti(req, level)]),
  );
  try {
    const skipCache = parseSkipCache(qp(req, "skipCache"));
    return jsonResponse(await cascadeFiltersPayload(selections, skipCache));
  } catch (err) {
    console.error("Failed to cascade FiltersTable", err);
    return storageError(err, {
      error: "Failed to cascade filters.",
      details: "FiltersTable / filterbundles unavailable.",
    });
  }
}

export async function handleEnsureThumbnails(req: NextRequest): Promise<NextResponse> {
  const body = await readJsonBody(req);
  const names = parseEnsureNames(body);
  if (names == null) {
    return jsonResponse(
      {
        error: "Invalid body.",
        details: 'Expected JSON object with a "names" array of strings.',
      },
      400,
    );
  }
  try {
    return jsonResponse(await ensureThumbnails(names));
  } catch (err) {
    console.error("Azure Blob operation failed for main/ensureThumbnails.", err);
    return storageError(err, {
      error: "Internal server error",
      message: "Failed to ensure thumbnails.",
    });
  }
}

export async function handlePaginated(req: NextRequest): Promise<NextResponse> {
  const pageRaw = qp(req, "page") || "1";
  const limitRaw = qp(req, "limit") || "50";
  const startDate = qp(req, "startDate");
  const endDate = qp(req, "endDate");
  const searchQuery = qp(req, "searchQuery");
  const skipCache = parseSkipCache(qp(req, "skipCache"));
  const country = qpMulti(req, "country");
  const state = qpMulti(req, "state");
  const country2 = qpMulti(req, "country2");
  const city = qpMulti(req, "city");
  const area = qpMulti(req, "area");
  const neighborhood = qpMulti(req, "neighborhood");
  const rawTags = qpMulti(req, "tag");

  const pageNum = Number(pageRaw);
  const limitNum = Number(limitRaw);
  if (!Number.isInteger(pageNum) || !Number.isInteger(limitNum)) {
    return jsonResponse(
      {
        error: "Invalid page or limit parameter. Must be numbers.",
        received: { page: pageRaw, limit: limitRaw },
      },
      400,
    );
  }
  const paginatedLimit = Math.min(Math.max(limitNum, 1), PAGINATED_MAX_LIMIT);

  let tags: string[] = [];
  try {
    tags = validateTags(rawTags);
  } catch (err) {
    if (err instanceof UnknownTagError) {
      return jsonResponse(
        {
          error: "Unknown tag parameter.",
          unknown: err.unknown,
          received: { tag: rawTags },
        },
        400,
      );
    }
    throw err;
  }

  let startDateMs: number | null = null;
  let endDateMs: number | null = null;
  if (startDate != null) {
    startDateMs = Number(startDate);
    if (!Number.isFinite(startDateMs)) {
      return jsonResponse(
        {
          error:
            "Invalid startDate parameter. Must be a timestamp in milliseconds.",
          received: { startDate },
        },
        400,
      );
    }
  }
  if (endDate != null) {
    endDateMs = Number(endDate);
    if (!Number.isFinite(endDateMs)) {
      return jsonResponse(
        {
          error:
            "Invalid endDate parameter. Must be a timestamp in milliseconds.",
          received: { endDate },
        },
        400,
      );
    }
  }
  if (startDateMs != null && endDateMs != null && startDateMs > endDateMs) {
    return jsonResponse(
      {
        error: "Invalid date range. startDate must be before endDate.",
        received: { startDate, endDate },
      },
      400,
    );
  }
  if (startDateMs != null && startDateMs < MIN_DATE_TAKEN_MS) {
    return jsonResponse(
      {
        error: `startDate must be on or after ${MIN_DATE_TAKEN_YEAR}-01-01 UTC.`,
        received: { startDate },
        minimumMs: MIN_DATE_TAKEN_MS,
      },
      400,
    );
  }
  if (endDateMs != null && endDateMs < MIN_DATE_TAKEN_MS) {
    return jsonResponse(
      {
        error: `endDate must be on or after ${MIN_DATE_TAKEN_YEAR}-01-01 UTC.`,
        received: { endDate },
        minimumMs: MIN_DATE_TAKEN_MS,
      },
      400,
    );
  }

  try {
    const result = await imageDataTable.getPaginatedData({
      page: pageNum,
      limit: paginatedLimit,
      startDateMs,
      endDateMs,
      searchQuery,
      country,
      state,
      country2,
      city,
      area,
      neighborhood,
      tags,
      skipCache,
    });
    const returnedFilters = await legacyReturnedFilters({
      country,
      state,
      country2,
      city,
      area,
      neighborhood,
    });
    return jsonResponse({
      success: true,
      tableName: "imageDataTable",
      returnedFilters,
      sasToken: sharedSasToken(),
      cacheHit: !skipCache,
      ...result,
    });
  } catch (err) {
    console.error("Azure Table operation failed for main/paginated.", err);
    return storageError(err, {
      error: "Internal server error",
      message: "Failed to query image data table.",
    });
  }
}

export async function handleDataMain(req: NextRequest): Promise<NextResponse> {
  const pageRaw = qp(req, "page") || "1";
  const limitRaw = qp(req, "limit") || String(DATA_MAIN_DEFAULT_LIMIT);
  const appliedFilters = qp(req, "appliedFilters");

  const page = Number(pageRaw);
  const limit = Number(limitRaw);
  if (!Number.isInteger(page) || !Number.isInteger(limit)) {
    return jsonResponse(
      {
        error: "Invalid query params.",
        details: "Both 'page' and 'limit' must be integers.",
      },
      400,
    );
  }
  if (page < 1) {
    return jsonResponse(
      {
        error: "Invalid query param.",
        details: "'page' must be greater than or equal to 1.",
      },
      400,
    );
  }
  if (limit < 1) {
    return jsonResponse(
      {
        error: "Invalid query param.",
        details: "'limit' must be greater than or equal to 1.",
      },
      400,
    );
  }

  const effectiveLimit = Math.min(limit, DATA_MAIN_MAX_LIMIT);

  try {
    const parsed: Array<{ filterLevel: string; filterValue: string }> = [];
    if (appliedFilters) {
      for (const filterItem of appliedFilters.split("__")) {
        if (!filterItem.includes("_")) {
          return jsonResponse(
            {
              error: "Invalid appliedFilters format.",
              details: "Each filter must be formatted as 'filterLevel_filterValue'.",
            },
            400,
          );
        }
        const [filterNameRaw, ...rest] = filterItem.split("_");
        const filterName = filterNameRaw.trim();
        const filterValue = rest.join("_").trim();
        if (!filterName || !filterValue) {
          return jsonResponse(
            {
              error: "Invalid appliedFilters format.",
              details: "Filter level and value must be non-empty.",
            },
            400,
          );
        }
        if (!/^[A-Za-z0-9_]+$/.test(filterName)) {
          return jsonResponse(
            {
              error: "Invalid filterLevel.",
              details:
                "Filter level can only contain letters, numbers, and underscores.",
            },
            400,
          );
        }
        parsed.push({ filterLevel: filterName, filterValue });
      }
    }

    const client = getTableClient("mainData");
    const filter =
      parsed.length > 0
        ? parsed
            .map(
              (item) =>
                `${item.filterLevel} eq '${item.filterValue.replace(/'/g, "''")}'`,
            )
            .join(" and ")
        : undefined;

    const pages = (
      filter
        ? client.listEntities({ queryOptions: { filter } })
        : client.listEntities()
    ).byPage({ maxPageSize: effectiveLimit });

    const filterCatalog = await tryInitialFilters();
    for (let i = 0; i < page - 1; i += 1) {
      const skipped = await pages.next();
      if (skipped.done) {
        return jsonResponse({
          items: [],
          page,
          limit: effectiveLimit,
          maxLimit: DATA_MAIN_MAX_LIMIT,
          hasNextPage: false,
          filters: filterCatalog,
        });
      }
    }

    const current = await pages.next();
    if (current.done || !current.value) {
      return jsonResponse({
        items: [],
        page,
        limit: effectiveLimit,
        maxLimit: DATA_MAIN_MAX_LIMIT,
        hasNextPage: false,
        filters: filterCatalog,
      });
    }

    const items = current.value.map((entity) =>
      enrichImageUrls(entityToRecord(entity as Record<string, unknown>)),
    );
    const peek = await pages.next();
    return jsonResponse({
      items,
      page,
      limit: effectiveLimit,
      maxLimit: DATA_MAIN_MAX_LIMIT,
      hasNextPage: !peek.done,
      filters: filterCatalog,
    });
  } catch (err) {
    console.error("Azure Table operation failed for table 'mainData'.", err);
    return storageError(err, {
      error: "Failed to query Azure Table.",
      details: "An internal error occurred while reading mainData.",
    });
  }
}
