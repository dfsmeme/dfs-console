import { localized, RENDER_NOTE_LIMIT } from '@dfs/contracts'
import { Alert, AlertDescription } from '@dfs/ui/components/ui/alert'
import { Button } from '@dfs/ui/components/ui/button'
import { Dialog, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from '@dfs/ui/components/ui/dialog'
import { Field, FieldDescription, FieldError, FieldLabel } from '@dfs/ui/components/ui/field'
import { Input } from '@dfs/ui/components/ui/input'
import { NumberField, NumberFieldGroup, NumberFieldInput } from '@dfs/ui/components/ui/number-field'
import { Select, SelectItem, SelectPopup, SelectTrigger } from '@dfs/ui/components/ui/select'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { Textarea } from '@dfs/ui/components/ui/textarea'
import { useCopy } from '@dfs/ui/lib/language'
import { CircleAlert, MonitorPlay } from 'lucide-react'
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { FailureDetail } from '@/components/failure-detail'
import { Hint } from '@/components/hint'
import { type Failure, failureOf, rawErrorOf } from '@/lib/failure'
import { useHostModal } from '@/lib/host'
import { WRAP_AT_PUNCTUATION } from '@/lib/text'
import { resolutionChoices, resolutionLabel } from '../../../shared/render-settings'
import { ENGINE_QUALITY_DEFAULTS } from '../../../shared/render-text'
import {
  LOUDNESS_MAX,
  LOUDNESS_MIN,
  LOUDNESS_SUGGESTED,
  RENDER_FPS,
  RENDER_QUALITIES,
  RENDER_QUALITY_LABELS,
  RENDER_RESOLUTIONS,
  type RenderComposition,
  type RenderJob,
  type RenderQuality,
  type RenderSettings,
  type RendersState,
  type RenderTarget,
} from '../../../shared/renders'
import { engineGuardCopy } from '../copy/engines/engine-guard'
import { rendersAppCopy } from '../copy/renders/renders-app'
import { startDialogCopy } from '../copy/renders/start-dialog'
import { fetchRenderCompositions, startRender } from './api'
import { compositionPicker, defaultComposition, nameProblem, pickTarget, sameTarget, targetKey } from './renders'

export interface CompositionChoices {
  list: RenderComposition[]
  loading: boolean
  error: string | null
}

export interface StartInitial {
  target: RenderTarget | null
  composition: string
  name: string
  note: string
  settings: RenderSettings | null
}

const QUALITY_HINTS: Record<RenderQuality, string> = { draft: 'CRF 28', standard: 'CRF 18', high: 'CRF 15' }
const DEFAULT = 'default'

function useCompositions(open: boolean, target: RenderTarget | null, given: CompositionChoices | null) {
  const [loaded, setLoaded] = useState<{ key: string; choices: CompositionChoices } | null>(null)
  const key = target ? targetKey(target) : null
  const usesGiven = given !== null
  useEffect(() => {
    if (!open || !target || !key || usesGiven) return
    let active = true
    setLoaded({ key, choices: { list: [], loading: true, error: null } })
    void fetchRenderCompositions(target)
      .then((result) => {
        if (active)
          setLoaded({
            key,
            choices: { list: result.compositions, loading: false, error: result.ok ? null : result.error },
          })
      })
      .catch((error: unknown) => {
        if (active) setLoaded({ key, choices: { list: [], loading: false, error: rawErrorOf(error) } })
      })
    return () => {
      active = false
    }
  }, [open, key, usesGiven, target])
  if (given) return given
  return loaded?.key === key ? loaded.choices : { list: [], loading: Boolean(target), error: null }
}

function SettingSelect({
  label,
  value,
  items,
  disabled,
  onChange,
  testId,
}: {
  label: string
  value: string
  items: { value: string; label: ReactNode }[]
  disabled?: boolean
  onChange: (value: string) => void
  testId: string
}) {
  const current = items.find((item) => item.value === value)
  return (
    <Select
      disabled={disabled}
      value={value}
      onValueChange={(next) => {
        if (typeof next === 'string') onChange(next)
      }}
    >
      <SelectTrigger className="min-w-0" aria-label={label} data-testid={testId}>
        <span className="min-w-0 truncate">{current?.label ?? value}</span>
      </SelectTrigger>
      <SelectPopup align="start" alignItemWithTrigger={false} className="min-w-56">
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  )
}

function SettingRow({ label, note, children }: { label: string; note?: string | null; children: ReactNode }) {
  return (
    <div className="col-span-full grid grid-cols-subgrid items-center gap-y-1">
      <span className="font-medium text-sm">{label}</span>
      {children}
      {note ? <p className={`col-start-2 text-muted-foreground text-xs ${WRAP_AT_PUNCTUATION}`}>{note}</p> : null}
    </div>
  )
}

function Muted({ children }: { children: ReactNode }) {
  return <span className="text-muted-foreground">{children}</span>
}

export function StartRenderDialog({
  open,
  onOpenChange,
  state,
  target: wanted,
  compositions: given,
  initial,
  onStarted,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  state: RendersState
  target: RenderTarget | null
  compositions?: { target: RenderTarget; list: RenderComposition[] } | null
  initial?: StartInitial | null
  onStarted?: (job: RenderJob) => void
}) {
  const copy = useCopy(startDialogCopy)
  const renders = useCopy(rendersAppCopy)
  const guard = useCopy(engineGuardCopy)

  const [target, setTarget] = useState<RenderTarget | null>(null)
  const [composition, setComposition] = useState('Main')
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const [settings, setSettings] = useState<RenderSettings>(state.settings)
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Failure | null>(null)
  const remoteProblem = state.remote?.problem

  useEffect(() => {
    if (remoteProblem && error?.text === remoteProblem) setError(null)
  }, [remoteProblem, error])

  const pageList = given && sameTarget(given.target, target) ? { list: given.list, loading: false, error: null } : null
  const info = pickTarget(state.targets, target)
  const compositions = useCompositions(open, info && !info.problem ? target : null, pageList)

  const latest = useRef({ state, initial, wanted })
  latest.current = { state, initial, wanted }

  useLayoutEffect(() => {
    if (!open) return
    const { state, initial, wanted } = latest.current
    const picked = initial ? initial.target : wanted
    setTarget(picked ? { engine: picked.engine, dir: picked.dir } : null)
    setName(initial?.name ?? state.defaultName)
    setNote(initial?.note ?? '')
    setSettings(initial?.settings ?? state.settings)
    setComposition(initial?.composition ?? '')
    setTouched(false)
    setError(null)
    setBusy(false)
  }, [open])

  useEffect(() => {
    if (!open || compositions.loading) return
    setComposition((current) =>
      current && (compositions.list.length === 0 || compositions.list.some((entry) => entry.id === current))
        ? current
        : defaultComposition(compositions.list),
    )
  }, [open, compositions.loading, compositions.list])

  useHostModal(open, (reason) => {
    if (reason === 'escape' || !busy) onOpenChange(false)
  })

  if (!info) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogPopup className="sm:max-w-lg" data-testid="render-dialog">
          <DialogHeader>
            <DialogTitle>{guard.changed}</DialogTitle>
          </DialogHeader>
          <DialogPanel data-testid="render-target-problem">
            {state.targets.length ? guard.changedBody : copy.noProject}
          </DialogPanel>
          <DialogFooter>
            <Button onClick={() => onOpenChange(false)}>{copy.cancel}</Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    )
  }
  const { engine, canChangeFps, problem: blocked } = info
  const size = compositions.list.find((entry) => entry.id === composition) ?? null
  const choices = resolutionChoices(engine, size)
  const resolution =
    settings.resolution !== null && (!size || choices.some((choice) => choice.value === settings.resolution))
      ? settings.resolution
      : null
  const droppedResolution = settings.resolution !== null && resolution === null
  const problem = nameProblem(name.trim(), state, target)
  const active = state.active
  const picker = compositionPicker(compositions, composition || defaultComposition(compositions.list))
  const listFailure = compositions.error ? failureOf(compositions.error) : null
  const failure = remoteProblem ? { text: remoteProblem, detail: null } : error
  const disabled = busy || Boolean(blocked || active || remoteProblem)
  const nativeSize = size ? `${size.width}×${size.height}` : null
  const set = (patch: Partial<RenderSettings>) => setSettings((current) => ({ ...current, ...patch }))

  const submit = async () => {
    setTouched(true)
    if (problem || disabled || !target) return
    setBusy(true)
    setError(null)
    try {
      const result = await startRender({
        ...target,
        composition: composition || defaultComposition(compositions.list),
        name: name.trim(),
        note,
        settings: { ...settings, resolution },
      })
      if (!result.ok) {
        setError({ text: result.error, detail: null })
        return
      }
      onOpenChange(false)
      onStarted?.(result.job)
    } catch (caught) {
      const failure = failureOf(caught)
      setError({ text: copy.failed(failure.text), detail: failure.detail })
    } finally {
      setBusy(false)
    }
  }

  const resolutionItems = [
    {
      value: DEFAULT,
      label: (
        <>
          {copy.original}
          {nativeSize ? ` · ${nativeSize}` : ''}
        </>
      ),
    },
    ...(size
      ? choices.map((choice) => ({
          value: String(choice.value),
          label: `${resolutionLabel(choice.value)} · ${choice.width}×${choice.height}`,
        }))
      : engine === 'remotion'
        ? RENDER_RESOLUTIONS.map((value) => ({
            value: String(value),
            label: copy.shortSide(resolutionLabel(value)),
          }))
        : []),
  ]
  const fpsItems = [
    { value: DEFAULT, label: copy.compositionFps(size ? ` · ${size.fps} fps` : '') },
    ...(canChangeFps ? RENDER_FPS.map((fps) => ({ value: String(fps), label: `${fps} fps` })) : []),
  ]
  const qualityItems = [
    {
      value: DEFAULT,
      label: ENGINE_QUALITY_DEFAULTS[engine],
    },
    ...RENDER_QUALITIES.map((quality) => ({
      value: quality,
      label: (
        <>
          {localized(RENDER_QUALITY_LABELS[quality])} <Muted>· {QUALITY_HINTS[quality]}</Muted>
        </>
      ),
    })),
  ]

  return (
    <Dialog open={open} onOpenChange={(next) => (!busy || next ? onOpenChange(next) : undefined)}>
      <DialogPopup className="sm:max-w-lg" data-testid="render-dialog">
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg">
              <MonitorPlay className="size-5 text-muted-foreground" />
              {copy.title(state.nextRound)}
            </DialogTitle>
          </DialogHeader>
          <DialogPanel className="flex flex-col gap-4">
            {blocked ? (
              <Alert variant="error">
                <CircleAlert />
                <AlertDescription data-testid="render-target-problem">{blocked}</AlertDescription>
              </Alert>
            ) : null}
            <Field>
              <FieldLabel>{copy.composition}</FieldLabel>
              {engine !== 'remotion' ? (
                <p className="text-sm" data-testid="render-composition">
                  {copy.rootComposition}
                  {size ? (
                    <Muted>
                      {' '}
                      · {size.width}×{size.height} · {size.fps} fps
                    </Muted>
                  ) : null}
                </p>
              ) : (
                <Select
                  disabled={picker.disabled}
                  value={composition || defaultComposition(compositions.list)}
                  onValueChange={(next) => {
                    if (typeof next === 'string') setComposition(next)
                  }}
                >
                  <SelectTrigger aria-label={copy.composition} data-testid="render-composition">
                    <span className="min-w-0 truncate font-medium">
                      {composition || defaultComposition(compositions.list)}
                    </span>
                    {compositions.loading ? <Spinner className="ml-auto size-3.5" /> : null}
                  </SelectTrigger>
                  <SelectPopup align="start" alignItemWithTrigger={false} className="min-w-56">
                    {picker.items.map((entry) => (
                      <SelectItem key={entry.id} value={entry.id}>
                        <span className="flex min-w-0 items-baseline gap-4">
                          <span className="min-w-0 truncate font-medium">{entry.id}</span>
                          {entry.meta ? (
                            <span className="ml-auto shrink-0 text-muted-foreground text-xs tabular-nums">
                              {entry.meta}
                            </span>
                          ) : null}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              )}
              {engine !== 'remotion' || !(compositions.loading || listFailure) ? null : (
                <FieldDescription>
                  {compositions.loading ? copy.loadingCompositions : copy.listFailed(listFailure?.text)}
                </FieldDescription>
              )}
              {compositions.loading ? null : <FailureDetail detail={listFailure?.detail ?? null} />}
            </Field>
            <Field invalid={touched && Boolean(problem)}>
              <FieldLabel>{copy.outName}</FieldLabel>
              <div className="flex w-full items-center gap-2">
                <Input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  onBlur={() => setTouched(true)}
                  spellCheck={false}
                  autoComplete="off"
                  aria-label={copy.outName}
                  data-testid="render-name"
                />
                <span className="shrink-0 text-muted-foreground text-sm">.mp4</span>
              </div>
              {touched && problem ? <FieldError match>{problem}</FieldError> : null}
            </Field>
            <Field>
              <FieldLabel>{copy.roundNote}</FieldLabel>
              <Textarea
                value={note}
                onChange={(event) => setNote(event.target.value.slice(0, RENDER_NOTE_LIMIT))}
                placeholder={copy.optional}
                className="*:min-h-[30px] max-sm:*:min-h-[34px]"
                aria-label={copy.roundNote}
                data-testid="render-note"
              />
            </Field>
            <fieldset
              className="grid min-w-0 grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2.5"
              data-testid="render-settings"
            >
              <legend className="mb-2 font-medium text-sm">{copy.settings}</legend>
              <SettingRow
                label={copy.resolution}
                note={droppedResolution ? copy.resolutionReset(resolutionLabel(settings.resolution as number)) : null}
              >
                <SettingSelect
                  label={copy.resolution}
                  value={resolution === null ? DEFAULT : String(resolution)}
                  items={resolutionItems}
                  onChange={(value) => set({ resolution: value === DEFAULT ? null : Number(value) })}
                  testId="render-resolution"
                />
              </SettingRow>
              <SettingRow label={copy.fps}>
                <Hint label={canChangeFps ? null : copy.noFps} className="w-full min-w-0">
                  <SettingSelect
                    label={copy.fps}
                    value={!canChangeFps || settings.fps === null ? DEFAULT : String(settings.fps)}
                    items={fpsItems}
                    disabled={!canChangeFps}
                    onChange={(value) => set({ fps: value === DEFAULT ? null : Number(value) })}
                    testId="render-fps"
                  />
                </Hint>
              </SettingRow>
              <SettingRow label={copy.quality}>
                <SettingSelect
                  label={copy.quality}
                  value={settings.quality ?? DEFAULT}
                  items={qualityItems}
                  onChange={(value) => set({ quality: value === DEFAULT ? null : (value as RenderQuality) })}
                  testId="render-quality"
                />
              </SettingRow>
              <SettingRow label={copy.loudness}>
                <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:flex-nowrap">
                  <SettingSelect
                    label={copy.loudness}
                    value={settings.loudness === null ? DEFAULT : 'normalize'}
                    items={[
                      {
                        value: DEFAULT,
                        label: copy.off,
                      },
                      { value: 'normalize', label: copy.normalize },
                    ]}
                    onChange={(value) => set({ loudness: value === DEFAULT ? null : LOUDNESS_SUGGESTED })}
                    testId="render-loudness"
                  />
                  {settings.loudness !== null ? (
                    <>
                      <NumberField
                        className="w-24 shrink-0"
                        value={settings.loudness}
                        min={LOUDNESS_MIN}
                        max={LOUDNESS_MAX}
                        step={0.5}
                        format={{ maximumFractionDigits: 1 }}
                        onValueChange={(next) => set({ loudness: next ?? LOUDNESS_SUGGESTED })}
                      >
                        <NumberFieldGroup>
                          <NumberFieldInput aria-label={copy.loudnessLufs} data-testid="render-lufs" />
                        </NumberFieldGroup>
                      </NumberField>
                      <span className="shrink-0 text-muted-foreground text-sm">LUFS</span>
                    </>
                  ) : null}
                </div>
              </SettingRow>
            </fieldset>
            {!state.remote && !state.library ? (
              <p className="flex items-start gap-1.5 text-warning-foreground text-sm">
                <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                {renders.noAssets}
              </p>
            ) : null}
            {state.lastDone?.changed === false &&
            state.lastDone.engine === target?.engine &&
            state.lastDone.dir === target?.dir ? (
              <p className="text-muted-foreground text-xs">{copy.unchanged}</p>
            ) : null}
            {active ? (
              <Alert variant="warning">
                <CircleAlert />
                <AlertDescription>{copy.busy(active.name)}</AlertDescription>
              </Alert>
            ) : null}
            {failure ? (
              <Alert variant="error">
                <CircleAlert />
                <AlertDescription className="text-foreground" data-testid="render-start-error">
                  {failure.text}
                  <FailureDetail detail={failure.detail} />
                </AlertDescription>
              </Alert>
            ) : null}
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
              {copy.cancel}
            </Button>
            <Button type="submit" disabled={disabled} data-testid="render-start">
              {busy ? <Spinner /> : <MonitorPlay />}
              {copy.start}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  )
}
