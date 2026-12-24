import { Suspense } from "react";
import { AlbumsPageClient } from "@/components/albums/albums-page-client";

export default function AlbumsPage() {
  return (
    <Suspense
      fallback={
        <p className="px-4 py-6 text-sm text-[var(--muted-foreground)]">
          Loading…
        </p>
      }
    >
      <AlbumsPageClient />
    </Suspense>
  );
}
