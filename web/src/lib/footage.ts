/**
 * How a raw footage folder is named in a message to the agent: one quoted, escaped path, so a name with
 * spaces at the ends, commas or quotes can't be misread (the "Family " trap). Shared by Create and Ideas.
 */
export const footageRef = (folder: string): string => JSON.stringify(`raw footage/${folder}`);
