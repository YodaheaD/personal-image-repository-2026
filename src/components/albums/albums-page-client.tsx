"use client";

import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { Folder } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { NewAlbumDialog } from "@/components/albums/new-album-dialog";
import { ImageGallery } from "@/components/images/image-gallery";
import { Button } from "@/components/ui/button";
import { createAlbum, fetchAlbumContents } from "@/lib/api/client";
import type {
  AlbumContentsResponse,
  AlbumPathItem,
  AlbumSummary,
} from "@/lib/api/types";
import { buildThumbnailUrl } from "@/lib/Blob_Container_locations";
import { apiErrorMessage } from "@/lib/albums";
import { filterDisplayableImages } from "@/lib/image-urls";

const PAGE_LIMIT = 50;

function coverUrl(
  album: AlbumSummary,
  sasToken?: string | null,
): string | null {
  if (!album.coverBlobName || !sasToken) return null;
  return buildThumbnailUrl(album.coverBlobName, sasToken);
}

export function AlbumsPageClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const albumId = searchParams.get("albumId") || "root";

  const [contents, setContents] = useState<AlbumContentsResponse | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAlbumContents({
        albumId,
        page,
        limit: PAGE_LIMIT,
      });
      setContents(res);
    } catch (err: unknown) {
      setContents(null);
      setError(apiErrorMessage(err, "Failed to load albums"));
    } finally {
      setLoading(false);
    }
  }, [albumId, page]);

  useEffect(() => {
    setPage(1);
  }, [albumId]);

  useEffect(() => {
    void load();
  }, [load]);

  const path: AlbumPathItem[] = contents?.path ?? [
    { id: "root", name: "Albums" },
  ];
  const childAlbums = contents?.albums ?? [];
  const sasToken = contents?.sasToken ?? null;
  const displayable = useMemo(
    () => filterDisplayableImages(contents?.data ?? [], sasToken).displayable,
    [contents?.data, sasToken],
  );
  const parentLabel =
    albumId === "root"
      ? "Albums"
      : (contents?.album?.name ?? "this album");
  const hasNext = Boolean(contents?.pagination?.hasNextPage);
  const hasPrev = Boolean(contents?.pagination?.hasPreviousPage);

  function openAlbum(id: string) {
    if (id === "root") router.push("/albums");
    else router.push(`/albums?albumId=${encodeURIComponent(id)}`);
  }

  async function handleCreate(name: string) {
    setCreating(true);
    setCreateError(null);
    try {
      await createAlbum({
        name,
        parentId: albumId === "root" ? "root" : albumId,
      });
      setCreateOpen(false);
      await load();
    } catch (err: unknown) {
      setCreateError(apiErrorMessage(err, "Failed to create album"));
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden px-3 py-4 sm:px-4">
      <div className="mb-3 flex shrink-0 flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold text-[var(--foreground)]">
            Albums
          </h1>
          <nav className="mt-1 flex flex-wrap items-center gap-1 text-sm text-[var(--muted-foreground)]">
            {path.map((item, index) => (
              <span key={item.id} className="flex items-center gap-1">
                {index > 0 ? <span>/</span> : null}
                <button
                  type="button"
                  className="hover:text-[var(--foreground)]"
                  onClick={() => openAlbum(item.id)}
                >
                  {item.name}
                </button>
              </span>
            ))}
          </nav>
        </div>
        <div className="flex items-center gap-2">
          {albumId !== "root" && (hasPrev || hasNext) ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!hasPrev || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!hasNext || loading}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </>
          ) : null}
          <Button type="button" onClick={() => setCreateOpen(true)}>
            New album
          </Button>
        </div>
      </div>

      {error ? (
        <p className="mb-3 shrink-0 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200">
          {error}
        </p>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {loading ? (
          <p className="text-sm text-[var(--muted-foreground)]">Loading…</p>
        ) : (
          <>
            {childAlbums.length > 0 ? (
              <ul className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {childAlbums.map((album) => {
                  const src = coverUrl(album, sasToken);
                  return (
                    <li key={album.id}>
                      <button
                        type="button"
                        className="w-full overflow-hidden rounded-md border border-[var(--border)] bg-[var(--muted)] text-left hover:opacity-95"
                        onClick={() => openAlbum(album.id)}
                      >
                        <div className="relative aspect-square bg-[var(--muted)]">
                          {src ? (
                            <Image
                              src={src}
                              alt=""
                              fill
                              unoptimized
                              className="object-cover"
                              sizes="(max-width:640px) 50vw, 20vw"
                            />
                          ) : (
                            <div className="flex h-full items-center justify-center text-[var(--muted-foreground)]">
                              <Folder className="h-10 w-10" />
                            </div>
                          )}
                        </div>
                        <div className="px-2 py-2">
                          <p className="truncate text-sm font-medium">
                            {album.name}
                          </p>
                          <p className="text-xs text-[var(--muted-foreground)]">
                            {album.childCount} album
                            {album.childCount === 1 ? "" : "s"} · {album.photoCount}{" "}
                            photo{album.photoCount === 1 ? "" : "s"}
                          </p>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}

            {albumId !== "root" ? (
              displayable.length > 0 ? (
                <ImageGallery images={displayable} sasToken={sasToken} />
              ) : childAlbums.length === 0 ? (
                <p className="py-12 text-center text-sm text-[var(--muted-foreground)]">
                  This album is empty. Add photos from Images.
                </p>
              ) : null
            ) : childAlbums.length === 0 ? (
              <p className="py-12 text-center text-sm text-[var(--muted-foreground)]">
                No albums yet. Create one to get started.
              </p>
            ) : null}
          </>
        )}
      </div>

      <NewAlbumDialog
        open={createOpen}
        parentLabel={parentLabel}
        busy={creating}
        error={createError}
        onClose={() => {
          if (!creating) {
            setCreateOpen(false);
            setCreateError(null);
          }
        }}
        onCreate={handleCreate}
      />
    </div>
  );
}
