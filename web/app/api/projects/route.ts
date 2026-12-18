import { parseFootage } from "@/lib/newProject";
import { listFootageFolders } from "@/server/ideas/ideas";
import { createProject, FORMATS, ProjectExists, type VideoFormat } from "@/server/workspace/createProject";
import { listProjects } from "@/server/workspace/projects";
import { errorResponse, json, readJson } from "@/server/http";

export const dynamic = "force-dynamic";

export const GET = async () => json({ projects: await listProjects() });

/**
 * Create a project: { name, format, idea?, footage? } (idea = the suggested idea it starts from; footage = the
 * raw footage folders picked, by name). Only names of real folders are accepted; they're recorded with the
 * project, and with exactly one it becomes the storyboard's source folder.
 */
export const POST = async (request: Request) => {
  const body = await readJson<{ name: string; format: VideoFormat; idea: string; footage: unknown }>(request);
  const name = String(body.name ?? "").trim();
  const format = (body.format ?? "vertical") as VideoFormat;
  if (!FORMATS.includes(format)) return json({ error: `format must be one of ${FORMATS.join(", ")}` }, 400);
  const picked = Array.isArray(body.footage) && body.footage.length > 0;
  const known = new Set(picked ? (await listFootageFolders()).map((f) => f.name) : []);
  const parsed = parseFootage(body.footage, known);
  if ("error" in parsed) return json({ error: parsed.error }, 400);
  const { footage } = parsed;
  try {
    await createProject(name, format, body.idea ? String(body.idea) : undefined, footage);
    return json({ name }, 201);
  } catch (error) {
    if (error instanceof ProjectExists) return json({ error: error.message }, 409);
    return errorResponse(error);
  }
};
