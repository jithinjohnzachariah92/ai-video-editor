/**
 * A project's one status (lib/projectStatus.ts), the same pill on the Content list and the video header,
 * with how long it has waited when it needs the creator.
 */
import { waitingFor, type ProjectStatus } from "@/lib/projectStatus";

export const StatusPill = ({ status, now }: { status: ProjectStatus; now?: number }) => {
  const waited = status.needsYou ? waitingFor(status.since, now) : null;
  return (
    <span className="status">
      <span className={`badge status-${status.tone}`} title={status.note ?? undefined}>{status.label}</span>
      {waited && <span className="muted small status-age">{waited}</span>}
    </span>
  );
};
