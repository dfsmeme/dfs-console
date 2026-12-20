import { Button } from '@dfs/ui/components/ui/button'
import { ArrowDown } from 'lucide-react'
import { memo, useLayoutEffect, useRef, useState } from 'react'
import { distanceToEnd } from '@/lib/approval-scroll'
import { useCopy } from '@/lib/language'
import type { AgentEntry } from '../../../../shared/api'
import { agentChoiceCopy } from '../../copy/components/projects/agent-choice'

function groups(entries: AgentEntry[]) {
  const rows: AgentEntry[][] = []
  for (const entry of entries) {
    const row = rows.at(-1)
    if (entry.kind === 'tool' && !entry.image && row?.[0].kind === 'tool' && !row[0].image) row.push(entry)
    else rows.push([entry])
  }
  return rows
}

function RecordItem({ entry }: { entry: AgentEntry }) {
  const copy = useCopy(agentChoiceCopy)
  if (entry.kind === 'changes')
    return (
      <div className="space-y-1 border-t pt-2">
        <p className="font-medium">{copy.changes}</p>
        <p className="font-mono text-sm">{entry.text}</p>
      </div>
    )
  if (entry.kind === 'tool') {
    const [title, ...lines] = entry.text.split('\n')
    return (
      <>
        <details>
          <summary className="cursor-pointer rounded outline-none focus-visible:ring-2 focus-visible:ring-primary/60">
            {title}
          </summary>
          <p className="mt-1 pl-4 text-foreground/85">{lines.join('\n')}</p>
        </details>
        {entry.image ? (
          <img className="mt-1 max-h-56 max-w-full rounded-md" src={entry.image} alt={copy.preview} />
        ) : null}
      </>
    )
  }
  if (entry.kind === 'user') return <p className="font-medium leading-5">{entry.text}</p>
  return <p className={entry.kind === 'notice' ? 'border-warning border-l-2 pl-2' : ''}>{entry.text}</p>
}

function ToolGroup({ row, onRead }: { row: AgentEntry[]; onRead: (reading: boolean) => void }) {
  const copy = useCopy(agentChoiceCopy)
  const [expanded, setExpanded] = useState(false)
  return (
    <details
      onToggle={(event) => {
        setExpanded(event.currentTarget.open)
        if (event.currentTarget.open) onRead(true)
      }}
    >
      <summary className="cursor-pointer rounded font-medium outline-none focus-visible:ring-2 focus-visible:ring-primary/60">
        {copy.tools(row.length)} · {row.at(-1)?.text.split('\n', 1)[0]}
      </summary>
      {expanded ? (
        <div className="space-y-2 pt-2 pl-3">
          {row.map((item) => (
            <RecordItem key={item.seq} entry={item} />
          ))}
        </div>
      ) : null}
    </details>
  )
}

export const AgentEntries = memo(function AgentEntries({ entries }: { entries: AgentEntry[] }) {
  const copy = useCopy(agentChoiceCopy)
  const box = useRef<HTMLElement>(null)
  const [reading, setReading] = useState(false)
  useLayoutEffect(() => {
    const node = box.current
    if (reading || !node || !entries.length) return
    const follow = () => {
      node.scrollTop = node.scrollHeight
    }
    follow()
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(follow)
    })
    observer.observe(node)
    if (node.firstElementChild) observer.observe(node.firstElementChild)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [entries, reading])
  return (
    <div className="space-y-1">
      <section
        ref={box}
        tabIndex={entries.length ? 0 : -1}
        aria-label={copy.records}
        onScroll={(event) => setReading(distanceToEnd(event.currentTarget) > 2)}
        className="max-h-80 overflow-auto rounded-lg border bg-muted/30 p-3 leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
        data-agent-entries
      >
        <div className="space-y-3">
          {groups(entries).map((row, index) => (
            <div
              key={index === 0 && row.length > 1 ? 'first-tools' : row[0].seq}
              className="wrap-anywhere whitespace-pre-wrap"
            >
              {row.length === 1 ? <RecordItem entry={row[0]} /> : <ToolGroup row={row} onRead={setReading} />}
            </div>
          ))}
        </div>
      </section>
      {reading ? (
        <Button
          size="sm"
          variant="outline"
          data-latest
          onClick={() => {
            setReading(false)
            box.current?.focus({ preventScroll: true })
          }}
        >
          <ArrowDown aria-hidden />
          {copy.latest}
        </Button>
      ) : null}
    </div>
  )
})
