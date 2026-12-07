/**
 * A project's folder name from the name a creator types ("Bond Street reel" -> "bond_street_reel"), so nobody
 * has to know the folder rules (letters, digits, - and _; see server/workspace/projectNames.ts).
 */
export const projectSlug = (title: string): string => {
  const slug = title.normalize("NFD").replace(/[̀-ͯ]/g, "")   // é -> e
    .toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60).replace(/_+$/, "");
  return slug || "video";
};
