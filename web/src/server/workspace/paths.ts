/**
 * Where things live. Mirrors ave/workspace_paths.py so the web app and the toolkit agree.
 *
 * Code (this repo) and the media workspace are separate: footage, renders, caches and the studio
 * database live in ~/Movies/AI Video Editor (override with AVE_HOME), never in the repo.
 */
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export const mediaHome = (): string =>
  process.env.AVE_HOME ?? join(homedir(), "Movies", "AI Video Editor");

/** The repo root (the web app runs from <repo>/web). */
export const repoRoot = (): string => process.env.AVE_REPO ?? resolve(process.cwd(), "..");

export const paths = () => {
  const home = mediaHome();
  const working = join(home, "_working");
  return {
    home,
    rawFootage: join(home, "raw footage"),
    reference: join(home, "reference"),
    export: join(home, "export"),
    projects: join(home, "projects"),
    styles: join(home, "styles"),
    working,
    sharedWorking: join(working, "_shared"),
    database: join(home, "studio.db"),
  };
};

/** _working/<project>/ for one project (same name as its folder in projects/). */
export const projectWorkingDir = (projectName: string): string => join(paths().working, projectName);

/** Folder where the toolkit writes a project's run events (see ave/run_events.py). */
export const projectRunsDir = (projectName: string): string => join(projectWorkingDir(projectName), "runs");
