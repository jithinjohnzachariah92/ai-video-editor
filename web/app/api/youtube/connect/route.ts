import { NextResponse } from "next/server";

import { json } from "@/server/http";
import { loadClient, redirectUriFor, startSignIn } from "@/server/youtube/googleAuth";

export const dynamic = "force-dynamic";

/** Send the creator to Google's sign-in (PKCE, one-time state); Google returns to /api/youtube/callback. */
export const GET = async (request: Request) => {
  try {
    const client = await loadClient();
    if (!client) return json({ error: "Add the Google client JSON first (YouTube page)." }, 409);
    return NextResponse.redirect(startSignIn(client, redirectUriFor(request.url)));
  } catch (error) {
    return json({ error: (error as Error).message }, 400);
  }
};
