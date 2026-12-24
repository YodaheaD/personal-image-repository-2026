"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface Props {
  open: boolean;
  parentLabel: string;
  busy?: boolean;
  error?: string | null;
  onClose: () => void;
  onCreate: (name: string) => Promise<void> | void;
}

export function NewAlbumDialog({
  open,
  parentLabel,
  busy,
  error,
  onClose,
  onCreate,
}: Props) {
  const [name, setName] = useState("");

  useEffect(() => {
    if (open) setName("");
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4">
      <form
        className="w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--background)] p-5 shadow-lg"
        onSubmit={(e) => {
          e.preventDefault();
          const trimmed = name.trim();
          if (!trimmed || busy) return;
          void onCreate(trimmed);
        }}
      >
        <h2 className="text-lg font-semibold">New album</h2>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          Create inside {parentLabel}.
        </p>
        <div className="mt-4 space-y-2">
          <Label htmlFor="album-name">Name</Label>
          <Input
            id="album-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Album name"
            autoFocus
            disabled={busy}
          />
        </div>
        {error ? (
          <p className="mt-3 text-sm text-red-700 dark:text-red-300">{error}</p>
        ) : null}
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || !name.trim()}>
            {busy ? "Creating…" : "Create"}
          </Button>
        </div>
      </form>
    </div>
  );
}
