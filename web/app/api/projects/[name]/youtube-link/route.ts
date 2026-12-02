import { getDb } from "@/server/db/client";
import { errorResponse, json, projectName, readJson, type ProjectParams } from "@/server/http";
import { logger } from "@/server/logging/logger";
import { LinkRefused, linkPostedVideo } from "@/server/youtube/appPost";

export const dynamic = "force-dynamic";

const act = async (request: Request, context: ProjectParams, link: boolean) => {
  try {
    const name = await projectName(context);
    const { youtubeId } = await readJson<{ youtubeId: string }>(request);
    if (typeof youtubeId !== "string" || !/^[\w-]{6,20}$/.test(youtubeId)) return json({ error: "Give the YouTube video id." }, 400);
    linkPostedVideo(getDb(), name, youtubeId, link);
    logger.info(`youtube ${name}`, `${link ? "linked" : "unlinked"} channel video ${youtubeId} (posted from the YouTube app)`);
    return json({ ok: true });
  } catch (error) {
    if (error instanceof LinkRefused) return json({ error: error.message }, 409);
    return errorResponse(error);
  }
};

/** Link a short posted from the YouTube app to this project: { youtubeId }. */
export const POST = (request: Request, context: ProjectParams) => act(request, context, true);
/** Undo a link: { youtubeId }. */
export const DELETE = (request: Request, context: ProjectParams) => act(request, context, false);
