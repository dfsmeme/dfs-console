import { copyOf } from '@dfs/contracts'
import { BusyButton } from '@dfs/ui/components/busy-button'
import { Button } from '@dfs/ui/components/ui/button'
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from '@dfs/ui/components/ui/dialog'
import { Field, FieldDescription, FieldLabel } from '@dfs/ui/components/ui/field'
import { Input } from '@dfs/ui/components/ui/input'
import { Textarea } from '@dfs/ui/components/ui/textarea'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCopy } from '@dfs/ui/lib/language'
import { FilePlus, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { FileDropArea } from '@/components/file-drop-area'
import { useHostModal } from '@/lib/host'
import { effectView, navigate } from '@/lib/view-state'
import { ErrorAlert } from '@/library/error-alert'
import { FOLDER_HINT, SendingProgress, SkippedList } from '@/library/import-dialog'
import type { Skipped } from '../../../shared/api'
import { formatBytes } from '../../../shared/bytes'
import {
  EFFECT_LINKS_LIMIT,
  EFFECT_NAME_LIMIT,
  EFFECT_ORIGINALS_BYTES_LIMIT,
  EFFECT_PASTED_LIMIT,
  type EffectDraftDetail,
} from '../../../shared/effects'
import { newEffectCopy } from '../copy/effects/new-dialog'
import { addEffectOriginal, createEffectDraft, discardEffectDraft } from './api'
import { handEffectToAssistant } from './curating'

const ACCEPT =
  '.zip,.gif,.mp4,.mov,.webm,.m4v,.png,.jpg,.jpeg,.webp,.svg,.html,.htm,.js,.mjs,.ts,.tsx,.jsx,.css,.json,.md,.txt'
const TOO_BIG = (): string => copyOf(newEffectCopy).tooBig(EFFECT_ORIGINALS_BYTES_LIMIT / 1_000_000)

type Phase =
  | { kind: 'idle' }
  | { kind: 'sending'; share: number }
  | { kind: 'handing' }
  | { kind: 'handed'; draft: EffectDraftDetail; skipped: Skipped[] }

export function linesOf(text: string) {
  return text
    .split(/\s*\n\s*/)
    .map((line) => line.trim())
    .filter(Boolean)
}

export function newEffectProblem(input: { links: string; pasted: string; files: readonly File[]; folder: string }) {
  const links = linesOf(input.links)
  if (links.length > EFFECT_LINKS_LIMIT) return copyOf(newEffectCopy).tooManyLinks(EFFECT_LINKS_LIMIT)
  if (links.some((link) => !/^https?:\/\/\S+$/i.test(link))) return copyOf(newEffectCopy).badLink
  if (input.pasted.length > EFFECT_PASTED_LIMIT) return copyOf(newEffectCopy).tooLong(EFFECT_PASTED_LIMIT)
  if (input.files.reduce((sum, file) => sum + file.size, 0) > EFFECT_ORIGINALS_BYTES_LIMIT) return TOO_BIG()
  if (!links.length && !input.pasted.trim() && !input.files.length && !input.folder.trim())
    return copyOf(newEffectCopy).needOne
  return null
}

export function NewEffectDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const copy = useCopy(newEffectCopy)

  const [name, setName] = useState('')
  const [links, setLinks] = useState('')
  const [pasted, setPasted] = useState('')
  const [folder, setFolder] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState<string | null>(null)
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })
  const input = useRef<HTMLInputElement>(null)
  const sending = phase.kind === 'sending' || phase.kind === 'handing'

  const reset = () => {
    setName('')
    setLinks('')
    setPasted('')
    setFolder('')
    setFiles([])
    setError(null)
    setPhase({ kind: 'idle' })
  }
  const close = () => {
    if (sending) return
    onOpenChange(false)
    reset()
  }
  useHostModal(open, (reason) => {
    if (reason === 'escape') close()
  })

  const openDraft = (draft: EffectDraftDetail) => {
    onOpenChange(false)
    reset()
    void navigate(effectView(draft.id, 'originals'))
  }

  const send = async () => {
    setError(null)
    const problem = newEffectProblem({ links, pasted, files, folder })
    if (problem) return setError(problem)
    setPhase({ kind: 'sending', share: files.length ? 0 : 1 })
    let id: string | null = null
    try {
      const made = await createEffectDraft({
        name: name.trim(),
        links: linesOf(links),
        pasted: pasted.trim(),
        folder: folder.trim() || null,
      })
      if (!made.ok) throw new Error(made.error)
      id = made.draft.id
      let draft = made.draft
      const skipped: Skipped[] = [...(made.skipped ?? [])]
      const total = files.reduce((sum, file) => sum + file.size, 0) || 1
      let done = 0
      for (const file of files) {
        const added = await addEffectOriginal(id, file, (share) =>
          setPhase({ kind: 'sending', share: (done + share * file.size) / total }),
        )
        if (!added.ok) throw new Error(copy.fileError(file.name, added.error))
        done += file.size
        draft = added.draft
        skipped.push(...(added.skipped ?? []))
      }
      setPhase({ kind: 'handing' })
      const handed = await handEffectToAssistant(draft)
      toastManager.add({ type: 'success', title: copy.handed, description: handed.thread?.title ?? handed.name })
      if (!skipped.length) return openDraft(handed)
      setPhase({ kind: 'handed', draft: handed, skipped })
    } catch (caught) {
      if (id) await discardEffectDraft(id).catch(() => undefined)
      setPhase({ kind: 'idle' })
      setError(copy.createFailed((caught as Error).message))
    }
  }

  const handed = phase.kind === 'handed' ? phase : null
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogPopup showCloseButton={false} className="sm:max-w-xl" data-new-effect={phase.kind}>
        <DialogHeader>
          <DialogTitle>{handed ? copy.handedName(handed.draft.name) : copy.title}</DialogTitle>
          {handed ? <DialogDescription>{copy.skipped(handed.skipped.length)}</DialogDescription> : null}
        </DialogHeader>
        <DialogPanel className="flex flex-col gap-4">
          {handed ? (
            <SkippedList skipped={handed.skipped} />
          ) : (
            <>
              <Field className="items-stretch">
                <FieldLabel>{copy.name}</FieldLabel>
                <Input
                  value={name}
                  readOnly={sending}
                  maxLength={EFFECT_NAME_LIMIT}
                  autoComplete="off"
                  onChange={(event) => setName(event.currentTarget.value)}
                  data-effect-name
                />
              </Field>
              <Field className="items-stretch">
                <FieldLabel>{copy.links}</FieldLabel>
                <Textarea
                  value={links}
                  readOnly={sending}
                  placeholder={copy.linksPlaceholder}
                  spellCheck={false}
                  className="[&_textarea]:min-h-16 [&_textarea]:resize-none [&_textarea]:font-mono [&_textarea]:text-xs"
                  onChange={(event) => setLinks(event.currentTarget.value)}
                  data-effect-links
                />
              </Field>
              <Field className="items-stretch">
                <FieldLabel>{copy.pasted}</FieldLabel>
                <Textarea
                  value={pasted}
                  readOnly={sending}
                  placeholder={copy.pastedPlaceholder}
                  className="[&_textarea]:min-h-24 [&_textarea]:resize-none [&_textarea]:leading-6"
                  onChange={(event) => setPasted(event.currentTarget.value)}
                  data-effect-pasted
                />
              </Field>
              <Field className="items-stretch">
                <FieldLabel>{copy.files}</FieldLabel>
                <FileDropArea
                  accept={ACCEPT}
                  multiple
                  disabled={sending}
                  onFiles={(dropped) => setFiles((current) => [...current, ...dropped])}
                  className="flex flex-col gap-2"
                >
                  {files.length ? (
                    <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm" data-effect-files={files.length}>
                      {files.map((file, index) => (
                        <li
                          key={`${file.name}:${file.size}:${file.lastModified}`}
                          className="flex min-w-0 items-center gap-2"
                        >
                          <span className="min-w-0 flex-1 truncate" title={file.name}>
                            {file.name}
                            <span className="text-muted-foreground"> · {formatBytes(file.size)}</span>
                          </span>
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            aria-label={copy.removeFile(file.name)}
                            disabled={sending}
                            onClick={() => setFiles(files.filter((_, at) => at !== index))}
                          >
                            <X />
                          </Button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <div>
                    <Button
                      variant="outline"
                      disabled={sending}
                      onClick={() => input.current?.click()}
                      data-pick-effect-files
                    >
                      <FilePlus />
                      {copy.addFiles}
                    </Button>
                  </div>
                  <input
                    ref={input}
                    type="file"
                    multiple
                    accept={ACCEPT}
                    className="hidden"
                    data-effect-file-input
                    onChange={(event) => {
                      const picked = [...(event.currentTarget.files ?? [])]
                      event.currentTarget.value = ''
                      setFiles((current) => [...current, ...picked])
                    }}
                  />
                </FileDropArea>
                <FieldDescription>{copy.filesHint}</FieldDescription>
              </Field>
              <Field className="items-stretch">
                <FieldLabel>{copy.folder}</FieldLabel>
                <Input
                  value={folder}
                  readOnly={sending}
                  placeholder={copy.folderPlaceholder}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => setFolder(event.currentTarget.value)}
                  data-effect-folder
                />
                <FieldDescription>{FOLDER_HINT()}</FieldDescription>
              </Field>
              {phase.kind === 'sending' || phase.kind === 'handing' ? <SendingProgress phase={phase} /> : null}
              <ErrorAlert text={error} />
            </>
          )}
        </DialogPanel>
        <DialogFooter>
          {handed ? (
            <Button autoFocus onClick={() => openDraft(handed.draft)} data-open-effect>
              {copy.open}
            </Button>
          ) : (
            <>
              <Button variant="ghost" disabled={sending} onClick={close}>
                {copy.cancel}
              </Button>
              <BusyButton loading={sending} onClick={() => void send()} data-confirm-new-effect>
                {copy.handToCurate}
              </BusyButton>
            </>
          )}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}
