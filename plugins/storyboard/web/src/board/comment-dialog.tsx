import { MessageSquarePlus, Plus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { useHostModal } from '@/lib/host'
import type { PanelView } from '../../../shared/api'
import { commentDialogCopy } from '../copy/board/comment-dialog'
import { useCopy } from '../lib/language'
import { type Comment, type CommentEffect, commentWhere } from './comments'
import { EffectPicker, useEffects } from './effect-picker'
import { findPanel, findShot, shotVoice, voiceOf } from './format'

export type CommentDraft = Omit<Comment, 'id'>

function targetOf(panels: readonly PanelView[], id: string) {
  const shot = findShot(panels, id)
  if (shot) return { id, number: shot.shot.number, text: shotVoice(shot.panel, shot.shot) }
  const found = findPanel(panels, id)
  if (!found) return null
  const { panel, at } = found
  return { id, number: String(at + 1), text: voiceOf(panel) || panel.visual || panel.name }
}

function Targets({ panels, ids }: { panels: readonly PanelView[]; ids: readonly string[] }) {
  const copy = useCopy(commentDialogCopy)

  const found = ids.map((id) => targetOf(panels, id)).filter((item) => item !== null)
  return (
    <ol className="flex max-h-48 flex-col gap-1.5 overflow-y-auto rounded-lg bg-muted/64 p-2 text-sm">
      {found.map((item) => (
        <li key={item.id} className="flex min-w-0 gap-2">
          <span className="w-7 shrink-0 text-end font-medium text-muted-foreground tabular-nums">{item.number}</span>
          <span className="min-w-0 flex-1 whitespace-pre-line wrap-anywhere">{item.text || copy.empty}</span>
        </li>
      ))}
    </ol>
  )
}

export function CommentDialog({
  target,
  prefill = '',
  panels,
  composing,
  onClose,
  onKeep,
  onSend,
}: {
  target: readonly string[] | null
  prefill?: string
  panels: readonly PanelView[]
  composing: boolean
  onClose: () => void
  onKeep: (draft: CommentDraft) => void
  onSend: (draft: CommentDraft) => Promise<boolean>
}) {
  const copy = useCopy(commentDialogCopy)

  const [text, setText] = useState('')
  const [effect, setEffect] = useState<CommentEffect | null>(null)
  const open = target !== null && target.length > 0
  const effects = useEffects(open)
  const placed = useRef(false)
  useEffect(() => {
    if (!open) return
    placed.current = false
    setText(prefill)
    setEffect(null)
  }, [open, prefill])
  const close = () => {
    setText('')
    setEffect(null)
    onClose()
  }
  useHostModal(open, close)
  const draft = target ? { targets: target, spot: null, text: text.trim(), effect } : null
  const send = () => {
    if (!draft?.text) return
    void onSend(draft).then((sent) => {
      if (sent) close()
    })
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close()
      }}
    >
      <DialogPopup className="sm:max-w-lg" data-testid="comment-dialog">
        <DialogHeader>
          <DialogTitle>
            {copy.addPrefix} {target ? commentWhere(panels, target) : ''}
          </DialogTitle>
        </DialogHeader>
        {target ? (
          <DialogPanel className="flex flex-col gap-3">
            <Targets panels={panels} ids={target} />
            <Textarea
              autoFocus
              value={text}
              aria-label={copy.editNote}
              className="[&_textarea]:min-h-20"
              onChange={(event) => setText(event.target.value)}
              onFocus={(event) => {
                if (placed.current) return
                placed.current = true
                const end = event.currentTarget.value.length
                event.currentTarget.setSelectionRange(end, end)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  send()
                }
              }}
              data-testid="comment-dialog-text"
            />
            <EffectPicker effects={effects} value={effect} onChange={setEffect} />
          </DialogPanel>
        ) : null}
        <DialogFooter>
          <Button
            variant="outline"
            disabled={!draft?.text}
            onClick={() => {
              if (!draft?.text) return
              onKeep(draft)
              close()
            }}
            data-testid="comment-dialog-keep"
          >
            <Plus />
            {copy.save}
          </Button>
          <Button disabled={!draft?.text || composing} onClick={send} data-testid="comment-dialog-send">
            <MessageSquarePlus />
            {copy.fill}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}
