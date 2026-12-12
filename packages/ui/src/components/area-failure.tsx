import { RotateCw, TriangleAlert } from 'lucide-react'
import { areaFailureCopy } from '../copy/components/area-failure'
import { failureOf, RETRY_LATER, UNREACHABLE, withNext } from '../lib/failure'
import { useCopy } from '../lib/language'
import { EmptyArea, EmptyIntro } from './empty-area'
import { FailureDetail } from './failure-detail'
import { Button } from './ui/button'
import { EmptyContent } from './ui/empty'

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
