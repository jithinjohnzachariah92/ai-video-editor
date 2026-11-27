import { errorResponse, json, projectName } from "@/server/http";
import { stopRun } from "@/server/jobs/runControl";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ name: string; runId: string }> };

/** Stop a running toolkit run on the creator's behalf (it won't be resumed automatically). */
export const POST = async (_request: Request, { params }: Params) => {
  try {
    const { runId } = await params;
    const name = await projectName({ params });
    return (await stopRun(name, runId)) ? json({ stopped: true }) : json({ error: "That run isn't running." }, 409);
  } catch (error) {
    return errorResponse(error);
  }
};
