import { TriangleAlert } from 'lucide-react'
import { Alert, AlertAction, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { usePackageHash } from '@/lib/api'
import type { ProjectInfo } from '../../../shared/api'
import { packageBannerCopy } from '../copy/editor/package-banner'
import { useCopy } from '../lib/language'

export function PackageBanner({ project }: { project: ProjectInfo }) {
  const copy = useCopy(packageBannerCopy)

  const hash = usePackageHash()
  if (!hash || hash === project.packageHash) return null
  return (
    <Alert
      variant="warning"
      className="shrink-0 items-center rounded-none border-x-0 border-t-0 px-4 py-2"
      role="status"
      data-testid="package-banner"
    >
      <TriangleAlert />
      <AlertDescription className="text-foreground">{copy.changed}</AlertDescription>
      <AlertAction>
        <Button size="sm" variant="outline" onClick={() => window.location.reload()} data-testid="package-reload">
          {copy.reload}
        </Button>
      </AlertAction>
    </Alert>
  )
}
