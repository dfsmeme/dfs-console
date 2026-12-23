import { localized } from '@dfs/contracts'
import { BusyButton } from '@dfs/ui/components/busy-button'
import { Field, FieldDescription, FieldLabel } from '@dfs/ui/components/ui/field'
import { ScrollArea } from '@dfs/ui/components/ui/scroll-area'
import { Textarea } from '@dfs/ui/components/ui/textarea'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCopy } from '@dfs/ui/lib/language'
import { useEffect, useRef, useState } from 'react'
import { createStyle, saveCover } from '@/lib/api'
import { navigate, styleView } from '@/lib/view-state'
import type { NewStyleBody } from '../../../shared/api'
import { FIXED_SECTIONS } from '../../../shared/sections'
import { newPageCopy } from '../copy/library/new-page'
import { fileProblem } from './cover-field'
import { DetailBar } from './detail-bar'
import { nameProblem, sectionProblem } from './draft'
import { ErrorAlert } from './error-alert'
import { StyleHead } from './style-head'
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
  const name = useRef<HTMLInputElement>(null)
  useEffect(() => name.current?.focus(), [])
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
      const { id, version } = made.style
      const failure = await coverFailure(id, version)
      if (failure) toastManager.add({ type: 'error', title: copy.coverFailed, description: failure })
      else toastManager.add({ type: 'success', title: copy.created, description: made.style.name })
      void navigate(styleView(id), { replace: true, force: true })
    } catch (caught) {
      setError((caught as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const lookProblem = sectionProblem(draft.look)
  return (
    <div className="flex h-svh min-h-0 flex-col bg-background">
      <DetailBar title={copy.title} dirty={dirty}>
        <BusyButton size="sm" loading={busy} disabled={!canCreate(draft)} onClick={() => void create()} data-create>
          {copy.create}
        </BusyButton>
      </DetailBar>
      <ScrollArea className="min-h-0 flex-1">
        <div className="flex max-w-[47rem] flex-col gap-5 p-4">
          <ErrorAlert text={error} />
          <StyleHead
            value={draft}
            readOnly={busy}
            nameRef={name}
            onChange={(next) => setDraft({ ...draft, ...next })}
            cover={{
              url,
              busy: false,
              readOnly: busy,
              error: coverError,
              onPick: (next) => {
                const problem = fileProblem(next)
                setCoverError(problem)
                if (!problem) setFile(next)
              },
              onDrop: () => setFile(null),
            }}
          />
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
      </ScrollArea>
    </div>
  )
}
