import { memo, useRef, useState } from "react"
import Markdown, { type Components } from "react-markdown"
import remarkGfm from "remark-gfm"
import "./MarkdownReply.css"

const plugins = [remarkGfm]
const components: Components = {
  h1: ({ children }) => <h2>{children}</h2>,
  h2: ({ children }) => <h2>{children}</h2>,
  table: ({ children }) => (
    <div className="reply-table" role="region" aria-label="Assistant table" tabIndex={0}>
      <table>{children}</table>
    </div>
  ),
  a: ({ href, children }) => href && /^https?:\/\//i.test(href)
    ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>
    : <>{children}</>,
  img: ({ alt }) => <>{alt}</>,
}

export default memo(function MarkdownReply({ text }: { text: string }) {
  const body = useRef<HTMLDivElement>(null)
  const [feedback, setFeedback] = useState("")

  async function copy() {
    try {
      await navigator.clipboard.writeText(body.current?.innerText ?? "")
      setFeedback("Copied")
    } catch {
      setFeedback("Select the text to copy")
    }
  }

  return <div className="reply">
    <div className="reply-meta">
      <span aria-hidden="true">✦</span> CareerMatchAI
      <button className="reply-copy" type="button" aria-label="Copy response" title="Copy response"
        onClick={copy} onBlur={() => setFeedback("")}>
        <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
          <rect x="8" y="8" width="12" height="13" rx="2"/><path d="M5 16H4a1 1 0 0 1-1-1V5a2 2 0 0 1 2-2h10a1 1 0 0 1 1 1v1"/>
        </svg>
        <span role="status">{feedback}</span>
      </button>
    </div>
    <div className="reply-body" ref={body}>
      <Markdown skipHtml remarkPlugins={plugins} components={components}>{text}</Markdown>
    </div>
  </div>
})
