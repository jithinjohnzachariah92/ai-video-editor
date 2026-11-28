/**
 * Which agent conversation a message, approval or event belongs to.
 *
 * A project has one conversation per scope, each shown on its own page:
 *   edit     the project page: storyboard, renders, shorts (and the Ideas space, which has no project)
 *   youtube  the video's YouTube page: thumbnails, title, description, tags (the package)
 * Each scope has its own history, SDK session, turns and approvals, and its own tools (scopeProfile in
 * agentEnvironment.ts), so work and the questions about it stay on the page where the creator is.
 *
 * In memory (event bus, the runner's busy map, pending approvals) a conversation is its key: the
 * project name for "edit" (unchanged from before scopes existed) and "<project>#<scope>" otherwise.
 * Events about the project itself (files changed, toolkit runs, uploads, who is waiting) are published
 * on the project's key and reach every scope's page.
 */
import { assertConversationName, assertProjectName, SPACES } from "@/server/workspace/projectNames";

export const SCOPES = ["edit", "youtube"] as const;
export type Scope = (typeof SCOPES)[number];

export interface Conversation {
  /** The project (or space) the conversation belongs to. */
  owner: string;
  scope: Scope;
}

export class InvalidScope extends Error {
  constructor(scope: string) {
    super(`"${scope}" isn't a conversation scope (use ${SCOPES.join(" or ")}).`);
  }
}

export const isScope = (value: string): value is Scope => (SCOPES as readonly string[]).includes(value);

/** A validated conversation: spaces (Ideas) only have the edit scope. */
export const conversation = (owner: string, scope: string = "edit"): Conversation => {
  if (!isScope(scope)) throw new InvalidScope(scope);
  if (scope !== "edit") return { owner: assertProjectName(owner), scope };
  return { owner: assertConversationName(owner), scope };
};

export const editConversation = (owner: string): Conversation => ({ owner, scope: "edit" });

export const conversationKey = ({ owner, scope }: Conversation): string => (scope === "edit" ? owner : `${owner}#${scope}`);

/** The project's own channel (files, runs, uploads, attention): the edit conversation's key. */
export const projectChannel = (owner: string): string => owner;

/** The other scopes of the same project (the pages that should hear when this one waits for an answer). */
export const otherScopes = (c: Conversation): Scope[] => (SPACES.has(c.owner) ? [] : SCOPES.filter((s) => s !== c.scope));

/** Where a scope's chat lives in the studio. */
export const scopePath = ({ owner, scope }: Conversation): string =>
  SPACES.has(owner) ? "/ideas" : scope === "youtube" ? `/projects/${encodeURIComponent(owner)}/youtube` : `/projects/${encodeURIComponent(owner)}`;

export const SCOPE_LABELS: Record<Scope, string> = { edit: "project chat", youtube: "YouTube chat" };
