import { Button } from '@dfs/ui/components/ui/button'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@dfs/ui/components/ui/collapsible'
import { Input } from '@dfs/ui/components/ui/input'
import { Textarea } from '@dfs/ui/components/ui/textarea'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { Check, ChevronRight, Copy, Pencil, Trash2 } from 'lucide-react'
import { useId, useState } from 'react'
import { useArmed } from '@/lib/use-armed'
import { captionText, IdeaText, type PublishIdea, type PublishingView, tagsText } from '../../../shared/publishing'
import { publishingCopy } from '../copy/publishing/publishing'
import type { PublishingApi } from './api'

export function ideaFromForm(title: string, body: string, tags: string) {
  const parsed = IdeaText.safeParse({ title, copy: body, tags: tags.split(/[\s,\uff0c\u3001]+/).filter(Boolean) })
  return parsed.success ? parsed.data : null
}

function IdeaForm({ idea, api, onDone }: { idea: PublishIdea; api: PublishingApi; onDone: () => void }) {
  const copy = useCopy(publishingCopy)
  const id = useId()
  const [title, setTitle] = useState(idea.title)
  const [body, setBody] = useState(idea.copy)
  const [tags, setTags] = useState(tagsText(idea.tags))
  const [bad, setBad] = useState(false)
  const [busy, setBusy] = useState(false)
  const save = async () => {
    const text = ideaFromForm(title, body, tags)
    setBad(!text)
    if (!text) return
    setBusy(true)
    const saved = await api.change({ type: 'edit-idea', id: idea.id, text })
    setBusy(false)
    if (saved) onDone()
  }
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <label className="text-muted-foreground text-xs" htmlFor={`${id}-title`}>
        {copy.title}
      </label>
      <Input id={`${id}-title`} value={title} onChange={(event) => setTitle(event.target.value)} />
      <label className="text-muted-foreground text-xs" htmlFor={`${id}-body`}>
        {copy.body}
      </label>
      <Textarea id={`${id}-body`} value={body} onChange={(event) => setBody(event.target.value)} />
      <label className="text-muted-foreground text-xs" htmlFor={`${id}-tags`}>
        {copy.tags}
      </label>
      <Input
        id={`${id}-tags`}
        value={tags}
        placeholder={copy.tagsHint}
        onChange={(event) => setTags(event.target.value)}
      />
      {bad ? <p className="text-destructive-foreground text-xs">{copy.badIdea}</p> : null}
      <div className="flex gap-1.5">
        <Button type="submit" size="sm" disabled={busy}>
          {copy.save}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onDone}>
          {copy.cancel}
        </Button>
      </div>
    </form>
  )
}

function IdeaRow({
  idea,
  index,
  picked,
  initialOpen,
  api,
}: {
  idea: PublishIdea
  index: number
  picked: boolean
  initialOpen: boolean
  api: PublishingApi
}) {
  const copy = useCopy(publishingCopy)
  const [open, setOpen] = useState(initialOpen)
  const [editing, setEditing] = useState(false)
  const [copied, setCopied] = useState<'title' | 'caption' | 'failed' | null>(null)
  const confirm = useArmed()
  const copyText = (part: 'title' | 'caption') =>
    navigator.clipboard
      .writeText(part === 'title' ? idea.title : captionText(idea))
      .then(() => setCopied(part))
      .catch(() => setCopied('failed'))
      .finally(() => setTimeout(() => setCopied(null), 2500))
  const remove = () => {
    if (!confirm.armed) return confirm.arm()
    confirm.disarm()
    void api.change({ type: 'delete-idea', id: idea.id })
  }
  return (
    <li data-testid="publish-idea" data-picked={picked}>
      <Collapsible open={open} onOpenChange={setOpen} className={cn('px-2', picked && 'bg-muted/55')}>
        <div className="flex items-center gap-2 py-2">
          <CollapsibleTrigger className="group flex flex-1 min-w-0 cursor-pointer items-start gap-2 rounded-sm py-1 text-start text-sm font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
            <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground group-aria-expanded:rotate-90" />
            <span className="font-mono tabular-nums text-muted-foreground">{String(index + 1).padStart(2, '0')}</span>
            <span className="min-w-0 break-words">{idea.title}</span>
          </CollapsibleTrigger>
          <Button
            variant={picked ? 'default' : 'outline'}
            size="xs"
            aria-pressed={picked}
            onClick={() => void api.change({ type: 'pick-idea', id: picked ? null : idea.id })}
          >
            {picked ? <Check /> : null}
            {picked ? copy.picked : copy.pick}
          </Button>
        </div>
        <CollapsiblePanel keepMounted>
          <div className="flex flex-col gap-2 pb-3 @[32rem]/options:ps-12">
            {editing ? (
              <IdeaForm idea={idea} api={api} onDone={() => setEditing(false)} />
            ) : (
              <>
                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{idea.copy}</p>
                <p className="break-words text-muted-foreground text-xs">{tagsText(idea.tags)}</p>
                <div className="flex flex-wrap items-center gap-1">
                  {(['title', 'caption'] as const).map((part) => (
                    <Button key={part} variant="outline" size="xs" onClick={() => void copyText(part)}>
                      {copied === part ? <Check /> : <Copy />}
                      {copied === part ? copy.copied : part === 'title' ? copy.copyTitle : copy.copyCaption}
                    </Button>
                  ))}
                  <Button variant="ghost" size="xs" onClick={() => setEditing(true)}>
                    <Pencil />
                    {copy.edit}
                  </Button>
                  <Button variant={confirm.armed ? 'destructive' : 'ghost'} size="xs" onClick={remove}>
                    <Trash2 />
                    {confirm.armed ? confirm.label(copy.remove) : copy.remove}
                  </Button>
                </div>
                {copied === 'failed' ? <p className="text-destructive-foreground text-xs">{copy.copyFailed}</p> : null}
              </>
            )}
          </div>
        </CollapsiblePanel>
      </Collapsible>
    </li>
  )
}

export function Ideas({ view, api }: { view: PublishingView; api: PublishingApi }) {
  const copy = useCopy(publishingCopy)
  if (!view.ideas.length) return <p className="text-muted-foreground text-xs">{copy.noIdeas}</p>
  return (
    <ul className="@container/options -mx-2 divide-y">
      {view.ideas.map((idea, index) => (
        <IdeaRow
          index={index}
          initialOpen={view.picked ? idea.id === view.picked : index === 0}
          key={idea.id}
          idea={idea}
          picked={idea.id === view.picked}
          api={api}
        />
      ))}
    </ul>
  )
}
