import { nicheResearch, SearchBudgetUsed } from "@/server/analytics/niche";
import { getDb } from "@/server/db/client";
import { errorResponse, json, readJson } from "@/server/http";
import { accessToken } from "@/server/youtube/googleAuth";

export const dynamic = "force-dynamic";

/** What works in a niche: { query, kind: "shorts" | "videos", days }. Cached a day; a daily search budget applies. */
export const POST = async (request: Request) => {
  try {
    const body = (await readJson(request)) as { query?: unknown; kind?: unknown; days?: unknown };
    if (typeof body.query !== "string" || !body.query.trim()) return json({ error: "Say what to search for." }, 400);
    const kind = body.kind === "shorts" ? "shorts" : "videos";
    const days = typeof body.days === "number" ? body.days : 90;
    return json(await nicheResearch(getDb(), { query: body.query, kind, days }, { token: () => accessToken(), fetchFn: fetch }));
  } catch (error) {
    if (error instanceof SearchBudgetUsed) return json({ error: error.message }, 429);
    return errorResponse(error);
  }
};
