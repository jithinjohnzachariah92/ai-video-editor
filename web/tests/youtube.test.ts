import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { openDatabase } from "@/server/db/client";
import {
  ANALYTICS_SCOPE, ReconnectNeeded, accessToken, analyticsAllowed, disconnect, finishSignIn, parseClientJson, redirectUriFor, saveClient, startSignIn, type FetchFn,
} from "@/server/youtube/googleAuth";
import { memoryStore, setSecretStore } from "@/server/youtube/secretStore";
import { createUploader } from "@/server/youtube/uploader";
import { createUpload, doneUploadFor, getUpload, updateUpload, youtubeLinks } from "@/server/youtube/uploadStore";
import { pacificDayStart } from "@/server/youtube/youtubeService";
import { fakeGoogle } from "./fakeGoogle";
import type { Readiness } from "@/server/youtube/readiness";

const CLIENT_JSON = JSON.stringify({ installed: { client_id: "cid.apps.googleusercontent.com", client_secret: "csecret" } });

describe("YouTube sign-in", () => {
  beforeEach(() => setSecretStore(memoryStore()));

  it("accepts only Desktop clients", () => {
    expect(parseClientJson(CLIENT_JSON).clientId).toBe("cid.apps.googleusercontent.com");
    expect(() => parseClientJson(JSON.stringify({ web: { client_id: "x", client_secret: "y" } }))).toThrow(/Desktop app/);
    expect(() => parseClientJson("not json")).toThrow();
  });

  it("uses PKCE and a one-time state, and keeps the refresh token", async () => {
    const google = fakeGoogle();
    const client = await saveClient(CLIENT_JSON);
    const url = new URL(startSignIn(client, "http://localhost:3210/api/youtube/callback"));
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("scope")).toContain("youtube.upload");
    const stateParam = url.searchParams.get("state")!;
    await finishSignIn(client, "code-1", stateParam, google.fetchFn);
    const verifier = new URLSearchParams(google.state.lastAuthBody).get("code_verifier")!;
    const challenge = createHash("sha256").update(verifier).digest("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    expect(challenge).toBe(url.searchParams.get("code_challenge"));
    await expect(finishSignIn(client, "code-1", stateParam, google.fetchFn)).rejects.toThrow(/expired or was already used/);
    expect(await accessToken(google.fetchFn)).toBe("at-1");
    google.state.refreshInvalid = true;
    await expect(accessToken(google.fetchFn)).rejects.toBeInstanceOf(ReconnectNeeded);
  });

  it("asks for read-only analytics and remembers what Google actually granted", async () => {
    const google = fakeGoogle();
    const client = await saveClient(CLIENT_JSON);
    const first = new URL(startSignIn(client, "http://localhost:3210/api/youtube/callback"));
    expect(first.searchParams.get("scope")).toContain(ANALYTICS_SCOPE);
    await finishSignIn(client, "c", first.searchParams.get("state")!, google.fetchFn);
    expect(await analyticsAllowed()).toBe(false); // the person unticked it (or an older sign-in)
    google.state.grantedScope += ` ${ANALYTICS_SCOPE}`;
    const second = new URL(startSignIn(client, "http://localhost:3210/api/youtube/callback"));
    await finishSignIn(client, "c2", second.searchParams.get("state")!, google.fetchFn);
    expect(await analyticsAllowed()).toBe(true);
    await disconnect(google.fetchFn);
    expect(await analyticsAllowed()).toBe(false);
  });

  it("only lets the studio's own localhost receive the code", () => {
    expect(redirectUriFor("http://localhost:3210/api/youtube/connect")).toBe("http://localhost:3210/api/youtube/callback");
    expect(() => redirectUriFor("http://192.168.1.49:3210/api/youtube/connect")).toThrow();
  });
});

describe("uploads", () => {
  let db: ReturnType<typeof openDatabase>;
  let video: string;
  let thumb: string;
  const metadata = (thumbnail: string | null) => ({
    snippet: { title: "T", description: "D" }, status: { privacyStatus: "private" }, thumbnail, for_render: "r1",
  });

  beforeEach(() => {
    const home = mkdtempSync(join(tmpdir(), "media-"));
    process.env.AVE_HOME = home;
    db = openDatabase(join(home, "studio.db"));
    video = join(home, "v.mp4");
    writeFileSync(video, Buffer.from(Array.from({ length: 5000 }, (_, i) => i % 251)));
    thumb = join(home, "t.jpg");
    writeFileSync(thumb, "jpg");
  });

  const uploaderWith = (fetchFn: FetchFn, notices: string[] = []) => createUploader({
    getDb: () => db, token: async () => "at", fetchFn, notice: (_p, n) => notices.push(`${n.tone}: ${n.text}`),
    projectOf: () => "vlog", retryDelaysMs: [1, 1, 1], chunkBytes: 1024, sleep: async () => {},
  });
  const ready = (thumbnail: string | null): Readiness => ({
    connected: true, runId: "r1", filePath: video, renderApproved: true, packageExists: true, packageForThisRender: true,
    packageApproved: true, packageSubject: "r1:h", problems: [], metadata: metadata(thumbnail), done: null, inProgress: null, blockers: [],
  });

  it("uploads in chunks, always private, sets the thumbnail and records the video", async () => {
    const google = fakeGoogle();
    const notices: string[] = [];
    const up = uploaderWith(google.fetchFn, notices);
    const id = await up.start("vlog", ready(thumb));
    await up.idle();
    const row = getUpload(db, id)!;
    expect(row).toMatchObject({ status: "done", youtubeId: "vid123", bytesSent: 5000, thumbnailStatus: "set" });
    expect(google.state.received.byteLength).toBe(5000);
    expect(doneUploadFor(db, "vlog", "r1")?.youtubeId).toBe("vid123");
    expect(youtubeLinks(db, ["vlog"])).toEqual({ vlog: "https://youtu.be/vid123" });
    expect(notices[0]).toMatch(/^ok: Uploaded to YouTube as private/);
  });

  it("continues exactly where YouTube stopped after dropped connections", async () => {
    const google = fakeGoogle();
    google.state.dropNextChunks = 2;
    const up = uploaderWith(google.fetchFn);
    const id = await up.start("vlog", ready(null));
    await up.idle();
    expect(getUpload(db, id)).toMatchObject({ status: "done", thumbnailStatus: "none" });
    expect(Buffer.from(google.state.received).equals(Buffer.from(Array.from({ length: 5000 }, (_, i) => i % 251)))).toBe(true);
    expect(google.state.sessions).toBe(1);                    // the same session, not a new upload
  });

  it("resumes an upload left half-done by a restart", async () => {
    const google = fakeGoogle();
    google.state.dropNextChunks = 99;                          // the first process keeps failing...
    const first = uploaderWith(google.fetchFn);
    const id = await first.start("vlog", ready(null));
    await first.idle();
    expect(getUpload(db, id)?.status).toBe("failed");
    google.state.dropNextChunks = 0;
    updateUpload(db, id, { status: "uploading" });            // as if the studio died mid-upload
    const second = uploaderWith(google.fetchFn);                // ...the next studio start picks it up
    expect(second.resumeUnfinished()).toBe(1);
    await second.idle();
    expect(getUpload(db, id)).toMatchObject({ status: "done", youtubeId: "vid123" });
  });

  it("starts a fresh session when the old one expired", async () => {
    const google = fakeGoogle();
    const up = uploaderWith(google.fetchFn);
    const id = createUpload(db, "vlog", "r1", video, 5000, metadata(null));
    updateUpload(db, id, { sessionUri: "https://upload.example/session/old", bytesSent: 2048 });
    google.state.expiredSessions.add("https://upload.example/session/old");
    up.resumeUnfinished();
    await up.idle();
    expect(getUpload(db, id)).toMatchObject({ status: "done" });
    expect(google.state.sessions).toBe(1);
  });

  it("stops with a clear reason on quota, and keeps the video when the thumbnail is refused", async () => {
    const google = fakeGoogle();
    google.state.quotaExceeded = true;
    const notices: string[] = [];
    const up = uploaderWith(google.fetchFn, notices);
    const id = await up.start("vlog", ready(null));
    await up.idle();
    expect(getUpload(db, id)?.error).toMatch(/daily upload limit/);

    const google2 = fakeGoogle();
    google2.state.thumbnailForbidden = true;
    const up2 = uploaderWith(google2.fetchFn, notices);
    const id2 = await up2.start("vlog", { ...ready(thumb), runId: "r2" });
    await up2.idle();
    expect(getUpload(db, id2)).toMatchObject({ status: "done", thumbnailStatus: "failed" });
    expect(getUpload(db, id2)?.thumbnailError).toMatch(/verify the channel/);
    expect(notices.at(-1)).toMatch(/^warn: Uploaded/);
  });

  it("refuses to start when the readiness check says no", async () => {
    const up = uploaderWith(fakeGoogle().fetchFn);
    await expect(up.start("vlog", { ...ready(null), blockers: ["Approve the package."] })).rejects.toThrow("Approve the package.");
  });
});

describe("YouTube's quota day", () => {
  it("starts at midnight Pacific", () => {
    expect(pacificDayStart(new Date("2026-11-28T12:00:00Z"))).toBe("2026-11-28T08:00:00Z");   // PST = UTC-8
    expect(pacificDayStart(new Date("2026-11-28T05:00:00Z"))).toBe("2026-11-27T08:00:00Z");   // still the 27th in LA
    expect(pacificDayStart(new Date("2026-07-01T12:00:00Z"))).toBe("2026-07-01T07:00:00Z");   // PDT = UTC-7
  });
});
