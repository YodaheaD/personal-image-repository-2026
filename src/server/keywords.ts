import keywordsJson from "@/lib/keywords.json";

export class UnknownTagError extends Error {
  unknown: string[];
  constructor(unknown: string[]) {
    super(`Unknown tag(s): ${unknown.join(", ")}`);
    this.name = "UnknownTagError";
    this.unknown = unknown;
  }
}

let cachedKeywords: string[] | null = null;
let cachedSet: Set<string> | null = null;

export function loadKeywords(): string[] {
  if (cachedKeywords) return cachedKeywords;
  if (!Array.isArray(keywordsJson) || !keywordsJson.every((x) => typeof x === "string")) {
    throw new Error("keywords.json must be a JSON array of strings");
  }
  cachedKeywords = [...keywordsJson];
  return cachedKeywords;
}

export function keywordSet(): Set<string> {
  if (!cachedSet) cachedSet = new Set(loadKeywords());
  return cachedSet;
}

function normalizeTagList(raw: unknown): string[] {
  if (raw == null) return [];
  let parts: string[] = [];
  if (typeof raw === "string") {
    parts = raw
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
  } else if (Array.isArray(raw)) {
    for (const item of raw) parts.push(...normalizeTagList(item));
  } else {
    const text = String(raw).trim();
    if (text) parts = [text];
  }

  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of parts) {
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

export function validateTags(raw: unknown): string[] {
  const tags = normalizeTagList(raw);
  if (!tags.length) return [];
  const allowed = keywordSet();
  const unknown = tags.filter((t) => !allowed.has(t));
  if (unknown.length) throw new UnknownTagError(unknown);
  return tags;
}
