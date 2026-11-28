import { errorResponse, json } from "@/server/http";
import { disconnect } from "@/server/youtube/googleAuth";
import { forgetChannel } from "@/server/youtube/youtubeService";

export const dynamic = "force-dynamic";

/** Revoke the studio's YouTube access and forget the token. */
export const POST = async () => {
  try {
    await disconnect();
    forgetChannel();
    return json({ disconnected: true });
  } catch (error) {
    return errorResponse(error);
  }
};
