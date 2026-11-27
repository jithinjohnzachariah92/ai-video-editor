/** Next.js calls register() once when the server starts: start the studio's background services. */
export const register = async (): Promise<void> => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startStudioServices } = await import("@/server/startup");
  startStudioServices();
};
