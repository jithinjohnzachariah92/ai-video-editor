/** Test helper: a fake Google (OAuth token endpoint, YouTube resumable uploads, processing checks). */
import { expect } from "vitest";

import type { FetchFn } from "@/server/youtube/googleAuth";

/** A fake Google: OAuth token endpoint + YouTube resumable uploads, with switches to break things. */
export const fakeGoogle = () => {
  const state = {
    received: new Uint8Array(0), total: 0, sessions: 0, expiredSessions: new Set<string>(),
    dropNextChunks: 0, quotaExceeded: false, thumbnailForbidden: false, thumbnailsSet: 0,
    lastAuthBody: "" as string, refreshInvalid: false,
    /** Answers to videos.list (processing checks), in order; when empty the video is processed. */
    processing: [] as unknown[], processingChecks: 0,
    /** What the consent screen grants (a sign-in from before analytics by default). */
    grantedScope: "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly",
  };
  const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
  const fetchFn: FetchFn = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    if (url.startsWith("https://oauth2.googleapis.com/token")) {
      const body = new URLSearchParams(String(init?.body));
      state.lastAuthBody = String(init?.body);
      if (body.get("grant_type") === "refresh_token") {
        return state.refreshInvalid ? json(400, { error: "invalid_grant" }) : json(200, { access_token: "at-1" });
      }
      return json(200, { refresh_token: "rt-1", access_token: "at-0", scope: state.grantedScope });
    }
    if (url.includes("/upload/youtube/v3/videos?uploadType=resumable")) {
      if (state.quotaExceeded) return json(403, { error: { message: "quota", errors: [{ reason: "uploadLimitExceeded" }] } });
      state.sessions += 1;
      state.total = Number(headers.get("x-upload-content-length"));
      state.received = new Uint8Array(0);
      return new Response(null, { status: 200, headers: { location: `https://upload.example/session/${state.sessions}` } });
    }
    if (url.startsWith("https://upload.example/session/")) {
      if (state.expiredSessions.has(url)) return new Response(null, { status: 404 });
      const range = headers.get("content-range") ?? "";
      const ack = () => (state.received.byteLength === state.total
        ? json(200, { id: "vid123" })
        : new Response(null, { status: 308, headers: state.received.byteLength ? { range: `bytes=0-${state.received.byteLength - 1}` } : {} }));
      if (range.startsWith("bytes */")) return ack();
      if (state.dropNextChunks > 0) {
        state.dropNextChunks -= 1;
        throw new TypeError("fetch failed: socket hang up");   // the connection drops mid-chunk
      }
      const start = Number(range.slice(6).split("-")[0]);
      expect(start).toBe(state.received.byteLength);              // always continues exactly where YouTube is
      const chunk = new Uint8Array(init?.body as ArrayBuffer);
      const next = new Uint8Array(state.received.byteLength + chunk.byteLength);
      next.set(state.received);
      next.set(chunk, state.received.byteLength);
      state.received = next;
      return ack();
    }
    if (url.includes("/youtube/v3/videos?part=status,processingDetails")) {
      state.processingChecks += 1;
      const next = state.processing.length ? state.processing.shift() : { status: { uploadStatus: "processed" } };
      return next instanceof Response ? next : json(200, { items: next === null ? [] : [next] });
    }
    if (url.includes("/thumbnails/set")) {
      if (state.thumbnailForbidden) return json(403, { error: { message: "forbidden", errors: [{ reason: "forbidden" }] } });
      state.thumbnailsSet += 1;
      return json(200, { items: [] });
    }
    throw new Error(`unexpected request ${url}`);
  };
  return { state, fetchFn };
};
