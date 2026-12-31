import { pictureLinks, pictureUrl } from "@/src/lib/picture";
import React, { useState } from "react";
import { isPreviewable, requestOpenFile } from "@/src/lib/openFile";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy } from "lucide-react";
import { cn } from "@/src/lib/utils";

interface CodeBlockProps {
  language: string;
  code: string;
}

function CodeBlock({ language, code }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <div className="my-3.5 overflow-hidden rounded-lg border border-border bg-surface-muted">
      <div className="flex items-center justify-between border-b border-border px-3.5 py-2">
        <span className="font-mono text-xs text-muted-foreground">
          {language || "text"}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
          aria-label="Copy code"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-success" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <div className="relay-scroll overflow-x-auto p-3.5">
        <pre className="m-0 font-mono text-[13px] leading-relaxed text-foreground">
          <code>{code}</code>
        </pre>
      </div>
    </div>
  );
}

/** <br> written in a table cell is a line break (other HTML stays inert). */
function brToBreak() {
  const walk = (node: any) => {
    if (node.type === "html" && /^<br\s*\/?>$/i.test(node.value)) node.type = "break";
    (node.children ?? []).forEach(walk);
  };
  return walk;
}

interface MarkdownContentProps {
  content: string;
  compact?: boolean;
  isStreaming?: boolean;
}

export const MarkdownContent = React.memo(function MarkdownContent({
  content,
  compact = false,
  isStreaming = false,
}: MarkdownContentProps) {
  return (
    <div className={cn("relay-prose", compact && "relay-prose-compact")}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, brToBreak]}
        components={{
          a({ href, children, ...props }) {
            if (isPreviewable(href)) {
              return (
                <a
                  href={href}
                  {...props}
                  onClick={(e) => {
                    e.preventDefault();
                    requestOpenFile(href);
                  }}
                >
                  {children}
                </a>
              );
            }
            return (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                {...props}
              >
                {children}
              </a>
            );
          },
          ul({ children, ...props }) {
            return <ul dir="auto" {...props}>{children}</ul>;
          },
          ol({ children, ...props }) {
            return <ol dir="auto" {...props}>{children}</ol>;
          },
          img({ src, alt }) {
            // A file of the work folder written as resultats/… or uploads/…
            const url = pictureUrl(typeof src === "string" ? src : "");
            return (
              <a href={url} target="_blank" rel="noopener noreferrer" title="Ouvrir / فتح">
                <img src={url} alt={alt ?? ""} loading="lazy" />
              </a>
            );
          },
          table({ children, ...props }) {
            return (
              <div className="relay-scroll my-3 overflow-x-auto rounded-lg border border-border">
                <table className="my-0" dir="auto" {...props}>
                  {children}
                </table>
              </div>
            );
          },
          pre({ children }) {
            const child = React.Children.only(children) as React.ReactElement<{
              className?: string;
              children?: React.ReactNode;
            }>;
            const className = child?.props?.className ?? "";
            const match = /language-([\w-]+)/.exec(className);
            const rawCode = String(child?.props?.children ?? "").replace(/\n$/, "");
            return <CodeBlock language={match?.[1] ?? "text"} code={rawCode} />;
          },
          code({ className, children, ...props }) {
            return (
              <code className={className} {...props}>
                {children}
              </code>
            );
          },
        }}
      >
        {pictureLinks(content)}
      </ReactMarkdown>
      {isStreaming && (
        <span
          className="ml-1 inline-block h-4 w-[2px] align-middle bg-accent transition-opacity"
          aria-hidden="true"
        />
      )}
    </div>
  );
});
