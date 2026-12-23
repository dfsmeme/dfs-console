import { IconAction } from '@dfs/ui/components/icon-action'
import { Button } from '@dfs/ui/components/ui/button'
import { Menu, MenuItem, MenuPopup, MenuTrigger } from '@dfs/ui/components/ui/menu'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronDown, ChevronRight, CornerLeftUp, Ellipsis, HardDrive, TriangleAlert, Unplug } from 'lucide-react'
import { type ReactNode, type RefObject, useEffect, useRef } from 'react'
import type { LinkedSource } from '../../../shared/api'
import { assetNavCopy } from '../copy/library/asset-nav'
import { folderListCopy } from '../copy/library/folder-list'
import { sourcesCopy } from '../copy/library/sources'
import { type Crumb, crumbsOf, parentFolder } from './folder-view'

const SHOWN_CRUMBS = 3
const SHOWN_WHEN_TIGHT = 1

function Separator() {
  return <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
}

function CrumbButton({ name, path, onOpen }: Crumb & { onOpen: () => void }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className="min-w-8 shrink px-1.5 font-normal text-muted-foreground"
      title={path || name}
      onClick={onOpen}
      data-crumb={path}
    >
      <span className="truncate">{name}</span>
    </Button>
  )
}

export function LocationTrail({
  folder,
  place,
  compact,
  tight,
  current,
  onOpen,
}: {
  folder: string | null
  place: string
  compact: boolean
  tight: boolean
  current: RefObject<HTMLSpanElement | null>
  onOpen: (folder: string | null) => void
}) {
  const copy = useCopy(folderListCopy)
  const nav = useCopy(assetNavCopy)
  const crumbs = folder ? crumbsOf(folder) : []
  const above = crumbs.slice(0, -1)
  const hidden = above.length > (tight ? SHOWN_WHEN_TIGHT : SHOWN_CRUMBS) ? above.slice(0, -1) : []
  const shown = above.slice(hidden.length)
  const leaf = crumbs.at(-1)?.name ?? place
  return (
    <nav aria-label={copy.location} className="flex min-w-0 items-center gap-0.5" data-location>
      {folder && compact ? (
        <IconAction label={copy.up} className="-ms-1.5" onClick={() => onOpen(parentFolder(folder))} data-folder-up>
          <CornerLeftUp />
        </IconAction>
      ) : null}
      {folder && !compact ? (
        <>
          <span className="-ms-1.5 flex shrink-0">
            <CrumbButton name={nav.all} path="" onOpen={() => onOpen(null)} />
          </span>
          <Separator />
          {hidden.length ? (
            <>
              <Menu>
                <MenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={copy.above} />}>
                  <Ellipsis />
                </MenuTrigger>
                <MenuPopup align="start">
                  {hidden.map(({ name, path }) => (
                    <MenuItem key={path} onClick={() => onOpen(path)}>
                      {name}
                    </MenuItem>
                  ))}
                </MenuPopup>
              </Menu>
              <Separator />
            </>
          ) : null}
          {shown.map((crumb) => (
            <span key={crumb.path} className="flex min-w-0 shrink-[4] items-center gap-0.5">
              <CrumbButton {...crumb} onOpen={() => onOpen(crumb.path)} />
              <Separator />
            </span>
          ))}
        </>
      ) : null}
      <span
        ref={current}
        tabIndex={-1}
        aria-current="location"
        title={folder ?? place}
        className={cn(
          'min-w-0 truncate rounded-sm font-medium text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring',
          folder && !compact && 'px-1.5',
        )}
      >
        {leaf}
      </span>
    </nav>
  )
}

export function useCrumbFocus(folder: string | null, ready: boolean) {
  const current = useRef<HTMLSpanElement>(null)
  const wanted = useRef(false)
  useEffect(() => {
    void folder
    if (!ready || !wanted.current) return
    wanted.current = false
    if (document.activeElement === document.body) current.current?.focus({ preventScroll: true })
  }, [folder, ready])
  return {
    current,
    follow: () => {
      wanted.current = true
    },
  }
}

export function sourceTrouble(source: LinkedSource, words: (typeof sourcesCopy)['zh']) {
  if (source.offline) return words.offline
  const parts = [
    source.missing ? words.missingCount(source.missing) : null,
    source.changed ? words.changedCount(source.changed) : null,
  ].filter(Boolean)
  return parts.length ? parts.join(' · ') : source.warning ? words.attention : null
}

export function SourceToggle({
  source,
  open,
  labelled,
  panel,
  onToggle,
}: {
  source: LinkedSource
  open: boolean
  labelled: boolean
  panel: string
  onToggle: () => void
}) {
  const copy = useCopy(folderListCopy)
  const words = useCopy(sourcesCopy)
  const trouble = sourceTrouble(source, words)
  const Icon = source.offline ? Unplug : trouble ? TriangleAlert : HardDrive
  const broken = source.missing + source.changed
  const label: ReactNode = labelled || source.offline ? (trouble ?? copy.source) : broken || null
  return (
    <Button
      variant="outline"
      size="sm"
      className={cn(trouble && 'border-warning/40 text-warning-foreground')}
      aria-expanded={open}
      aria-controls={open ? panel : undefined}
      aria-label={trouble ? `${copy.source}: ${trouble}` : copy.source}
      title={trouble ? `${trouble}\n${source.root}` : source.root}
      onClick={onToggle}
      data-source-toggle={source.offline ? 'offline' : trouble ? 'trouble' : 'ok'}
    >
      <Icon />
      {label}
      <ChevronDown className={cn('transition-transform motion-reduce:transition-none', open && 'rotate-180')} />
    </Button>
  )
}
