import { json, readJson } from "@/server/http";
import { saveClient } from "@/server/youtube/googleAuth";

export const dynamic = "force-dynamic";

/** Store the Google "Desktop app" OAuth client (the downloaded JSON's text) in the Keychain. */
export const POST = async (request: Request) => {
  try {
    const { json: text } = await readJson<{ json: string }>(request);
    if (!text) return json({ error: "Choose the client_secret JSON file you downloaded from Google Cloud." }, 400);
    await saveClient(String(text));
    return json({ saved: true });
  } catch (error) {
    return json({ error: (error as Error).message }, 400);
  }
};

