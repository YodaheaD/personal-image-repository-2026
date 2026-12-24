import { describe, expect, it } from "vitest";
import {
  ROOT_PARENT,
  breadcrumbPath,
  buildAlbumTree,
  collectDescendantIds,
  imagesInAlbum,
  membershipKey,
  paginateList,
  parentChainHasCycle,
  photoCountsByAlbum,
  resolveLibraryImageName,
  splitNewMemberships,
  type AlbumImageRecord,
  type AlbumRecord,
} from "@/server/albums";

function album(
  id: string,
  name: string,
  parentId = ROOT_PARENT,
  coverImage: string | null = null,
): AlbumRecord {
  return {
    id,
    name,
    parentId,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    coverImage,
  };
}

function image(albumId: string, imageName: string, addedAt = "2026-01-01T00:00:00.000Z"): AlbumImageRecord {
  return { albumId, imageName, addedAt };
}

const nested: AlbumRecord[] = [
  album("italy", "Italy 2024"),
  album("rome", "Rome", "italy"),
  album("day1", "Day 1", "rome"),
  album("deep", "Night walk", "day1"),
  album("florence", "Florence", "italy"),
  album("spain", "Spain"),
];

describe("album hierarchy", () => {
  it("builds an unlimited nested tree with direct counts only", () => {
    const images = [
      image("italy", "a.heic"),
      image("rome", "b.heic"),
      image("rome", "c.heic"),
      image("deep", "d.heic"),
    ];
    const tree = buildAlbumTree(nested, photoCountsByAlbum(images));
    expect(tree.map((node) => node.id)).toEqual(["italy", "spain"]);

    const italy = tree[0];
    expect(italy.childCount).toBe(2);
    expect(italy.photoCount).toBe(1);
    expect(italy.children.map((node) => node.id)).toEqual(["florence", "rome"]);

    const rome = italy.children.find((node) => node.id === "rome")!;
    expect(rome.photoCount).toBe(2);
    expect(rome.children[0].id).toBe("day1");
    expect(rome.children[0].children[0].id).toBe("deep");
    expect(rome.children[0].children[0].photoCount).toBe(1);
  });

  it("returns only direct children and photos for contents", () => {
    const images = [
      image("italy", "cover.heic"),
      image("rome", "nested.heic"),
    ];
    const directChildren = nested.filter((row) => row.parentId === "italy");
    const directPhotos = imagesInAlbum(images, "italy");
    expect(directChildren.map((row) => row.id).sort()).toEqual([
      "florence",
      "rome",
    ]);
    expect(directPhotos.map((row) => row.imageName)).toEqual(["cover.heic"]);
  });

  it("builds breadcrumbs from root through the current album", () => {
    expect(breadcrumbPath(nested, "deep")).toEqual([
      { id: "root", name: "Albums" },
      { id: "italy", name: "Italy 2024" },
      { id: "rome", name: "Rome" },
      { id: "day1", name: "Day 1" },
      { id: "deep", name: "Night walk" },
    ]);
  });

  it("rejects a parent cycle in existing data", () => {
    const cyclic = [
      album("a", "A", "b"),
      album("b", "B", "a"),
    ];
    expect(parentChainHasCycle(cyclic, "a")).toBe(true);
    expect(parentChainHasCycle(nested, "rome")).toBe(false);
  });

  it("collects descendant album ids for cascade delete", () => {
    expect(collectDescendantIds(nested, "rome").sort()).toEqual([
      "day1",
      "deep",
      "rome",
    ]);
    expect(collectDescendantIds(nested, "spain")).toEqual(["spain"]);
  });

  it("keeps cascade delete scoped to album ids, not library photo names", () => {
    const images = [
      image("rome", "2024-06-01_10-00-00_001.heic"),
      image("day1", "2024-06-02_11-00-00_002.heic"),
      image("spain", "keep-in-library.heic"),
    ];
    const deletedAlbumIds = collectDescendantIds(nested, "rome");
    const deletedMemberships = images.filter((row) =>
      deletedAlbumIds.includes(row.albumId),
    );
    expect(deletedAlbumIds.every((id) => nested.some((album) => album.id === id))).toBe(
      true,
    );
    expect(deletedMemberships.map((row) => row.imageName).sort()).toEqual([
      "2024-06-01_10-00-00_001.heic",
      "2024-06-02_11-00-00_002.heic",
    ]);
    expect(images.some((row) => row.albumId === "spain")).toBe(true);
  });
});

describe("album membership", () => {
  it("treats a repeated add as a skip", () => {
    const existing = [membershipKey("rome", "b.heic")];
    expect(splitNewMemberships(existing, "rome", ["b.heic", "c.heic", "c.heic"])).toEqual({
      added: ["c.heic"],
      skipped: ["b.heic", "c.heic"],
    });
  });

  it("resolves library filenames case-insensitively and from webp names", () => {
    const keys = [
      "2025-11-15_22-04-50_015.heic",
      "2020-12-23_15-47-59_998.HEIC",
    ];
    expect(resolveLibraryImageName("2025-11-15_22-04-50_015.heic", keys)).toBe(
      "2025-11-15_22-04-50_015.heic",
    );
    expect(resolveLibraryImageName("2020-12-23_15-47-59_998.heic", keys)).toBe(
      "2020-12-23_15-47-59_998.HEIC",
    );
    expect(resolveLibraryImageName("2025-11-15_22-04-50_015.webp", keys)).toBe(
      "2025-11-15_22-04-50_015.heic",
    );
    expect(resolveLibraryImageName("missing.heic", keys)).toBeNull();
  });

  it("paginates album photos", () => {
    const items = ["a", "b", "c"];
    expect(paginateList(items, 2, 1)).toEqual({
      pageItems: ["b"],
      pagination: {
        currentPage: 2,
        itemsPerPage: 1,
        hasNextPage: true,
        hasPreviousPage: true,
      },
    });
  });
});
