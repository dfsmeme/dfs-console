import { ScrollArea } from '@dfs/ui/components/ui/scroll-area'
import { cn } from '@dfs/ui/lib/utils'
import { type ComponentProps, createContext, memo, type ReactNode, useContext } from 'react'
import ReactMarkdown, { type Components, type ExtraProps } from 'react-markdown'
import { fileLinkOf } from '@/lib/file-links'
import { REMARK_PLUGINS } from '@/lib/markdown-plugins'
import { hastText, isShortCell } from '@/lib/markdown-table'
import { viewLinkOf } from '@/lib/view-open'
import { CHAT_MENU_LINK, useChatMenu } from './chat-menu'
import { FileLink, plainText } from './file-link'
import { splitMarkdownBlocks } from './markdown-stream-blocks'
import { useViewLinkFacts, ViewLink } from './view-link'

export const ViewOwnerContext = createContext<string | null>(null)
export const ConversationProjectContext = createContext<string | null>(null)

export const READING =
  'gap-3 [&>div]:gap-3 [&_:is(h1,h2)]:mt-3 [&_:is(h1,h2)]:text-base [&_:is(h3,h4,h5,h6)]:mt-2 [&>div:first-child>:first-child]:mt-0 [&_li+li]:mt-1 [&_:is(ul,ol)_:is(ul,ol)]:mt-1 @min-[28rem]/messages:[&_table]:text-sm [&_pre]:px-3'

function MarkdownLink({ href, children }: { href: string | undefined; children?: ReactNode }) {
  const owner = useContext(ViewOwnerContext)
  const projectId = useContext(ConversationProjectContext)
  const facts = useViewLinkFacts()
  const link = href && owner !== null ? viewLinkOf(href, window.location.origin, facts) : null
  if (link && href && owner !== null) {
    return (
      <ViewLink href={href} link={link} owner={owner} projectId={projectId}>
        {children}
      </ViewLink>
    )
  }
  const file = href && owner !== null && projectId ? fileLinkOf(href) : null
  if (file && href && owner !== null && projectId) {
    return (
      <FileLink href={href} link={file} projectId={projectId} owner={owner}>
        {children}
      </FileLink>
    )
  }
  return <WebLink href={href}>{children}</WebLink>
}

function WebLink({ href, children }: { href: string | undefined; children?: ReactNode }) {
  const menu = useChatMenu(href ? { kind: 'web-link', href, label: plainText(children) ?? '' } : null)
  return (
    <a href={href} target="_blank" rel="noreferrer" {...menu} className={CHAT_MENU_LINK}>
      {children}
    </a>
  )
}

function MarkdownTable({ node: _node, children, ...props }: ComponentProps<'table'> & ExtraProps) {
  return (
    <div className="markdown-table" data-markdown-table>
      <ScrollArea scrollFade scrollbarGutter clampContentMinWidth={false} className="w-full">
        <table {...props}>{children}</table>
      </ScrollArea>
    </div>
  )
}

function cellProps<Props extends ExtraProps & { className?: string }>({ node, className, ...props }: Props) {
  return { ...props, className: cn(isShortCell(hastText(node)) && 'markdown-cell-short', className) }
}

const COMPONENTS: Components = {
  a: ({ href, children }) => <MarkdownLink href={href}>{children}</MarkdownLink>,
  table: MarkdownTable,
  th: (props) => <th {...cellProps(props)} />,
  td: (props) => <td {...cellProps(props)} />,
}

const MarkdownBlock = memo(function MarkdownBlock({ text }: { text: string }) {
  return (
    <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={COMPONENTS}>
      {text}
    </ReactMarkdown>
  )
})

export const Markdown = memo(function Markdown({ text, className }: { text: string; className?: string }) {
  const blocks = splitMarkdownBlocks(text) ?? [text]
  let offset = 0
  return (
    <div className={cn('markdown', className)}>
      {blocks.map((block) => {
        const start = offset
        offset += block.length
        return <MarkdownBlock key={start} text={block} />
      })}
    </div>
  )
})
