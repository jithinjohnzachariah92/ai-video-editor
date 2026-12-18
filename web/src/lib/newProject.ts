import { footageRef } from "@/lib/footage";

/**
 * The first message of a new project: the creator's brief, with the footage they picked named exactly as the
 * folders are on disk, so the agent never guesses a path. Pure, shared by the form and its tests.
 */
export const firstBrief = (footage: string[], brief: string): string | null => {
  const text = brief.trim();
  if (!text) return null;
  if (footage.length === 0) return text;
  const where = footage.map(footageRef).join(", ");
  return `${text}\n\n(Footage: ${where}. Folder names are exact, spaces included.)`;
};

/**
 * The footage a create request asks for, checked at the trust boundary: absent is none; otherwise it must be
 * a list of names of known folders (duplicates dropped). Returns the names, or the error to send back.
 */
export const parseFootage = (value: unknown, known: ReadonlySet<string>): { footage: string[] } | { error: string } => {
  if (value === undefined) return { footage: [] };
  if (!Array.isArray(value) || !value.every((f) => typeof f === "string")) return { error: "footage must be a list of folder names" };
  const footage = [...new Set(value as string[])];
  const unknown = footage.filter((f) => !known.has(f));
  return unknown.length
    ? { error: `No footage folder called ${unknown.map((f) => JSON.stringify(f)).join(", ")} in raw footage/` }
    : { footage };
};
