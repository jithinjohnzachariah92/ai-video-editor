/**
 * Project names become folder names (projects/<name>, _working/<name>), so they are validated
 * before any filesystem access: letters, digits, dash, underscore, dot; no leading dot/underscore.
 */
const VALID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;

export class InvalidProjectName extends Error {
  constructor(name: string) {
    super(`"${name}" isn't a valid project name: use letters, digits, - or _ (e.g. bond_street_reel).`);
  }
}

export const isValidProjectName = (name: string): boolean => VALID.test(name) && !name.includes("..");

export const assertProjectName = (name: string): string => {
  if (!isValidProjectName(name)) throw new InvalidProjectName(name);
  return name;
};
