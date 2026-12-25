"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  addImagesToAlbum,
  createAlbum,
  fetchAlbumTree,
} from "@/lib/api/client";
import type { AlbumTreeNode } from "@/lib/api/types";
import { apiErrorMessage, flattenAlbumTree } from "@/lib/albums";
import { cn } from "@/lib/utils";

interface Props {
  open: boolean;
  imageName: string | null;
  onClose: () => void;
}

export function AddToAlbumDialog({ open, imageName, onClose }: Props) {
  const [tree, setTree] = useState<AlbumTreeNode[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const flat = useMemo(() => flattenAlbumTree(tree), [tree]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setSelectedId(null);
    setNewName("");
    setError(null);
    setStatus(null);
    setLoading(true);
    fetchAlbumTree()
      .then((res) => {
        if (!cancelled) setTree(res.albums ?? []);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setTree([]);
          setError(apiErrorMessage(err, "Failed to load albums"));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  async function handleCreateAndSelect() {
    const name = newName.trim();
    if (!name || saving) return;
    setSaving(true);
    setError(null);
    try {
      const created = await createAlbum({ name, parentId: "root" });
      const next = await fetchAlbumTree();
      setTree(next.albums ?? []);
      setSelectedId(created.album.id);
      setNewName("");
    } catch (err: unknown) {
      setError(apiErrorMessage(err, "Failed to create album"));
    } finally {
      setSaving(false);
    }
  }

  async function handleAdd() {
    if (!selectedId || !imageName || saving) return;
    setSaving(true);
    setError(null);
    setStatus(null);
    try {
      const result = await addImagesToAlbum({
        albumId: selectedId,
        images: [imageName],
      });
      if (result.added.length) {
        setStatus("Added to album.");
      } else if (result.skipped.length) {
        setStatus("Already in that album.");
      } else {
        setError("Could not add this image.");
        return;
      }
      window.setTimeout(() => onClose(), 700);
    } catch (err: unknown) {
      setError(apiErrorMessage(err, "Failed to add image"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-to-album-title"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <div
        className="flex max-h-[80vh] w-full max-w-md flex-col rounded-lg border border-[var(--border)] bg-[var(--background)] p-5 text-[var(--foreground)] shadow-lg"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="add-to-album-title" className="text-lg font-semibold">
          Add to album
        </h2>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          Choose an album for this photo. Nested albums are included.
        </p>

        <div className="mt-4 min-h-0 flex-1 overflow-y-auto rounded-md border border-[var(--border)]">
          {loading ? (
            <p className="px-3 py-4 text-sm text-[var(--muted-foreground)]">
              Loading albums…
            </p>
          ) : flat.length === 0 ? (
            <p className="px-3 py-4 text-sm text-[var(--muted-foreground)]">
              No albums yet. Create one below.
            </p>
          ) : (
            <ul>
              {flat.map((album) => (
                <li key={album.id}>
                  <button
                    type="button"
                    className={cn(
                      "flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-[var(--muted)]",
                      selectedId === album.id && "bg-[var(--muted)] font-medium",
                    )}
                    style={{ paddingLeft: `${12 + album.depth * 16}px` }}
                    onClick={() => setSelectedId(album.id)}
                  >
                    <span className="truncate">{album.name}</span>
                    <span className="ml-2 shrink-0 text-xs text-[var(--muted-foreground)]">
                      {album.photoCount}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="mt-3 flex gap-2">
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New album name"
            disabled={saving}
          />
          <Button
            type="button"
            variant="outline"
            disabled={saving || !newName.trim()}
            onClick={() => void handleCreateAndSelect()}
          >
            Create
          </Button>
        </div>

        {error ? (
          <p className="mt-3 text-sm text-red-700 dark:text-red-300">{error}</p>
        ) : null}
        {status ? (
          <p className="mt-3 text-sm text-[var(--muted-foreground)]">{status}</p>
        ) : null}

        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={saving || !selectedId || !imageName}
            onClick={() => void handleAdd()}
          >
            {saving ? "Adding…" : "Add"}
          </Button>
        </div>
      </div>
    </div>
  );
}
