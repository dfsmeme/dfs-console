import { isReferencePath } from '@dfs/contracts'
import { BusyButton } from '@dfs/ui/components/busy-button'
import { ErrorText } from '@dfs/ui/components/error-text'
import { IconAction } from '@dfs/ui/components/icon-action'
import { Button } from '@dfs/ui/components/ui/button'
import { ScrollArea } from '@dfs/ui/components/ui/scroll-area'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useCopy } from '@dfs/ui/lib/language'
import { useToastLift } from '@dfs/ui/lib/use-toast-lift'
import { cn } from '@dfs/ui/lib/utils'
import {
  Check,
  Clapperboard,
  FolderInput,
  FolderPen,
  Link2,
  MessageSquarePlus,
  Plus,
  TriangleAlert,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { PathText } from '@/components/path-text'
import type { AssetDetail } from '../../../shared/api'
import { addToProjectDialogCopy } from '../copy/library/add-to-project-dialog'
import { projectBarCopy } from '../copy/library/project-bar'
import { type AssetMark, pullNote, takenQuestion } from './add-to-project'
import { AddToProjectDialog, TakenChoice } from './add-to-project-dialog'
import { projectHint } from './project-name'
import type { CurrentProject, ProjectAssets } from './use-project-assets'

export function ProjectMark({ mark, className }: { mark: AssetMark; className?: string }) {
  const copy = useCopy(projectBarCopy)
  const Icon = mark === 'added' ? Check : Link2
  return (
    <span
      className={cn('flex shrink-0 items-center gap-1 text-foreground text-xs', className)}
      data-project-mark={mark}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {mark === 'added' ? copy.added : copy.used}
    </span>
  )
}

function AddedPath({
  path,
  busy,
  assets,
  onRemove,
}: {
  path: string
  busy: boolean
  assets: ProjectAssets
  onRemove: () => void
}) {
  const copy = useCopy(projectBarCopy)
  const pull = assets.pullOf(path)
  const failed = typeof pull?.state === 'object'
  return (
    <li className="flex items-start gap-2" data-added-path={path}>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 py-1">
        <PathText path={path} className="text-xs" />
        {pull ? (
          <span
            className={cn(
              'flex items-center gap-1.5 text-xs',
              failed ? 'text-destructive-foreground' : 'text-muted-foreground',
            )}
            data-pull-state={failed ? 'failed' : (pull.state as string)}
          >
            {pull.state === 'pulling' ? <Spinner className="size-3 shrink-0" /> : null}
            <ErrorText text={pullNote(pull.state, pull.method)} />
          </span>
        ) : null}
      </div>
      {isReferencePath(path) ? (
        <Button
          size="xs"
          variant="ghost"
          className="shrink-0"
          disabled={busy || pull?.state === 'pulling'}
          onClick={onRemove}
          data-remove-from-project
        >
          {copy.remove}
        </Button>
      ) : null}
    </li>
  )
}

export function ProjectBar({
  asset,
  project,
  assets,
  onHandOff,
}: {
  asset: AssetDetail
  project: CurrentProject
  assets: ProjectAssets
  onHandOff: ((asset: AssetDetail) => void) | null
}) {
  const copy = useCopy(projectBarCopy)
  const dialogCopy = useCopy(addToProjectDialogCopy)
  const [placing, setPlacing] = useState(false)
  const box = useRef<HTMLElement>(null)
  useToastLift(box)
  const paths = assets.pathsOf(asset.id)
  const added = Boolean(paths?.length)
  const busy = assets.busy === asset.id
  const taken = assets.taken?.assetId === asset.id ? assets.taken.question : null
  const kept = assets.kept?.assetId === asset.id ? assets.kept.note : null
  const name = project.name ?? copy.unnamed
  return (
    <section
      ref={box}
      className="@container/project flex shrink-0 flex-col gap-2 border-t px-4 py-3"
      aria-label={copy.current}
      data-project-bar={project.gone ? 'gone' : added ? 'added' : 'idle'}
    >
      <p
        className="flex items-center gap-1.5 text-sm"
        title={project.name ? projectHint(project.name, project.dir) : undefined}
      >
        <span className="shrink-0 text-muted-foreground text-xs">{copy.current}</span>
        <Clapperboard className="ms-1 size-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 truncate font-medium">{name}</span>
        {added ? <ProjectMark mark="added" className="ms-auto" /> : null}
      </p>
      {project.gone ? (
        <p className="flex items-center gap-1.5 text-warning-foreground text-xs" data-project-gone>
          <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
          {copy.gone}
        </p>
      ) : null}
      {added && paths ? (
        <ScrollArea className="max-h-28" overscrollContain>
          <ul className="m-0 flex list-none flex-col p-0">
            {paths.map((path) => (
              <AddedPath
                key={path}
                path={path}
                busy={busy || project.gone}
                assets={assets}
                onRemove={() => assets.remove(asset.id, path)}
              />
            ))}
          </ul>
        </ScrollArea>
      ) : null}
      {kept ? (
        <p className="wrap-break-word text-muted-foreground text-xs" data-file-kept>
          {kept}
        </p>
      ) : null}
      {taken ? (
        <TakenChoice
          question={takenQuestion(taken)}
          renameLabel={dialogCopy.saveAs(taken.renamed.slice(taken.renamed.lastIndexOf('/') + 1))}
          busy={busy}
          onChoose={(conflict) => assets.add(asset, conflict)}
          onCancel={assets.cancelTaken}
        />
      ) : (
        <div className="flex items-center gap-2 @max-[22rem]/project:[&_[data-labelled]_svg]:hidden">
          {onHandOff ? (
            <Button
              variant="outline"
              className="min-w-0 flex-auto"
              disabled={project.gone}
              onClick={() => onHandOff(asset)}
              data-hand-off
              data-labelled
            >
              <MessageSquarePlus />
              <span className="truncate">{copy.handOff}</span>
            </Button>
          ) : null}
          {added ? (
            <Button
              variant="outline"
              className="min-w-0 flex-auto"
              disabled={project.gone || busy}
              onClick={() => setPlacing(true)}
              data-add-again
              data-labelled
            >
              <Plus />
              <span className="truncate">{copy.again}</span>
            </Button>
          ) : (
            <>
              <BusyButton
                className="min-w-0 flex-auto"
                loading={busy}
                disabled={project.gone || paths === null}
                onClick={() => assets.add(asset)}
                data-add-to-project-now
                data-labelled
              >
                <FolderInput />
                <span className="truncate">{copy.add}</span>
              </BusyButton>
              <IconAction
                label={copy.place}
                variant="outline"
                size="icon"
                disabled={project.gone || busy}
                onClick={() => setPlacing(true)}
                data-add-elsewhere
              >
                <FolderPen />
              </IconAction>
            </>
          )}
        </div>
      )}
      <AddToProjectDialog
        asset={asset}
        project={project}
        open={placing}
        onOpenChange={setPlacing}
        onAdded={(result) => {
          setPlacing(false)
          assets.added(asset, result)
        }}
      />
    </section>
  )
}
