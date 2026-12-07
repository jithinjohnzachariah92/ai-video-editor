import { AskAgentButton } from "@/components/AskAgentButton";
import { playbookDir, readPlaybookFiles } from "@/server/agent/playbook";
import { IDEAS_SPACE } from "@/server/workspace/projectNames";

export const dynamic = "force-dynamic";

const TITLES = { "house_style.md": "House style (every video)", "long_form.md": "Long-form videos", "shorts.md": "Shorts and reels" } as const;

const REVIEW_MESSAGE =
  "Review my playbook against what I've asked for and approved in my recent projects (their conversations " +
  "and storyboards). Propose additions, merges or removals one line at a time with evidence, and only edit " +
  "the files after I say yes.";

/** The creator's playbook: how they like their videos made. The agent follows it on every turn. */
const PlaybookPage = () => {
  const files = readPlaybookFiles();
  const missing = files.every((f) => f.text === null);
  return (
    <div className="playbook">
      <h1 className="page-title">Playbook <span className="page-subtitle">how you like your videos made</span></h1>
      <p className="muted small">
        The agent follows these rules on every task (your request for a video always wins). It proposes changes when
        you correct it the same way twice or say “always” / “never”, and only edits after you agree. You can also edit
        the files directly: <code>{playbookDir()}</code>
      </p>
      <p><AskAgentButton project={IDEAS_SPACE} label="Ask the agent to review it against recent projects" message={REVIEW_MESSAGE} />
        <span className="muted small"> (answers in the Ideas chat)</span></p>
      {missing ? <p className="empty">No playbook yet: the studio creates one from the templates when it starts. Restart the studio, or check its log if this stays.</p> : files.map((f) => (
        <section key={f.name} className="card playbook-file">
          <h2>{TITLES[f.name]} <span className="muted small">{f.name}</span></h2>
          {f.text === null ? <p className="muted">Missing: the studio adds it from the template when it next starts.</p>
            : <pre className="playbook-text">{f.text.replace(/<!--[\s\S]*?-->\n*/g, "").trim()}</pre>}
        </section>
      ))}
    </div>
  );
};

export default PlaybookPage;
