import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { copyText } from '@dfs/ui/lib/clipboard'
import { cn } from '@dfs/ui/lib/utils'
import { File, FileCode, FileImage, FilePlay, FileVolume, Folder, type LucideIcon } from 'lucide-react'
import { Children, isValidElement, type ReactNode, useState } from 'react'
import {
  copiedPath,
  type FileLinkKind,
  type FileLink as FileLinkTarget,
  fileLinkHint,
  fileLinkKind,
  fileLinkLabel,
} from '@/lib/file-links'
import { useLocatedFile } from '@/lib/located-files'
import { openProjectFile, projectFileHref, projectFileOpenRequest } from '@/lib/project-files/open'
import { useProjectEntry } from '@/lib/project-plugins'
import { navigate } from '@/lib/router'
import { fileLinkCopy } from '../../copy/components/chat/file-link'
import { useCopy } from '../../lib/language'
import { CHAT_MENU_LINK, useChatMenu } from './chat-menu'

export function plainText(children: ReactNode): string | null {
  let text = ''
  for (const child of Children.toArray(children)) {
    if (typeof child === 'string' || typeof child === 'number') text += String(child)
    else if (isValidElement<{ children?: ReactNode }>(child)) {
      const inner = plainText(child.props.children)
      if (inner === null) return null
      text += inner
    } else return null
  }
  return text
}

const COPIED_MS = 1500

const KIND_ICONS: Record<FileLinkKind, LucideIcon> = {
  video: FilePlay,
  audio: FileVolume,
  image: FileImage,
  code: FileCode,
  folder: Folder,
  file: File,
}

export const CHIP =
  'inline-block max-w-full overflow-x-clip text-ellipsis whitespace-nowrap rounded-sm text-start font-medium no-underline decoration-1 underline-offset-[0.2em] hover:underline focus-visible:outline-2 focus-visible:outline-ring'

export const OPEN_CHIP = 'text-info-foreground decoration-info-foreground/50'

export function InlineIcon({ icon: Icon, className }: { icon: LucideIcon; className?: string }) {
  return <Icon aria-hidden="true" className={cn('me-[0.25em] inline size-[1em] align-[-0.125em]', className)} />
}

function ChipIcon({ kind, className }: { kind: FileLinkKind; className?: string }) {
  return <InlineIcon icon={KIND_ICONS[kind]} className={className} />
}

export function FileLink({
  href,
  link,
  projectId,
  owner,
  children,
}: {
  href: string
  link: FileLinkTarget
  projectId: string
  owner: string
  children?: ReactNode
}) {
  const tx = useCopy(fileLinkCopy)

  const { file, refresh } = useLocatedFile(projectId, link.path)
  const { plugins } = useProjectEntry(projectId)
  const [copied, setCopied] = useState<'ok' | 'failed' | null>(null)
  const [hinting, setHinting] = useState(false)
  const text = plainText(children)
  const label = text === null ? children : fileLinkLabel(text, href, link)
  const request = projectFileOpenRequest(plugins, projectId, file)
  const menu = useChatMenu({ kind: 'file-link', link, resolved: file?.state === 'file' ? file.path : null })

  if (request && (file?.state === 'file' || file?.state === 'dir')) {
    const seen = file.state === 'file' ? file.path : null
    return (
      <a
        href={projectFileHref(projectId, request)}
        data-file-link="open"
        {...menu}
        title={file.path}
        className={cn(CHIP, OPEN_CHIP, CHAT_MENU_LINK)}
        onClick={(event) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
          event.preventDefault()
          const href = event.currentTarget.getAttribute('href')
          if (openProjectFile(owner, projectId, request, seen) !== null && href) navigate(href)
        }}
      >
        <ChipIcon kind={fileLinkKind(file.path, file)} />
        {label}
      </a>
    )
  }

  const copy = async () => {
    const fresh = file?.state === 'missing' || file === null ? await refresh() : file
    const nextRequest = projectFileOpenRequest(plugins, projectId, fresh)
    const seen = fresh?.state === 'file' ? fresh.path : null
    if (nextRequest && openProjectFile(owner, projectId, nextRequest, seen) === null) return
    const ok = await copyText(copiedPath(fresh, link))
    setCopied(ok ? 'ok' : 'failed')
    setHinting(true)
    setTimeout(() => setCopied(null), COPIED_MS)
  }
  const hint = fileLinkHint(file, link)
  return (
    <Tooltip open={hinting || copied !== null} onOpenChange={setHinting}>
      <TooltipTrigger
        render={
          <button
            type="button"
            data-file-link={file?.state ?? 'pending'}
            {...menu}
            aria-label={tx.copyPathLabel(hint)}
            onClick={() => void copy()}
            className={cn(
              CHIP,
              CHAT_MENU_LINK,
              'cursor-pointer decoration-foreground/40',
              file?.state === 'missing' ? 'text-muted-foreground' : 'text-foreground',
            )}
          />
        }
      >
        <ChipIcon kind={fileLinkKind(file?.path ?? link.path, file)} className="text-muted-foreground" />
        {label}
      </TooltipTrigger>
      <TooltipPopup side="top" className="max-w-[min(32rem,90vw)] break-all">
        {copied === 'ok' ? tx.pathCopied : copied === 'failed' ? tx.copyFailed(copiedPath(file, link)) : hint}
      </TooltipPopup>
    </Tooltip>
  )
}
