import { analyticsService } from "@/server/analytics/analyticsService";
import { errorResponse, json } from "@/server/http";

export const dynamic = "force-dynamic";

/** Where the analytics sync stands (last result, whether one is running). */
export const GET = async () => {
  try {
    return json(analyticsService().status());
  } catch (error) {
    return errorResponse(error);
  }
};

/** Sync now; answers when the sync has finished (a channel's sync takes seconds to a minute). */
export const POST = async () => {
  try {
    return json({ result: await analyticsService().syncNow() });
  } catch (error) {
    return errorResponse(error);
  }
};
