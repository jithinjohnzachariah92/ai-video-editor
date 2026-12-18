import { IdeaCard } from "@/components/IdeaCard";
import { IdeaRequest } from "@/components/IdeaRequest";
import { NewProjectForm } from "@/components/NewProjectForm";
import { ProjectConsole } from "@/components/ProjectConsole";
import { ProjectStream } from "@/components/ProjectStream";
import { editConversation } from "@/server/agent/conversations";
import { agentRunner } from "@/server/agent/agentRunner";
import { readConversation } from "@/server/agent/conversationLog";
import { listFootageFolders, loadIdeas } from "@/server/ideas/ideas";
import { IDEAS_SPACE } from "@/server/workspace/projectNames";
import { formatBytes, listProjects } from "@/server/workspace/projects";

export const dynamic = "force-dynamic";

const IDEAS_HINT = (
  <>
    Choose footage on the right and click <em>Suggest videos</em>, or ask here, e.g. <em>“What long video and
    reels could I make from raw footage/lights? I want something my parents would enjoy.”</em>
  </>
);

const IDEAS_REPLIES = [
  { label: "More ideas", text: "Suggest a few more, different angles from these. Save them with bin/ave ideas." },
  { label: "Compare top two", text: "Compare your top two ideas: effort, footage fit and why one would do better." },
  { label: "Shape my idea", text: "Here's my own idea; check it against the footage and turn it into a saved idea: ", fill: true },
];

/** What could the raw footage become? The agent suggests, the creator chooses or brings their own plan. */
const IdeasPage = async () => {
  const [folders, ideaSet, projects] = await Promise.all([listFootageFolders(), loadIdeas(), listProjects()]);
  const startedAs = new Map(projects.filter((p) => p.idea).map((p) => [p.idea, p.name]));
  const choices = folders.map((f) => ({ name: f.name, clips: f.clips, size: formatBytes(f.bytes), scanned: f.scanned }));

  return (
    <div className="project">
      <h1 className="page-title">Ideas <span className="page-subtitle">what could your footage become?</span></h1>
      <ProjectStream project={IDEAS_SPACE}>
      <div className="project-grid">
        <ProjectConsole initialEvents={readConversation(editConversation(IDEAS_SPACE))} initialBusy={agentRunner().isBusy(editConversation(IDEAS_SPACE))}
          emptyHint={IDEAS_HINT} quickReplies={IDEAS_REPLIES} />
        <aside className="side">
          <div className="card">
            <h2>Ask for suggestions</h2>
            <IdeaRequest space={IDEAS_SPACE} folders={choices} />
          </div>
          <div className="card">
            <h2>Suggested videos {ideaSet && <span className="muted small">{new Date(ideaSet.savedAt).toLocaleString("en-GB")}</span>}</h2>
            {ideaSet?.vision && <p className="muted small">Your vision: {ideaSet.vision}</p>}
            {!ideaSet || ideaSet.ideas.length === 0 ? (
              <p className="muted">No suggestions yet. Choose footage above and click <em>Suggest videos</em>.</p>
            ) : (
              <ul className="ideas">
                {ideaSet.ideas.map((idea) => <IdeaCard key={idea.id} idea={idea} startedAs={startedAs.get(idea.id) ?? null} />)}
              </ul>
            )}
          </div>
          <div className="card">
            <h2>Or start your own plan</h2>
            <NewProjectForm folders={choices} />
          </div>
        </aside>
      </div>
      </ProjectStream>
    </div>
  );
};

export default IdeasPage;
