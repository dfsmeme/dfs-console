import { Button } from '@dfs/ui/components/ui/button'
import { useCopy } from '@dfs/ui/lib/language'
import { RotateCw, TriangleAlert } from 'lucide-react'
import { AreaEmpty } from '@/components/area-empty'
import { areaFailureCopy } from '../copy/components/area-failure'

export function AreaFailure({
  title,
  description,
  detail = null,
  onRetry,
  testId,
}: {
  title: string
  description: string
  detail?: string | null
  onRetry?: () => void
  testId: string
}) {
  const copy = useCopy(areaFailureCopy)

  return (
    <AreaEmpty
      icon={<TriangleAlert />}
      status
      title={title}
      description={description}
      detail={detail}
      data-testid={testId}
    >
      {onRetry ? (
        <Button size="lg" onClick={onRetry} data-testid="retry">
          <RotateCw />
          {copy.retry}
        </Button>
      ) : null}
    </AreaEmpty>
  )
}
