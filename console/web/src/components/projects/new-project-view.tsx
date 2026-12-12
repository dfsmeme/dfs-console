import { copyOf, ENGINE_NAMES, type Engine } from '@dfs/contracts'
import { ErrorText } from '@dfs/ui/components/error-text'
import { Alert, AlertDescription, AlertTitle } from '@dfs/ui/components/ui/alert'
import { Button } from '@dfs/ui/components/ui/button'
import { CommandFooter } from '@dfs/ui/components/ui/command'
import { Field, FieldDescription, FieldLabel } from '@dfs/ui/components/ui/field'
import { Input } from '@dfs/ui/components/ui/input'
import { Label } from '@dfs/ui/components/ui/label'
import { Radio, RadioGroup } from '@dfs/ui/components/ui/radio-group'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { Check, Circle, CircleX, TriangleAlert } from 'lucide-react'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { creationRows, type StepRow } from '@/lib/creation'
import { useConsoleEvents } from '@/lib/events'
import { createProject, newProjectInfo, retryCreation } from '@/lib/projects'
import { Link } from '@/lib/router'
import type { CreateProjectResponse, CreationStep, NewProjectInfo } from '../../../../shared/api'
import { tildePath } from '../../../../shared/home-path'
import { NEW_PROJECT_ENGINES, numberProblem, slugProblem, suggestSlug } from '../../../../shared/new-project'
import { newProjectViewCopy } from '../../copy/components/projects/new-project-view'
import { useCopy } from '../../lib/language'
import { PaletteHeader, PalettePanel } from './palette'

const soleEngine = NEW_PROJECT_ENGINES.length === 1 ? (NEW_PROJECT_ENGINES[0] ?? null) : null

const ENGINE_OPTION =
  'flex min-w-0 font-normal cursor-pointer items-start gap-2.5 rounded-lg border bg-background px-2.5 py-2 transition-colors hover:bg-accent/50 has-data-checked:border-info/48 has-data-checked:bg-info/4 has-disabled:cursor-not-allowed has-disabled:opacity-64'

function formDescription(dir: string | null, name: string | null, infoError: string | null) {
  if (!dir) return infoError ?? copyOf(newProjectViewCopy).loading
  return name ? `${dir}/${name}` : `${dir}/`
}

interface Failure {
  text: string
  cleanup: string | null
  retry: string | null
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

export function NewProjectView({
  home,
  onBack,
  onClose,
  onCreated,
}: {
  home: string | null
  onBack: () => void
  onClose: () => void
  onCreated: (projectId: string) => void
}) {
  const copy = useCopy(newProjectViewCopy)

  const [info, setInfo] = useState<NewProjectInfo | null>(null)
  const [infoError, setInfoError] = useState<string | null>(null)
  const [slug, setSlug] = useState('')
  const [number, setNumber] = useState('')
  const [title, setTitle] = useState('')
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
        setNumber((current) => current || next.nextNumber)
        setEngine((current) => current ?? next.lastEngine ?? soleEngine)
      })
      .catch((e: Error) => setInfoError(e.message))
  }, [])

  const dir = info ? tildePath(info.dir, home) : null
  const name = `${number || '___'}_${slug || copy.slug}`
  const problem = info?.problem ?? null
  const slugError = slugProblem(slug)
  const slugSuggestion = slugError ? suggestSlug(slug) : null
  const numberError = numberProblem(number)
  const locked = submitting || Boolean(error?.retry)
  const canSubmit = Boolean(
    info && !problem && slug.trim() && number.trim() && engine && !slugError && !numberError && !locked,
  )

  const settle = (request: Promise<CreateProjectResponse>) => {
    setSubmitting(true)
    setError(null)
    request
      .then((response) => {
        if (response.ok) {
          onCreated(response.id)
          return
        }
        setError({ text: response.error, cleanup: response.cleanup, retry: response.retry })
        if (response.step) setProgress((current) => (current ? { ...current, step: response.step, line: null } : null))
        else setProgress(null)
        setSubmitting(false)
      })
      .catch((e: Error) => {
        setError({ text: e.message, cleanup: null, retry: null })
        setSubmitting(false)
      })
  }

  const submit = () => {
    if (!canSubmit || !engine) return
    const trimmed = { number: number.trim(), slug: slug.trim() }
    setProgress({ name: `${trimmed.number}_${trimmed.slug}`, engine, step: null, line: null })
    settle(createProject({ ...trimmed, title: title.trim() || undefined, engine }))
  }

  const retry = () => {
    const name = error?.retry
    if (!name || submitting) return
    setProgress((current) => (current ? { ...current, step: null, line: null } : current))
    settle(retryCreation({ name }))
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter') {
      event.preventDefault()
      submit()
    }
  }

  return (
    <>
      <PaletteHeader
        title={copy.newProject}
        description={formDescription(dir, slugError || numberError ? null : name, infoError)}
        onBack={onBack}
      />
      <PalettePanel panelClassName="mt-2" className="flex flex-col gap-5 p-4">
        {problem ? (
          <Alert variant="warning">
            <TriangleAlert />
            <AlertTitle className="font-normal">
              {info?.problemInSettings ? (
                <>
                  {problem}
                  {copy.colon}
                  <Link to="/settings/general" className="font-medium underline underline-offset-2">
                    {copy.goSettings}
                  </Link>
                </>
              ) : (
                problem
              )}
            </AlertTitle>
          </Alert>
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
          <FieldLabel>{copy.number}</FieldLabel>
          <Input
            id="new-project-number"
            value={number}
            disabled={locked}
            aria-invalid={numberError ? true : undefined}
            inputMode="numeric"
            maxLength={3}
            placeholder="003"
            className="w-24 font-mono"
            onChange={(event) => {
              setNumber(event.currentTarget.value)
              setError(null)
            }}
            onKeyDown={onKeyDown}
          />
          {numberError ? (
            <FieldDescription className="text-destructive-foreground">{numberError}</FieldDescription>
          ) : null}
        </Field>
        <Field>
          <FieldLabel>{copy.title}</FieldLabel>
          <Input
            id="new-project-title"
            value={title}
            disabled={locked}
            maxLength={100}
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
          <FieldDescription>{copy.noChange}</FieldDescription>
        </Field>
        {progress && (submitting || error?.retry) ? <CreationSteps progress={progress} failed={!submitting} /> : null}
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
        <Button variant="outline" disabled={submitting} onClick={onClose}>
          {error?.retry ? copy.close : copy.cancel}
        </Button>
        {error?.retry ? (
          <Button onClick={retry} data-new-project-retry>
            {copy.retry}
          </Button>
        ) : (
          <Button disabled={!canSubmit} loading={submitting} onClick={submit} data-new-project-submit>
            {submitting ? copy.creating : copy.create}
          </Button>
        )}
      </CommandFooter>
    </>
  )
}
