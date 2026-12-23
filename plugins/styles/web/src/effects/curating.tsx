import { copyOf } from '@dfs/contracts'
import { BusyButton } from '@dfs/ui/components/busy-button'
import { Alert, AlertAction, AlertTitle } from '@dfs/ui/components/ui/alert'
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from '@dfs/ui/components/ui/alert-dialog'
import { Button } from '@dfs/ui/components/ui/button'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCopy } from '@dfs/ui/lib/language'
import { Clapperboard, MessageSquare, Sparkles, Trash2, TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import { delegateInHost, isHostVisible, openLinkInHost, useHostModal } from '@/lib/host'
import { isCurationBroken, THREAD_POLL_MS } from '@/library/curating-state'
import { ErrorAlert } from '@/library/error-alert'
import type { CurationThreadState } from '../../../shared/api'
import { effectHandoff } from '../../../shared/effect-hand-off'
import type { EffectDraftBrief, EffectDraftDetail } from '../../../shared/effects'
import { effectCuratingCopy } from '../copy/effects/curating'
import { discardEffectDraft, fetchEffectDraft, fetchEffectThread, setEffectThread } from './api'
import { openDemo } from './demo'

export function useEffectThread(draft: Pick<EffectDraftBrief, 'id' | 'thread'> | null) {
  const draftId = draft?.id ?? ''
  const key = draft?.thread ? `${draftId}:${draft.thread.id}` : null
  const [checked, setChecked] = useState<{ key: string; state: CurationThreadState | null } | null>(null)
  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const check = () => {
      if (!isHostVisible()) {
        timer = setTimeout(check, THREAD_POLL_MS)
        return
      }
      fetchEffectThread(draftId, controller.signal)
        .then((result) => setChecked({ key, state: result.ok ? result.state : null }))
        .catch(() => undefined)
        .finally(() => {
          if (!controller.signal.aborted) timer = setTimeout(check, THREAD_POLL_MS)
        })
    }
    check()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [draftId, key])
  return checked?.key === key ? checked.state : null
}

export async function handEffectToAssistant(draft: EffectDraftDetail, resume = false) {
  const thread = await delegateInHost(effectHandoff(draft, resume))
  const saved = await setEffectThread(draft.id, { id: thread.threadId, title: thread.title, link: thread.link })
  if (!saved.ok) throw new Error(saved.error)
  return saved.draft
}

function endedText(title: string, state: CurationThreadState) {
  return state === 'gone'
    ? copyOf(effectCuratingCopy).threadDeleted(title)
    : copyOf(effectCuratingCopy).threadStopped(title)
}

export function effectCuratingTitle(
  draft: Pick<EffectDraftBrief, 'kind' | 'base' | 'thread'>,
  state: CurationThreadState | null,
) {
  const what =
    draft.kind === 'new' ? copyOf(effectCuratingCopy).firstVersion : copyOf(effectCuratingCopy).nextVersion(draft.base)
  const thread = draft.thread
  if (!thread) return copyOf(effectCuratingCopy).notHandedWhat(what)
  if (state && isCurationBroken(state))
    return copyOf(effectCuratingCopy).interruptedWhat(endedText(thread.title, state))
  return copyOf(effectCuratingCopy).curatingIn(thread.title, what)
}

export function effectCuratingLine(draft: Pick<EffectDraftBrief, 'thread'>, state: CurationThreadState | null) {
  const thread = draft.thread
  if (!thread) return copyOf(effectCuratingCopy).notHanded
  if (state && isCurationBroken(state)) return copyOf(effectCuratingCopy).interrupted(endedText(thread.title, state))
  return copyOf(effectCuratingCopy).curatingShort(thread.title)
}

function DiscardDialog({
  draft,
  open,
  onOpenChange,
  onDiscarded,
}: {
  draft: EffectDraftBrief
  open: boolean
  onOpenChange: (open: boolean) => void
  onDiscarded: () => void
}) {
  const copy = useCopy(effectCuratingCopy)

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useHostModal(open, (reason) => {
    if (reason === 'escape' && !busy) onOpenChange(false)
  })
  const confirm = () => {
    setBusy(true)
    setError(null)
    discardEffectDraft(draft.id)
      .then((result) => {
        if (!result.ok) return setError(copy.discardDone)
        onOpenChange(false)
        onDiscarded()
      })
      .catch((caught: Error) => setError(copy.discardFailed(caught.message)))
      .finally(() => setBusy(false))
  }
  return (
    <AlertDialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <AlertDialogPopup data-discard-effect={draft.kind}>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-lg leading-7">
            {copy.discardTitle}
            {draft.name}
            {copy.discardTitleEnd}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {draft.kind === 'new' ? copy.discardNew : copy.discardRevise(draft.base)}
          </AlertDialogDescription>
          <ErrorAlert text={error} />
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="ghost" />}>{copy.cancel}</AlertDialogClose>
          <BusyButton variant="destructive" loading={busy} onClick={confirm} data-confirm-discard>
            {copy.discard}
          </BusyButton>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  )
}

export function EffectCuratingBanner({
  draft,
  state,
  onDiscarded,
  onChanged,
}: {
  draft: EffectDraftBrief
  state: CurationThreadState | null
  onDiscarded: () => void
  onChanged: () => void
}) {
  const copy = useCopy(effectCuratingCopy)

  const [busy, setBusy] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const thread = draft.thread
  const hand = () => {
    setBusy(true)
    fetchEffectDraft(draft.id)
      .then((result) => {
        if (!result.ok) throw new Error(result.error)
        return handEffectToAssistant(result.draft, thread !== null)
      })
      .then((next) => {
        toastManager.add({ type: 'success', title: copy.handed(next.thread?.title ?? '') })
        onChanged()
      })
      .catch((caught: Error) =>
        toastManager.add({ type: 'error', title: copy.handFailed, description: caught.message }),
      )
      .finally(() => setBusy(false))
  }
  const openThread = () => {
    if (!thread) return
    openLinkInHost(thread.link).catch((caught: Error) =>
      toastManager.add({ type: 'error', title: copy.openChatFailed, description: caught.message }),
    )
  }
  const broken = thread !== null && isCurationBroken(state)
  return (
    <Alert
      variant={broken ? 'warning' : 'info'}
      data-effect-curating={draft.kind}
      data-curating-broken={broken || undefined}
    >
      {broken ? <TriangleAlert /> : <Sparkles />}
      <AlertTitle className="font-normal wrap-anywhere">{effectCuratingTitle(draft, state)}</AlertTitle>
      <AlertAction className="flex-wrap">
        {thread && state !== 'gone' ? (
          <>
            <Button size="sm" variant="outline" onClick={() => openDemo(draft, true)} data-effect-demo>
              <Clapperboard />
              {copy.watchDemo}
            </Button>
            <Button size="sm" variant="outline" onClick={openThread} data-curating-open>
              <MessageSquare />
              {copy.openChat}
            </Button>
          </>
        ) : null}
        <BusyButton
          size="sm"
          variant={broken || !thread ? 'default' : 'outline'}
          loading={busy}
          onClick={hand}
          data-curating-hand
        >
          <Sparkles />
          {thread ? copy.handAgain : copy.hand}
        </BusyButton>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDiscarding(true)} data-curating-discard>
          <Trash2 />
          {copy.discard}
        </Button>
      </AlertAction>
      <DiscardDialog draft={draft} open={discarding} onOpenChange={setDiscarding} onDiscarded={onDiscarded} />
    </Alert>
  )
}
