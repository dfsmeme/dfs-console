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
import { RotateCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { OnboardingItemRow, ProjectsDirRow } from '@/components/onboarding-checks'
import { markOnboardingSeen, onboardingSummary, useOnboarding } from '@/lib/onboarding'
import { useCachedProjectList } from '@/lib/projects'
import { onboardingDialogCopy } from '../copy/components/onboarding-dialog'
import { useCopy } from '../lib/language'
import { CodexPluginOnboardingRow } from './settings/codex-plugin-settings'
import { SoftButton } from './settings/soft-button'

export function OnboardingDialog() {
  const copy = useCopy(onboardingDialogCopy)

  const setup = useOnboarding()
  const { report, checking, recheck } = setup
  const ready = report?.items.filter((item) => item.ok && item.id !== 'assistant') ?? []
  const checks = report?.items.filter((item) => !item.ok || item.id === 'assistant')
  const home = useCachedProjectList()?.home ?? null
  const [open, setOpen] = useState(false)
  const start = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (report && !report.seen) setOpen(true)
  }, [report])

  const close = () => {
    setOpen(false)
    void markOnboardingSeen()
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
      <DialogPopup className="sm:max-w-xl" initialFocus={start} data-onboarding-dialog>
        <DialogHeader>
          <DialogTitle>{copy.welcome}</DialogTitle>
          <DialogDescription>{report ? onboardingSummary(report.items) : copy.checking}</DialogDescription>
        </DialogHeader>
        <DialogPanel className="divide-y">
          {setup.error ? (
            <p role="alert" className="text-destructive-foreground text-sm">
              {setup.error}
            </p>
          ) : null}
          {checks?.map((item) => (
            <OnboardingItemRow key={item.id} setup={setup} item={item} className="gap-3 py-3" onManage={close} />
          ))}
          {report ? <CodexPluginOnboardingRow /> : null}
          {ready.length ? (
            <div className="grid grid-cols-2 gap-x-4 gap-y-2 py-3">
              {ready.map((item) => (
                <OnboardingItemRow key={item.id} setup={setup} item={item} className="min-w-0 gap-2" />
              ))}
            </div>
          ) : null}
          {report ? <ProjectsDirRow report={report} home={home} className="px-0" /> : null}
        </DialogPanel>
        <DialogFooter>
          <SoftButton variant="ghost" onClick={recheck} busy={checking}>
            {checking ? null : <RotateCw aria-hidden="true" />}
            {copy.recheck}
          </SoftButton>
          <Button ref={start} onClick={close} data-onboarding-start>
            {report?.items.some((item) => item.id === 'assistant' && !item.ok && item.optional)
              ? copy.skip
              : copy.start}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}
