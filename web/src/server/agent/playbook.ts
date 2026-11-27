/**
 * The creator's playbook (<media>/playbook/*.md, see ave/playbook.py), read fresh for every agent turn
 * so an edit applies to the very next message. Capped so a runaway file can't crowd out the context.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { mediaHome } from "@/server/workspace/paths";

export const PLAYBOOK_FILES = ["house_style.md", "long_form.md", "shorts.md"] as const;
export const PLAYBOOK_MAX_CHARS = 24_000;

export const playbookDir = (home: string = mediaHome()): string => join(home, "playbook");

export interface PlaybookFile {
  name: (typeof PLAYBOOK_FILES)[number];
  text: string | null;
}

export const readPlaybookFiles = (home?: string): PlaybookFile[] =>
  PLAYBOOK_FILES.map((name) => {
    try {
      return { name, text: readFileSync(join(playbookDir(home), name), "utf8") };
    } catch {
      return { name, text: null };
    }
  });

/** The section added to the agent's instructions ("" when there is no playbook yet). */
export const playbookContext = (home?: string): string => {
  const body = readPlaybookFiles(home)
    .filter((f) => f.text?.trim())
    .map((f) => `--- ${f.name} ---\n${f.text!.replace(/<!--[\s\S]*?-->/g, "").trim()}`)
    .join("\n\n");
  if (!body) return "";
  const capped = body.length > PLAYBOOK_MAX_CHARS
    ? `${body.slice(0, PLAYBOOK_MAX_CHARS)}\n[playbook truncated at ${PLAYBOOK_MAX_CHARS} characters: tell the user it needs tidying]`
    : body;
  return [
    "",
    `Creator's playbook (${playbookDir(home)}): the user's own rules, learned from working with them.`,
    "Follow them unless this request says otherwise (docs/agent/creator_playbook.md: precedence, and how to propose updates).",
    capped,
  ].join("\n");
};
