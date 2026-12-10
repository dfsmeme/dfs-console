import { RotateCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { OnboardingItemRow, ProjectsDirRow } from '@/components/onboarding-checks'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from '@/components/ui/dialog'
import { Spinner } from '@/components/ui/spinner'
import { markOnboardingSeen, onboardingSummary, useOnboarding } from '@/lib/onboarding'
import { useCachedProjectList } from '@/lib/projects'
import { onboardingDialogCopy } from '../copy/components/onboarding-dialog'
import { useCopy } from '../lib/language'

export function OnboardingDialog() {
  const copy = useCopy(onboardingDialogCopy)

  const { report, checking, recheck } = useOnboarding()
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
      <DialogPopup className="sm:max-w-lg" initialFocus={start} data-onboarding-dialog>
        <DialogHeader>
          <DialogTitle>{copy.welcome}</DialogTitle>
          <DialogDescription>
            {report ? onboardingSummary(report.items) : copy.checking}
            {copy.noInstall}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel className="divide-y">
          {report?.items.map((item) => (
            <OnboardingItemRow key={item.id} item={item} className="px-0" />
          ))}
          {report ? <ProjectsDirRow report={report} home={home} className="px-0" /> : null}
        </DialogPanel>
        <DialogFooter>
          <Button variant="ghost" onClick={recheck} disabled={checking}>
            {checking ? <Spinner aria-hidden="true" /> : <RotateCw aria-hidden="true" />}
            {copy.recheck}
          </Button>
          <Button ref={start} onClick={close} data-onboarding-start>
            {copy.start}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}
