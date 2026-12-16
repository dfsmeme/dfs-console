import { localized, STYLE_NAME_LIMIT } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { Field, FieldDescription, FieldLabel } from '@dfs/ui/components/ui/field'
import { Input } from '@dfs/ui/components/ui/input'
import { ScrollArea } from '@dfs/ui/components/ui/scroll-area'
import { Switch } from '@dfs/ui/components/ui/switch'
import { Textarea } from '@dfs/ui/components/ui/textarea'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCopy } from '@dfs/ui/lib/language'
import { useEffect, useState } from 'react'
import { createStyle, saveCover } from '@/lib/api'
import { navigate, styleView } from '@/lib/view-state'
import type { NewStyleBody } from '../../../shared/api'
import { FIXED_SECTIONS } from '../../../shared/sections'
import { newPageCopy } from '../copy/library/new-page'
import { CoverField, fileProblem } from './cover-field'
import { DetailBar } from './detail-bar'
import { nameProblem, sectionProblem } from './draft'
import { ErrorAlert } from './error-alert'
import { keptKey, keptOf, useUnsaved } from './use-unsaved'

const LOOK = FIXED_SECTIONS.find((section) => section.id === 'look')

function canCreate(draft: NewStyleBody) {
  return Boolean(draft.name.trim() && !nameProblem(draft.name) && !sectionProblem(draft.look))
}

function useObjectUrl(file: File | null) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!file) return setUrl(null)
    const next = URL.createObjectURL(file)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [file])
  return url
}

export const NEW_KEPT = keptKey('new')

export function NewPage() {
  const copy = useCopy(newPageCopy)

  const [draft, setDraft] = useState<NewStyleBody>(
    () => keptOf<NewStyleBody>(NEW_KEPT) ?? { name: '', look: '', brand: false },
  )
  const [file, setFile] = useState<File | null>(null)
  const [coverError, setCoverError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const url = useObjectUrl(file)
  const dirty = Boolean(draft.name.trim() || draft.look.trim() || draft.brand || file)
  useUnsaved(dirty, { key: NEW_KEPT, value: draft })

  const coverFailure = async (id: string, version: number) => {
    if (!file) return null
    try {
      const saved = await saveCover(id, file, version)
      return saved.ok ? null : saved.error
    } catch (caught) {
      return (caught as Error).message
    }
  }

  const create = async () => {
    setBusy(true)
    setError(null)
    try {
      const made = await createStyle({ name: draft.name.trim(), look: draft.look.trim(), brand: draft.brand })
      if (!made.ok) return setError(made.error)
      const { id, name, version } = made.style
      const failure = await coverFailure(id, version)
      if (failure) toastManager.add({ type: 'error', title: copy.coverFailed, description: failure })
      else toastManager.add({ type: 'success', title: copy.created, description: name })
      void navigate(styleView(id), { replace: true, force: true })
    } catch (caught) {
      setError((caught as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const lookProblem = sectionProblem(draft.look)
  const namedProblem = nameProblem(draft.name)
  return (
    <div className="flex h-svh min-h-0 flex-col bg-background">
      <DetailBar title={copy.title} dirty={dirty}>
        <Button size="sm" loading={busy} disabled={!canCreate(draft)} onClick={() => void create()} data-create>
          {copy.create}
        </Button>
      </DetailBar>
      <ScrollArea className="min-h-0 flex-1">
        <div className="flex max-w-300 flex-col gap-4 p-4">
          <ErrorAlert text={error} />
          <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 min-[52rem]:grid-cols-[20rem_minmax(0,1fr)]">
            <CoverField
              url={url}
              busy={false}
              readOnly={busy}
              error={coverError}
              onPick={(next) => {
                const problem = fileProblem(next)
                setCoverError(problem)
                if (!problem) setFile(next)
              }}
              onDrop={() => setFile(null)}
            />
            <div className="flex min-w-0 flex-col gap-4">
              <Field className="items-stretch">
                <FieldLabel>{copy.name}</FieldLabel>
                <Input
                  value={draft.name}
                  readOnly={busy}
                  maxLength={STYLE_NAME_LIMIT}
                  autoComplete="off"
                  onChange={(event) => setDraft({ ...draft, name: event.currentTarget.value })}
                  data-style-name
                />
                {namedProblem ? (
                  <FieldDescription className="text-destructive-foreground">{namedProblem}</FieldDescription>
                ) : null}
              </Field>
              <Field>
                <FieldLabel>
                  <Switch
                    checked={draft.brand}
                    disabled={busy}
                    onCheckedChange={(brand) => setDraft({ ...draft, brand })}
                    data-style-brand
                  />
                  {copy.brand}
                </FieldLabel>
              </Field>
              <Field className="items-stretch">
                <FieldLabel>{localized(LOOK?.name)}</FieldLabel>
                <Textarea
                  value={draft.look}
                  readOnly={busy}
                  placeholder={LOOK?.summary ? localized(LOOK?.summary) : undefined}
                  aria-invalid={lookProblem ? true : undefined}
                  className="[&_textarea]:min-h-40 [&_textarea]:resize-none [&_textarea]:leading-6"
                  onChange={(event) => setDraft({ ...draft, look: event.currentTarget.value })}
                  data-section-text="look"
                />
                {lookProblem ? (
                  <FieldDescription className="text-destructive-foreground">{lookProblem}</FieldDescription>
                ) : null}
              </Field>
            </div>
          </div>
        </div>
      </ScrollArea>
    </div>
  )
}
