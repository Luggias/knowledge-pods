// Markdown of memories and of the agent's replies, rendered as GitHub
// renders it (ADR-0069): react-markdown builds React elements and turns
// HTML in the text into text, so the page still writes no HTML
// (ADR-0063). A link is made only to an http, https or mailto address;
// an image is shown as its description and loads nothing.
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

const linkable = /^(https?:|mailto:)/i;

function urlTransform(url: string): string {
  return linkable.test(url) && URL.canParse(url) ? url : "";
}

const components: Components = {
  // Headings one size down: a memory or a reply is not a page.
  h1: ({ children }) => <h3>{children}</h3>,
  h2: ({ children }) => <h4>{children}</h4>,
  h3: ({ children }) => <h5>{children}</h5>,
  h4: ({ children }) => <h5>{children}</h5>,
  h5: ({ children }) => <h5>{children}</h5>,
  h6: ({ children }) => <h5>{children}</h5>,
  a: ({ href, children }) =>
    href === undefined || href === "" ? (
      <span>{children}</span>
    ) : (
      <a href={href} title={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    ),
  img: ({ alt }) => <span className="img-alt">{alt ?? ""}</span>,
};

export function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={urlTransform}
        components={components}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
