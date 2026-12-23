import { Alert, AlertDescription } from '@dfs/ui/components/ui/alert'
import { Button } from '@dfs/ui/components/ui/button'
import { Dialog, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from '@dfs/ui/components/ui/dialog'
import { Field, FieldDescription, FieldError, FieldLabel } from '@dfs/ui/components/ui/field'
import { Input } from '@dfs/ui/components/ui/input'
import { Label } from '@dfs/ui/components/ui/label'
import { Progress } from '@dfs/ui/components/ui/progress'
import { Radio, RadioGroup } from '@dfs/ui/components/ui/radio-group'
import { useCopy } from '@dfs/ui/lib/language'
import { CircleAlert, Download } from 'lucide-react'
import { useState } from 'react'
import { jianyingZipUrl } from '@/lib/api'
import { failureOf } from '@/lib/failure'
import { useHostModal } from '@/lib/host'
import {
  draftRootOf,
  type JianyingJob,
  type JianyingRequest,
  type JianyingResult,
  type JianyingState,
  type JianyingTarget,
  jianyingPercent,
} from '../../../shared/jianying'
import { sizeText } from '../../../shared/render-text'
import { exportCopy } from '../copy/jianying/export'

const ROOT_KEY = 'dfs-editor-jianying-root'
const EXAMPLE = 'C:\\Users\\…\\com.lveditor.draft'

function savedRoot() {
  try {
    return localStorage.getItem(ROOT_KEY) ?? ''
  } catch {
    return ''
  }
}

function keepRoot(root: string) {
  try {
    localStorage.setItem(ROOT_KEY, root)
  } catch {}
}

function Problem({ text }: { text: string }) {
  return (
    <Alert variant="error" data-testid="jianying-error">
      <CircleAlert />
      <AlertDescription>{text}</AlertDescription>
    </Alert>
  )
}

function Running({ job, onCancel }: { job: JianyingJob; onCancel: () => Promise<void> }) {
  const copy = useCopy(exportCopy)
  const [busy, setBusy] = useState(false)
  const percent = jianyingPercent(job)
  return (
    <>
      <DialogPanel className="flex flex-col gap-3" data-testid="jianying-running">
        <p className="truncate font-medium text-sm">{job.name}</p>
        <Progress value={percent} aria-label={copy.running(percent)} />
        <p className="text-muted-foreground text-xs tabular-nums">
          {copy.steps[job.step]} · {percent}%
        </p>
      </DialogPanel>
      <DialogFooter>
        <Button
          variant="outline"
          loading={busy}
          data-testid="jianying-stop"
          onClick={() => {
            setBusy(true)
            void onCancel().catch(() => setBusy(false))
          }}
        >
          {copy.stop}
        </Button>
      </DialogFooter>
    </>
  )
}

function Finished({ result, onAgain, onClose }: { result: JianyingResult; onAgain: () => void; onClose: () => void }) {
  const copy = useCopy(exportCopy)
  const done = result.state === 'done'
  return (
    <>
      <DialogPanel className="flex flex-col gap-3 text-sm" data-testid="jianying-result">
        {done ? (
          <>
            <p className="break-words">
              {result.target === 'folder' ? copy.inFolder(result.name) : copy.inZip(result.name, result.root)}
            </p>
            {result.notes.length ? (
              <div className="flex flex-col gap-1 text-muted-foreground text-xs">
                <p className="font-medium text-foreground">{copy.notes}</p>
                <ul className="list-disc space-y-1 ps-4">
                  {result.notes.map((note) => (
                    <li key={note} className="break-words">
                      {note}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        ) : result.state === 'canceled' ? (
          <p>{copy.canceled}</p>
        ) : (
          <Problem text={result.error ?? copy.failed} />
        )}
      </DialogPanel>
      <DialogFooter>
        <Button variant="ghost" onClick={onAgain} data-testid="jianying-again">
          {copy.again}
        </Button>
        {done && result.target === 'zip' ? (
          <Button render={<a href={jianyingZipUrl(result.id)} download />} data-testid="jianying-download">
            <Download />
            {copy.download(sizeText(result.size))}
          </Button>
        ) : (
          <Button onClick={onClose}>{copy.close}</Button>
        )}
      </DialogFooter>
    </>
  )
}

function Setup({
  folder,
  ready,
  onStart,
  onClose,
}: {
  folder: string | null
  ready: boolean
  onStart: (request: JianyingRequest) => Promise<void>
  onClose: () => void
}) {
  const copy = useCopy(exportCopy)
  const [target, setTarget] = useState<JianyingTarget>(folder ? 'folder' : 'zip')
  const [root, setRoot] = useState(savedRoot)
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const bad = target === 'zip' && !draftRootOf(root)
  const start = async () => {
    setTouched(true)
    if (bad || !ready) return
    setBusy(true)
    setError(null)
    try {
      if (target === 'zip') keepRoot(root)
      await onStart(target === 'folder' ? { target } : { target, root })
    } catch (caught) {
      setError(failureOf(caught).text)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <DialogPanel className="flex flex-col gap-4">
        <p className="text-muted-foreground text-sm">{copy.intro}</p>
        {ready ? null : <Problem text={copy.needLayers} />}
        <RadioGroup
          value={target}
          onValueChange={(value) => setTarget(value === 'folder' ? 'folder' : 'zip')}
          aria-label={copy.place}
        >
          <Label className="items-start gap-2 font-normal text-sm">
            <Radio value="folder" disabled={!folder} className="mt-0.5" data-testid="jianying-here" />
            <span className="flex flex-col gap-0.5">
              {copy.here}
              <span className="text-muted-foreground text-xs">{folder ? copy.hereNote : copy.hereMissing}</span>
            </span>
          </Label>
          <Label className="items-start gap-2 font-normal text-sm">
            <Radio value="zip" className="mt-0.5" data-testid="jianying-other" />
            {copy.other}
          </Label>
        </RadioGroup>
        {target === 'zip' ? (
          <Field invalid={touched && bad}>
            <FieldLabel>{copy.root}</FieldLabel>
            <Input
              value={root}
              onChange={(event) => setRoot(event.target.value)}
              placeholder={EXAMPLE}
              spellCheck={false}
              data-testid="jianying-root"
            />
            {touched && bad ? (
              <FieldError match>{copy.rootBad}</FieldError>
            ) : (
              <FieldDescription>{copy.rootNote}</FieldDescription>
            )}
          </Field>
        ) : null}
        {error ? <Problem text={error} /> : null}
      </DialogPanel>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          {copy.cancel}
        </Button>
        <Button loading={busy} disabled={!ready} onClick={() => void start()} data-testid="jianying-start">
          {copy.start}
        </Button>
      </DialogFooter>
    </>
  )
}

export function JianyingDialog({
  open,
  onOpenChange,
  state,
  ready,
  onStart,
  onCancel,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  state: JianyingState
  ready: boolean
  onStart: (request: JianyingRequest) => Promise<void>
  onCancel: () => Promise<void>
}) {
  const copy = useCopy(exportCopy)
  const [again, setAgain] = useState<string | null>(null)
  const close = () => onOpenChange(false)
  useHostModal(open, close)
  const { active, last } = state
  const shown = last && last.id !== again ? last : null
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="sm:max-w-lg" data-testid="jianying-dialog">
        <DialogHeader>
          <DialogTitle>{!active && shown?.state === 'done' ? copy.done : copy.title}</DialogTitle>
        </DialogHeader>
        {active ? (
          <Running key={active.id} job={active} onCancel={onCancel} />
        ) : shown ? (
          <Finished result={shown} onAgain={() => setAgain(shown.id)} onClose={close} />
        ) : (
          <Setup folder={state.folder} ready={ready} onStart={onStart} onClose={close} />
        )}
      </DialogPopup>
    </Dialog>
  )
}
