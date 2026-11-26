import { resolveApproval } from "@/server/agent/approvals";
import { errorResponse, json, readJson } from "@/server/http";
import { assertConversationName } from "@/server/workspace/projectNames";

export const dynamic = "force-dynamic";

/** Answer a permission request: { behavior: "allow" | "deny", message? }. */
export const POST = async (request: Request, { params }: { params: Promise<{ name: string; id: string }> }) => {
  try {
    const { name, id } = await params;
    const body = await readJson<{ behavior: string; message: string }>(request);
    if (body.behavior !== "allow" && body.behavior !== "deny") return json({ error: "behavior must be allow or deny" }, 400);
    const decision = body.behavior === "allow"
      ? { behavior: "allow" as const }
      : { behavior: "deny" as const, message: String(body.message || "The creator declined this step.") };
    const ok = resolveApproval(assertConversationName(decodeURIComponent(name)), id, decision);
    return ok ? json({ ok: true }) : json({ error: "This request was already answered or has expired." }, 404);
  } catch (error) {
    return errorResponse(error);
  }
};
