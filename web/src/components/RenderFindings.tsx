/**
 * What the automatic check found in the latest render (text under the Shorts player, text too small for a phone,
 * black gaps, loudness and clipping), with a button that asks the agent to fix what must be fixed.
 */
import { AskAgentButton } from "@/components/AskAgentButton";
import type { RenderFinding } from "@/server/workspace/projects";

const fixMessage = (project: string, findings: RenderFinding[]) =>
  `The render check found:\n${findings.map((f) => `- ${f.where}: ${f.problem} (${f.suggestion})`).join("\n")}\n` +
  `Fix these with bin/ave storyboard ${project} (or the style), show me what you changed, then render a test of the shots involved.`;

export const RenderFindings = ({ findings, project }: { findings: RenderFinding[]; project: string }) => {
  if (findings.length === 0) return <p className="muted small">Automatic check: no problems found.</p>;
  const fixes = findings.filter((f) => f.level === "fix");
  return (
    <div className="findings">
      <div className="muted small">Automatic check: {fixes.length} to fix, {findings.length - fixes.length} to consider</div>
      <ul>
        {findings.map((f, i) => (
          <li key={i} className={f.level === "fix" ? "finding-fix" : "finding-warn"}>
            <strong>{f.where}</strong> {f.problem}. <span className="muted">{f.suggestion}.</span>
          </li>
        ))}
      </ul>
      {fixes.length > 0 && <AskAgentButton project={project} label="Ask the agent to fix these" message={fixMessage(project, fixes)} />}
    </div>
  );
};
