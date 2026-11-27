import { errorResponse, json, projectName } from "@/server/http";
import { resumeRun } from "@/server/jobs/runControl";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ name: string; runId: string }> };

/** Start an interrupted or stopped render again (cached shots are kept). */
export const POST = async (_request: Request, { params }: Params) => {
  try {
    const { runId } = await params;
    const name = await projectName({ params });
    await resumeRun(name, runId);
    return json({ resumed: true }, 202);
  } catch (error) {
    return errorResponse(error);
  }
};
