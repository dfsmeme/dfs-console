import { Button } from '@dfs/ui/components/ui/button'
import { Field, FieldDescription, FieldLabel } from '@dfs/ui/components/ui/field'
import { Input } from '@dfs/ui/components/ui/input'
import { useCopy } from '@dfs/ui/lib/language'
import { type FormEvent, useState } from 'react'
import { slugProblem, suggestSlug, TITLE_LIMIT } from '../../../shared/new-project'
import { codexPageCopy } from '../copy/codex/page'
import { reasonOf } from './data'

export function NewProject({
  onCreate,
  onCancel,
}: {
  onCreate: (slug: string, title: string) => Promise<void>
  onCancel: () => void
}) {
  const copy = useCopy(codexPageCopy)
  const [slug, setSlug] = useState('')
  const [title, setTitle] = useState('')
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const problem = slugProblem(slug)
  const suggestion = problem ? suggestSlug(slug) : null

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (working || problem || !slug.trim()) return
    setWorking(true)
    setError(null)
    try {
      await onCreate(slug.trim(), title.trim())
      onCancel()
    } catch (failure) {
      setError(reasonOf(failure))
    }
    setWorking(false)
  }

  return (
    <form
      className="flex w-full max-w-md flex-col gap-4 overflow-y-auto p-4"
      aria-label={copy.newProject}
      onSubmit={submit}
    >
      <Field>
        <FieldLabel>{copy.slug}</FieldLabel>
        <Input
          autoFocus
          value={slug}
          disabled={working}
          aria-invalid={problem ? true : undefined}
          onChange={(event) => setSlug(event.target.value)}
        />
        {problem ? (
          <FieldDescription className="text-destructive-foreground">
            {problem}
            {suggestion ? (
              <Button size="xs" variant="link" type="button" onClick={() => setSlug(suggestion)}>
                {copy.changeTo} {suggestion}
              </Button>
            ) : null}
          </FieldDescription>
        ) : null}
      </Field>
      <Field>
        <FieldLabel>{copy.title}</FieldLabel>
        <Input
          value={title}
          maxLength={TITLE_LIMIT}
          disabled={working}
          onChange={(event) => setTitle(event.target.value)}
        />
      </Field>
      {error ? (
        <p className="wrap-break-word whitespace-pre-line text-destructive-foreground text-sm" role="alert">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" loading={working} disabled={!slug.trim() || !!problem}>
          {copy.create}
        </Button>
        <Button type="button" variant="ghost" disabled={working} onClick={onCancel}>
          {copy.cancel}
        </Button>
      </div>
    </form>
  )
}
