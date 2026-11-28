/**
 * Studio services that run for the life of the server process (started from instrumentation.ts):
 * close turns a previous process left "running", supervise renders, and continue unfinished YouTube uploads.
 */
import { agentRunner } from "@/server/agent/agentRunner";
import { listenerCount } from "@/server/agent/eventBus";
import { postNotice } from "@/server/agent/notices";
import { markRunningTurnsInterrupted } from "@/server/agent/turnStore";
import { getDb } from "@/server/db/client";
import { setRunSettledHandler } from "@/server/events/projectWatcher";
import { createRenderSupervisor, resumeRenderDetached, startRenderSupervisor } from "@/server/jobs/renderSupervisor";
import { logger } from "@/server/logging/logger";
import { uploader } from "@/server/youtube/youtubeService";

const store = globalThis as typeof globalThis & {
  __studioServices?: boolean;
  __studioRenderSupervisor?: ReturnType<typeof createRenderSupervisor>;
};

export const renderSupervisor = () =>
  (store.__studioRenderSupervisor ??= createRenderSupervisor({
    getDb,
    isBusy: (project) => agentRunner().isBusy(project),
    wakeAgent: (project, message) => {
      void agentRunner().sendMessage(project, message, { source: "studio" })
        .catch((error) => logger.error(`agent ${project}`, "couldn't wake the agent", error));
    },
    watching: (project) => listenerCount(project) > 0,
    resumeRender: resumeRenderDetached,
    postNotice,
  }));

/** Once per server process. */
export const startStudioServices = (): void => {
  if (store.__studioServices) return;
  store.__studioServices = true;
  try {
    const cut = markRunningTurnsInterrupted(getDb());
    if (cut) logger.warn("studio", `${cut} agent turn(s) were cut off when the studio last stopped; their projects offer Resume`);
  } catch (error) {
    logger.error("studio", "couldn't check for interrupted turns", error);
  }
  setRunSettledHandler((project, run) => void renderSupervisor().handleRun(project, run));
  startRenderSupervisor(renderSupervisor());
  try {
    const resumed = uploader().resumeUnfinished();
    if (resumed) logger.info("studio", `resuming ${resumed} YouTube upload(s) that were running when the studio stopped`);
  } catch (error) {
    logger.error("studio", "couldn't resume YouTube uploads", error);
  }
  logger.info("studio", "started: render supervisor running");
};
