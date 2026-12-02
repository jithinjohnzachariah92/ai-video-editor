/**
 * A video's choices as a few comparable traits (small, fixed buckets), so videos can be compared like
 * with like: what the title does, how long it is, how it opens and is paced, what music it uses, and
 * what its thumbnail shows. Three sources:
 *   derived   from the title and length (every channel video)
 *   edit      from the render manifest's techniques (studio-made videos)
 *   declared  by the agent or the creator for what can't be read from files (the thumbnail, the music)
 */
export type Traits = Record<string, string>;

/** Which traits say something about which metric (packaging decides clicks; the edit decides watching). */
export const TRAIT_GROUPS = {
  packaging: ["title_length", "title_number", "title_year", "title_question", "title_separator", "title_caps", "title_hashtags",
    "thumb_subject", "thumb_text", "thumb_faces", "thumb_style"],
  edit: ["length", "hook_text", "pace", "music", "music_source", "captions", "transition", "maps", "on_screen_text"],
  /** What the video is about and how it's described (description shape, topic, series). */
  content: ["topic", "desc_chapters", "desc_length", "desc_hashtags", "desc_links"],
} as const;

/** The values a declared trait may take (the agent's tools validate against these). */
export const DECLARED_TRAITS: Record<string, readonly string[]> = {
  thumb_subject: ["people", "landmark", "lights", "food", "scene", "text only"],
  thumb_text: ["none", "1-2 words", "3-4 words", "5+ words"],
  thumb_faces: ["yes", "no"],
  thumb_style: ["clean frame", "bold text", "collage", "graphic"],
  music_source: ["original audio", "studio-composed", "licensed library", "trending sound (app)"],
};

const YES_NO = ["yes", "no"] as const;
/**
 * The values each computed trait can take (the buckets the functions below produce), so an experiment can test
 * a value the channel hasn't used yet. captions and transition are open-ended (whatever the manifest names).
 */
export const COMPUTED_VALUES: Record<string, readonly string[]> = {
  title_length: ["under 40 chars", "40-60 chars", "over 60 chars"],
  title_number: YES_NO, title_year: YES_NO, title_question: YES_NO, title_separator: YES_NO, title_caps: YES_NO,
  title_hashtags: ["none", "1-3", "4+"],
  length: ["under 20 s", "20-40 s", "40-60 s", "over 60 s", "under 5 min", "5-10 min", "10-20 min", "over 20 min"],
  desc_chapters: YES_NO, desc_links: YES_NO,
  desc_length: ["under 200 chars", "200-1000 chars", "over 1000 chars"],
  desc_hashtags: ["none", "1-3", "4+"],
  hook_text: YES_NO, music: YES_NO, maps: YES_NO,
  pace: ["fast (under 3 s a shot)", "steady (3-6 s)", "slow (over 6 s)"],
  on_screen_text: ["none", "1-3 items", "4+ items"],
};

/** Declared traits that take a short free-form value (lowercase words), e.g. topic: "london travel". */
export const FREE_TRAITS = ["topic"] as const;

export const validDeclared = (traits: Traits): string[] =>
  Object.entries(traits).flatMap(([k, v]) => {
    if ((FREE_TRAITS as readonly string[]).includes(k)) {
      return /^[a-z0-9][a-z0-9 &'-]{1,29}$/.test(v) ? [] : [`${k} must be 2-30 lowercase letters, digits or spaces (a reusable label like "london travel")`];
    }
    if (!DECLARED_TRAITS[k]) return [`${k} isn't a trait (use ${[...Object.keys(DECLARED_TRAITS), ...FREE_TRAITS].join(", ")})`];
    return DECLARED_TRAITS[k].includes(v) ? [] : [`${k} must be one of: ${DECLARED_TRAITS[k].join(", ")}`];
  });

const yesNo = (b: boolean) => (b ? "yes" : "no");

const hashtagCount = (text: string) => (text.match(/(^|\s)#[\p{L}\p{N}_]+/gu) ?? []).length;
const hashtagBucket = (text: string) => {
  const n = hashtagCount(text);
  return n === 0 ? "none" : n <= 3 ? "1-3" : "4+";
};

export const titleTraits = (title: string): Traits => {
  const letters = title.replace(/[^A-Za-z]/g, "");
  const capsWords = title.split(/\s+/).filter((w) => w.length > 2 && /^[A-Z0-9!?']+$/.test(w) && /[A-Z]/.test(w)).length;
  return {
    title_length: title.length < 40 ? "under 40 chars" : title.length <= 60 ? "40-60 chars" : "over 60 chars",
    title_number: yesNo(/\d/.test(title.replace(/\b(19|20)\d{2}\b/g, ""))),
    title_year: yesNo(/\b20\d{2}\b/.test(title)),
    title_question: yesNo(title.includes("?")),
    title_separator: yesNo(/[:|–—]| - /.test(title)),
    title_caps: yesNo(letters.length > 0 && capsWords >= 1),
    title_hashtags: hashtagBucket(title),
  };
};

export const lengthTrait = (seconds: number | null, short: boolean): string | null => {
  if (seconds === null) return null;
  if (short) return seconds < 20 ? "under 20 s" : seconds <= 40 ? "20-40 s" : seconds <= 60 ? "40-60 s" : "over 60 s";
  return seconds < 300 ? "under 5 min" : seconds <= 600 ? "5-10 min" : seconds <= 1200 ? "10-20 min" : "over 20 min";
};

/** How the YouTube description is built: chapters, length, hashtags, links. */
export const descriptionTraits = (description: string | null | undefined): Traits => {
  if (description === null || description === undefined) return {};
  const timestamps = description.split(/\r?\n/).filter((line) => /^\s*(\d{1,2}:)?\d{1,2}:\d{2}\b/.test(line)).length;
  return {
    desc_chapters: yesNo(timestamps >= 3),
    desc_length: description.length < 200 ? "under 200 chars" : description.length <= 1000 ? "200-1000 chars" : "over 1000 chars",
    desc_hashtags: hashtagBucket(description),
    desc_links: yesNo(/https?:\/\//.test(description)),
  };
};

/** Traits from a render manifest's `techniques` (ave/render: hook text, shot pace, music, captions...). */
export const editTraits = (t: Record<string, unknown> | null | undefined): Traits => {
  if (!t) return {};
  const out: Traits = {};
  if (typeof t.hook_text_in_first_1_5s === "boolean") out.hook_text = yesNo(t.hook_text_in_first_1_5s);
  if (typeof t.avg_shot_s === "number") out.pace = t.avg_shot_s < 3 ? "fast (under 3 s a shot)" : t.avg_shot_s <= 6 ? "steady (3-6 s)" : "slow (over 6 s)";
  if (typeof t.music === "boolean") out.music = yesNo(t.music);
  if (typeof t.captions === "string") out.captions = t.captions;
  if (typeof t.transition === "string") out.transition = t.transition;
  if (typeof t.map_shots === "number") out.maps = yesNo(t.map_shots > 0);
  if (typeof t.text_items === "number") out.on_screen_text = t.text_items === 0 ? "none" : t.text_items <= 3 ? "1-3 items" : "4+ items";
  return out;
};

export const videoTraits = (v: { title: string; durationSeconds: number | null; short: boolean; description?: string | null },
  techniques?: Record<string, unknown> | null, declared: Traits = {}): Traits => {
  const length = lengthTrait(v.durationSeconds, v.short);
  return { ...titleTraits(v.title), ...(length ? { length } : {}), ...descriptionTraits(v.description), ...editTraits(techniques), ...declared };
};
