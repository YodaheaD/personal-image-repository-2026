import { NextRequest, NextResponse } from "next/server";
import { getJournalSnapshot, invalidateJournal } from "@/server/cache";
import { journalBucket } from "@/server/blob-store";
import { partitionKeyOf, rowKeyOf, type Entity } from "@/server/entity";
import {
  emptyResponse,
  jsonResponse,
  parseSkipCache,
  qp,
  readJsonBody,
  textResponse,
} from "@/server/http";
import { groupJournalList } from "@/server/journal-logic";
import { StorageNotConfiguredError } from "@/server/storage";
import { journalTable } from "@/server/table-store";

function storageError(err: unknown): NextResponse {
  if (err instanceof StorageNotConfiguredError) {
    return jsonResponse(
      { error: "Storage is not configured.", details: err.message },
      500,
    );
  }
  console.error("Storage error in journal route", err);
  return textResponse("Internal server error", 500);
}

async function bodyRecord(req: NextRequest): Promise<Record<string, unknown>> {
  const body = await readJsonBody(req);
  if (body && typeof body === "object" && !Array.isArray(body)) {
    return body as Record<string, unknown>;
  }
  return {};
}

function pick(
  req: NextRequest,
  body: Record<string, unknown>,
  ...keys: string[]
): string | null {
  for (const key of keys) {
    const q = qp(req, key);
    if (q) return q;
    const raw = body[key];
    if (typeof raw === "string" && raw.trim()) return raw.trim();
    if (typeof raw === "number" && Number.isFinite(raw)) return String(raw);
  }
  return null;
}

async function journalRows(req: NextRequest): Promise<Entity[]> {
  const skipCache = parseSkipCache(qp(req, "skipCache"));
  try {
    return await getJournalSnapshot(skipCache);
  } catch {
    return journalTable.straightQuery();
  }
}

export async function handleMakeFolder(req: NextRequest): Promise<NextResponse> {
  const body = await bodyRecord(req);
  const nameoffolder = pick(req, body, "nameoffolder", "folder", "foldername");
  const startDate = pick(req, body, "startDate");
  const endDate = pick(req, body, "endDate");
  const tripNumber = pick(req, body, "tripNumber");

  if (!nameoffolder) return textResponse("Please provide a folder name", 400);
  if (!startDate || !endDate || !tripNumber) {
    return textResponse(
      "Please provide a startDate, endDate and tripNumber",
      400,
    );
  }

  const data: Entity = {
    PartitionKey: "journal",
    partitionKey: "journal",
    RowKey: `${nameoffolder}-Untitled`,
    rowKey: `${nameoffolder}-Untitled`,
    folder: String(nameoffolder),
    name: "Untitled",
    images: "",
    startDate: String(startDate),
    endDate: String(endDate),
    tripNumber: Number(tripNumber),
  };

  try {
    const allData = await journalRows(req);
    const allRowKeys = allData.map((e) => rowKeyOf(e));
    if (allRowKeys.includes(String(data.RowKey))) {
      return textResponse(`RowKey ${data.RowKey} already exists`, 400);
    }
    const insertResult = await journalTable.insertEntity(data);
    if (insertResult !== "OK") return textResponse(String(insertResult), 400);
    await journalBucket.uploadBuffer(`${nameoffolder}/Untitled.txt`, "");
    invalidateJournal();
    return textResponse("Data inserted");
  } catch (err) {
    if (err instanceof StorageNotConfiguredError) return storageError(err);
    console.error("Error creating journal folder blob", err);
    return textResponse("Error in creating a text file for folder", 400);
  }
}

export async function handleAddName(req: NextRequest): Promise<NextResponse> {
  const body = await bodyRecord(req);
  const foldername = pick(req, body, "foldername", "folder");
  const name = pick(req, body, "name");
  if (!foldername || !name) {
    return textResponse("Please provide a folder name and a name", 400);
  }

  try {
    const allData = await journalRows(req);
    const matchesFolder = allData.filter(
      (e) =>
        e.folder === foldername &&
        e.startDate &&
        e.endDate &&
        e.tripNumber != null,
    );
    if (!matchesFolder.length) {
      return textResponse(`Folder ${foldername} does not exist`, 400);
    }
    const template = matchesFolder[0];
    const data: Entity = {
      PartitionKey: "journal",
      partitionKey: "journal",
      RowKey: `${foldername}-${name}`,
      rowKey: `${foldername}-${name}`,
      folder: String(foldername),
      name: String(name),
      images: "",
      startDate: String(template.startDate),
      endDate: String(template.endDate),
      tripNumber: Number(template.tripNumber),
    };

    const allFolders = allData.map((e) => e.folder);
    if (!allFolders.includes(foldername)) {
      return textResponse(`Folder ${foldername} does not exist`, 400);
    }
    const allRowKeys = allData.map((e) => rowKeyOf(e));
    if (allRowKeys.includes(String(data.RowKey))) {
      return textResponse(`RowKey ${data.RowKey} already exists`, 400);
    }

    await journalBucket.uploadBuffer(`${foldername}/${name}.txt`, "");
    const insertResult = await journalTable.insertEntity(data);
    if (insertResult !== "OK") return textResponse(String(insertResult), 500);
    invalidateJournal();
    return textResponse(`SUCCESS: Added name ${name} to folder ${foldername}`);
  } catch (err) {
    return storageError(err);
  }
}

export async function handleAddImages(req: NextRequest): Promise<NextResponse> {
  const body = await bodyRecord(req);
  const trip = pick(req, body, "Trip", "trip");
  const folder = pick(req, body, "Folder", "folder", "foldername");
  const story = pick(req, body, "Story", "story", "name");
  const images = Array.isArray(body.images) ? body.images : null;

  if (!trip || !folder || !story) {
    return textResponse("Please provide Trip, Folder, and Story", 400);
  }
  if (!images) {
    return textResponse("Please provide images array in body", 400);
  }

  const rowKey = `${folder}-${story}`;
  try {
    const allData = await journalRows(req);
    const entry = allData.find(
      (item) => partitionKeyOf(item) === "journal" && rowKeyOf(item) === rowKey,
    );
    if (!entry) {
      return textResponse(`Entry with rowKey ${rowKey} not found`, 404);
    }

    const ordered = [...images].sort((a, b) => {
      const ao =
        a && typeof a === "object"
          ? Number((a as { imageOrder?: unknown }).imageOrder || 0)
          : 0;
      const bo =
        b && typeof b === "object"
          ? Number((b as { imageOrder?: unknown }).imageOrder || 0)
          : 0;
      return ao - bo;
    });
    const imagesString = ordered
      .map((img) => {
        if (typeof img === "string") return img;
        if (img && typeof img === "object") {
          return String((img as { imageName?: unknown }).imageName || "");
        }
        return "";
      })
      .join(",");

    const updated = {
      ...entry,
      images: imagesString,
      partitionKey: partitionKeyOf(entry) || "journal",
      rowKey: rowKeyOf(entry),
    };
    await journalTable.updateEntity(updated);
    invalidateJournal();
    return textResponse("RECIEVED");
  } catch (err) {
    if (err instanceof StorageNotConfiguredError) return storageError(err);
    console.error("Error updating journal images", err);
    return textResponse("Error updating entry", 500);
  }
}

export async function handleRemoveImages(req: NextRequest): Promise<NextResponse> {
  const body = await bodyRecord(req);
  const foldername = pick(req, body, "foldername", "folder");
  const name = pick(req, body, "name");
  let images = pick(req, body, "images");
  if (!images && Array.isArray(body.images)) {
    images = body.images.map(String).join(",");
  }

  if (!foldername || !name) {
    return textResponse("Please provide a folder name and name", 400);
  }
  if (!images) {
    return textResponse("Please provide images to remove", 400);
  }

  try {
    const allData = await journalRows(req);
    const allFolders = allData.map((e) => e.folder);
    if (!allFolders.includes(foldername)) {
      return textResponse(`Folder ${foldername} does not exist`, 400);
    }
    const namesInFolder = allData
      .filter((e) => e.folder === foldername)
      .map((e) => e.name);
    if (!namesInFolder.includes(name)) {
      return textResponse(
        `Name ${name} does not exist in folder ${foldername} with Titles: ${namesInFolder.join(", ")}`,
        400,
      );
    }
    const findOld = allData.find((e) => rowKeyOf(e) === `${foldername}-${name}`);
    if (!findOld) return textResponse("Name not found", 400);

    const currentImages = String(findOld.images || "")
      .split(",")
      .map((img) => img.trim())
      .filter(Boolean);
    const incoming = images
      .split(",")
      .map((img) => img.trim())
      .filter(Boolean);
    const newArr = currentImages.filter((img) => !incoming.includes(img));
    if (newArr.length === currentImages.length) {
      return textResponse(
        "No images removed, please check the names exist in Title",
        400,
      );
    }

    await journalTable.updateEntity({
      ...findOld,
      images: newArr.join(","),
      partitionKey: partitionKeyOf(findOld) || "journal",
      rowKey: rowKeyOf(findOld),
    });
    invalidateJournal();
    return textResponse(` Images removed from  ${name}`);
  } catch (err) {
    if (err instanceof StorageNotConfiguredError) return storageError(err);
    console.error("Error removing journal images", err);
    return textResponse("Error in removing images", 400);
  }
}

export async function handleDeleteName(req: NextRequest): Promise<NextResponse> {
  const body = await bodyRecord(req);
  const foldername = pick(req, body, "foldername", "folder");
  const name = pick(req, body, "name");
  if (!foldername || !name) {
    return textResponse("Please provide a folder name and name", 400);
  }

  try {
    const allData = await journalRows(req);
    const allFolders = allData.map((e) => e.folder);
    if (!allFolders.includes(foldername)) {
      return textResponse(`Folder ${foldername} does not exist`, 400);
    }
    const findOld = allData.find((e) => rowKeyOf(e) === `${foldername}-${name}`);
    if (!findOld) return textResponse("Name not found", 400);

    await journalBucket.deleteBlob(`${foldername}/${name}.txt`);
    await journalTable.deleteEntity(
      partitionKeyOf(findOld) || "journal",
      rowKeyOf(findOld),
    );
    invalidateJournal();
    return textResponse(` Name deleted: ${name} from folder: ${foldername}`);
  } catch (err) {
    if (err instanceof StorageNotConfiguredError) return storageError(err);
    console.error("Error deleting journal name", err);
    return textResponse(`Error in deleting name from folder: ${foldername}`, 400);
  }
}

export async function handleReturnList(req: NextRequest): Promise<NextResponse> {
  try {
    const allData = await journalRows(req);
    return jsonResponse(groupJournalList(allData));
  } catch (err) {
    return storageError(err);
  }
}

export async function handleReturnText(req: NextRequest): Promise<NextResponse> {
  const foldername = qp(req, "foldername");
  const name = qp(req, "name");
  if (!foldername || !name) {
    return textResponse("Please provide a folder name and name", 400);
  }

  const blobName = `${foldername}/${name}.txt`;
  try {
    const content = await journalBucket.download(blobName);
    const text = content.toString("utf-8");
    if (!text) return emptyResponse(204);

    const allData = await journalRows(req);
    const storyData = allData.find(
      (e) => e.folder === foldername && e.name === name,
    );
    let imagesData: string | string[] = "";
    if (storyData?.images) {
      imagesData = String(storyData.images)
        .split(",")
        .map((img) => img.trim())
        .filter(Boolean);
    }
    return jsonResponse([text, imagesData]);
  } catch (err) {
    if (err instanceof StorageNotConfiguredError) return storageError(err);
    console.error(`Failed to retrieve text for ${blobName}`, err);
    return textResponse(` Failed to retrieve text for ${blobName}`, 500);
  }
}

export async function handleEditStory(req: NextRequest): Promise<NextResponse> {
  const body = await readJsonBody(req);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return textResponse("Invalid JSON body", 400);
  }
  const foldername = body.foldername;
  const name = body.name;
  const data = body.data;
  if (!foldername || !name || data == null) {
    return textResponse("Please provide foldername, name, and data", 400);
  }

  const blobPath = `${foldername}/${name}.txt`;
  try {
    try {
      await journalBucket.download(blobPath);
    } catch {
      return emptyResponse(204);
    }
    await journalBucket.uploadBuffer(blobPath, String(data));
    return textResponse("Edited story successfully");
  } catch (err) {
    if (err instanceof StorageNotConfiguredError) return storageError(err);
    console.error(`Error updating story for ${blobPath}`, err);
    return textResponse("Error updating story", 500);
  }
}
