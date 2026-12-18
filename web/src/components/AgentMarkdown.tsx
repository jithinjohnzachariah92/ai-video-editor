/**
 * The agent's replies as formatted text: bold, lists, headings, code and GitHub-style tables.
 * Raw HTML in a reply is not rendered (react-markdown's default), and links go through its URL
 * sanitiser, so a reply can't inject markup or script into the studio. Links open in a new tab. Images
 * become plain links: a reply never makes the studio fetch from another host just by being shown.
 */
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

const COMPONENTS: Components = {
  a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" />,
  table: ({ node: _node, ...props }) => <div className="md-table"><table {...props} /></div>,
  img: ({ src, alt }) => (typeof src === "string" && src
    ? <a href={src} target="_blank" rel="noopener noreferrer">{alt || "image"}</a>
    : <>{alt}</>),
};

const PLUGINS = [remarkGfm];

export const AgentMarkdown = ({ text }: { text: string }) => (
  <div className="md">
    <ReactMarkdown remarkPlugins={PLUGINS} components={COMPONENTS}>{text}</ReactMarkdown>
  </div>
);
