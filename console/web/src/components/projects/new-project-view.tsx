import { copyOf, ENGINE_NAMES, type Engine, ProjectId, withTrailingSeparator } from '@dfs/contracts'
import { ErrorText } from '@dfs/ui/components/error-text'
import { Alert, AlertDescription, AlertTitle } from '@dfs/ui/components/ui/alert'
import { Button } from '@dfs/ui/components/ui/button'
import { CommandFooter } from '@dfs/ui/components/ui/command'
import { Field, FieldDescription, FieldLabel } from '@dfs/ui/components/ui/field'
import { Input } from '@dfs/ui/components/ui/input'
import { Label } from '@dfs/ui/components/ui/label'
import { Radio, RadioGroup } from '@dfs/ui/components/ui/radio-group'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import type { DeviceSelection } from '@dfs/ui/lib/asset-scan'
import { Check, Circle, CircleX, TriangleAlert } from 'lucide-react'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { ApiError, BAD_RESPONSE } from '@/lib/api'
import { creationRows, type StepRow } from '@/lib/creation'
import { useConsoleEvents } from '@/lib/events'
import { createProject, newProjectInfo, retryCreation } from '@/lib/projects'
import { Link } from '@/lib/router'
import type { CreateProjectResponse, CreationStep, NewProjectInfo, RetryCreationBody } from '../../../../shared/api'
import { newProjectCopy } from '../../../../shared/copy/new-project'
import { platformOfHome, tildePath } from '../../../../shared/home-path'
import { NEW_PROJECT_ENGINES, slugProblem, suggestSlug, TITLE_LIMIT } from '../../../../shared/new-project'
import { newProjectViewCopy } from '../../copy/components/projects/new-project-view'
import { projectAssetsCopy } from '../../copy/components/projects/project-assets'
import { useCopy } from '../../lib/language'
import { PaletteHeader, PalettePanel } from './palette'
import { ProjectDrop, useProjectAssets } from './project-assets'

const soleEngine = NEW_PROJECT_ENGINES.length === 1 ? (NEW_PROJECT_ENGINES[0] ?? null) : null

const ENGINE_OPTION =
  'flex min-w-0 font-normal cursor-pointer items-start gap-2.5 rounded-lg border bg-background px-2.5 py-2 transition-colors hover:bg-accent/50 has-data-checked:border-info/48 has-data-checked:bg-info/4 has-disabled:cursor-not-allowed has-disabled:opacity-64'

function formDescription(dir: string | null, name: string | null, infoError: string | null) {
  if (!dir) return infoError ?? copyOf(newProjectViewCopy).loading
  return dir + (name ?? '')
}

interface Failure {
  text: string
  cleanup: string | null
  retry: RetryCreationBody | null
}

interface Progress {
  name: string
  engine: Engine
  step: CreationStep | null
  line: string | null
}

function StepIcon({ state }: { state: StepRow['state'] }) {
  if (state === 'done') return <Check className="size-4 text-success-foreground" />
  if (state === 'running') return <Spinner className="size-4 text-muted-foreground" />
  if (state === 'failed') return <CircleX className="size-4 text-destructive-foreground" />
  return <Circle className="size-4 text-muted-foreground/48" />
}

function CreationSteps({ progress, failed }: { progress: Progress; failed: boolean }) {
  return (
    <ol className="flex flex-col gap-1.5 text-sm" data-creation-steps>
      {creationRows(progress.engine, progress.step, failed).map((row) => (
        <li key={row.step} className="flex min-w-0 flex-col gap-0.5" data-state={row.state}>
          <span className="flex min-w-0 items-center gap-2">
            <StepIcon state={row.state} />
            <span className={row.state === 'waiting' ? 'text-muted-foreground' : undefined}>{row.label}</span>
          </span>
          {row.state === 'running' && progress.line ? (
            <span className="truncate ps-6 font-mono text-muted-foreground text-xs" title={progress.line}>
              {progress.line}
            </span>
          ) : null}
        </li>
      ))}
    </ol>
  )
}

function RequiredMark() {
  return (
    <span className="-ms-1 text-destructive-foreground" aria-hidden="true">
      *
    </span>
  )
}

export function ProjectsDirProblem({
  problem,
  inSettings,
  onLeave,
}: {
  problem: string
  inSettings: boolean
  onLeave: () => void
}) {
  const copy = useCopy(newProjectViewCopy)

  return (
    <Alert variant="warning">
      <TriangleAlert />
      <AlertTitle className="font-normal">
        {inSettings ? (
          <>
            {problem}
            {copy.colon}
            <Link
              to="/settings/storage"
              className="font-medium underline underline-offset-2"
              onClick={(event) => {
                if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return
                onLeave()
              }}
            >
              {copy.goSettings}
            </Link>
          </>
        ) : (
          problem
        )}
      </AlertTitle>
    </Alert>
  )
}

export function NewProjectView({
  home,
  dropped,
  busy,
  withAssets = true,
  onBack,
  onClose,
  onCreated,
}: {
  home: string | null
  dropped?: Promise<DeviceSelection>
  busy: { current: boolean }
  withAssets?: boolean
  onBack: () => void
  onClose: () => void
  onCreated: (projectId: string) => void
}) {
  const copy = useCopy(newProjectViewCopy)

  const [info, setInfo] = useState<NewProjectInfo | null>(null)
  const [infoError, setInfoError] = useState<string | null>(null)
  const [slug, setSlug] = useState('')
  const [title, setTitle] = useState('')
  const assetsCopy = useCopy(projectAssetsCopy)
  const assets = useProjectAssets(home, dropped, (folder) => {
    setSlug((current) => current || suggestSlug(folder) || folder)
    setTitle((current) => current || folder.slice(0, TITLE_LIMIT))
  })
  const [created, setCreated] = useState<string | null>(null)
  const [engine, setEngine] = useState<Engine | null>(soleEngine)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<Failure | null>(null)
  const [progress, setProgress] = useState<Progress | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const errorRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: 'nearest' })
  }, [error])

  useConsoleEvents((event) => {
    if (event.type !== 'creation') return
    const { name: creating, engine: used, step, line } = event.creation
    setProgress((current) => (current?.name === creating ? { name: creating, engine: used, step, line } : current))
  })

  useEffect(() => {
    newProjectInfo()
      .then((next) => {
        setInfo(next)
        setEngine((current) => current ?? next.lastEngine ?? soleEngine)
      })
      .catch((e: Error) => setInfoError(e.message))
  }, [])

  const dir = info ? withTrailingSeparator(tildePath(info.dir, home), platformOfHome(home)) : null
  const name = slug.trim()
  const problem = info?.problem ?? null
  const slugError = slugProblem(slug)
  const slugSuggestion = slugError ? suggestSlug(slug) : null
  const locked = submitting || Boolean(error?.retry) || !!created
  const canSubmit = Boolean(info && !problem && name && engine && !slugError && !locked && !assets.blocked)

  const working = (value: boolean) => {
    busy.current = value
    setSubmitting(value)
  }
  const link = async (id: string) => {
    setCreated(id)
    working(true)
    setError(null)
    try {
      await assets.submit(id)
      working(false)
      onCreated(id)
    } catch (e) {
      setError({ text: assetsCopy.failed, cleanup: (e as Error).message, retry: null })
      working(false)
    }
  }
  const settle = (request: Promise<CreateProjectResponse>) => {
    working(true)
    setError(null)
    request
      .then((response) => {
        if (!response) throw new ApiError(0, BAD_RESPONSE())
        const id = response.ok ? response.id : response.retryId
        const folder = response.ok ? response.name : response.retry
        if (
          (response.ok || folder) &&
          (folder !== name || !ProjectId.safeParse(id).success || (error?.retry && error.retry.id !== id))
        ) {
          setError({ text: copyOf(newProjectCopy).unverified, cleanup: null, retry: null })
          setProgress(null)
          working(false)
          return
        }
        if (response.ok) {
          void link(response.id)
          return
        }
        const retry = response.retry && id ? { dir: info?.dir, name, id, recover: response.running } : null
        setError({ text: response.error, cleanup: response.cleanup, retry })
        if (response.step) setProgress((current) => (current ? { ...current, step: response.step, line: null } : null))
        else setProgress(null)
        working(false)
      })
      .catch((e: Error) => {
        const rejected = e instanceof ApiError && e.status > 0
        const retry = !rejected && error?.retry ? { ...error.retry, recover: true } : null
        setError({ text: e.message, cleanup: null, retry })
        working(false)
      })
  }

  const submit = () => {
    if (busy.current || !canSubmit || !engine) return
    setProgress({ name, engine, step: null, line: null })
    settle(createProject({ dir: info?.dir, slug: name, title: title.trim() || undefined, engine }))
  }

  const retry = () => {
    if (busy.current) return
    if (created) {
      void link(created)
      return
    }
    if (!error?.retry) return
    setProgress((current) => (current ? { ...current, step: null, line: null } : current))
    settle(retryCreation(error.retry))
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter') {
      event.preventDefault()
      submit()
    }
  }

  return (
    <ProjectDrop onDrop={withAssets && !locked && !assets.reading ? assets.read : undefined}>
      <PaletteHeader
        title={copy.newProject}
        description={formDescription(dir, slugError ? null : name || copy.slug, infoError)}
        onBack={locked ? undefined : onBack}
      />
      <PalettePanel panelClassName="mt-2" className="flex flex-col gap-5 p-4">
        {problem ? (
          <ProjectsDirProblem problem={problem} inSettings={info?.problemInSettings === true} onLeave={onClose} />
        ) : null}
        <Field>
          <FieldLabel>
            {copy.slug}
            <RequiredMark />
          </FieldLabel>
          <Input
            ref={inputRef}
            id="new-project-slug"
            autoFocus
            value={slug}
            disabled={locked}
            aria-required="true"
            aria-invalid={slugError ? true : undefined}
            placeholder="ai_meeting"
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            className="font-mono"
            onChange={(event) => {
              setSlug(event.currentTarget.value)
              setError(null)
            }}
            onKeyDown={onKeyDown}
          />
          {slugError ? (
            <FieldDescription className="text-destructive-foreground">
              {slugError}
              {slugSuggestion ? (
                <>
                  {' · '}
                  <button
                    type="button"
                    className="cursor-pointer font-medium text-foreground underline underline-offset-2"
                    onClick={() => {
                      setSlug(slugSuggestion)
                      setError(null)
                      inputRef.current?.focus()
                    }}
                  >
                    {copy.changeTo} {slugSuggestion}
                  </button>
                </>
              ) : null}
            </FieldDescription>
          ) : null}
        </Field>
        <Field>
          <FieldLabel>{copy.title}</FieldLabel>
          <Input
            id="new-project-title"
            value={title}
            disabled={locked}
            maxLength={TITLE_LIMIT}
            onChange={(event) => {
              setTitle(event.currentTarget.value)
              setError(null)
            }}
            onKeyDown={onKeyDown}
          />
        </Field>
        <Field>
          <FieldLabel>
            {copy.engine}
            <RequiredMark />
          </FieldLabel>
          <RadioGroup
            aria-label={copy.engine}
            aria-required="true"
            className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2"
            value={engine}
            disabled={locked}
            onValueChange={(value) => {
              setEngine(value as Engine)
              setError(null)
            }}
          >
            {NEW_PROJECT_ENGINES.map((choice) => (
              <Label key={choice} className={ENGINE_OPTION} data-engine-option={choice}>
                <Radio className="mt-0.5" value={choice} />
                <span className="font-medium">{ENGINE_NAMES[choice]}</span>
              </Label>
            ))}
          </RadioGroup>
          <FieldDescription>{copy.changeEngine}</FieldDescription>
        </Field>
        {withAssets && !created ? <div inert={locked}>{assets.content}</div> : null}
        {!created && progress && (submitting || error?.retry) ? (
          <CreationSteps progress={progress} failed={!submitting} />
        ) : null}
        {error ? (
          <Alert ref={errorRef} variant="error" data-new-project-error>
            <CircleX />
            <AlertTitle className="font-normal">
              <ErrorText text={error.text} />
            </AlertTitle>
            {error.cleanup ? <AlertDescription>{error.cleanup}</AlertDescription> : null}
          </Alert>
        ) : null}
      </PalettePanel>
      <CommandFooter className="justify-end">
        <Button variant="outline" disabled={submitting} onClick={created ? () => onCreated(created) : onClose}>
          {created || error?.retry ? copy.close : copy.cancel}
        </Button>
        {created ? (
          <Button disabled={submitting} loading={submitting} onClick={retry} data-retry-assets>
            {submitting ? assetsCopy.linking : copy.retry}
          </Button>
        ) : error?.retry ? (
          <Button onClick={retry} data-new-project-retry>
            {copy.retry}
          </Button>
        ) : (
          <Button disabled={!canSubmit} loading={submitting} onClick={submit} data-new-project-submit>
            {submitting ? copy.creating : copy.create}
          </Button>
        )}
      </CommandFooter>
    </ProjectDrop>
  )
}
