import { createProject, FORMATS, ProjectExists, type VideoFormat } from "@/server/workspace/createProject";
import { listProjects } from "@/server/workspace/projects";
import { errorResponse, json, readJson } from "@/server/http";

export const dynamic = "force-dynamic";

export const GET = async () => json({ projects: await listProjects() });

/** Create a project: { name, format, idea? } (idea = the suggested idea it starts from). */
export const POST = async (request: Request) => {
  const body = await readJson<{ name: string; format: VideoFormat; idea: string }>(request);
  const name = String(body.name ?? "").trim();
  const format = (body.format ?? "vertical") as VideoFormat;
  if (!FORMATS.includes(format)) return json({ error: `format must be one of ${FORMATS.join(", ")}` }, 400);
  try {
    await createProject(name, format, body.idea ? String(body.idea) : undefined);
    return json({ name }, 201);
  } catch (error) {
    if (error instanceof ProjectExists) return json({ error: error.message }, 409);
    return errorResponse(error);
  }
};
