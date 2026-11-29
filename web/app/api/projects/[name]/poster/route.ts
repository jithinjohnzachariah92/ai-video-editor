import { relative } from "node:path";

import { errorResponse, projectName, type ProjectParams } from "@/server/http";
import { mediaResponse } from "@/server/media/mediaFiles";
import { mediaHome } from "@/server/workspace/paths";
import { runToolkit } from "@/server/youtube/packageFiles";

export const dynamic = "force-dynamic";

/**
 * A small still of the project's newest final render, for the lists. The toolkit makes and caches it
 * (`ave poster`, one per render); the URL carries the render's run id, so the browser may keep it forever.
 */
export const GET = async (request: Request, context: ProjectParams) => {
  try {
    const name = await projectName(context);
    const result = await runToolkit(["poster", name]);
    const path = result.stdout.trim().split("\n").pop() ?? "";
    if (result.code !== 0 || !path) return new Response("No poster", { status: 404 });
    const response = await mediaResponse(relative(mediaHome(), path), request.headers.get("range"));
    if (response.ok) response.headers.set("Cache-Control", "private, max-age=31536000, immutable");
    return response;
  } catch (error) {
    return errorResponse(error);
  }
};
