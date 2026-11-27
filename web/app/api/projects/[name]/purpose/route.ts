import { errorResponse, json, projectName, readJson, type ProjectParams } from "@/server/http";
import { markProject } from "@/server/workspace/markProject";

export const dynamic = "force-dynamic";

/** Mark a project as a real video or a test: { purpose: "video" | "test" }. */
export const POST = async (request: Request, context: ProjectParams) => {
  try {
    const name = await projectName(context);
    const { purpose } = await readJson<{ purpose: string }>(request);
    if (purpose !== "video" && purpose !== "test") return json({ error: "purpose must be video or test" }, 400);
    await markProject(name, purpose);
    return json({ purpose });
  } catch (error) {
    return errorResponse(error);
  }
};
