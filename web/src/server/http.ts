/** Small helpers shared by the API route handlers. */
import { conversation, InvalidScope, type Conversation } from "@/server/agent/conversations";
import { logger } from "@/server/logging/logger";
import { InvalidProjectName, assertConversationName, assertProjectName } from "@/server/workspace/projectNames";

export const json = (body: unknown, status = 200): Response => Response.json(body, { status });

export const errorResponse = (error: unknown): Response => {
  if (error instanceof InvalidProjectName || error instanceof InvalidScope) return json({ error: error.message }, 400);
  logger.error("http", "request failed", error);
  return json({ error: (error as Error).message ?? "Something went wrong" }, 500);
};

export type ProjectParams = { params: Promise<{ name: string }> };

export const projectName = async ({ params }: ProjectParams): Promise<string> =>
  assertProjectName(decodeURIComponent((await params).name));

/** For agent routes (messages, stream, history, stop, approvals): a project or the Ideas space. */
export const conversationName = async ({ params }: ProjectParams): Promise<string> =>
  assertConversationName(decodeURIComponent((await params).name));

/** The conversation an agent route acts on: the path's project (or space) and `?scope=` (default edit). */
export const conversationOf = async (request: Request, { params }: { params: Promise<{ name: string }> }): Promise<Conversation> =>
  conversation(decodeURIComponent((await params).name), new URL(request.url).searchParams.get("scope") ?? "edit");

export const readJson = async <T>(request: Request): Promise<Partial<T>> => {
  try {
    return (await request.json()) as Partial<T>;
  } catch {
    return {};
  }
};
