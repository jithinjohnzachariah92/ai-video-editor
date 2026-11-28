import { getDb } from "@/server/db/client";
import { errorResponse, json, projectName, type ProjectParams } from "@/server/http";
import { projectReadiness } from "@/server/youtube/projectReadiness";
import { latestUpload } from "@/server/youtube/uploadStore";
import { uploader } from "@/server/youtube/youtubeService";

export const dynamic = "force-dynamic";

const view = (name: string) => {
  const upload = latestUpload(getDb(), name);
  return upload ? {
    id: upload.id, runId: upload.runId, status: upload.status, bytesSent: upload.bytesSent, totalBytes: upload.totalBytes,
    youtubeId: upload.youtubeId, error: upload.error, thumbnailStatus: upload.thumbnailStatus, thumbnailError: upload.thumbnailError,
  } : null;
};

/** The project's latest upload (polled by the page while it runs). */
export const GET = async (_request: Request, context: ProjectParams) => {
  try {
    return json({ upload: view(await projectName(context)) });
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
    return json({ upload: view(name) }, 202);
  } catch (error) {
    return errorResponse(error);
  }
};
