/**
 * Studio services that run for the life of the server process (started from instrumentation.ts):
 * close turns a previous process left "running", supervise renders, continue unfinished YouTube uploads,
 * and keep the channel's analytics in sync.
 */
import { agentRunner, limitResumer } from "@/server/agent/agentRunner";
import { editConversation } from "@/server/agent/conversations";
import { listenerCount } from "@/server/agent/eventBus";
import { postNotice } from "@/server/agent/notices";
import { markRunningTurnsInterrupted } from "@/server/agent/turnStore";
import { getDb } from "@/server/db/client";
import { setRunSettledHandler } from "@/server/events/projectWatcher";
import { createRenderSupervisor, resumeRenderDetached, startRenderSupervisor } from "@/server/jobs/renderSupervisor";
import { logger } from "@/server/logging/logger";
import { analyticsService } from "@/server/analytics/analyticsService";
import { uploader } from "@/server/youtube/youtubeService";
import { runSafely, runToolkit } from "@/server/workspace/toolkit";

const store = globalThis as typeof globalThis & {
  __studioServices?: boolean;
  __studioRenderSupervisor?: ReturnType<typeof createRenderSupervisor>;
};

export const renderSupervisor = () =>
  (store.__studioRenderSupervisor ??= createRenderSupervisor({
    getDb,
    // renders belong to the project chat
    isBusy: (project) => agentRunner().isBusy(editConversation(project)),
    wakeAgent: (project, message) => {
      void agentRunner().sendMessage(editConversation(project), message, { source: "studio" })
        .catch((error) => logger.error(`agent ${project}`, "couldn't wake the agent", error));
    },
    watching: (project) => listenerCount(project) > 0,
    resumeRender: resumeRenderDetached,
    postNotice: (project, notice) => postNotice(editConversation(project), notice),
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
  try {
    limitResumer().arm();
  } catch (error) {
    logger.error("studio", "couldn't re-arm continuations after the plan limit", error);
  }
  setRunSettledHandler((project, run) => void renderSupervisor().handleRun(project, run));
  startRenderSupervisor(renderSupervisor());
  try {
    const resumed = uploader().resumeUnfinished();
    if (resumed) logger.info("studio", `resuming ${resumed} YouTube upload(s) that were running when the studio stopped`);
  } catch (error) {
    logger.error("studio", "couldn't resume YouTube uploads", error);
  }
  // a playbook to follow and learn into from the first video (never overwrites the creator's files)
  void runSafely(runToolkit, ["playbook", "init"]).then((r) => {
    if (r.code !== 0) logger.error("studio", `couldn't create the playbook: ${r.stderr.trim() || r.stdout.trim()}`);
  });
  analyticsService().start();
  logger.info("studio", "started: render supervisor and analytics sync running");
};
