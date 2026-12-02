/**
 * Signing in to YouTube: OAuth 2.0 for desktop apps with PKCE and a loopback redirect (the studio's own
 * localhost address), per Google's installed-app flow. The client JSON (a "Desktop app" client from the
 * creator's Google Cloud project) and the refresh token are kept in the Keychain (secretStore.ts).
 *
 * Scopes: upload videos and set thumbnails (youtube.upload), and read the channel's name
 * (youtube.readonly). Nothing broader.
 */
import { createHash, randomBytes } from "node:crypto";

import { secrets } from "@/server/youtube/secretStore";

export const UPLOAD_SCOPE = "https://www.googleapis.com/auth/youtube.upload";
/** Read-only YouTube Analytics and Reporting (views, retention, impressions, CTR): no monetary data. */
export const ANALYTICS_SCOPE = "https://www.googleapis.com/auth/yt-analytics.readonly";
export const SCOPES = [UPLOAD_SCOPE, "https://www.googleapis.com/auth/youtube.readonly", ANALYTICS_SCOPE];
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const CLIENT_KEY = "google-oauth-client";
const TOKEN_KEY = "youtube-refresh-token";
/** The permissions Google actually granted at sign-in (space-separated), kept beside the token. */
const GRANTED_KEY = "youtube-granted-scopes";
const PENDING_TTL_MS = 10 * 60 * 1000;

export type FetchFn = typeof fetch;

export interface OAuthClient {
  clientId: string;
  clientSecret: string;
}

export class ReconnectNeeded extends Error {
  constructor(detail: string) {
    super(`YouTube needs reconnecting (${detail}). Open YouTube account in the studio and click Connect. ` +
      "While the Google project is in Testing, sign-ins last 7 days.");
  }
}

/** Accepts the JSON Google offers for download; only Desktop ("installed") clients are allowed. */
export const parseClientJson = (text: string): OAuthClient => {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("That isn't the client JSON file from Google Cloud (it isn't valid JSON).");
  }
  const installed = (data as { installed?: { client_id?: string; client_secret?: string } }).installed;
  if (!installed?.client_id || !installed.client_secret) {
    throw new Error('Use a "Desktop app" OAuth client (its JSON has an "installed" section). Web clients won\'t work here.');
  }
  return { clientId: installed.client_id, clientSecret: installed.client_secret };
};

export const saveClient = async (text: string): Promise<OAuthClient> => {
  const client = parseClientJson(text);
  await secrets().set(CLIENT_KEY, JSON.stringify(client));
  return client;
};

export const loadClient = async (): Promise<OAuthClient | null> => {
  const raw = await secrets().get(CLIENT_KEY);
  return raw ? (JSON.parse(raw) as OAuthClient) : null;
};

const base64url = (buffer: Buffer) => buffer.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

interface Pending { verifier: string; redirectUri: string; expires: number }
const pendingStore = globalThis as typeof globalThis & { __studioOAuthPending?: Map<string, Pending> };
const pending = (pendingStore.__studioOAuthPending ??= new Map<string, Pending>());

/** The Google sign-in URL (PKCE S256, one-time state). */
export const startSignIn = (client: OAuthClient, redirectUri: string, clock = Date.now): string => {
  for (const [key, value] of pending) if (value.expires < clock()) pending.delete(key);
  const verifier = base64url(randomBytes(48));
  const state = base64url(randomBytes(24));
  pending.set(state, { verifier, redirectUri, expires: clock() + PENDING_TTL_MS });
  const params = new URLSearchParams({
    client_id: client.clientId, redirect_uri: redirectUri, response_type: "code", scope: SCOPES.join(" "),
    code_challenge: base64url(createHash("sha256").update(verifier).digest()), code_challenge_method: "S256",
    access_type: "offline", prompt: "consent", state,
  });
  return `${AUTH_URL}?${params.toString()}`;
};

/** Finish sign-in: check the state, exchange the code, keep the refresh token. */
export const finishSignIn = async (client: OAuthClient, code: string, state: string, fetchFn: FetchFn = fetch, clock = Date.now):
  Promise<void> => {
  const entry = pending.get(state);
  pending.delete(state);
  if (!entry || entry.expires < clock()) throw new Error("This sign-in link expired or was already used. Click Connect again.");
  const response = await fetchFn(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code, client_id: client.clientId, client_secret: client.clientSecret, redirect_uri: entry.redirectUri,
      grant_type: "authorization_code", code_verifier: entry.verifier,
    }),
  });
  const data = (await response.json()) as { refresh_token?: string; error?: string; error_description?: string; scope?: string };
  if (!response.ok) throw new Error(`Google refused the sign-in: ${data.error_description ?? data.error ?? response.status}`);
  if (!data.refresh_token) throw new Error("Google didn't return a refresh token. Remove the app's access in your Google account and connect again.");
  const granted = new Set((data.scope ?? "").split(" "));
  if (!granted.has(UPLOAD_SCOPE)) throw new Error("Upload permission wasn't granted. Connect again and allow managing your YouTube videos.");
  await secrets().set(TOKEN_KEY, data.refresh_token);
  await secrets().set(GRANTED_KEY, [...granted].join(" "));
};

export const isConnected = async (): Promise<boolean> => (await secrets().get(TOKEN_KEY)) !== null;

/** What the sign-in allows (empty for sign-ins made before the studio recorded it: those need reconnecting for new features). */
export const grantedScopes = async (): Promise<Set<string>> => new Set(((await secrets().get(GRANTED_KEY)) ?? "").split(" ").filter(Boolean));

export const analyticsAllowed = async (): Promise<boolean> => (await grantedScopes()).has(ANALYTICS_SCOPE);

/** A fresh access token (about an hour). */
export const accessToken = async (fetchFn: FetchFn = fetch): Promise<string> => {
  const [client, refresh] = await Promise.all([loadClient(), secrets().get(TOKEN_KEY)]);
  if (!client) throw new ReconnectNeeded("no Google client configured");
  if (!refresh) throw new ReconnectNeeded("not connected");
  const response = await fetchFn(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: client.clientId, client_secret: client.clientSecret, refresh_token: refresh, grant_type: "refresh_token" }),
  });
  const data = (await response.json()) as { access_token?: string; error?: string };
  if (data.error === "invalid_grant") throw new ReconnectNeeded("the sign-in expired or was revoked");
  if (!response.ok || !data.access_token) throw new Error(`Couldn't refresh the YouTube sign-in: ${data.error ?? response.status}`);
  return data.access_token;
};

export const disconnect = async (fetchFn: FetchFn = fetch): Promise<void> => {
  const refresh = await secrets().get(TOKEN_KEY);
  if (refresh) await fetchFn(`${REVOKE_URL}?token=${encodeURIComponent(refresh)}`, { method: "POST" }).catch(() => undefined);
  await secrets().remove(TOKEN_KEY);
  await secrets().remove(GRANTED_KEY);
};

/** Only a loopback origin may receive the code (the studio is local-only). */
export const redirectUriFor = (requestUrl: string): string => {
  const url = new URL(requestUrl);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    throw new Error("Connect YouTube from the studio on this Mac (http://localhost:3210).");
  }
  return `${url.protocol}//${url.host}/api/youtube/callback`;
};
