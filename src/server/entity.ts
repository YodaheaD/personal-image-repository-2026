import { sanitizeForJson } from "@/server/json-safe";

export type Entity = Record<string, unknown>;

export function entityToRecord(entity: Entity): Entity {
  const record: Entity = {};
  for (const [key, value] of Object.entries(entity)) {
    if (value instanceof Date) {
      record[key] = value.toISOString();
    } else {
      record[key] = value;
    }
  }
  const pk = record.PartitionKey ?? record.partitionKey;
  const rk = record.RowKey ?? record.rowKey;
  if (pk != null) record.PartitionKey = pk;
  if (rk != null) record.RowKey = rk;
  return sanitizeForJson(record);
}

export function rowKeyOf(entity: Entity): string {
  return String(entity.RowKey ?? entity.rowKey ?? "").trim();
}

export function partitionKeyOf(entity: Entity): string {
  return String(entity.PartitionKey ?? entity.partitionKey ?? "").trim();
}
