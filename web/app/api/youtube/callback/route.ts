import { NextResponse } from "next/server";

import { YOUTUBE_ACCOUNT_PATH } from "@/lib/routes";
import { logger } from "@/server/logging/logger";
import { finishSignIn, loadClient } from "@/server/youtube/googleAuth";
import { analyticsService } from "@/server/analytics/analyticsService";
import { forgetChannel, uploader } from "@/server/youtube/youtubeService";

export const dynamic = "force-dynamic";

/** Google's redirect after sign-in: exchange the code, keep the refresh token, go back to the YouTube account page. */
export const GET = async (request: Request) => {
  const url = new URL(request.url);
  const back = (query: string) => NextResponse.redirect(new URL(`${YOUTUBE_ACCOUNT_PATH}?${query}`, url.origin));
  const denied = url.searchParams.get("error");
  if (denied) return back(`error=${encodeURIComponent(denied === "access_denied" ? "Sign-in was cancelled." : denied)}`);
  try {
    const client = await loadClient();
    if (!client) throw new Error("The Google client is missing; add it again.");
    await finishSignIn(client, url.searchParams.get("code") ?? "", url.searchParams.get("state") ?? "");
    forgetChannel();
    logger.info("youtube", "connected");
    uploader().followUnsettled(); // checks that stopped for want of a sign-in pick up again
    void analyticsService().syncNow(); // a new sign-in may bring the analytics permission: read the numbers now
    return back("connected=1");
  } catch (error) {
    logger.warn("youtube", "sign-in failed", error);
    return back(`error=${encodeURIComponent((error as Error).message)}`);
  }
};
