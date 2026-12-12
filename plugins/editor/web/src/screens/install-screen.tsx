import { listSeparator } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { useCopy } from '@dfs/ui/lib/language'
import { PackageOpen, Scissors } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { AreaEmpty } from '@/components/area-empty'
import { FailureDetail } from '@/components/failure-detail'
import { Detail, PageShell } from '@/components/page-shell'
import { startInstall, useInstallStatus } from '@/lib/api'
import { type Failure, failureOf } from '@/lib/failure'
import type { ProjectInfo } from '../../../shared/api'
import { installScreenCopy } from '../copy/screens/install-screen'
import { relativeDir } from './paths'

export function InstallScreen({ project }: { project: ProjectInfo }) {
  const copy = useCopy(installScreenCopy)

  const status = useInstallStatus()
  const [error, setError] = useState<Failure | null>(null)
  const logRef = useRef<HTMLDivElement>(null)
  const state = status?.state ?? 'idle'
  const command = status?.command ?? `${project.packageManager} install`
  const where = relativeDir(project.repoDir, project.remotionDir)

  useEffect(() => {
    if (state !== 'succeeded') return
    const timer = setTimeout(() => window.location.reload(), 600)
    return () => clearTimeout(timer)
  }, [state])

  useEffect(() => {
    if (!status?.log) return
    const pre = logRef.current?.querySelector('pre')
    if (pre) pre.scrollTop = pre.scrollHeight
  }, [status?.log])

  const install = () => {
    setError(null)
    startInstall().catch((reason: Error) => setError(failureOf(reason)))
  }

  const running = state === 'running'

  return (
    <PageShell icon={Scissors} view={copy.editor} project={project}>
      <AreaEmpty
        icon={<PackageOpen />}
        title={copy.notInstalled}
        description={copy.installToPreview}
        detail={[
          copy.missing(project.dependencies.missing.join(listSeparator())),
          copy.cwd(where),
          copy.command(command),
        ].join('\n')}
        detailTestId="install-details"
        data-testid="install-screen"
      >
        <div className="flex flex-col items-center gap-2">
          <Button
            size="lg"
            onClick={install}
            loading={running}
            disabled={state === 'succeeded'}
            data-testid="install-button"
          >
            {running ? copy.installing : state === 'failed' ? copy.reinstall : copy.install}
          </Button>
          {state === 'succeeded' ? <p className="text-sm text-success-foreground">{copy.installed}</p> : null}
          {state === 'failed' ? <p className="text-destructive-foreground text-sm">{copy.installFailed}</p> : null}
          {error ? (
            <div className="text-destructive-foreground text-sm">
              <p>{error.text}</p>
              <FailureDetail detail={error.detail} />
            </div>
          ) : null}
        </div>
        {status?.log ? (
          <div ref={logRef} className="w-full text-left" data-testid="install-log">
            <Detail>{status.log}</Detail>
          </div>
        ) : null}
      </AreaEmpty>
    </PageShell>
  )
}
