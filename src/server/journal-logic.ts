import { returnTitle } from "@/server/trips";
import type { Entity } from "@/server/entity";

function coerceTripNumber(value: unknown): unknown {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : value;
}

export function resolveTripName(
  row: Entity,
  tripNumber: unknown,
): string | null {
  const name = row.tripName;
  if (typeof name === "string" && name.trim()) return name.trim();
  if (tripNumber == null) return null;
  const n = Number(tripNumber);
  if (!Number.isFinite(n)) return null;
  return returnTitle(n);
}

export function groupJournalList(allData: Entity[]): Entity[] {
  const grouped = new Map<unknown, Entity>();
  for (const data of allData) {
    const tripNumber = coerceTripNumber(data.tripNumber);
    if (!grouped.has(tripNumber)) {
      grouped.set(tripNumber, {
        tripNumber,
        tripName: resolveTripName(data, tripNumber),
        data: [],
      });
    } else {
      const group = grouped.get(tripNumber)!;
      if (!group.tripName) group.tripName = resolveTripName(data, tripNumber);
    }
    const folderList = grouped.get(tripNumber)!.data as Array<{
      foldername: unknown;
      data: unknown[];
    }>;
    const folderIndex = folderList.findIndex(
      (folder) => folder.foldername === data.folder,
    );
    if (folderIndex === -1) {
      folderList.push({ foldername: data.folder, data: [data.name] });
    } else {
      folderList[folderIndex].data.push(data.name);
    }
  }

  return [...grouped.values()].sort((a, b) => {
    const an = a.tripNumber;
    const bn = b.tripNumber;
    const aNum = typeof an === "number";
    const bNum = typeof bn === "number";
    if (aNum && bNum) return (an as number) - (bn as number);
    if (aNum) return -1;
    if (bNum) return 1;
    return String(an).localeCompare(String(bn));
  });
}
