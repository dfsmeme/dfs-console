import { localized } from '@dfs/contracts'
import { IconAction } from '@dfs/ui/components/icon-action'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Menu, MenuItem, MenuLinkItem, MenuPopup, MenuSeparator, MenuTrigger } from '@dfs/ui/components/ui/menu'
import { libraryShellCopy } from '@dfs/ui/copy/components/library'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import {
  ArrowLeft,
  ClipboardCopy,
  Columns2,
  Copy,
  Download,
  Ellipsis,
  FileText,
  Folder,
  FolderPlus,
  MessageSquarePlus,
  Star,
  Trash2,
  X,
} from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { effectCoverUrl, fetchEffect } from '@/effects/api'
import { DemoVideo } from '@/effects/demo-video'
import { exportUrl, fetchStyle } from '@/lib/api'
import { CAN_REFER, PICKING, referInChat } from '@/lib/refer'
import type { LibraryResponse, StyleDetail, UsesResponse } from '../../../shared/api'
import { type EffectDetail, originLine } from '../../../shared/effects'
import { sectionList } from '../../../shared/sections'
import { lookSummary } from '../../../shared/sentence'
import { referCopy } from '../copy/lib/refer'
import { itemActionsCopy } from '../copy/library/item-actions'
import { itemDetailCopy } from '../copy/library/item-detail'
import { libraryCopy } from '../copy/library/library'
import { organizeCopy } from '../copy/library/organize'
import { AreaFailure, AreaNone, AreaWait } from './area'
import { CuratingBadge } from './curating'
import { copyAsNew, copyLook, itemCard, openItem } from './item-actions'
import { filledTiers, pointsOf } from './points'
import type { ShelfItem } from './shelf'
import { ColorDots, EffectCover } from './shelf-visual'
import { Shots } from './shots'
import { TierPointsView } from './tier-points'
import { useStages } from './use-stages'
import { UsesList } from './uses-list'

const LONG_DESCRIPTION = 320

type Loaded<T> = { value: T | null; gone: boolean; error: string | null }
const NOTHING = { value: null, gone: false, error: null }

export function useLoaded<T>(
  key: string | null,
  revision: number,
  load: (id: string, signal: AbortSignal) => Promise<T | null>,
) {
  const [loaded, setLoaded] = useState<Loaded<T> & { key: string | null }>({ ...NOTHING, key: null })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    void revision
    void attempt
    if (!key) return
    const controller = new AbortController()
    load(key, controller.signal)
      .then((value) => setLoaded({ key, value, gone: value === null, error: null }))
      .catch((caught: Error) => {
        if (!controller.signal.aborted)
          setLoaded((current) => ({
            key,
            value: current.key === key ? current.value : null,
            gone: false,
            error: caught.message,
          }))
      })
    return () => controller.abort()
  }, [key, revision, attempt, load])
  const now: Loaded<T> = loaded.key === key ? loaded : NOTHING
  return { ...now, retry: () => setAttempt((count) => count + 1) }
}

export const loadStyle = async (id: string, signal: AbortSignal): Promise<StyleDetail | null> => {
  const answer = await fetchStyle(id, signal)
  return answer.ok && !answer.style.deleted ? answer.style : null
}

const loadEffect = async (id: string, signal: AbortSignal): Promise<EffectDetail | null> => {
  const answer = await fetchEffect(id, signal)
  return answer.ok && !answer.effect.deleted ? answer.effect : null
}

function Part({ title, testId, children }: { title: string; testId: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-1.5" data-detail-part={testId}>
      <h3 className="m-0 font-medium text-muted-foreground text-xs">{title}</h3>
      {children}
    </section>
  )
}

export interface DetailOrganize {
  collections: LibraryResponse['collections']
  onCollections: (items: readonly ShelfItem[]) => void
  onOpenCollection: (id: string) => void
}

function CollectionsOf({ item, organize }: { item: ShelfItem; organize: DetailOrganize }) {
  const copy = useCopy(organizeCopy)
  const shell = useCopy(libraryShellCopy)
  return (
    <Part title={copy.collections} testId="collections">
      <div className="flex flex-wrap items-center gap-1.5">
        {organize.collections
          .filter(({ id }) => item.collections.includes(id))
          .map(({ id, name }) => (
            <Button
              key={id}
              size="xs"
              variant="secondary"
              className="max-w-full"
              onClick={() => organize.onOpenCollection(id)}
              data-in-collection={id}
            >
              <Folder />
              <span className="truncate">{name}</span>
            </Button>
          ))}
        <Button size="xs" variant="outline" onClick={() => organize.onCollections([item])} data-edit-collections>
          <FolderPlus />
          {shell.addTo}
        </Button>
      </div>
    </Part>
  )
}

function StyleParts({ style, colors }: { style: StyleDetail; colors: readonly string[] }) {
  const copy = useCopy(itemDetailCopy)
  const stages = useStages()
  const sections = sectionList(stages?.stages ?? [], Object.keys(style.sections))
  const written = sections.filter(({ id }) => style.sections[id]?.trim())
  const look = lookSummary(style.look)
  const points = pointsOf(
    style,
    written.map(({ id }) => id),
  )
  return (
    <>
      {look || colors.length ? (
        <div className="flex min-w-0 flex-col gap-2">
          {look ? (
            <p className="m-0 text-sm leading-5 wrap-anywhere" data-detail-look>
              {look}
            </p>
          ) : null}
          {colors.length ? <ColorDots colors={colors} limit={16} /> : null}
        </div>
      ) : null}
      {filledTiers(points).length ? <TierPointsView points={points} sections={sections} /> : null}
      {written.length ? (
        <Part title={copy.written} testId="written">
          <div className="flex flex-wrap gap-1.5">
            {written.map((section) => (
              <Badge key={section.id} variant="outline" data-written={section.id}>
                {localized(section.name)}
              </Badge>
            ))}
          </div>
        </Part>
      ) : null}
    </>
  )
}

function Description({ text }: { text: string }) {
  const copy = useCopy(itemDetailCopy)
  const [open, setOpen] = useState(false)
  const folds = text.length > LONG_DESCRIPTION || text.split('\n').length > 10
  return (
    <Part title={copy.description} testId="description">
      <p className={cn('m-0 whitespace-pre-wrap text-sm leading-5 wrap-anywhere', folds && !open && 'line-clamp-8')}>
        {text}
      </p>
      {folds ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="w-fit cursor-pointer rounded-sm text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
        >
          {open ? copy.less : copy.whole}
        </button>
      ) : null}
    </Part>
  )
}

function EffectParts({ effect }: { effect: EffectDetail }) {
  const copy = useCopy(itemDetailCopy)
  const { state } = effect
  return (
    <>
      {state.demo ? (
        <DemoVideo effectId={effect.id} which={{ version: null }} stamp={effect.version} className="max-h-[52svh]" />
      ) : state.cover ? (
        <div className="flex h-72 items-center justify-center overflow-hidden rounded-xl border bg-muted">
          <EffectCover url={effectCoverUrl(effect.id, { version: null }, effect.version)} />
        </div>
      ) : null}
      {state.description.trim() ? <Description text={state.description.trim()} /> : null}
      <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
        {state.unbuildable ? (
          <>
            <dt className="text-muted-foreground">{copy.unbuildable}</dt>
            <dd className="m-0 wrap-anywhere">{state.unbuildable}</dd>
          </>
        ) : null}
        <dt className="text-muted-foreground">{copy.origin}</dt>
        <dd className="m-0 wrap-anywhere" data-detail-origin>
          {originLine(state.origin)}
        </dd>
        {state.demo ? (
          <>
            <dt className="text-muted-foreground">{copy.duration}</dt>
            <dd className="m-0">{copy.seconds(state.duration)}</dd>
          </>
        ) : null}
      </dl>
    </>
  )
}

function Missing({ onClose }: { onClose: () => void }) {
  const copy = useCopy(itemDetailCopy)
  return (
    <div className="flex min-h-full flex-col" data-detail-missing>
      <AreaNone title={copy.gone}>
        <Button size="lg" variant="outline" onClick={onClose}>
          {copy.backToList}
        </Button>
      </AreaNone>
    </div>
  )
}

export function ItemDetailBody({
  item,
  revision,
  uses,
  onRetryUses,
  organize,
  curating,
  onClose,
}: {
  item: ShelfItem | null
  revision: number
  uses: UsesResponse | null
  onRetryUses: () => void
  organize: DetailOrganize | null
  curating: boolean
  onClose: () => void
}) {
  const copy = useCopy(itemDetailCopy)
  const list = useCopy(libraryCopy)
  const style = useLoaded(item?.type === 'style' ? item.id : null, revision, loadStyle)
  const effect = useLoaded(item?.type === 'effect' ? item.id : null, revision, loadEffect)
  if (!item) return <Missing onClose={onClose} />
  const loaded = item.type === 'style' ? style : effect
  if (loaded.gone) return <Missing onClose={onClose} />
  if (!loaded.value)
    return (
      <div className="flex min-h-full flex-col">
        {loaded.error ? (
          <AreaFailure title={copy.loadFailed} error={loaded.error} onRetry={loaded.retry} />
        ) : (
          <AreaWait title={copy.loading} />
        )}
      </div>
    )
  return (
    <div className="flex flex-col gap-5 p-4" data-item-detail={item.id}>
      {style.value ? <Shots style={style.value} /> : null}
      {curating || (item.type === 'style' && item.brand) ? (
        <div className="flex flex-wrap gap-1.5">
          {item.type === 'style' && item.brand ? <Badge data-brand>{list.brand}</Badge> : null}
          {curating ? <CuratingBadge /> : null}
        </div>
      ) : null}
      {style.value && item.type === 'style' ? <StyleParts style={style.value} colors={item.colors} /> : null}
      {effect.value && item.type === 'effect' ? <EffectParts effect={effect.value} /> : null}
      {item.type === 'style' ? (
        <Part title={copy.usedBy} testId="uses">
          <UsesList id={item.id} uses={uses} onRetry={onRetryUses} />
        </Part>
      ) : null}
      {organize ? <CollectionsOf item={item} organize={organize} /> : null}
    </div>
  )
}

export function ItemDetailHeader({
  item,
  compact,
  onClose,
  onFavorite,
  onDelete,
  onCompare,
}: {
  item: ShelfItem | null
  compact: boolean
  onClose: () => void
  onFavorite: (items: readonly ShelfItem[]) => void
  onDelete: (items: readonly ShelfItem[]) => void
  onCompare: (() => void) | null
}) {
  const copy = useCopy(itemDetailCopy)
  const actions = useCopy(itemActionsCopy)
  const shell = useCopy(libraryShellCopy)
  return (
    <div className="flex h-12 shrink-0 items-center gap-1 border-b px-4" data-detail-header>
      <IconAction label={compact ? copy.back : copy.close} className="-ms-1.5 me-1" onClick={onClose}>
        {compact ? <ArrowLeft /> : <X />}
      </IconAction>
      <h2 className="m-0 min-w-0 flex-1 truncate font-medium text-sm leading-5" title={item?.name}>
        {item?.name}
      </h2>
      {item && PICKING ? (
        <>
          {onCompare ? (
            <IconAction label={actions.compare} onClick={onCompare} data-detail-compare>
              <Columns2 />
            </IconAction>
          ) : null}
          <IconAction label={actions.open} onClick={() => openItem(item)} data-detail-open>
            <FileText />
          </IconAction>
        </>
      ) : item ? (
        <>
          <IconAction
            label={item.favorite ? shell.unfavorite : shell.favorite}
            aria-pressed={item.favorite}
            onClick={() => onFavorite([item])}
            data-favorite-toggle
          >
            <Star className={cn(item.favorite && 'fill-current')} />
          </IconAction>
          <Menu>
            <MenuTrigger
              render={<Button size="icon-sm" variant="ghost" aria-label={actions.more} title={actions.more} />}
              data-detail-more
            >
              <Ellipsis />
            </MenuTrigger>
            <MenuPopup align="end">
              {item.type === 'style' ? (
                <>
                  <MenuItem onClick={() => copyAsNew(item.id)} data-more="copy">
                    <Copy />
                    {actions.duplicate}
                  </MenuItem>
                  <MenuItem
                    disabled={!item.look.trim()}
                    onClick={() => copyLook(item.name, item.look)}
                    data-more="copy-look"
                  >
                    <ClipboardCopy />
                    {actions.copyLook}
                  </MenuItem>
                  <MenuLinkItem href={exportUrl(item.id)} download="" data-more="export">
                    <Download />
                    {actions.export}
                  </MenuLinkItem>
                  <MenuSeparator />
                </>
              ) : null}
              <MenuItem variant="destructive" onClick={() => onDelete([item])} data-more="delete">
                <Trash2 />
                {actions.remove}
              </MenuItem>
            </MenuPopup>
          </Menu>
        </>
      ) : null}
    </div>
  )
}

export function ItemDetailBar({ item, onCompare }: { item: ShelfItem; onCompare: (() => void) | null }) {
  const copy = useCopy(itemActionsCopy)
  const refer = useCopy(referCopy)
  return (
    <div className="flex shrink-0 flex-wrap gap-2 border-t px-4 py-3" data-detail-actions>
      {item.type === 'style' && onCompare ? (
        <Button variant="outline" className="flex-1" onClick={onCompare} data-detail-compare>
          <Columns2 />
          {copy.compare}
        </Button>
      ) : null}
      {CAN_REFER ? (
        <Button variant="outline" className="flex-1" onClick={() => referInChat(itemCard(item))} data-detail-refer>
          <MessageSquarePlus />
          {refer.refer}
        </Button>
      ) : null}
      <Button className="flex-1" onClick={() => openItem(item)} data-detail-open>
        <FileText />
        {copy.open}
      </Button>
    </div>
  )
}
