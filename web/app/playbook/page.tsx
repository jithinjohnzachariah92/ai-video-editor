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
      <div className="crumbs"><strong>Playbook</strong> <span className="muted">· how you like your videos made</span></div>
      <p className="muted small">
        The agent follows these rules on every task (your request for a video always wins). It proposes changes when
        you correct it the same way twice or say “always” / “never”, and only edits after you agree. You can also edit
        the files directly: <code>{playbookDir()}</code>
      </p>
      <p><AskAgentButton project={IDEAS_SPACE} label="Ask the agent to review it against recent projects" message={REVIEW_MESSAGE} />
        <span className="muted small"> (answers in the Ideas chat)</span></p>
      {missing ? <p className="empty">No playbook yet. Run <code>bin/ave playbook init</code> to create it from the templates.</p> : files.map((f) => (
        <section key={f.name} className="card playbook-file">
          <h2>{TITLES[f.name]} <span className="muted small">{f.name}</span></h2>
          {f.text === null ? <p className="muted">Missing: run <code>bin/ave playbook init</code>.</p>
            : <pre className="playbook-text">{f.text.replace(/<!--[\s\S]*?-->\n*/g, "").trim()}</pre>}
        </section>
      ))}
    </div>
  );
};

export default PlaybookPage;
