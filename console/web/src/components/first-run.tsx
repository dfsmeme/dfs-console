import { NoticeDialog } from '@/components/notice-dialog'
import { OnboardingDialog } from '@/components/onboarding-dialog'
import { useNotice } from '@/lib/notice'

export function FirstRun() {
  const notice = useNotice()
  if (!notice.state) return null
  if (notice.pending) {
    return <NoticeDialog open saving={notice.saving} failed={notice.failed} onAccept={notice.accept} />
  }
  return <OnboardingDialog />
}
