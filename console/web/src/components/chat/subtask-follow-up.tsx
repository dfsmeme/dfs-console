import { COMPOSE_TEXT_LIMIT } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { Textarea } from '@dfs/ui/components/ui/textarea'
import { useEffect, useRef, useState } from 'react'
import { ApiError, api } from '@/lib/api'
import { clip } from '@/lib/attention'
import { useCopy } from '@/lib/language'
import { putThread, reloadThreads } from '@/lib/threads'
import type { SendMessageResponse, ThreadSummary } from '../../../../shared/api'
import { firstSentence } from '../../../../shared/first-sentence'
import { continuationTarget } from '../../../../shared/subtask'
import { subtaskCardCopy } from '../../copy/components/chat/subtask-card'

interface Draft {
  version: string
  text: string
  uncertain?: boolean
}

export function SubtaskFollowUp({
  child,
  received,
  task,
  open,
  blocked,
}: {
  child?: ThreadSummary
  received: boolean
  task: string | null
  open: () => void
  blocked: string | null
}) {
  const copy = useCopy(subtaskCardCopy)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [pending, setPending] = useState(false)
  const [problem, setProblem] = useState<{ version: string; message: string; waiting?: boolean } | null>(null)
  const locked = useRef(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const editing = draft !== null
  useEffect(() => {
    if (editing) input.current?.focus()
  }, [editing])
  useEffect(() => {
    if (received && problem?.waiting) setProblem(null)
  }, [received, problem])
  const cancel = () => {
    if (locked.current) return
    setDraft(null)
    setProblem(null)
    requestAnimationFrame(() => trigger.current?.focus())
  }

  const version = child && (draft || problem) && JSON.stringify(continuationTarget(child))
  const changed = !!draft && draft.version !== version
  const warning = draft?.uncertain ? copy.uncertain : changed ? copy.changed : blocked
  const idle = child?.state === 'idle'
  if (draft && !draft.text && (changed || !idle)) setDraft(null)
  const text = draft?.text.trim() ?? ''
  const ready = idle && !warning && (!draft || !!text)

  async function submit() {
    if (!ready || locked.current || !child?.parentId) return
    locked.current = true
    setPending(true)
    setProblem(null)
    const path = `/api/threads/${encodeURIComponent(child.parentId)}/continue-subtask`
    const target = continuationTarget(child)
    try {
      if (!draft) {
        const checked = await api<{ ok: true } | { ok: false; waiting: true; error: string }>(path, {
          method: 'POST',
          body: { ...target, checkOnly: true },
        })
        if (!checked?.ok && checked?.waiting) {
          setProblem({ version: JSON.stringify(target), message: checked.error, waiting: !received })
          return
        }
        if (!checked?.ok) throw new Error(copy.unknown)
        setDraft({ version: JSON.stringify(target), text: '' })
        return
      }
      const sent = await api<SendMessageResponse>(path, {
        method: 'POST',
        body: { ...target, text },
      })
      if (!sent || !('delivery' in sent) || sent.delivery !== 'turn' || sent.thread?.id !== child.id) throw new Error()
      putThread(sent.thread)
      setDraft(null)
    } catch (error) {
      if (draft && !(error instanceof ApiError && [400, 403, 404, 409].includes(error.status))) {
        setDraft({ ...draft, uncertain: true })
        void reloadThreads()
      } else {
        setProblem({ version: JSON.stringify(target), message: error instanceof Error ? error.message : copy.unknown })
      }
    } finally {
      locked.current = false
      setPending(false)
    }
  }

  const message =
    !pending &&
    (warning ?? (problem && !(problem.waiting && received) && problem.version === version && problem.message))
  const notice = message && (
    <div className="col-span-full flex flex-wrap items-center gap-x-2 px-3 pb-2 text-muted-foreground text-xs">
      <span role="alert">{message}</span>
      {child && (
        <Button size="xs" variant="link" onClick={open}>
          {copy.open}
        </Button>
      )}
    </div>
  )

  if (!draft) {
    if (!idle) return null
    return (
      <>
        {ready && (
          <Button
            ref={trigger}
            aria-label={copy.continueLabel(child.title)}
            size="xs"
            variant="ghost"
            className="me-2 self-center justify-self-end @min-[21rem]/messages:col-start-2 @min-[21rem]/messages:row-start-1 @max-[21rem]/messages:col-span-full @max-[21rem]/messages:mb-1"
            data-continue-subtask
            aria-busy={pending}
            aria-disabled={pending}
            onClick={() => void submit()}
          >
            {copy.followUp}
          </Button>
        )}
        {notice}
      </>
    )
  }

  const scope = task && clip(firstSentence(task.slice(0, 500)))
  return (
    <form
      className="col-span-full grid gap-2 border-t px-3 py-2"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      {scope && scope !== child?.title && (
        <p className="text-muted-foreground text-xs wrap-anywhere">{copy.original(scope)}</p>
      )}
      <Textarea
        ref={input}
        aria-label={copy.instruction(child?.title ?? copy.subtask)}
        placeholder={copy.hint}
        maxLength={COMPOSE_TEXT_LIMIT}
        size="sm"
        rows={2}
        value={draft.text}
        readOnly={pending || changed || draft.uncertain}
        onChange={(event) => setDraft({ ...draft, text: event.currentTarget.value })}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
            event.stopPropagation()
            cancel()
          }
        }}
      />
      {notice}
      <div className="flex flex-wrap justify-end gap-1">
        <Button size="sm" variant="ghost" disabled={pending} onClick={cancel}>
          {copy.cancel}
        </Button>
        <Button type="submit" size="sm" loading={pending} disabled={!ready}>
          {pending ? copy.sending : copy.send}
        </Button>
      </div>
    </form>
  )
}
