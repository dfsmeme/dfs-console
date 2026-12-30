import { ASSETS_PLUGIN_ID } from '@dfs/contracts'
import { BoardDialog } from '@dfs/ui/components/board-dialog'
import { BusyButton } from '@dfs/ui/components/busy-button'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Input } from '@dfs/ui/components/ui/input'
import { Textarea } from '@dfs/ui/components/ui/textarea'
import { openViewInHost } from '@dfs/ui/lib/host'
import { focusStop } from '@dfs/ui/lib/keep-focus'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronRight, ExternalLink, Images, Pencil } from 'lucide-react'
import { type ReactNode, useId, useState } from 'react'
import { MATERIAL_TEXT_LIMIT, type MaterialView, NOTE_LIMIT, type TestRecord } from '../../../shared/api'
import { commonCopy } from '../copy/common'
import { researchCopy } from '../copy/research'
import { changeMaterial, thumbnailUrl } from '../lib/api'
import { clock } from '../lib/text'
import { failed, useAction } from '../parts'

type Mode = 'edit' | 'drop' | 'use'

function MaterialDialog({
  project,
  material,
  mode,
  onClose,
  onChanged,
}: {
  project: string
  material: MaterialView
  mode: Mode
  onClose: () => void
  onChanged: () => void
}) {
  const copy = useCopy(researchCopy)
  const common = useCopy(commonCopy)
  const { busy, run } = useAction()
  const ids = { text: useId(), scope: useId(), note: useId() }
  const [text, setText] = useState(material.text || material.given || '')
  const [scope, setScope] = useState(material.scope ?? '')
  const [note, setNote] = useState(mode === 'edit' || material.state !== 'dropped' ? (material.note ?? '') : '')
  const [revision] = useState(material.revision)
  const dropping = mode === 'drop' || (mode === 'edit' && material.state === 'dropped')
  const save = () =>
    run('save', copy.saveFailed, async () => {
      try {
        await changeMaterial(project, material.id, {
          revision,
          ...(mode === 'drop' ? {} : { text, scope: scope || null }),
          note: note || null,
          ...(mode === 'edit' ? {} : { state: mode === 'drop' ? 'dropped' : 'used' }),
        })
      } finally {
        onChanged()
      }
      onClose()
    })
  const titles = { edit: copy.editTitle, drop: copy.dropTitle, use: copy.useTitle }
  return (
    <BoardDialog
      open
      onClose={onClose}
      title={titles[mode]}
      testId="material-dialog"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {common.cancel}
          </Button>
          <BusyButton
            loading={busy === 'save'}
            disabled={dropping ? !note.trim() : !text.trim()}
            onClick={save}
            data-testid="material-save"
          >
            {mode === 'drop' ? copy.drop : mode === 'use' ? copy.restore : common.save}
          </BusyButton>
        </>
      }
    >
      {mode === 'drop' ? null : (
        <>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={ids.text} className="font-medium text-sm">
              {copy.text}
            </label>
            <Textarea
              id={ids.text}
              value={text}
              maxLength={MATERIAL_TEXT_LIMIT}
              className="min-h-32"
              onChange={(event) => setText(event.target.value)}
              data-testid="material-text"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={ids.scope} className="font-medium text-sm">
              {copy.scope}
            </label>
            <Input
              id={ids.scope}
              value={scope}
              maxLength={NOTE_LIMIT}
              onChange={(event) => setScope(event.target.value)}
            />
          </div>
        </>
      )}
      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.note} className="font-medium text-sm">
          {dropping ? copy.dropReason : copy.use}
        </label>
        <Input
          id={ids.note}
          value={note}
          maxLength={NOTE_LIMIT}
          onChange={(event) => setNote(event.target.value)}
          data-testid="material-note"
        />
      </div>
    </BoardDialog>
  )
}

function Test({ test }: { test: TestRecord }) {
  const copy = useCopy(researchCopy)
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <div className="flex flex-col gap-1">
      <p className="flex flex-wrap items-center gap-2">
        <span className="text-muted-foreground">{copy.goal}</span>
        <span>{test.goal}</span>
        <Badge variant={test.passed ? 'success' : 'warning'}>{test.passed ? copy.passed : copy.notPassed}</Badge>
      </p>
      <Button
        variant="ghost"
        size="xs"
        className="-ms-2 self-start"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        data-testid="test-steps"
      >
        <ChevronRight className={cn(open && 'rotate-90')} />
        {copy.steps(test.steps.length)} · {copy.seconds(test.seconds)}
      </Button>
      {open ? (
        <ol id={id} className="flex flex-col gap-2 rounded-lg bg-muted/50 p-3">
          {test.steps.map((step) => (
            <li key={`${step.at}-${step.action}`} className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-2">
              <span className="text-muted-foreground tabular-nums">{step.at === null ? '' : clock(step.at)}</span>
              <span className="min-w-0 break-words">
                <span className="block">{step.action}</span>
                <span className="block text-muted-foreground">{step.result}</span>
              </span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </>
  )
}

export function MaterialCard({
  project,
  material,
  onChanged,
}: {
  project: string
  material: MaterialView
  onChanged: () => void
}) {
  const copy = useCopy(researchCopy)
  const [mode, setMode] = useState<Mode | null>(null)
  const [broken, setBroken] = useState(false)
  const { state, assetId } = material
  return (
    <li
      {...focusStop}
      className="flex min-w-0 flex-col gap-2 rounded-xl border bg-card p-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
      data-testid="material"
      data-material={material.id}
      data-state={state}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium text-sm">
          {copy.kinds[material.kind]}
          {material.kind === 'recording' ? null : (
            <span className="font-normal text-muted-foreground"> · {copy.origins[material.origin]}</span>
          )}
        </p>
        {assetId ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              openViewInHost({ plugin: ASSETS_PLUGIN_ID, params: { asset: assetId } }).catch((error) =>
                failed(copy.openAssetFailed, error),
              )
            }
          >
            <Images />
            {copy.openAsset}
          </Button>
        ) : null}
        <div className="flex flex-wrap items-center gap-1.5">
          {state === 'used' ? null : (
            <Button
              size="sm"
              variant={state === 'pending' ? 'default' : 'outline'}
              onClick={() => setMode('use')}
              data-testid="material-use"
            >
              {copy.restore}
            </Button>
          )}
          {state === 'dropped' ? null : (
            <Button size="sm" variant="ghost" onClick={() => setMode('drop')} data-testid="material-drop">
              {copy.drop}
            </Button>
          )}
          {state === 'used' ? (
            <Button size="sm" variant="ghost" onClick={() => setMode('edit')} data-testid="material-edit">
              <Pencil />
              {copy.edit}
            </Button>
          ) : null}
          {material.url ? (
            <Button size="sm" variant="ghost" render={<a href={material.url} target="_blank" rel="noreferrer" />}>
              <ExternalLink />
              {copy.openLink}
            </Button>
          ) : null}
        </div>
      </div>
      {assetId && !broken ? (
        <img
          src={thumbnailUrl(assetId)}
          alt=""
          loading="lazy"
          className="max-h-48 w-full rounded-lg border bg-muted object-contain"
          onError={() => setBroken(true)}
        />
      ) : null}
      {material.text ? <p className="whitespace-pre-wrap break-words">{material.text}</p> : null}
      <dl className="grid grid-cols-[fit-content(35%)_minmax(0,1fr)] gap-x-3 gap-y-1 empty:hidden">
        {material.given ? (
          <Fact label={copy.given}>
            <span className="whitespace-pre-wrap">{material.given}</span>
          </Fact>
        ) : null}
        {material.source ? <Fact label={copy.source}>{material.source}</Fact> : null}
        {material.scope ? <Fact label={copy.scope}>{material.scope}</Fact> : null}
        {material.note ? <Fact label={state === 'dropped' ? copy.dropReason : copy.use}>{material.note}</Fact> : null}
      </dl>
      {material.test ? <Test test={material.test} /> : null}
      {mode ? (
        <MaterialDialog
          project={project}
          material={material}
          mode={mode}
          onClose={() => setMode(null)}
          onChanged={onChanged}
        />
      ) : null}
    </li>
  )
}
