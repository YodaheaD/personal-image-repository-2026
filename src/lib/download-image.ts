export type DownloadItem = {
  url: string;
  filename: string;
};

function triggerDownload(href: string, filename: string, revoke?: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  if (!revoke) {
    a.target = "_blank";
    a.rel = "noopener noreferrer";
  }
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (revoke) URL.revokeObjectURL(revoke);
}

export async function downloadImage(url: string, filename: string): Promise<void> {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    triggerDownload(objectUrl, filename, objectUrl);
  } catch {
    triggerDownload(url, filename);
  }
}

/** One file at a time so the browser does not drop later downloads. */
export async function downloadImages(
  items: DownloadItem[],
  onProgress?: (done: number, total: number) => void,
): Promise<void> {
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    await downloadImage(item.url, item.filename);
    onProgress?.(i + 1, items.length);
    if (i < items.length - 1) {
      await new Promise((resolve) => window.setTimeout(resolve, 250));
    }
  }
}
