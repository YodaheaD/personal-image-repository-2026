import { NextRequest, NextResponse } from "next/server";
import { sanitizeForJson } from "@/server/json-safe";

export function jsonResponse(payload: unknown, status = 200): NextResponse {
  return NextResponse.json(sanitizeForJson(payload), { status });
}

export function textResponse(body: string, status = 200): NextResponse {
  return new NextResponse(body, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

export function emptyResponse(status = 204): NextResponse {
  return new NextResponse(null, { status });
}

export function qp(req: NextRequest, name: string): string | null {
  const value = req.nextUrl.searchParams.get(name);
  if (value == null || value === "") return null;
  return value;
}

export function qpMulti(req: NextRequest, name: string): string[] {
  const rawList = req.nextUrl.searchParams.getAll(name);
  const source = rawList.length ? rawList : [];
  if (!source.length) {
    const single = qp(req, name);
    if (single == null) return [];
    source.push(single);
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of source) {
    for (const part of String(raw).split(",")) {
      const value = part.trim();
      if (!value) continue;
      const key = value.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(value);
    }
  }
  return out;
}

export async function readJsonBody(
  req: NextRequest,
): Promise<Record<string, unknown> | unknown[] | null> {
  try {
    return (await req.json()) as Record<string, unknown> | unknown[];
  } catch {
    return null;
  }
}

export function parseSkipCache(raw: string | null): boolean {
  if (raw == null) return false;
  return ["1", "true", "yes"].includes(raw.trim().toLowerCase());
}
