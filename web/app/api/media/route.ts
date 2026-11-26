import { mediaResponse } from "@/server/media/mediaFiles";

export const dynamic = "force-dynamic";

/** GET /api/media?path=export/reel.mp4 - files from export/, projects/ and _working/ only. */
export const GET = async (request: Request) => {
  const path = new URL(request.url).searchParams.get("path");
  if (!path) return new Response("Missing path", { status: 400 });
  return mediaResponse(path, request.headers.get("range"));
};
