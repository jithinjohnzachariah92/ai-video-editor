import { getDb } from "@/server/db/client";
import { errorResponse, json, projectName, type ProjectParams } from "@/server/http";
import { latestUpload } from "@/server/youtube/uploadStore";
import { uploader } from "@/server/youtube/youtubeService";

export const dynamic = "force-dynamic";

/** Continue the latest failed upload where it stopped. */
export const POST = async (_request: Request, context: ProjectParams) => {
  try {
    const name = await projectName(context);
    const upload = latestUpload(getDb(), name);
    if (upload?.status !== "failed") return json({ error: "There's no stopped upload to retry." }, 409);
    void uploader().retry(upload.id);
    return json({ retrying: upload.id }, 202);
  } catch (error) {
    return errorResponse(error);
  }
};
