import { RotateCw, TriangleAlert } from 'lucide-react'
import { EmptyArea, EmptyIntro } from '@/components/empty-area'
import { FailureDetail } from '@/components/failure-detail'
import { Button } from '@/components/ui/button'
import { EmptyContent } from '@/components/ui/empty'
import { failureOf, RETRY_LATER, UNREACHABLE, withNext } from '@/lib/failure'
import { areaFailureCopy } from '../copy/components/area-failure'
import { useCopy } from '../lib/language'

export function AreaFailure({
  title,
  message,
  onRetry,
  testId,
}: {
  title: string
  message: string
  onRetry: () => void
  testId: string
}) {
  const copy = useCopy(areaFailureCopy)

  const failure = failureOf(message, UNREACHABLE())
  return (
    <EmptyArea data-testid={testId}>
      <EmptyIntro icon={<TriangleAlert />} title={title} description={withNext(failure.reason, RETRY_LATER())} status>
        <FailureDetail detail={failure.detail} className="w-full" />
      </EmptyIntro>
      <EmptyContent>
        <Button size="lg" onClick={onRetry} data-testid="retry">
          <RotateCw />
          {copy.retry}
        </Button>
      </EmptyContent>
    </EmptyArea>
  )
}
