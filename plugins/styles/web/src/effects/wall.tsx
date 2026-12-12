import { copyOf } from '@dfs/contracts'
import { ErrorText } from '@dfs/ui/components/error-text'
import { ItemMenu, ItemMenuEntry, ItemMenuTitle } from '@dfs/ui/components/item-menu'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { ContextMenuGroup, ContextMenuSeparator } from '@dfs/ui/components/ui/context-menu'
import { ScrollArea } from '@dfs/ui/components/ui/scroll-area'
import { useCopy } from '@dfs/ui/lib/language'
import { useContextMenu } from '@dfs/ui/lib/use-context-menu'
import { FileText, MessageSquarePlus, Plus, Sparkles, WandSparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { embedded, usePageActions } from '@/lib/host'
import { type RefDragProps, refDragProps, useCanDragRefs } from '@/lib/ref-drag'
import { CAN_REFER, referInChat } from '@/lib/refer'
import { effectCard } from '@/lib/refer-card'
import { effectView, navigate, opensAsPage } from '@/lib/view-state'
import { AreaFailure, AreaNone, AreaWait } from '@/library/area'
import { CuratingBadge } from '@/library/curating'
import { isCurationBroken } from '@/library/curating-state'
import type { EffectBrief, EffectDraftBrief } from '../../../shared/effects'
import { effectWallCopy } from '../copy/effects/wall'
import { referCopy } from '../copy/lib/refer'
import { effectCoverUrl, fetchEffects } from './api'
import { effectCuratingLine, useEffectThread } from './curating'
import { LibrarySwitch } from './library-switch'
import { NewEffectDialog } from './new-dialog'

const HOST_PAGE = embedded && opensAsPage(embedded, window.location.search)
export const EFFECT_GRID =
  'grid grid-cols-[repeat(auto-fill,minmax(min(11rem,100%),1fr))] gap-3 p-4 @min-[40rem]:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] @min-[90rem]:grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] @min-[135rem]:grid-cols-[repeat(auto-fill,minmax(19rem,1fr))]'
const EFFECT_MENU_ATTR = 'data-effect-menu'
const CARD_CLASS =
  'flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-xl border bg-card text-left shadow-xs/5 outline-none transition-shadow hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring'
const COVER_BOX = 'relative flex aspect-[3/4] w-full items-center justify-center overflow-hidden border-b bg-muted'

function Cover({ url }: { url: string | null }) {
  const [failed, setFailed] = useState<string | null>(null)
  if (!url || failed === url)
    return <WandSparkles className="size-6 text-muted-foreground/64" aria-hidden="true" data-no-cover />
  return (
    <img
      src={url}
      alt=""
      loading="lazy"
      draggable={false}
      className="size-full object-cover object-top"
      data-effect-cover
      onError={() => setFailed(url)}
    />
  )
}

function DraftCard({ draft }: { draft: EffectDraftBrief }) {
  const state = useEffectThread(draft)
  return (
    <button
      type="button"
      onClick={() => void navigate(effectView(draft.id, 'originals'))}
      data-card={draft.id}
      data-card-curating
      className={CARD_CLASS}
    >
      <span className={COVER_BOX}>
        <Cover url={draft.cover ? effectCoverUrl(draft.id, { draft: true }, draft.updatedAt) : null} />
      </span>
      <span className="flex min-w-0 flex-col gap-1 p-3">
        <span className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 flex-1 truncate font-semibold text-sm leading-5">{draft.name}</span>
          <CuratingBadge broken={draft.thread !== null && isCurationBroken(state)} />
        </span>
        <span className="truncate text-muted-foreground text-xs leading-4">{effectCuratingLine(draft, state)}</span>
      </span>
    </button>
  )
}

function EffectMenu({ menu, items }: { menu: ReturnType<typeof useContextMenu>; items: readonly EffectBrief[] }) {
  const copy = useCopy(effectWallCopy)
  const refer = useCopy(referCopy)

  return (
    <ItemMenu menu={menu.menu} close={menu.close} focusBack={menu.focusBack} testId="effect">
      {(state) => {
        const item = items.find((candidate) => candidate.id === state.value)
        if (!item) return null
        return (
          <>
            <ItemMenuTitle title={item.name} />
            <ContextMenuSeparator />
            <ContextMenuGroup>
              <ItemMenuEntry
                icon={FileText}
                label={copy.open}
                action="open"
                onRun={() => void navigate(effectView(item.id))}
              />
              {CAN_REFER ? (
                <ItemMenuEntry
                  icon={MessageSquarePlus}
                  label={refer.refer}
                  action="refer"
                  onRun={() => referInChat(effectCard(item))}
                />
              ) : null}
            </ContextMenuGroup>
          </>
        )
      }}
    </ItemMenu>
  )
}

function Card({ item, drag }: { item: EffectBrief; drag: RefDragProps | null }) {
  const copy = useCopy(effectWallCopy)

  return (
    <button
      type="button"
      onClick={() => void navigate(effectView(item.id))}
      data-card={item.id}
      {...{ [EFFECT_MENU_ATTR]: item.id }}
      {...drag}
      className={CARD_CLASS}
    >
      <span className={COVER_BOX}>
        <Cover url={item.cover ? effectCoverUrl(item.id, { version: null }, item.version) : null} />
      </span>
      <span className="flex min-w-0 flex-col gap-1 p-3">
        <span className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 flex-1 truncate font-semibold text-sm leading-5">{item.name}</span>
          {item.revising ? <CuratingBadge /> : null}
          {item.unbuildable ? (
            <Badge variant="outline" data-unbuildable>
              {copy.descriptionOnly}
            </Badge>
          ) : null}
        </span>
        {item.summary ? (
          <span className="line-clamp-2 text-muted-foreground text-xs leading-4 wrap-break-word" data-card-summary>
            {item.summary}
          </span>
        ) : null}
      </span>
    </button>
  )
}

export function EffectsWall({ revision }: { revision: number }) {
  const copy = useCopy(effectWallCopy)

  const [items, setItems] = useState<EffectBrief[] | null>(null)
  const [drafts, setDrafts] = useState<EffectDraftBrief[]>([])
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [creating, setCreating] = useState(false)
  const menu = useContextMenu(EFFECT_MENU_ATTR)
  const canDrag = useCanDragRefs(CAN_REFER)

  useEffect(() => {
    void revision
    void attempt
    const controller = new AbortController()
    fetchEffects(controller.signal)
      .then((next) => {
        setItems(next.effects)
        setDrafts(next.drafts)
        setError(null)
      })
      .catch((caught: Error) => {
        if (caught.name !== 'AbortError') setError(caught.message)
      })
    return () => controller.abort()
  }, [revision, attempt])

  const create = () => setCreating(true)
  const fresh = drafts.filter((draft) => draft.kind === 'new')
  usePageActions(
    HOST_PAGE && (items?.length || fresh.length)
      ? [{ id: 'new', label: copy.newEffect, icon: 'plus', primary: true }]
      : null,
    (id) => {
      if (id === 'new') create()
    },
  )

  return (
    <div className="flex h-svh min-h-0 flex-col bg-background" data-effects-wall>
      {HOST_PAGE ? (
        <div className="flex shrink-0 items-center px-4 pt-3" data-view-bar>
          <h1 className="sr-only">{copy.library}</h1>
          <LibrarySwitch current="effects" />
        </div>
      ) : (
        <header className="flex h-12 shrink-0 items-center gap-1.5 border-b px-4" data-view-bar>
          <Sparkles className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <h1 className="sr-only">{copy.library}</h1>
          <div className="min-w-0 flex-1">
            <LibrarySwitch current="effects" />
          </div>
          <Button size="sm" onClick={create} data-new-effect-button>
            <Plus />
            {copy.newEffect}
          </Button>
        </header>
      )}
      {error && items ? (
        <p className="px-4 pt-3 text-muted-foreground text-sm">
          <ErrorText text={error} />
        </p>
      ) : null}
      {items && (items.length || fresh.length) ? (
        <ScrollArea className="min-h-0 flex-1">
          <div className="@container">
            <div className={EFFECT_GRID} data-cards>
              {fresh.map((draft) => (
                <DraftCard key={draft.id} draft={draft} />
              ))}
              {items.map((item) => (
                <Card
                  key={item.id}
                  item={item}
                  drag={
                    canDrag
                      ? refDragProps(
                          { kind: 'effect', id: item.id, label: copyOf(referCopy).effectTitle(item.name) },
                          () => referInChat(effectCard(item)),
                        )
                      : null
                  }
                />
              ))}
            </div>
          </div>
        </ScrollArea>
      ) : items ? (
        <AreaNone title={copy.empty} icon={<Sparkles />}>
          <Button size="lg" onClick={create} data-new-effect-button>
            <Plus />
            {copy.newEffect}
          </Button>
        </AreaNone>
      ) : error ? (
        <AreaFailure title={copy.loadFailed} error={error} onRetry={() => setAttempt((n) => n + 1)} />
      ) : (
        <AreaWait title={copy.loading} />
      )}
      <EffectMenu menu={menu} items={items ?? []} />
      <NewEffectDialog open={creating} onOpenChange={setCreating} />
    </div>
  )
}
