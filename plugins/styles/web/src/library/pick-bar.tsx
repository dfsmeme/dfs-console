import { copyOf, type MainStyleState, STYLE_FREEDOMS, type StyleFreedom } from '@dfs/contracts'
import { BusyButton } from '@dfs/ui/components/busy-button'
import { SegmentedChoice } from '@dfs/ui/components/segmented-choice'
import { Alert, AlertDescription } from '@dfs/ui/components/ui/alert'
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from '@dfs/ui/components/ui/alert-dialog'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useCopy } from '@dfs/ui/lib/language'
import { ArrowUpRight, MessageSquarePlus, Palette, RotateCw, TriangleAlert } from 'lucide-react'
import { useRef, useState } from 'react'
import { useHostModal } from '@/lib/host'
import { referInChat } from '@/lib/refer'
import { referCopy } from '../copy/lib/refer'
import { projectStyleCopy } from '../copy/library/project-style'
import { ErrorAlert } from './error-alert'
import { itemCard } from './item-actions'
import { mainOf, markIn, type ProjectMark } from './project-marks'
import type { ShelfItem } from './shelf'
import { PICK_TARGET, type ProjectStyle } from './use-project-style'
import { openProjectStyle } from './uses-list'

type NameOf = (id: string) => string | null

export function ProjectMarkBadge({ mark }: { mark: ProjectMark | null }) {
  const copy = useCopy(projectStyleCopy)
  if (!mark) return null
  return mark === 'main' ? (
    <Badge variant="info" data-project-mark="main">
      {copy.mainMark}
    </Badge>
  ) : (
    <Badge variant="outline" data-project-mark="added">
      {copy.addedMark}
    </Badge>
  )
}

function nowText(state: MainStyleState, nameOf: NameOf) {
  const copy = copyOf(projectStyleCopy)
  const main = mainOf(state)
  if (state.noMain) return copy.noMain
  if (!main) return copy.noneYet
  const name = nameOf(main) ?? copy.goneStyle
  if (!state.inheritedFrom) return name
  return state.inheritedFrom.name ? copy.inherited(name, state.inheritedFrom.name) : copy.inheritedUnknown(name)
}

type Blocked = 'checking' | 'unread' | 'readOnly' | 'main' | 'brand' | 'curating' | null

function blockedOf(item: ShelfItem, style: ProjectStyle, curating: boolean): Blocked {
  if (!style.answer) return 'checking'
  if (!style.state) return 'unread'
  if (style.state.readOnly) return 'readOnly'
  if (mainOf(style.state) === item.id) return 'main'
  if (item.type === 'style' && item.brand) return 'brand'
  return curating ? 'curating' : null
}

function BlockedLine({ blocked, style }: { blocked: Exclude<Blocked, null>; style: ProjectStyle }) {
  const copy = useCopy(projectStyleCopy)
  const text =
    blocked === 'unread'
      ? style.answer && !style.answer.ok
        ? copy.unreadWith(style.answer.error)
        : copy.unread
      : blocked === 'readOnly'
        ? copy.readOnly(style.state?.readOnly)
        : copy[blocked]
  return (
    <p
      className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-xs leading-4"
      data-set-blocked={blocked}
    >
      {blocked === 'checking' ? <Spinner className="size-3" aria-hidden="true" /> : null}
      <span className="min-w-0 wrap-anywhere">{text}</span>
      {blocked === 'unread' ? (
        <Button size="xs" variant="outline" onClick={style.retry} data-retry-project-style>
          <RotateCw />
          {copy.retry}
        </Button>
      ) : null}
      {blocked === 'brand' && PICK_TARGET ? (
        <Button
          size="xs"
          variant="outline"
          onClick={() => PICK_TARGET && openProjectStyle(PICK_TARGET.project)}
          data-open-project-style
        >
          <ArrowUpRight />
          {copy.openProjectStyle}
        </Button>
      ) : null}
    </p>
  )
}

export function PickBar({
  item,
  style,
  curating,
  nameOf,
}: {
  item: ShelfItem
  style: ProjectStyle
  curating: boolean
  nameOf: NameOf
}) {
  const copy = useCopy(projectStyleCopy)
  const refer = useCopy(referCopy)
  const [setting, setSetting] = useState(false)
  const referButton = useRef<HTMLButtonElement>(null)
  const setButton = useRef<HTMLButtonElement>(null)
  const project = style.answer?.project
  const projectName = project ? (project.name ?? copy.unnamed) : null
  const blocked = item.type === 'style' ? blockedOf(item, style, curating) : null
  return (
    <div className="flex shrink-0 flex-col gap-2 border-t px-4 py-3" data-pick-bar>
      <p className="m-0 flex min-w-0 items-center gap-1.5 text-xs leading-5" data-pick-project>
        <span className="shrink-0 text-muted-foreground">{copy.project}</span>
        <span className="min-w-0 truncate font-medium" title={project?.dir ?? undefined}>
          {projectName ?? '…'}
        </span>
        <span className="ms-auto shrink-0">
          <ProjectMarkBadge mark={markIn(style.state, item)} />
        </span>
      </p>
      {blocked && blocked !== 'main' ? <BlockedLine blocked={blocked} style={style} /> : null}
      <div className="flex flex-wrap gap-2">
        <Button
          ref={referButton}
          variant="outline"
          className="flex-1"
          onClick={() => referInChat(itemCard(item))}
          data-detail-refer
        >
          <MessageSquarePlus />
          {refer.refer}
        </Button>
        {item.type === 'style' ? (
          <Button
            ref={setButton}
            className="flex-1"
            disabled={blocked !== null}
            title={blocked === 'main' ? copy.main : undefined}
            onClick={() => setSetting(true)}
            data-set-main
          >
            <Palette />
            {blocked === 'main' ? copy.mainMark : copy.setMain}
          </Button>
        ) : null}
      </div>
      {item.type === 'style' && style.state ? (
        <SetStyleDialog
          item={item}
          projectName={projectName}
          open={setting}
          state={style.state}
          nameOf={nameOf}
          onSet={style.set}
          onOpenChange={setSetting}
          backTo={() => (setButton.current?.disabled ? referButton.current : setButton.current)}
        />
      ) : null}
    </div>
  )
}

function SetStyleDialog({
  item,
  projectName,
  open,
  state,
  nameOf,
  onSet,
  onOpenChange,
  backTo,
}: {
  item: ShelfItem
  projectName: string | null
  open: boolean
  state: MainStyleState
  nameOf: NameOf
  onSet: ProjectStyle['set']
  onOpenChange: (open: boolean) => void
  backTo: () => HTMLElement | null
}) {
  const copy = useCopy(projectStyleCopy)
  const [seen, setSeen] = useState<MainStyleState | null>(null)
  const [freedom, setFreedom] = useState<StyleFreedom>(state.freedom)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [changed, setChanged] = useState(false)
  const shown = seen ?? state
  if (open && seen === null) {
    setSeen(state)
    setFreedom(state.freedom)
    setError(null)
    setChanged(false)
  }
  if (!open && seen !== null) setSeen(null)

  const close = () => {
    if (!busy) onOpenChange(false)
  }
  useHostModal(open, close)
  const same = mainOf(shown) === item.id && freedom === shown.freedom
  const confirm = () => {
    setBusy(true)
    setError(null)
    onSet({ main: item.id, freedom, version: shown.version })
      .then((result) => {
        if (result.ok) {
          onOpenChange(false)
          return
        }
        if (result.conflict && result.state) {
          setSeen(result.state)
          setChanged(true)
        } else setError(result.error)
      })
      .catch((caught: Error) => setError(caught.message))
      .finally(() => setBusy(false))
  }
  const now = nowText(shown, nameOf)
  return (
    <AlertDialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <AlertDialogPopup finalFocus={backTo} data-set-main-dialog={item.id}>
        <AlertDialogHeader className="text-start">
          <AlertDialogTitle className="text-lg leading-7">{copy.title}</AlertDialogTitle>
          <AlertDialogDescription render={<div />}>
            <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
              {projectName ? (
                <>
                  <dt className="text-muted-foreground">{copy.project}</dt>
                  <dd className="m-0 wrap-anywhere text-foreground">{projectName}</dd>
                </>
              ) : null}
              <dt className="text-muted-foreground">{copy.now}</dt>
              <dd className="m-0 wrap-anywhere text-foreground" data-set-now>
                {now}
              </dd>
              <dt className="text-muted-foreground">{copy.next}</dt>
              <dd className="m-0 wrap-anywhere font-semibold text-foreground" data-set-next>
                {item.name}
              </dd>
            </dl>
          </AlertDialogDescription>
          <div className="flex flex-col gap-3 text-sm">
            <div className="flex flex-col gap-1.5">
              <span className="text-muted-foreground text-sm">{copy.freedom}</span>
              <SegmentedChoice
                value={freedom}
                label={copy.freedom}
                className="w-fit"
                disabled={busy}
                testId="set-freedom"
                options={STYLE_FREEDOMS.map((value) => ({ value, label: copy[value], testId: `freedom-${value}` }))}
                onChange={setFreedom}
              />
            </div>
            {shown.panels > 0 ? (
              <p className="m-0 text-muted-foreground text-sm" data-set-panels>
                {copy.panels(shown.panels)}
              </p>
            ) : null}
          </div>
          {changed ? (
            <Alert variant="warning" data-set-changed>
              <TriangleAlert />
              <AlertDescription>{mainOf(shown) ? copy.changed(now) : copy.changedNone}</AlertDescription>
            </Alert>
          ) : null}
          <ErrorAlert text={error} />
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="ghost" disabled={busy} />}>{copy.cancel}</AlertDialogClose>
          <BusyButton loading={busy} disabled={same} onClick={confirm} data-confirm-set-main>
            {copy.confirm}
          </BusyButton>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  )
}
