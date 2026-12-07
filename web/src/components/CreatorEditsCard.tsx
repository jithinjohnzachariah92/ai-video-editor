/**
 * What the creator changed on YouTube after approving this video's package (title, description), next to what
 * was approved. The YouTube chat reads the same list (creator_edits) and turns repeated changes into playbook rules.
 */
import type { PackageEdit } from "@/server/analytics/packageEdits";

const REVIEW_LABELS = { learned: "in the playbook", one_off: "one-off" } as const;

export const CreatorEditsCard = ({ edits }: { edits: PackageEdit[] }) =>
  edits.length === 0 ? null : (
    <div className="card">
      <h2>Changed on YouTube <span className="muted small">after you approved the package</span></h2>
      {edits.map((e) => (
        <div key={e.field} className="creator-edit">
          <div className="muted small">
            {e.field === "title" ? "Title" : "Description"}
            {e.review ? <span className="badge ok">{REVIEW_LABELS[e.review.outcome]}</span> : <span className="badge">not learned yet</span>}
          </div>
          {e.field === "title" ? (
            <>
              <div className="edit-before">{e.approved}</div>
              <div className="edit-after">{e.posted}</div>
            </>
          ) : (
            <>
              {e.removedLines.map((l, i) => <div key={`r${i}`} className="edit-before">{l}</div>)}
              {e.addedLines.map((l, i) => <div key={`a${i}`} className="edit-after">{l}</div>)}
            </>
          )}
        </div>
      ))}
      <p className="muted small">As of the last analytics sync. Ask the YouTube chat to learn from these for your next videos.</p>
    </div>
  );
