/**
 * Uploads approved videos to YouTube as private, one at a time, and survives interruptions.
 *
 * Every step is recorded (uploads table): the resumable session URI and the bytes YouTube confirmed.
 * After a dropped connection, sleep or a studio restart the upload asks its session how far it got and
 * continues; a session that expired (about a week) starts over, which can't create a duplicate because
 * an unfinished session never becomes a video. Then the chosen thumbnail is set; if YouTube refuses it
 * (unverified channel), the video is still uploaded and the creator is told how to fix it.
 * The creator starts an upload (studio button, after both approvals); the agent never does.
 */
import { open, readFile, stat } from "node:fs/promises";
import { extname } from "node:path";

import type { Notice } from "@/server/agent/agentEvents";
import type { StudioDb } from "@/server/db/client";
import { logger } from "@/server/logging/logger";
import { ReconnectNeeded, type FetchFn } from "@/server/youtube/googleAuth";
import type { Readiness } from "@/server/youtube/readiness";
import { createUpload, finishUpload, getUpload, unfinishedUploads, updateUpload, type UploadRow } from "@/server/youtube/uploadStore";
import {
  CHUNK_BYTES, GOOGLE, SessionExpired, YouTubeError, queryUpload, sendChunk, setThumbnail, startUploadSession,
  type Endpoints, type UploadProgress,
} from "@/server/youtube/youtubeApi";

export const RETRY_DELAYS_MS = [5_000, 20_000, 60_000, 120_000, 300_000];

export interface UploaderDeps {
  getDb: () => StudioDb;
  token: () => Promise<string>;
  fetchFn: FetchFn;
  endpoints?: Endpoints;
  notice: (project: string, notice: Notice) => void;
  projectOf: (upload: UploadRow) => string;
  retryDelaysMs?: number[];
  chunkBytes?: number;
  sleep?: (ms: number) => Promise<void>;
}

const readChunk = async (path: string, offset: number, length: number): Promise<Uint8Array<ArrayBuffer>> => {
  const handle = await open(path, "r");
  try {
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, offset);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
};

export const createUploader = (deps: UploaderDeps) => {
  const ep = deps.endpoints ?? GOOGLE;
  const delays = deps.retryDelaysMs ?? RETRY_DELAYS_MS;
  const chunkBytes = deps.chunkBytes ?? CHUNK_BYTES;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const running = new Set<number>();
  let queue: Promise<void> = Promise.resolve();

  const sendFile = async (id: number): Promise<string> => {
    const db = deps.getDb();
    let row = getUpload(db, id)!;
    const token = await deps.token();
    if (!row.sessionUri) {
      const { snippet, status } = row.metadata as { snippet: object; status: object };
      updateUpload(db, id, { sessionUri: await startUploadSession(token, { snippet, status }, row.totalBytes, deps.fetchFn, ep), bytesSent: 0 });
      row = getUpload(db, id)!;
    }
    let progress: UploadProgress = row.bytesSent > 0 ? await queryUpload(token, row.sessionUri!, row.totalBytes, deps.fetchFn)
      : { done: false, offset: 0 };
    while (!progress.done) {
      const chunk = await readChunk(row.filePath, progress.offset, Math.min(chunkBytes, row.totalBytes - progress.offset));
      if (chunk.byteLength === 0) throw new Error("the video file is shorter than when the upload started");
      progress = await sendChunk(token, row.sessionUri!, chunk, progress.offset, row.totalBytes, deps.fetchFn);
      if (!progress.done) updateUpload(db, id, { bytesSent: progress.offset });
    }
    updateUpload(db, id, { bytesSent: row.totalBytes, youtubeId: progress.videoId });
    return progress.videoId;
  };

  const applyThumbnail = async (id: number, videoId: string, project: string): Promise<void> => {
    const db = deps.getDb();
    const row = getUpload(db, id)!;
    if (!row.thumbnailPath) return;
    try {
      const image = await readFile(row.thumbnailPath);
      const mime = extname(row.thumbnailPath).toLowerCase() === ".png" ? "image/png" : "image/jpeg";
      await setThumbnail(await deps.token(), videoId, image, mime, deps.fetchFn, ep);
      updateUpload(db, id, { thumbnailStatus: "set", thumbnailError: null });
    } catch (error) {
      const message = (error as Error).message;
      updateUpload(db, id, { thumbnailStatus: "failed", thumbnailError: message });
      logger.warn(`youtube ${project}`, `thumbnail not set for ${videoId}`, error);
    }
  };

  /** Run (or continue) one upload until it is done or needs the creator. */
  const run = async (id: number): Promise<void> => {
    if (running.has(id)) return;
    running.add(id);
    const db = deps.getDb();
    const project = deps.projectOf(getUpload(db, id)!);
    try {
      for (let attempt = 0; ; attempt += 1) {
        try {
          const videoId = await sendFile(id);
          await applyThumbnail(id, videoId, project);
          finishUpload(db, id, { status: "done", error: null });
          const row = getUpload(db, id)!;
          logger.info(`youtube ${project}`, `uploaded as private: https://youtu.be/${videoId}`);
          deps.notice(project, {
            tone: row.thumbnailStatus === "failed" ? "warn" : "ok",
            text: `Uploaded to YouTube as private: https://studio.youtube.com/video/${videoId}/edit` +
              (row.thumbnailStatus === "failed" ? `. The thumbnail wasn't set: ${row.thumbnailError}` : ""),
          });
          return;
        } catch (error) {
          if (error instanceof SessionExpired) {
            updateUpload(db, id, { sessionUri: null, bytesSent: 0 });
            if (attempt < delays.length) continue;
          }
          const transient = error instanceof YouTubeError && error.transient;
          const delay = delays[attempt];
          if (transient && delay !== undefined) {
            logger.warn(`youtube ${project}`, `upload paused, retrying in ${Math.round(delay / 1000)} s`, error);
            updateUpload(db, id, { error: `${(error as Error).message} (retrying)` });
            await sleep(delay);
            continue;
          }
          const message = error instanceof ReconnectNeeded || error instanceof YouTubeError ? error.message : `Upload failed: ${(error as Error).message}`;
          finishUpload(db, id, { status: "failed", error: message }); // the session is kept: Retry continues it
          logger.error(`youtube ${project}`, "upload stopped", error);
          deps.notice(project, { tone: "warn", text: `The YouTube upload stopped: ${message} Use Retry upload on the project page.` });
          return;
        }
      }
    } finally {
      running.delete(id);
    }
  };

  const enqueue = (id: number): Promise<void> => {
    queue = queue.then(() => run(id), () => run(id));
    return queue;
  };

  return {
    /** Start an upload the readiness check allows; returns the upload id (the work continues in the background). */
    start: async (project: string, readiness: Readiness): Promise<number> => {
      if (readiness.blockers.length || !readiness.metadata || !readiness.runId || !readiness.filePath) {
        throw new Error(readiness.blockers[0] ?? "Not ready to upload.");
      }
      const { size } = await stat(readiness.filePath);
      const id = createUpload(deps.getDb(), project, readiness.runId, readiness.filePath, size, readiness.metadata);
      void enqueue(id);
      return id;
    },
    /** Continue a failed upload (keeps its session and progress). */
    retry: (id: number): Promise<void> => {
      updateUpload(deps.getDb(), id, { status: "uploading", error: null, finishedAt: null });
      return enqueue(id);
    },
    /** At studio start: continue every upload that was running when it stopped. */
    resumeUnfinished: (): number => {
      const pending = unfinishedUploads(deps.getDb());
      for (const row of pending) void enqueue(row.id);
      return pending.length;
    },
    isRunning: (id: number) => running.has(id),
    /** For tests: wait until the queue is idle. */
    idle: () => queue,
  };
};

export type Uploader = ReturnType<typeof createUploader>;
