import type { TableEntity } from "@azure/data-tables";
import { getMainDataSnapshot } from "@/server/cache";
import { entityToRecord, partitionKeyOf, rowKeyOf, type Entity } from "@/server/entity";
import { getMainEntity, unionRowKeysForTags } from "@/server/image-tags";
import { slimImageItem } from "@/server/image-urls";
import { sanitizeForJson } from "@/server/json-safe";
import {
  entityMatchesDateRange,
  entityMatchesLocation,
  msToOdataDatetime,
  normalizeValues,
  odataCountryClause,
  odataOrEq,
  prepareEntity,
} from "@/server/query";
import { getTableClient } from "@/server/storage";

export {
  MIN_DATE_TAKEN_MS,
  MIN_DATE_TAKEN_YEAR,
  msToOdataDatetime,
  normalizeValues,
  odataCountryClause,
  odataOrEq,
  parseDateTakenMs,
  prepareEntity,
} from "@/server/query";

export type PaginatedQuery = {
  page?: number;
  limit?: number;
  startDateMs?: number | null;
  endDateMs?: number | null;
  searchQuery?: string | null;
  country?: unknown;
  state?: unknown;
  country2?: unknown;
  city?: unknown;
  area?: unknown;
  neighborhood?: unknown;
  tags?: unknown;
  skipCache?: boolean;
};

function toTableEntity(entity: Entity): TableEntity<Entity> {
  return {
    ...entity,
    partitionKey: partitionKeyOf(entity),
    rowKey: rowKeyOf(entity),
  };
}

export class TableStore {
  constructor(public readonly tableName: string) {}

  private client() {
    return getTableClient(this.tableName);
  }

  async listEntities(): Promise<Entity[]> {
    const rows: Entity[] = [];
    for await (const entity of this.client().listEntities()) {
      rows.push(sanitizeForJson(entityToRecord(entity as Entity)));
    }
    return rows;
  }

  async straightQuery(): Promise<Entity[]> {
    return this.listEntities();
  }

  async insertEntity(data: Entity): Promise<string> {
    try {
      await this.client().createEntity(toTableEntity(data));
      return "OK";
    } catch (err) {
      return `Error: ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  async updateEntity(entity: Entity): Promise<string> {
    await this.client().updateEntity(toTableEntity(entity), "Merge");
    return "Success";
  }

  async deleteEntity(partitionKey: string, rowKey: string): Promise<string> {
    try {
      await this.client().deleteEntity(partitionKey, rowKey);
      return "Success Deleting";
    } catch (err) {
      console.error(`Error deleting entity ${partitionKey}/${rowKey}`, err);
      return `Error deleting entity: ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  async *fetchForPagination(query: PaginatedQuery): AsyncGenerator<Entity> {
    const clauses: string[] = [];
    const countryClause = odataCountryClause(normalizeValues(query.country));
    if (countryClause) clauses.push(countryClause);
    for (const [field, raw] of [
      ["state", query.state],
      ["country2", query.country2],
      ["city", query.city],
      ["area", query.area],
      ["neighborhood", query.neighborhood],
    ] as const) {
      const clause = odataOrEq(field, normalizeValues(raw));
      if (clause) clauses.push(clause);
    }
    if (query.startDateMs != null) {
      clauses.push(`dateTaken ge ${msToOdataDatetime(query.startDateMs)}`);
    }
    if (query.endDateMs != null) {
      clauses.push(`dateTaken le ${msToOdataDatetime(query.endDateMs)}`);
    }

    const client = this.client();
    const iter = clauses.length
      ? client.listEntities({ queryOptions: { filter: clauses.join(" and ") } })
      : client.listEntities();
    for await (const entity of iter) {
      yield prepareEntity(entity as Entity);
    }
  }

  emptyPage(opts: {
    page: number;
    limit: number;
    startDateMs?: number | null;
    endDateMs?: number | null;
  }): Entity {
    return {
      data: [],
      pagination: {
        currentPage: opts.page,
        totalPages: null,
        totalItems: null,
        itemsPerPage: opts.limit,
        hasNextPage: false,
        hasPreviousPage: opts.page > 1,
      },
      filters: {
        startDate: opts.startDateMs
          ? new Date(opts.startDateMs).toISOString()
          : null,
        endDate: opts.endDateMs ? new Date(opts.endDateMs).toISOString() : null,
        filteredItems: null,
        totalItemsBeforeFilter: null,
      },
    };
  }

  pageResult(opts: {
    page: number;
    limit: number;
    matched: Entity[];
    skip: number;
    startDateMs?: number | null;
    endDateMs?: number | null;
  }): Entity {
    if (opts.matched.length <= opts.skip) {
      return this.emptyPage(opts);
    }
    const pageRows = opts.matched.slice(opts.skip, opts.skip + opts.limit);
    const hasNext = opts.matched.length > opts.skip + opts.limit;
    return {
      data: pageRows.map((item) => slimImageItem(item)),
      pagination: {
        currentPage: opts.page,
        totalPages: null,
        totalItems: null,
        itemsPerPage: opts.limit,
        hasNextPage: hasNext,
        hasPreviousPage: opts.page > 1,
      },
      filters: {
        startDate: opts.startDateMs
          ? new Date(opts.startDateMs).toISOString()
          : null,
        endDate: opts.endDateMs ? new Date(opts.endDateMs).toISOString() : null,
        filteredItems: null,
        totalItemsBeforeFilter: null,
      },
    };
  }

  private searchTokens(query: PaginatedQuery): string[] {
    const locationSelected = [
      query.country,
      query.state,
      query.country2,
      query.city,
      query.area,
      query.neighborhood,
    ].some((v) => normalizeValues(v).length);
    if (query.searchQuery && query.searchQuery.trim() && !locationSelected) {
      return query.searchQuery
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);
    }
    return [];
  }

  private rowMatches(item: Entity, query: PaginatedQuery, searchTokens: string[]): boolean {
    if (
      !entityMatchesLocation(item, {
        country: query.country,
        state: query.state,
        country2: query.country2,
        city: query.city,
        area: query.area,
        neighborhood: query.neighborhood,
      })
    ) {
      return false;
    }
    if (
      !entityMatchesDateRange(item, {
        startDateMs: query.startDateMs,
        endDateMs: query.endDateMs,
      })
    ) {
      return false;
    }
    if (searchTokens.length) {
      const haystack = String(item.searchLocation || "");
      if (!searchTokens.every((token) => haystack.includes(token))) return false;
    }
    return true;
  }

  private paginatePreparedRows(
    rows: Entity[],
    query: PaginatedQuery & { page: number; limit: number },
  ): Entity {
    const searchTokens = this.searchTokens(query);
    const skip = (query.page - 1) * query.limit;
    const need = skip + query.limit + 1;
    const matched: Entity[] = [];
    for (const raw of rows) {
      const item = raw.dateTakenMs != null ? raw : prepareEntity(raw);
      if (!this.rowMatches(item, query, searchTokens)) continue;
      matched.push(item);
      if (matched.length >= need) break;
    }
    return this.pageResult({
      page: query.page,
      limit: query.limit,
      matched,
      skip,
      startDateMs: query.startDateMs,
      endDateMs: query.endDateMs,
    });
  }

  private async paginateByTags(
    query: PaginatedQuery & { page: number; limit: number },
    tags: string[],
    snapshot: Entity[] | null,
  ): Promise<Entity> {
    const empty = this.emptyPage(query);
    if (query.limit === 0 || !tags.length) return empty;

    const rowKeys = await unionRowKeysForTags(tags, Boolean(query.skipCache));
    if (!rowKeys.length) return empty;

    const byKey = new Map<string, Entity>();
    if (snapshot) {
      for (const row of snapshot) {
        byKey.set(String(row.RowKey ?? row.rowKey ?? ""), row);
      }
    }

    const skip = (query.page - 1) * query.limit;
    const need = skip + query.limit + 1;
    const matched: Entity[] = [];

    for (const rowKey of rowKeys) {
      let item = byKey.get(rowKey) ?? null;
      if (item && item.dateTakenMs == null) item = prepareEntity(item);
      if (!item) item = await getMainEntity(rowKey);
      if (!item) continue;
      if (
        !entityMatchesLocation(item, {
          country: query.country,
          state: query.state,
          country2: query.country2,
          city: query.city,
          area: query.area,
          neighborhood: query.neighborhood,
        })
      ) {
        continue;
      }
      if (
        !entityMatchesDateRange(item, {
          startDateMs: query.startDateMs,
          endDateMs: query.endDateMs,
        })
      ) {
        continue;
      }
      matched.push(item);
      if (matched.length >= need) break;
    }

    return this.pageResult({
      page: query.page,
      limit: query.limit,
      matched,
      skip,
      startDateMs: query.startDateMs,
      endDateMs: query.endDateMs,
    });
  }

  async getPaginatedData(query: PaginatedQuery = {}): Promise<Entity> {
    const page = Math.max(Number(query.page ?? 1), 1);
    const limit = Math.max(Number(query.limit ?? 50), 0);
    const normalized = { ...query, page, limit };

    if (limit === 0) {
      return this.emptyPage({
        page,
        limit,
        startDateMs: query.startDateMs,
        endDateMs: query.endDateMs,
      });
    }

    const tagList = normalizeValues(query.tags).map((t) => t.toLowerCase());
    const snapshot = query.skipCache ? null : await getMainDataSnapshot(false);

    if (tagList.length) {
      return this.paginateByTags(normalized, tagList, snapshot);
    }

    if (snapshot) {
      return this.paginatePreparedRows(snapshot, normalized);
    }

    const searchTokens = this.searchTokens(query);
    const skip = (page - 1) * limit;
    const need = skip + limit + 1;
    const matched: Entity[] = [];

    for await (const item of this.fetchForPagination(query)) {
      if (!this.rowMatches(item, query, searchTokens)) continue;
      matched.push(item);
      if (matched.length >= need) break;
    }

    return this.pageResult({
      page,
      limit,
      matched,
      skip,
      startDateMs: query.startDateMs,
      endDateMs: query.endDateMs,
    });
  }
}

export const imageDataTable = new TableStore("mainData");
export const journalTable = new TableStore("journal");
