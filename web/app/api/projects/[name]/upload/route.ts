import { getDb } from "@/server/db/client";
import { errorResponse, json, projectName, type ProjectParams } from "@/server/http";
import { projectReadiness } from "@/server/youtube/projectReadiness";
import { loadProject } from "@/server/workspace/projects";
import { currentRenderUpload, toUploadView } from "@/server/youtube/uploadStore";
import { uploader } from "@/server/youtube/youtubeService";

export const dynamic = "force-dynamic";

/** The current render's newest upload, as the pages show it. */
const view = async (name: string) => {
  const upload = currentRenderUpload(getDb(), name, (await loadProject(name))?.lastRender?.runId);
  return upload ? toUploadView(upload) : null;
};

/** The project's current upload (read again whenever the server announces an `upload` change). */
export const GET = async (_request: Request, context: ProjectParams) => {
  try {
    return json({ upload: await view(await projectName(context)) });
  } catch (error) {
    return errorResponse(error);
  }
};

/** Upload the approved render with its approved package, as private. */
export const POST = async (_request: Request, context: ProjectParams) => {
  try {
    const name = await projectName(context);
    const readiness = await projectReadiness(name);
    if (!readiness) return json({ error: "No such project." }, 404);
    if (readiness.blockers.length) return json({ error: readiness.blockers.join(" ") }, 409);
    await uploader().start(name, readiness);
    return json({ upload: await view(name) }, 202);
  } catch (error) {
    return errorResponse(error);
  }
};
