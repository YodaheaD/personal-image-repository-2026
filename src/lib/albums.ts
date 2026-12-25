import axios from "axios";
import type { AlbumTreeNode, ImageRecord } from "@/lib/api/types";

export function apiErrorMessage(err: unknown, fallback: string): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as { error?: string } | undefined;
    if (data?.error) return data.error;
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

export function libraryImageName(img: ImageRecord): string | null {
  for (const key of ["RowKey", "rowKey", "filename", "imageName", "name"] as const) {
    const value = img[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  const blob = typeof img.blobName === "string" ? img.blobName.trim() : "";
  return blob || null;
}

export function flattenAlbumTree(
  nodes: AlbumTreeNode[],
  depth = 0,
): Array<AlbumTreeNode & { depth: number }> {
  const out: Array<AlbumTreeNode & { depth: number }> = [];
  for (const node of nodes) {
    out.push({ ...node, depth });
    if (node.children?.length) {
      out.push(...flattenAlbumTree(node.children, depth + 1));
    }
  }
  return out;
}
