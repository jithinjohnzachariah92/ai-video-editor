import { errorResponse, json, projectName, readJson, type ProjectParams } from "@/server/http";
import { logger } from "@/server/logging/logger";
import { savePackage, type YouTubePackage } from "@/server/youtube/packageFiles";

export const dynamic = "force-dynamic";

/** Save an edited package: { package }. The toolkit validates it; problems come back as a list. */
export const PUT = async (request: Request, context: ProjectParams) => {
  try {
    const name = await projectName(context);
    const { package: data } = await readJson<{ package: YouTubePackage }>(request);
    if (!data) return json({ error: "No package sent." }, 400);
    const problems = await savePackage(name, data);
    if (!problems.length) logger.info(`youtube ${name}`, `package saved on the YouTube page (thumbnail ${data.thumbnail ?? "none"})`);
    return problems.length ? json({ error: problems.join(" "), problems }, 422) : json({ saved: true });
  } catch (error) {
    return errorResponse(error);
  }
};
