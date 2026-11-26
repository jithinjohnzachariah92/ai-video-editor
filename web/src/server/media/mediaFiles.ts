/**
 * Serving media workspace files to the browser (videos, frame sheets, contact sheets).
 * Only files inside export/, projects/ and _working/ are served; paths are resolved and checked so
 * "../" tricks can't reach anything else. Byte ranges are supported so videos can seek.
 */
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, relative, resolve, sep } from "node:path";
import { Readable } from "node:stream";

import { mediaHome } from "@/server/workspace/paths";

const SERVED_ROOTS = ["export", "projects", "_working"];

const CONTENT_TYPES: Record<string, string> = {
  ".mp4": "video/mp4", ".mov": "video/quicktime", ".m4a": "audio/mp4",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".json": "application/json",
};

/** Absolute path for a workspace-relative path, or null if it's outside the served folders. */
export const resolveMediaPath = (relativePath: string, home: string = mediaHome()): string | null => {
  const absolute = resolve(home, relativePath);
  const rel = relative(home, absolute);
  if (rel.startsWith("..") || rel === "" || rel.split(sep).some((part) => part === "..")) return null;
  return SERVED_ROOTS.includes(rel.split(sep)[0]) ? absolute : null;
};

/** Workspace-relative path for an absolute path inside the media workspace (for building URLs). */
export const toMediaUrl = (absolutePath: string, home: string = mediaHome()): string | null => {
  const rel = relative(home, absolutePath);
  if (rel.startsWith("..")) return null;
  return `/api/media?path=${encodeURIComponent(rel.split(sep).join("/"))}`;
};

export const parseRange = (header: string | null, size: number): { start: number; end: number } | null => {
  const match = header?.match(/^bytes=(\d*)-(\d*)$/);
  if (!match) return null;
  const [, a, b] = match;
  if (a === "" && b === "") return null;
  const start = a === "" ? Math.max(0, size - Number(b)) : Number(a);
  const end = a !== "" && b !== "" ? Math.min(Number(b), size - 1) : size - 1;
  return start <= end && start < size ? { start, end } : null;
};

export const mediaResponse = async (relativePath: string, rangeHeader: string | null): Promise<Response> => {
  const file = resolveMediaPath(relativePath);
  if (!file) return new Response("Not found", { status: 404 });
  let size: number;
  try {
    const info = await stat(file);
    if (!info.isFile()) return new Response("Not found", { status: 404 });
    size = info.size;
  } catch {
    return new Response("Not found", { status: 404 });
  }
  const type = CONTENT_TYPES[extname(file).toLowerCase()] ?? "application/octet-stream";
  const range = parseRange(rangeHeader, size);
  if (rangeHeader && !range) {
    return new Response("Range not satisfiable", { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  }
  const { start, end } = range ?? { start: 0, end: size - 1 };
  const body = Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream<Uint8Array>;
  return new Response(body, {
    status: range ? 206 : 200,
    headers: {
      "Content-Type": type,
      "Content-Length": String(end - start + 1),
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-store",
      ...(range ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
    },
  });
};
