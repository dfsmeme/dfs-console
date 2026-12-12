import { copyOf } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { Textarea } from '@dfs/ui/components/ui/textarea'
import { useCopy } from '@dfs/ui/lib/language'
import { CircleCheck, MessageSquarePlus, Plus, X } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { Hint } from '@/components/hint'
import { errorText } from '@/lib/failure'
import { embedded, NOT_EMBEDDED_MESSAGE } from '@/lib/host'
import { insertPhrase } from '@/timeline/actions'
import { noteBoxCopy } from '../copy/editor/note-box'

type SendState =
  | { kind: 'idle' }
  | { kind: 'sending'; staging: boolean }
  | { kind: 'composed' }
  | { kind: 'staged' }
  | { kind: 'failed'; error: string }

function focusUnlessTouch(element: HTMLTextAreaElement | null) {
  const touch = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
  if (element && !touch) requestAnimationFrame(() => element.focus())
}

export interface NoteBoxProps {
  label: string
  testId: string
  icon: ReactNode
  title: string
  subtitle?: ReactNode
  blocked?: string | null
  status?: ReactNode
  extra?: ReactNode
  phrases?: readonly string[]
  onSend: (request: string) => Promise<void>
  onStage: (request: string) => Promise<void>
  onClose: () => void
}

export function NoteBox({
  label,
  testId,
  icon,
  title,
  subtitle = null,
  blocked = null,
  status = null,
  extra = null,
  phrases = [],
  onSend,
  onStage,
  onClose,
}: NoteBoxProps) {
  const copy = useCopy(noteBoxCopy)

  const [text, setText] = useState('')
  const [send, setSend] = useState<SendState>({ kind: 'idle' })
  const textRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (event.target instanceof Element && event.target.closest('[role="menu"]')) return
      event.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const stageReason = blocked ?? (!text.trim() ? copy.needNote : null)
  const reason = !embedded ? NOT_EMBEDDED_MESSAGE() : stageReason

  const submit = async (staging: boolean) => {
    const request = text.trim()
    if (!request || blocked || send.kind === 'sending' || (!staging && !embedded)) return
    setSend({ kind: 'sending', staging })
    try {
      await (staging ? onStage : onSend)(request)
      setText('')
      setSend({ kind: staging ? 'staged' : 'composed' })
    } catch (error) {
      const failed = staging ? copyOf(noteBoxCopy).stageFailed : copyOf(noteBoxCopy).fillFailed
      setSend({ kind: 'failed', error: failed(errorText(error)) })
    }
  }

  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    void submit(true)
  }

  const insert = (phrase: string) => {
    const element = textRef.current
    const start = element?.selectionStart ?? text.length
    const end = element?.selectionEnd ?? text.length
    const next = insertPhrase(text, start, end, phrase)
    setText(next.text)
    if (send.kind !== 'sending') setSend({ kind: 'idle' })
    requestAnimationFrame(() => {
      element?.focus()
      element?.setSelectionRange(next.caret, next.caret)
    })
  }

  let line: ReactNode
  if (send.kind === 'failed') line = <span className="text-destructive-foreground">{send.error}</span>
  else if (send.kind === 'composed' || send.kind === 'staged')
    line = (
      <span className="inline-flex items-center gap-1 text-success-foreground" data-testid={`${testId}-sent`}>
        <CircleCheck className="size-3.5" />
        {send.kind === 'staged' ? copy.staged : copy.filled}
      </span>
    )
  else if (!embedded) line = NOT_EMBEDDED_MESSAGE()
  else if (blocked) line = blocked
  else line = status

  return (
    <div
      role="dialog"
      aria-label={label}
      className="pointer-events-auto absolute bottom-3 left-1/2 z-30 flex max-h-[calc(100%-1.5rem)] w-[min(360px,calc(100%-1rem))] -translate-x-1/2 flex-col gap-2 overflow-y-auto rounded-lg border bg-popover p-3 text-popover-foreground text-xs shadow-lg/5 max-sm:fixed max-sm:inset-x-2 max-sm:bottom-2 max-sm:z-50 max-sm:max-h-[calc(100dvh-1rem)] max-sm:w-auto max-sm:translate-x-0"
      data-testid={`${testId}-note`}
    >
      <div className="flex min-w-0 items-start gap-2">
        <span className="mt-0.5 shrink-0 text-muted-foreground [&_svg]:size-4">{icon}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-sm" title={title} data-testid={`${testId}-title`}>
            {title}
          </p>
          {subtitle ? <div className="text-muted-foreground">{subtitle}</div> : null}
        </div>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={copy.close}
          onClick={onClose}
          data-testid={`${testId}-close`}
        >
          <X />
        </Button>
      </div>
      <Textarea
        ref={(element) => {
          textRef.current = element
          focusUnlessTouch(element)
        }}
        value={text}
        onChange={(event) => {
          setText(event.target.value)
          if (send.kind !== 'sending') setSend({ kind: 'idle' })
        }}
        onKeyDown={onKey}
        placeholder={copy.note}
        aria-label={copy.note}
        rows={2}
        size="sm"
        className="*:max-h-32 *:min-h-14 *:resize-none"
        data-testid={`${testId}-text`}
      />
      {extra}
      {phrases.length ? (
        <fieldset
          className="m-0 flex flex-wrap gap-1 border-0 p-0"
          aria-label={copy.phrases}
          data-testid={`${testId}-phrases`}
        >
          {phrases.map((phrase) => (
            <Button
              key={phrase}
              variant="outline"
              size="xs"
              className="font-normal"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => insert(phrase)}
            >
              {phrase}
            </Button>
          ))}
        </fieldset>
      ) : null}
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 text-[11px] text-muted-foreground" data-testid={`${testId}-status`}>
          {line}
        </p>
        <Hint label={stageReason}>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void submit(true)}
            disabled={stageReason !== null || (send.kind === 'sending' && !send.staging)}
            loading={send.kind === 'sending' && send.staging}
            data-testid={`${testId}-stage`}
          >
            <Plus />
            {copy.stage}
          </Button>
        </Hint>
        <Hint label={reason}>
          <Button
            size="sm"
            onClick={() => void submit(false)}
            disabled={reason !== null || (send.kind === 'sending' && send.staging)}
            loading={send.kind === 'sending' && !send.staging}
            data-testid={`${testId}-send`}
          >
            <MessageSquarePlus />
            {copy.fill}
          </Button>
        </Hint>
      </div>
    </div>
  )
}
