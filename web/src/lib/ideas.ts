/** Video ideas: shared by the server (loading) and the browser (cards, messages). Pure, no Node APIs. */
import { footageRef } from "@/lib/footage";

export interface VideoIdea {
  id: string;
  title: string;
  kind: "long" | "short" | "reel";
  format: "landscape" | "vertical" | "square";
  lengthSeconds: number;
  folder: string;
  pitch: string;
  evidence: string[];
  brief: string;
  shorts: string[];
}

/** The message that asks the Ideas agent for suggestions. */
export const suggestMessage = (folders: string[], vision: string): string => {
  const where = folders.length ? folders.map(footageRef).join(", ") : "all of raw footage";
  const plan = vision.trim() ? `\n\nMy vision / plan: ${vision.trim()}` : "";
  return `Suggest videos I could make from ${where}. Look at the footage first, save 3-6 grounded ideas ` +
    `with bin/ave ideas, summarise them with your recommendation, and wait for me to choose.${plan}`;
};

/** First message of a project started from an idea. */
export const ideaBrief = (idea: VideoIdea): string =>
  `${idea.brief}\n\n(Started from the idea "${idea.title}": ${idea.kind}, ${idea.format}, ~${Math.round(idea.lengthSeconds)} s, ` +
  `footage in ${footageRef(idea.folder)}.${idea.shorts.length ? ` Shorts to propose afterwards: ${idea.shorts.join("; ")}.` : ""})`;
