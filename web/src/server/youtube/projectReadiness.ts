/** Readiness for one project by name, with everything it needs looked up (routes and pages). */
import { getDb } from "@/server/db/client";
import { listProjects, loadProject } from "@/server/workspace/projects";
import { isConnected } from "@/server/youtube/googleAuth";
import { checkReadiness, type Readiness } from "@/server/youtube/readiness";

export const projectReadiness = async (name: string): Promise<Readiness | null> => {
  const [project, all, connected] = await Promise.all([loadProject(name), listProjects(), isConnected().catch(() => false)]);
  if (!project) return null;
  return checkReadiness(project, { db: getDb(), connected, allProjects: all.map((p) => p.name) });
};
