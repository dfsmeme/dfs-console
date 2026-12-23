import { copyOf, lookSummary, STYLES_PLUGIN_ID, type StyleBrief, VIEW_TAB_TITLE_LIMIT } from '@dfs/contracts'
import { BookmarkButton } from '@dfs/ui/components/bookmark-button'
import { FailureText } from '@dfs/ui/components/failure-detail'
import { Hint } from '@dfs/ui/components/hint'
import { Button } from '@dfs/ui/components/ui/button'
import { Dialog, DialogHeader, DialogPopup, DialogTitle } from '@dfs/ui/components/ui/dialog'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@dfs/ui/components/ui/input-group'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { embedded, openViewInHost, useHostModal } from '@dfs/ui/lib/host'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { Ban, Check, ExternalLink, Palette, Search, X } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, type RefObject, useRef, useState } from 'react'
import { styleCoverUrl } from '@/lib/api'
import type { StylesResponse, StyleView } from '../../../shared/api'
import { mainStyleCopy } from '../copy/board/main-style'
import { styleSource } from './refer'
import { StyleMarks, styleName } from './style-list'
import { stylesMatching } from './style-text'

export const OPEN_STYLE_STANDALONE = (): string => copyOf(mainStyleCopy).needConsole

export function openStylePage(id: string, name: string) {
  if (!embedded) {
    toastManager.add({ type: 'error', title: OPEN_STYLE_STANDALONE() })
    return
  }
  openViewInHost({ plugin: STYLES_PLUGIN_ID, params: { style: id }, title: name.slice(0, VIEW_TAB_TITLE_LIMIT) }).catch(
    (error: Error) =>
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
    <div className="flex min-w-0 items-start gap-2.5 rounded-lg border p-2" data-testid="main-style">
      <StyleCover
        style={{ id, shownCover: style?.shownCover ?? null, version: style?.version ?? 0 }}
        className="w-28"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 items-center">
          <span className="min-w-0 flex-1 truncate font-medium text-sm" title={name}>
            {name}
          </span>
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
        <div className="flex flex-wrap gap-1 empty:hidden">
          <StyleMarks style={style} />
        </div>
        {look ? <p className="line-clamp-2 text-muted-foreground text-xs">{look}</p> : null}
      </div>
    </div>
  )
}

function PickRow({
  picked,
  onPick,
  onStep,
  disabled,
  children,
  trailing,
  testId,
}: {
  picked: boolean
  onPick: () => void
  onStep: (event: KeyboardEvent<HTMLElement>) => void
  disabled: boolean
  children: ReactNode
  trailing?: ReactNode
  testId: string
}) {
  return (
    <li
      className={cn(
        'flex min-w-0 items-center gap-1 rounded-lg border pe-1.5 transition-colors hover:bg-accent/50',
        picked && 'border-ring bg-accent/50',
      )}
    >
      <button
        type="button"
        disabled={disabled}
        aria-pressed={picked}
        className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-lg p-1.5 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-64"
        onClick={onPick}
        onKeyDown={onStep}
        data-pick-row
        data-testid={testId}
      >
        {children}
        {picked ? <Check className="size-4 shrink-0 text-muted-foreground" /> : null}
      </button>
      {trailing}
    </li>
  )
}

function PickList({
  main,
  noMain,
  styles,
  disabled,
  search,
  onPick,
}: {
  main: string | null
  noMain: boolean
  styles: StylesResponse | null
  disabled: boolean
  search: RefObject<HTMLInputElement | null>
  onPick: (id: string | null) => void
}) {
  const copy = useCopy(mainStyleCopy)
  const box = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const matched = stylesMatching(styles?.styles ?? [], query)
  const found = [...matched.filter(({ id }) => id === main), ...matched.filter(({ id }) => id !== main)]
  const step = (event: KeyboardEvent<HTMLElement>) => {
    const by = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (!by || event.nativeEvent.isComposing) return
    const stops = [
      search.current as HTMLElement | null,
      ...(box.current?.querySelectorAll<HTMLElement>('[data-pick-row]') ?? []),
    ]
    const from = stops.indexOf(event.currentTarget)
    event.preventDefault()
    stops[Math.min(stops.length - 1, Math.max(0, from + by))]?.focus()
  }
  return (
    <div ref={box} className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 px-6 pb-3">
        <InputGroup>
          <InputGroupAddon>
            <Search aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            ref={search}
            value={query}
            placeholder={copy.search}
            aria-label={copy.search}
            autoComplete="off"
            onChange={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={step}
            data-testid="main-style-search"
          />
        </InputGroup>
      </div>
      <div className="flex min-h-0 flex-col gap-1.5 overflow-y-auto px-6 pb-4">
        {styles && !styles.ok ? (
          <FailureText
            message={styles.error ?? ''}
            fallback={copy.cantConnect}
            className="text-muted-foreground text-sm"
          />
        ) : styles && !found.length ? (
          <p className="text-muted-foreground text-sm" data-testid="main-style-no-match">
            {query.trim() ? copy.noMatch : copy.noStyles}
          </p>
        ) : null}
        <ul className="flex flex-col gap-1.5">
          {found.map((style) => (
            <PickRow
              key={style.id}
              picked={style.id === main}
              disabled={disabled}
              onPick={() => onPick(style.id)}
              onStep={step}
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
          {query.trim() ? null : (
            <PickRow
              picked={noMain}
              disabled={disabled}
              onPick={() => onPick(null)}
              onStep={step}
              testId="main-style-none"
            >
              <span className="flex aspect-video w-20 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
                <Ban className="size-4" />
              </span>
              <span className="min-w-0 flex-1 truncate text-sm">{copy.noMain}</span>
            </PickRow>
          )}
        </ul>
      </div>
    </div>
  )
}

export function MainStylePicker({
  open,
  onClose,
  onPick,
  ...list
}: Omit<Parameters<typeof PickList>[0], 'search'> & { open: boolean; onClose: () => void }) {
  const copy = useCopy(mainStyleCopy)
  const search = useRef<HTMLInputElement>(null)
  useHostModal(open, onClose)
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogPopup
        className="h-[min(42rem,85svh)] overflow-hidden sm:max-w-lg"
        initialFocus={(type) => (type === 'touch' ? true : search.current)}
        data-testid="main-style-picker"
      >
        <DialogHeader>
          <DialogTitle>{copy.pick}</DialogTitle>
        </DialogHeader>
        <PickList
          {...list}
          search={search}
          onPick={(id) => {
            onPick(id)
            onClose()
          }}
        />
      </DialogPopup>
    </Dialog>
  )
}
