import { MIGRATION_PATH, type MigrationProgress, progressText } from '@dfs/contracts'
import { useEffect, useState } from 'react'
import { subscribeConsoleEvents } from '../lib/events'

export function MigrationBar() {
  const [value, setValue] = useState<MigrationProgress | null>(null)
  useEffect(() => {
    let poll: ReturnType<typeof setTimeout> | undefined
    let request: AbortController | undefined
    let last = Date.now()
    function stop() {
      request?.abort()
      clearTimeout(poll)
    }
    async function read() {
      const controller = new AbortController()
      request = controller
      try {
        const response = await fetch(MIGRATION_PATH, {
          cache: 'no-store',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(1800)]),
        })
        if (response.ok) {
          const status = await response.json()
          if (!controller.signal.aborted && status?.phase) {
            last = Date.now()
            setValue(status)
          }
        }
      } catch {
      } finally {
        if (!controller.signal.aborted) {
          if (Date.now() - last > 8000) setValue((previous) => previous && { ...previous, phase: 'failed' })
          poll = setTimeout(read, Date.now() - last > 8000 ? 3000 : 350)
        }
      }
    }
    const off = subscribeConsoleEvents({
      onDrop() {
        stop()
        void read()
      },
      onEvent(event) {
        if (event.type !== 'migration' && event.type !== 'build') return
        stop()
        last = Date.now()
        setValue(event.type === 'migration' ? event.migration : null)
      },
    })
    return () => {
      stop()
      off()
    }
  }, [])
  if (!value) return null
  const { title, detail, retry } = progressText(value)
  return (
    <div
      role={retry ? 'alert' : 'status'}
      className="fixed inset-x-3 top-3 z-[10000] mx-auto max-w-sm rounded-xl border bg-popover p-4 text-popover-foreground shadow-lg"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-1 text-sm">
        <strong className="font-medium">{title}</strong>
        <span className="text-xs text-muted-foreground">{detail}</span>
      </div>
      {retry ? (
        <button type="button" className="mt-2 text-left text-sm" onClick={() => setValue(null)}>
          {retry} ×
        </button>
      ) : (
        <progress
          aria-label={title}
          className="mt-2 block h-2 w-full accent-teal-600 dark:accent-teal-400"
          max={value.total || 1}
          value={value.total ? value.done : undefined}
        />
      )}
    </div>
  )
}
