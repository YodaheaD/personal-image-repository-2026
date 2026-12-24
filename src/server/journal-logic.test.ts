import { describe, expect, it } from "vitest";
import { groupJournalList, resolveTripName } from "@/server/journal-logic";

describe("journal grouping", () => {
  it("groups entries by trip and folder", () => {
    const result = groupJournalList([
      {
        tripNumber: 1,
        tripName: "Central Mexico",
        folder: "CDMX",
        name: "Untitled",
      },
      {
        tripNumber: 1,
        tripName: "Central Mexico",
        folder: "CDMX",
        name: "Sunny",
      },
      {
        tripNumber: 2,
        tripName: "Spain and Andalusia",
        folder: "Madrid",
        name: "Untitled",
      },
      {
        tripNumber: 3,
        tripName: "Mexico 2",
        folder: "Mexico City",
        name: "Returning To the City",
      },
    ]);
    expect(result.map((trip) => trip.tripNumber)).toEqual([1, 2, 3]);
    expect(result[0].tripName).toBe("Central Mexico");
    const folders = result[0].data as Array<{ foldername: string; data: string[] }>;
    expect(folders[0].foldername).toBe("CDMX");
    expect(folders[0].data).toEqual(["Untitled", "Sunny"]);
  });

  it("falls back to the static trip timeline", () => {
    expect(resolveTripName({ tripNumber: 1 }, 1)).toBe("Central Mexico");
    expect(resolveTripName({ tripName: "Spain and Andalusia" }, 2)).toBe(
      "Spain and Andalusia",
    );
  });
});
