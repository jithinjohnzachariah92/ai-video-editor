import { getDb } from "@/server/db/client";
import { errorResponse, json, projectName, type ProjectParams } from "@/server/http";
import { loadProject } from "@/server/workspace/projects";
import { currentRenderUpload } from "@/server/youtube/uploadStore";
import { uploader } from "@/server/youtube/youtubeService";

export const dynamic = "force-dynamic";

/** Ask YouTube again how processing of the current upload is going (after the studio stopped asking). */
export const POST = async (_request: Request, context: ProjectParams) => {
  try {
    const name = await projectName(context);
    const upload = currentRenderUpload(getDb(), name, (await loadProject(name))?.lastRender?.runId);
    if (upload?.status !== "done" || !upload.youtubeId) return json({ error: "There's no uploaded video to check." }, 409);
    void uploader().followProcessing(upload.id);
    return json({ checking: upload.id }, 202);
  } catch (error) {
    return errorResponse(error);
  }
};
