import { cn } from '@dfs/ui/lib/utils'
import ReactMarkdown, { type Components } from 'react-markdown'
import { REMARK_PLUGINS } from '@/lib/markdown-plugins'

const COMPONENTS: Components = {
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noreferrer" className="text-foreground underline underline-offset-2">
      {children}
    </a>
  ),
}

export function ReleaseNotesMarkdown({ text, className }: { text: string; className?: string }) {
  return (
    <div className={cn('markdown', className)} data-release-notes>
      <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={COMPONENTS} skipHtml>
        {text}
      </ReactMarkdown>
    </div>
  )
}
