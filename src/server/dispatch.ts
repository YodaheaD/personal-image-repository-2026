import { NextRequest, NextResponse } from "next/server";
import {
  handleCascadeFilters,
  handleDataMain,
  handleEnsureThumbnails,
  handleGetFilters,
  handleHealth,
  handleMainTest,
  handlePaginated,
} from "@/server/gallery-routes";
import {
  handleAlbumAddImages,
  handleAlbumContents,
  handleAlbumCreate,
  handleAlbumDelete,
  handleAlbumRemoveImages,
  handleAlbumTree,
} from "@/server/album-routes";
import { jsonResponse } from "@/server/http";
import {
  handleAddImages,
  handleAddName,
  handleDeleteName,
  handleEditStory,
  handleMakeFolder,
  handleRemoveImages,
  handleReturnList,
  handleReturnText,
} from "@/server/journal-routes";

type Handler = (req: NextRequest) => Promise<NextResponse>;

const ROUTES: Record<string, Partial<Record<string, Handler>>> = {
  health: { GET: handleHealth },
  "data/main": { GET: handleDataMain },
  "main/test": { GET: handleMainTest },
  "main/utils/getFilters": { GET: handleGetFilters },
  "main/utils/cascadeFilters": { GET: handleCascadeFilters },
  "main/paginated": { GET: handlePaginated },
  "main/ensureThumbnails": { POST: handleEnsureThumbnails },
  "journal/makefolder": { POST: handleMakeFolder },
  "journal/addname": { POST: handleAddName },
  "journal/addImages": { PUT: handleAddImages, POST: handleAddImages },
  "journal/removeImages": { DELETE: handleRemoveImages, POST: handleRemoveImages },
  "journal/deleteName": { DELETE: handleDeleteName, POST: handleDeleteName },
  "journal/returnList": { GET: handleReturnList },
  "journal/returnText": { GET: handleReturnText },
  "journal/editStory": { POST: handleEditStory },
  "albums/tree": { GET: handleAlbumTree },
  "albums/contents": { GET: handleAlbumContents },
  "albums/create": { POST: handleAlbumCreate },
  "albums/addImages": { POST: handleAlbumAddImages },
  "albums/removeImages": { POST: handleAlbumRemoveImages },
  "albums/delete": { POST: handleAlbumDelete },
};

export async function dispatchApi(
  req: NextRequest,
  pathParts: string[],
): Promise<NextResponse> {
  const path = pathParts.join("/");
  const methods = ROUTES[path];
  if (!methods) {
    return jsonResponse({ error: "Not found", path }, 404);
  }
  const handler = methods[req.method];
  if (!handler) {
    return jsonResponse(
      { error: "Method not allowed", path, method: req.method },
      405,
    );
  }
  return handler(req);
}
