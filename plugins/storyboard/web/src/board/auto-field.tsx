import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import type { WriteResponse } from '../../../shared/api'
import { autoFieldCopy } from '../copy/board/auto-field'
import { useCopy } from '../lib/language'

export const SAVE_DELAY_MS = 800

export type SaveText = (text: string, version: number) => Promise<WriteResponse | null>

interface Draft {
  text: string
  version: number
}

export function AutoField({
  id,
  value,
  version,
  onSave,
  label,
  placeholder,
  disabled,
  oneLine,
  invalid,
  size,
  testId,
}: {
  id?: string
  value: string
  version: number
  onSave: SaveText
  label?: string
  placeholder?: string
  disabled?: boolean
  oneLine?: boolean
  invalid?: string | null
  size?: 'sm' | 'default'
  testId?: string
}) {
  const copy = useCopy(autoFieldCopy)

  const [draft, setDraft] = useState<Draft | null>(null)
  const [conflict, setConflict] = useState<string | null>(null)
  const latest = useRef({ draft, value, version, onSave, invalid })
  latest.current = { draft, value, version, onSave, invalid }
  const saving = useRef<Promise<void> | null>(null)

  const save = useCallback(async (): Promise<void> => {
    while (saving.current) await saving.current
    const { draft: current, value: stored, onSave: send, invalid: problem } = latest.current
    if (!current || problem) return
    if (current.text === stored) {
      setDraft(null)
      return
    }
    const run = (async () => {
      const response = await send(current.text, current.version)
      if (response?.ok) {
        setConflict(null)
        setDraft((now) => (now && now.text !== current.text ? now : null))
      } else if (response?.conflict) setConflict(response.error)
    })()
    saving.current = run
    await run
    saving.current = null
  }, [])

  useEffect(() => {
    if (!draft || conflict) return
    const timer = setTimeout(() => void save(), SAVE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [draft, conflict, save])

  useEffect(() => {
    void save()
  }, [save])

  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === 'hidden') void save()
    }
    document.addEventListener('visibilitychange', flush)
    return () => document.removeEventListener('visibilitychange', flush)
  }, [save])

  const props = {
    id,
    size,
    value: draft?.text ?? value,
    disabled,
    placeholder,
    'aria-label': label,
    'aria-invalid': invalid ? true : undefined,
    'data-testid': testId,
    onChange: (event: { target: { value: string } }) => {
      const text = event.target.value
      setDraft((current) => ({ text, version: current?.version ?? latest.current.version }))
    },
    onBlur: () => {
      if (!conflict) void save()
    },
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      {oneLine ? (
        <Input
          {...props}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur()
          }}
        />
      ) : (
        <Textarea {...props} className="[&_textarea]:min-h-14" />
      )}
      {invalid ? <p className="text-destructive-foreground text-xs">{invalid}</p> : null}
      {conflict ? (
        <div
          className="flex flex-wrap items-center gap-1.5 rounded-lg bg-warning/8 px-2 py-1 text-warning-foreground text-xs"
          role="alert"
          data-testid="field-conflict"
        >
          <span className="min-w-0 flex-1 break-keep wrap-break-word">{conflict}</span>
          <Button
            variant="ghost"
            size="xs"
            onClick={() => {
              setDraft(null)
              setConflict(null)
            }}
          >
            {copy.viewLatest}
          </Button>
          <Button
            variant="outline"
            size="xs"
            onClick={() => {
              setConflict(null)
              setDraft((current) => (current ? { ...current, version: latest.current.version } : null))
            }}
          >
            {copy.keepLocal}
          </Button>
        </div>
      ) : null}
    </div>
  )
}
