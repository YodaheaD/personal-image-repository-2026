import { RestError } from "@azure/data-tables";
import { getCachedTagRowKeys, getMainDataSnapshot } from "@/server/cache";
import { entityToRecord, rowKeyOf, type Entity } from "@/server/entity";
import { escapeOdataString, prepareEntity } from "@/server/query";
import { getTableClient } from "@/server/storage";

export const IMAGE_TAGS_TABLE = "imageTags";
export const MAIN_DATA_TABLE = "mainData";
export const MAIN_PARTITION = "mainTable";

function parseScore(value: unknown): number {
  if (value == null) return Number.NEGATIVE_INFINITY;
  const n = Number(value);
  return Number.isFinite(n) ? n : Number.NEGATIVE_INFINITY;
}

export async function unionRowKeysForTags(
  tags: string[],
  skipCache = false,
): Promise<string[]> {
  if (!tags.length) return [];
  const bestScore = new Map<string, number>();

  for (const tag of tags) {
    const rows = await getCachedTagRowKeys(tag, skipCache, async () => {
      const client = getTableClient(IMAGE_TAGS_TABLE);
      const found: string[] = [];
      const filter = `PartitionKey eq '${escapeOdataString(tag)}'`;
      for await (const entity of client.listEntities({
        queryOptions: { filter },
      })) {
        const record = entityToRecord(entity as Entity);
        const rk = rowKeyOf(record);
        if (!rk) continue;
        found.push(`${rk}\t${parseScore(record.score)}`);
      }
      return found;
    });

    for (const packed of rows) {
      const [rk, scoreRaw] = packed.split("\t");
      if (!rk) continue;
      const score = parseScore(scoreRaw);
      const prev = bestScore.get(rk);
      if (prev == null || score > prev) bestScore.set(rk, score);
    }
  }

  return [...bestScore.keys()].sort();
}

export async function getMainEntity(rowKey: string): Promise<Entity | null> {
  const snapshot = await getMainDataSnapshot(false);
  if (snapshot) {
    const hit = snapshot.find((row) => rowKeyOf(row) === rowKey);
    if (hit) return hit.dateTakenMs != null ? hit : prepareEntity(hit);
  }
  try {
    const entity = await getTableClient(MAIN_DATA_TABLE).getEntity(
      MAIN_PARTITION,
      rowKey,
    );
    return prepareEntity(entity as Entity);
  } catch (err) {
    if (err instanceof RestError && err.statusCode === 404) return null;
    throw err;
  }
}
