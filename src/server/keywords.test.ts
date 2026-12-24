import { describe, expect, it } from "vitest";
import {
  UnknownTagError,
  keywordSet,
  loadKeywords,
  validateTags,
} from "@/server/keywords";

describe("keywords", () => {
  it("loads an alphabetical unique lowercase vocabulary", () => {
    const words = loadKeywords();
    expect(words).toEqual([...words].sort());
    expect(words).toEqual([...new Set(words)].sort());
    expect(words.every((w) => w === w.toLowerCase())).toBe(true);
    expect(keywordSet().has("fish")).toBe(true);
  });

  it("normalizes and rejects unknown tags", () => {
    expect(validateTags(null)).toEqual([]);
    expect(validateTags(["Fish", "DOG", "fish"])).toEqual(["fish", "dog"]);
    expect(() => validateTags(["fish", "not-a-real-tag", "zzz"])).toThrow(
      UnknownTagError,
    );
  });
});
