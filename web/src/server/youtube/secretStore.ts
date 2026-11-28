/**
 * Secrets (the Google OAuth client, the YouTube refresh token) live in the macOS Keychain, never in a
 * file in the repo or the media workspace. Values go to `security` on stdin (interactive mode,
 * base64-encoded), so they never appear in a process list.
 */
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const SERVICE = "ai-video-editor";

export interface SecretStore {
  get: (name: string) => Promise<string | null>;
  set: (name: string, value: string) => Promise<void>;
  remove: (name: string) => Promise<void>;
}

const securityStdin = (commands: string): Promise<void> => new Promise((resolve, reject) => {
  const child = spawn("security", ["-i"], { stdio: ["pipe", "ignore", "pipe"] });
  let stderr = "";
  child.stderr.on("data", (chunk) => { stderr += String(chunk); });
  child.on("error", reject);
  child.on("close", (code) => (code === 0 && !stderr.trim() ? resolve() : reject(new Error(`Keychain: ${stderr.trim() || `exit ${code}`}`))));
  child.stdin.end(`${commands}\n`);
});

export const keychainStore: SecretStore = {
  get: async (name) => {
    try {
      const { stdout } = await run("security", ["find-generic-password", "-s", SERVICE, "-a", name, "-w"], { timeout: 10_000 });
      return Buffer.from(stdout.trim(), "base64").toString("utf8");
    } catch {
      return null; // not stored
    }
  },
  set: async (name, value) => {
    if (!/^[a-z0-9_.-]+$/i.test(name)) throw new Error("bad secret name");
    const encoded = Buffer.from(value, "utf8").toString("base64"); // no quoting issues in `security -i`
    await securityStdin(`add-generic-password -U -s ${SERVICE} -a ${name} -w ${encoded}`);
  },
  remove: async (name) => {
    await run("security", ["delete-generic-password", "-s", SERVICE, "-a", name], { timeout: 10_000 }).catch(() => {});
  },
};

/** For tests only. */
export const memoryStore = (): SecretStore => {
  const values = new Map<string, string>();
  return {
    get: async (name) => values.get(name) ?? null,
    set: async (name, value) => { values.set(name, value); },
    remove: async (name) => { values.delete(name); },
  };
};

const store = globalThis as typeof globalThis & { __studioSecrets?: SecretStore };

/** The process-wide store: the Keychain on macOS. Elsewhere there is no safe store, so it refuses. */
export const secrets = (): SecretStore =>
  (store.__studioSecrets ??= process.platform === "darwin" ? keychainStore : {
    get: async () => null,
    set: async () => { throw new Error("Secrets are only stored in the macOS Keychain; the studio runs on a Mac."); },
    remove: async () => {},
  });

/** Tests swap the store. */
export const setSecretStore = (replacement: SecretStore): void => {
  store.__studioSecrets = replacement;
};
