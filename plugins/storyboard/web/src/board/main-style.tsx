import { copyOf, STYLES_PLUGIN_ID, type StyleBrief } from '@dfs/contracts'
import { BoardDialog } from '@dfs/ui/components/board-dialog'
import { BookmarkButton } from '@dfs/ui/components/bookmark-button'
import { FailureText } from '@dfs/ui/components/failure-detail'
import { Hint } from '@dfs/ui/components/hint'
import { Button } from '@dfs/ui/components/ui/button'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { embedded, openViewInHost } from '@dfs/ui/lib/host'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { Ban, Check, ExternalLink, Palette, X } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { styleCoverUrl } from '@/lib/api'
import type { StylesResponse, StyleView } from '../../../shared/api'
import { mainStyleCopy } from '../copy/board/main-style'
import { styleSource } from './refer'
import { StyleMarks, styleName } from './style-list'
import { lookSummary } from './style-text'

export const OPEN_STYLE_STANDALONE = (): string => copyOf(mainStyleCopy).needConsole

export function openStylePage(id: string, name: string) {
  if (!embedded) {
    toastManager.add({ type: 'error', title: OPEN_STYLE_STANDALONE() })
    return
  }
  openViewInHost({ plugin: STYLES_PLUGIN_ID, params: { style: id }, title: name }).catch((error: Error) =>
    toastManager.add({ type: 'error', title: copyOf(mainStyleCopy).openFailed, description: error.message }),
  )
}

type CoverOf = Pick<StyleBrief, 'id' | 'shownCover' | 'version'>

function StyleCover({ style, className }: { style: CoverOf; className?: string }) {
  const url = style.shownCover ? styleCoverUrl(style.id, style.version) : null
  const [failed, setFailed] = useState<string | null>(null)
  return (
    <div
      className={cn(
        'flex aspect-video shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted text-muted-foreground',
        className,
      )}
    >
      {url && failed !== url ? (
        <img
          src={url}
          alt=""
          className="size-full object-contain"
          data-shown-cover={style.shownCover}
          onError={() => setFailed(url)}
        />
      ) : (
        <Palette className="size-4" />
      )}
    </div>
  )
}

function OpenStyle({ id, name }: { id: string; name: string }) {
  const copy = useCopy(mainStyleCopy)

  return (
    <Hint label={copy.open}>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={copy.openName(name)}
        onClick={(event) => {
          event.stopPropagation()
          openStylePage(id, name)
        }}
        data-testid="style-open"
      >
        <ExternalLink />
      </Button>
    </Hint>
  )
}

export function MainStyleCard({
  id,
  style,
  disabled,
  onRemove,
}: {
  id: string
  style: StyleView | undefined
  disabled: boolean
  onRemove: () => void
}) {
  const copy = useCopy(mainStyleCopy)

  const name = styleName(style)
  const look = style?.look ? lookSummary(style.look) : ''
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-lg border p-1.5" data-testid="main-style">
      <StyleCover
        style={{ id, shownCover: style?.shownCover ?? null, version: style?.version ?? 0 }}
        className="w-16"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="min-w-0 truncate font-medium text-sm">{name}</span>
          <StyleMarks style={style} />
        </div>
        {look ? <p className="line-clamp-2 text-muted-foreground text-xs">{look}</p> : null}
      </div>
      <BookmarkButton source={styleSource(id)} size="icon-xs" />
      <OpenStyle id={id} name={name} />
      <Hint label={copy.remove}>
        <Button
          variant="ghost"
          size="icon-xs"
          disabled={disabled}
          aria-label={copy.removeMain(name)}
          onClick={onRemove}
          data-testid="main-style-remove"
        >
          <X />
        </Button>
      </Hint>
    </div>
  )
}

function PickRow({
  picked,
  onPick,
  disabled,
  children,
  trailing,
  testId,
}: {
  picked: boolean
  onPick: () => void
  disabled: boolean
  children: ReactNode
  trailing?: ReactNode
  testId: string
}) {
  return (
    <li
      className={cn('flex min-w-0 items-center gap-1 rounded-lg border pe-1.5', picked && 'border-ring bg-accent/50')}
    >
      <button
        type="button"
        disabled={disabled}
        aria-pressed={picked}
        className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-lg p-1.5 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-64"
        onClick={onPick}
        data-testid={testId}
      >
        {children}
        {picked ? <Check className="size-4 shrink-0 text-muted-foreground" /> : null}
      </button>
      {trailing}
    </li>
  )
}

export function MainStylePicker({
  open,
  main,
  noMain,
  styles,
  disabled,
  onClose,
  onPick,
  onNone,
}: {
  open: boolean
  main: string | null
  noMain: boolean
  styles: StylesResponse | null
  disabled: boolean
  onClose: () => void
  onPick: (id: string) => void
  onNone: () => void
}) {
  const copy = useCopy(mainStyleCopy)

  const choices = (styles?.styles ?? []).filter((style) => !style.brand)
  return (
    <BoardDialog open={open} onClose={onClose} title={copy.pick} width="sm" testId="main-style-picker">
      {styles && !styles.ok ? (
        <FailureText
          message={styles.error ?? ''}
          fallback={copy.cantConnect}
          className="text-muted-foreground text-sm"
        />
      ) : null}
      <ul className="flex flex-col gap-1.5">
        {choices.map((style) => (
          <PickRow
            key={style.id}
            picked={style.id === main}
            disabled={disabled}
            onPick={() => {
              onPick(style.id)
              onClose()
            }}
            trailing={<OpenStyle id={style.id} name={style.name} />}
            testId="main-style-option"
          >
            <StyleCover style={style} className="w-20" />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate font-medium text-sm">{style.name}</span>
              {style.look ? (
                <span className="line-clamp-2 text-muted-foreground text-xs">{lookSummary(style.look)}</span>
              ) : null}
            </span>
          </PickRow>
        ))}
        <PickRow
          picked={noMain}
          disabled={disabled}
          onPick={() => {
            onNone()
            onClose()
          }}
          testId="main-style-none"
        >
          <span className="flex aspect-video w-20 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
            <Ban className="size-4" />
          </span>
          <span className="min-w-0 flex-1 truncate text-sm">{copy.noMain}</span>
        </PickRow>
      </ul>
    </BoardDialog>
  )
}
