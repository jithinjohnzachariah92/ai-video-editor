import { getDb } from "@/server/db/client";
import { errorResponse, json, projectName, readJson, type ProjectParams } from "@/server/http";
import { approve, approvedSubject, withdraw } from "@/server/publishing/publishApproval";
import { projectReadiness } from "@/server/youtube/projectReadiness";

export const dynamic = "force-dynamic";

/** Approve the package exactly as it is now: { subject } must match what the page showed. */
export const POST = async (request: Request, context: ProjectParams) => {
  try {
    const name = await projectName(context);
    const { subject } = await readJson<{ subject: string }>(request);
    const readiness = await projectReadiness(name);
    if (!readiness?.packageSubject || subject !== readiness.packageSubject) {
      return json({ error: "The package changed since the page loaded: review it again." }, 409);
    }
    if (!readiness.packageForThisRender) return json({ error: "The package was written for an older render." }, 409);
    if (readiness.problems.length) return json({ error: readiness.problems.join(" ") }, 409);
    approve(getDb(), name, "package", subject);
    return json({ approved: subject });
  } catch (error) {
    return errorResponse(error);
  }
};

export const DELETE = async (_request: Request, context: ProjectParams) => {
  try {
    const name = await projectName(context);
    const db = getDb();
    const current = approvedSubject(db, name, "package");
    if (!current) return json({ error: "The package isn't approved." }, 409);
    withdraw(db, name, "package", current);
    return json({ withdrawn: current });
  } catch (error) {
    return errorResponse(error);
  }
};
