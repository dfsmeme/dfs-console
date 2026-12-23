import { ENGINE_NAMES, engineDirLabel, NEW_PROJECT_ENGINE } from '@dfs/contracts'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Dialog, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from '@dfs/ui/components/ui/dialog'
import { Input } from '@dfs/ui/components/ui/input'
import { Label } from '@dfs/ui/components/ui/label'
import { Radio, RadioGroup } from '@dfs/ui/components/ui/radio-group'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useCopy } from '@dfs/ui/lib/language'
import { FolderSync } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { FailureDetail } from '@/components/failure-detail'
import { SegmentedChoice } from '@/components/segmented-choice'
import type { HeaderAction } from '@/editor/header-actions'
import { useEnginesState, useInstallStatus, useRendersEvent } from '@/lib/api'
import { type Failure, failureOf } from '@/lib/failure'
import { useHostModal } from '@/lib/host'
import type { EngineOption, EnginesState } from '../../../shared/api'
import { chooseEngineCopy } from '../copy/engines/choose-engine'
import { chooseEngine, currentEngine, engineLabel, entryUrl, fetchEngineChoices } from './engines'

export function useEngineChoice() {
  const copy = useCopy(chooseEngineCopy)
  const state = useEnginesState()
  const current = currentEngine(state, window.location.pathname)
  const [open, setOpen] = useState(false)
  const active = state?.canChoose && current && window.location.pathname === state.base + current.path
  const action: HeaderAction | null = active
    ? {
        id: 'engine',
        kind: 'button',
        place: 'menu',
        rank: 9,
        icon: <FolderSync />,
        label: ENGINE_NAMES[current.engine],
        hint: copy.title,
        ariaLabel: copy.title,
        menuLabel: copy.title,
        testId: 'change-engine',
        onClick: () => setOpen(true),
      }
    : null
  return { action, dialog: open && active ? <ChooseEngine state={state} close={() => setOpen(false)} /> : null }
}

export function EngineButton({ state }: { state: EnginesState }) {
  const copy = useCopy(chooseEngineCopy)
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)} data-testid="change-engine">
        <FolderSync />
        {copy.choose}
      </Button>
      {open ? <ChooseEngine state={state} close={() => setOpen(false)} /> : null}
    </>
  )
}

function ChooseEngine({ state, close }: { state: EnginesState; close: () => void }) {
  const copy = useCopy(chooseEngineCopy)
  const current = state.project && engineLabel(state.project)
  const [choices, setChoices] = useState<EngineOption[]>([])
  const [source, setSource] = useState<string | null>(null)
  const [selected, setSelected] = useState<EngineOption | null>(null)
  const [mode, setMode] = useState<'create' | 'existing'>('existing')
  const create = mode === 'create'
  const [name, setName] = useState('')
  const [path, setPath] = useState('')
  const [phase, setPhase] = useState<'loading' | 'ready' | 'checking' | 'writing'>('loading')
  const [error, setError] = useState<Failure | null>(null)
  const request = useRef<AbortController | null>(null)
  const installing = useInstallStatus()?.state === 'running'
  const blocked = useRendersEvent()?.active || installing
  const saving = phase === 'checking' || phase === 'writing'
  const busy = phase !== 'ready'
  const dir = create ? name.trim() : selected?.dir
  const occupied = create && (dir === state.project?.dir || choices.some((choice) => choice.dir === dir))
  const dismiss = () => {
    if (phase === 'writing') return
    request.current?.abort()
    close()
  }
  useHostModal(true, dismiss)
  const load = useCallback(
    async (dir?: string) => {
      const controller = new AbortController()
      request.current = controller
      setPhase('loading')
      setError(null)
      try {
        const { candidates, source } = await fetchEngineChoices(state.base, controller.signal, dir)
        if (controller.signal.aborted) return
        if (!dir) {
          setChoices(candidates)
          setSource(source)
        } else {
          const found = candidates[0]
          if (!found?.looks) throw new Error(copy.unknown)
          setChoices((previous) => [found, ...previous.filter((item) => item.dir !== found.dir)])
          setSelected(found)
          setPath('')
        }
      } catch (failure) {
        if (!controller.signal.aborted) setError(dir ? { text: copy.unknown, detail: null } : failureOf(failure))
      } finally {
        if (!controller.signal.aborted) setPhase('ready')
      }
    },
    [state.base, copy.unknown],
  )
  useEffect(() => {
    void load()
    return () => request.current?.abort()
  }, [load])
  const save = async () => {
    const target = create ? NEW_PROJECT_ENGINE : selected?.looks
    if (busy || blocked || !dir || !target || occupied) return
    const controller = new AbortController()
    request.current = controller
    setPhase('checking')
    setError(null)
    try {
      await chooseEngine(
        state.base,
        { dir, engine: target, source, revision: state.revision, version: create ? null : (selected?.version ?? null) },
        controller.signal,
        () => setPhase('writing'),
      )
      window.location.replace(entryUrl(state, window.location.search))
    } catch (failure) {
      if (controller.signal.aborted) return
      const reason = failureOf(failure)
      setError(reason.detail ? { ...reason, text: copy.failed } : reason)
      setPhase('ready')
    }
  }
  const existing = choices.filter((item) => item.looks)
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) dismiss()
      }}
    >
      <DialogPopup className="sm:max-w-lg" data-testid="choose-engine" showCloseButton={!saving}>
        <DialogHeader>
          <DialogTitle>{current ? copy.title : copy.choose}</DialogTitle>
          {current ? (
            <div className="flex min-w-0 items-baseline gap-2 text-muted-foreground text-sm">
              <span className="shrink-0">{copy.current}</span>
              <span className="font-medium text-foreground">{current.engine}</span>
              <span className="min-w-0 font-mono text-xs break-all">{current.dir}</span>
            </div>
          ) : null}
        </DialogHeader>
        <DialogPanel className="flex flex-col gap-4 [&_[data-slot=segmented-control-item]:not([data-checked],[data-disabled])]:text-foreground/80">
          <SegmentedChoice
            value={mode}
            disabled={busy}
            label={copy.source}
            options={[
              { value: 'existing', label: copy.existing, testId: 'existing-engine' },
              { value: 'create', label: copy.create, testId: 'create-engine' },
            ]}
            onChange={(next) => {
              setMode(next)
              setError(null)
            }}
          />
          {create ? (
            <div className="grid gap-2">
              <Label htmlFor="engine-name">{copy.folder}</Label>
              <Input
                id="engine-name"
                disabled={busy}
                placeholder="video-2"
                value={name}
                onChange={(event) => {
                  setName(event.target.value)
                  setError(null)
                }}
              />
              <p className="text-muted-foreground text-xs">{copy.newHint}</p>
            </div>
          ) : (
            <>
              {existing.length ? (
                <RadioGroup
                  aria-label={copy.dir}
                  value={selected?.dir ?? ''}
                  disabled={busy}
                  onValueChange={(value) => {
                    setSelected(existing.find((option) => option.dir === value) ?? null)
                    setError(null)
                    setPath('')
                  }}
                  className="gap-1"
                >
                  {existing.map((item) => (
                    <Label
                      key={item.dir}
                      className="flex min-w-0 cursor-pointer items-center gap-3 rounded-lg border p-3 hover:bg-accent/50 has-data-checked:border-ring has-data-checked:bg-accent/40"
                      data-testid={`engine-dir-${item.dir}`}
                    >
                      <Radio value={item.dir} />
                      <span className="min-w-0 flex-1 font-mono text-sm break-all">{engineDirLabel(item.dir)}</span>
                      {item.looks ? <Badge variant="secondary">{ENGINE_NAMES[item.looks]}</Badge> : null}
                    </Label>
                  ))}
                </RadioGroup>
              ) : phase === 'ready' ? (
                <p className="text-muted-foreground text-sm">{copy.empty}</p>
              ) : null}
              <form
                className="flex items-center gap-2"
                onSubmit={(event) => {
                  event.preventDefault()
                  if (!busy && path.trim()) void load(path.trim())
                }}
              >
                <Input
                  aria-label={copy.path}
                  placeholder={copy.path}
                  disabled={busy}
                  value={path}
                  onChange={(event) => {
                    setPath(event.target.value)
                    setSelected(null)
                    setError(null)
                  }}
                />
                <Button type="submit" variant="outline" disabled={busy || !path.trim()}>
                  {copy.find}
                </Button>
              </form>
            </>
          )}
          {current ? <p className="text-muted-foreground text-sm leading-relaxed">{copy.confirm}</p> : null}
          {busy ? (
            <div role="status" className="text-sm">
              <span className="flex items-center gap-2">
                <Spinner />
                {phase === 'loading'
                  ? copy.loading
                  : phase === 'writing'
                    ? copy.writing
                    : create
                      ? copy.preparing
                      : copy.checking}
              </span>
            </div>
          ) : null}
          {error || occupied || blocked ? (
            <div
              role="alert"
              data-testid="choose-engine-error"
              className="max-h-36 overflow-auto text-destructive-foreground text-sm whitespace-pre-wrap break-words"
            >
              {blocked ? copy.busy : occupied ? copy.occupied : error?.text}
              <FailureDetail detail={error?.detail ?? null} />
            </div>
          ) : null}
        </DialogPanel>
        <DialogFooter>
          <Button variant="ghost" disabled={phase === 'writing'} onClick={dismiss}>
            {copy.cancel}
          </Button>
          <Button data-testid="save-engine" onClick={save} disabled={busy || !!blocked || !dir || occupied}>
            {create ? copy.createSave : copy.save}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}
