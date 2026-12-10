import { CircleCheck, TriangleAlert, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { FailureDetail } from '@/components/failure-detail'
import { Pathed } from '@/components/path-text'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { noticeCopy } from '../copy/components/notice'
import { useCopy } from '../lib/language'

export type NoticeTone = 'error' | 'warning' | 'success'

export function Notice({
  tone,
  title,
  detail = null,
  onDismiss,
  children,
  testId,
}: {
  tone: NoticeTone
  title: string
  detail?: string | null
  onDismiss?: () => void
  children?: ReactNode
  testId?: string
}) {
  const copy = useCopy(noticeCopy)

  return (
    <Alert variant={tone} className={onDismiss ? 'relative pe-10' : undefined} data-testid={testId}>
      {tone === 'success' ? <CircleCheck /> : <TriangleAlert />}
      <AlertTitle>
        <Pathed text={title} />
      </AlertTitle>
      {children || detail ? (
        <AlertDescription>
          {children}
          <FailureDetail detail={detail} />
        </AlertDescription>
      ) : null}
      {onDismiss ? (
        <Button
          variant="ghost"
          size="icon-xs"
          className="absolute top-2 right-2"
          aria-label={copy.close}
          onClick={onDismiss}
        >
          <X />
        </Button>
      ) : null}
    </Alert>
  )
}
