import { copyOf } from '@dfs/contracts'
import { BoardDialog } from '@dfs/ui/components/board-dialog'
import { BusyButton } from '@dfs/ui/components/busy-button'
import { IconAction } from '@dfs/ui/components/icon-action'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Input } from '@dfs/ui/components/ui/input'
import { Switch } from '@dfs/ui/components/ui/switch'
import { useCopy } from '@dfs/ui/lib/language'
import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { SourceView } from '../../../shared/api'
import { leadsCopy } from '../copy/leads'
import { addSource, enableSources, removeSource } from '../lib/api'
import { dateTime } from '../lib/text'
import { useAction } from '../parts'

function stateOf(source: SourceView) {
  const copy = copyOf(leadsCopy)
  if (source.error) return copy.readFailed(source.error)
  return source.okAt ? copy.okAt(dateTime(source.okAt)) : copy.neverRead
}

export function SourcesDialog({
  open,
  onClose,
  sources,
  onChanged,
}: {
  open: boolean
  onClose: () => void
  sources: readonly SourceView[]
  onChanged: () => void
}) {
  const copy = useCopy(leadsCopy)
  const { busy, run } = useAction()
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const add = async () => {
    const added = await run('add', copy.addFailed, () => addSource(name, url))
    if (!added) return
    setName('')
    setUrl('')
    onChanged()
  }
  return (
    <BoardDialog open={open} onClose={onClose} title={copy.sourcesTitle} testId="sources-dialog">
      <ul className="flex flex-col divide-y">
        {sources.map((source) => (
          <li key={source.id} className="flex min-h-12 items-center gap-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-sm">
                <span className="truncate font-medium">{source.name}</span>
                {source.preset ? <Badge variant="secondary">{copy.preset}</Badge> : null}
              </p>
              <p className="truncate text-muted-foreground text-xs" title={source.url}>
                {source.url}
              </p>
              <p className={source.error ? 'text-destructive-foreground text-xs' : 'text-muted-foreground text-xs'}>
                {stateOf(source)}
              </p>
            </div>
            {source.preset ? null : (
              <IconAction
                label={copy.remove}
                onClick={() =>
                  run(source.id, copy.removeFailed, async () => {
                    await removeSource(source.id)
                    onChanged()
                  })
                }
              >
                <Trash2 />
              </IconAction>
            )}
            <Switch
              checked={source.enabled}
              aria-label={copy.enable(source.name)}
              onCheckedChange={(enabled) =>
                run(source.id, copy.changeFailed, async () => {
                  await enableSources([source.id], enabled)
                  onChanged()
                })
              }
            />
          </li>
        ))}
      </ul>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          void add()
        }}
      >
        <Input
          className="w-36 max-sm:w-full"
          value={name}
          maxLength={60}
          placeholder={copy.sourceName}
          aria-label={copy.sourceName}
          onChange={(event) => setName(event.target.value)}
        />
        <Input
          className="min-w-0 flex-1 basis-56"
          type="url"
          value={url}
          placeholder={copy.sourceUrl}
          aria-label={copy.sourceUrl}
          onChange={(event) => setUrl(event.target.value)}
          data-testid="source-url"
        />
        <BusyButton type="submit" variant="outline" loading={busy === 'add'} disabled={!url.trim()}>
          {copy.addSource}
        </BusyButton>
      </form>
    </BoardDialog>
  )
}
