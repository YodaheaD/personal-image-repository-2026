"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { GalleryLightbox } from "@/components/images/gallery-lightbox";
import type { ImageRecord } from "@/lib/api/types";
import {
  displayImageLabel,
  resolveDetailImageUrl,
  resolveGridImageUrl,
} from "@/lib/image-urls";
import { cn } from "@/lib/utils";

interface Props {
  images: ImageRecord[];
  /** Shared SAS from paginated response — builds thumb/compressed URLs. */
  sasToken?: string | null;
  /** Show Add to album in the lightbox menu. */
  enableAddToAlbum?: boolean;
  /** Click tiles to select instead of opening the lightbox. */
  selectMode?: boolean;
  selectedIds?: ReadonlySet<string>;
  onToggleSelect?: (image: ImageRecord, id: string) => void;
  selectionId?: (image: ImageRecord, index: number) => string;
}

/**
 * Azure blob URLs are loaded with unoptimized next/image so the App Service
 * never proxies them through /_next/image (409 when the optimizer cannot
 * anonymously fetch private compressedimages / thumbnailimages blobs).
 */
function BlobImage({
  src,
  fallbackSrc,
  alt,
  className,
  sizes,
}: {
  src: string;
  /** On 404/403 (missing thumb), swap to this URL once. */
  fallbackSrc?: string | null;
  alt: string;
  className?: string;
  sizes?: string;
}) {
  const [current, setCurrent] = useState(src);

  useEffect(() => {
    setCurrent(src);
  }, [src]);

  return (
    <Image
      src={current}
      alt={alt}
      fill
      sizes={sizes}
      unoptimized
      className={className}
      onError={() => {
        if (fallbackSrc && current !== fallbackSrc) {
          setCurrent(fallbackSrc);
        }
      }}
    />
  );
}

export function ImageGallery({
  images,
  sasToken,
  enableAddToAlbum,
  selectMode = false,
  selectedIds,
  onToggleSelect,
  selectionId,
}: Props) {
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  if (images.length === 0) {
    return (
      <p className="py-12 text-center text-sm text-[var(--muted-foreground)]">
        No images match the current filters.
      </p>
    );
  }

  return (
    <>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-6">
        {images.map((img, index) => {
          const id = selectionId
            ? selectionId(img, index)
            : String(img.RowKey ?? img.blobName ?? img.name ?? index);
          const gridSrc = resolveGridImageUrl(img, sasToken);
          const detailSrc = resolveDetailImageUrl(img, sasToken);
          const title = displayImageLabel(img);
          const selected = Boolean(selectedIds?.has(id));

          if (!gridSrc && !detailSrc) return null;

          const cellSrc = gridSrc ?? detailSrc!;
          const cellFallback =
            detailSrc && detailSrc !== cellSrc ? detailSrc : null;

          return (
            <li key={id} className="min-w-0">
              <button
                type="button"
                className={cn(
                  "relative aspect-square w-full overflow-hidden rounded-md border bg-[var(--muted)] text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]",
                  selected
                    ? "border-[var(--primary)] ring-2 ring-[var(--primary)]"
                    : "border-[var(--border)]",
                )}
                aria-label={
                  selectMode
                    ? `${selected ? "Deselect" : "Select"} ${title}`
                    : `Open ${title}`
                }
                aria-pressed={selectMode ? selected : undefined}
                onClick={() => {
                  if (selectMode) onToggleSelect?.(img, id);
                  else setViewerIndex(index);
                }}
              >
                <BlobImage
                  src={cellSrc}
                  fallbackSrc={cellFallback}
                  alt={title}
                  sizes="(max-width:640px) 50vw, (max-width:768px) 33vw, (max-width:1024px) 25vw, (max-width:1280px) 20vw, 16vw"
                  className="object-cover"
                />
                {selectMode ? (
                  <span
                    className={cn(
                      "absolute left-2 top-2 flex h-6 w-6 items-center justify-center rounded-full border text-white",
                      selected
                        ? "border-white bg-[var(--primary)]"
                        : "border-white/80 bg-black/40",
                    )}
                    aria-hidden
                  >
                    {selected ? <Check className="h-4 w-4" /> : null}
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>

      <GalleryLightbox
        images={images}
        sasToken={sasToken}
        index={viewerIndex}
        onIndexChange={setViewerIndex}
        enableAddToAlbum={enableAddToAlbum}
      />
    </>
  );
}
