import { errorResponse, json } from "@/server/http";
import { connectionStatus } from "@/server/youtube/youtubeService";

export const dynamic = "force-dynamic";

/** Is YouTube set up and connected, which channel, and how many uploads today. */
export const GET = async (request: Request) => {
  try {
    return json(await connectionStatus(new URL(request.url).searchParams.has("fresh")));
  } catch (error) {
    return errorResponse(error);
  }
};
