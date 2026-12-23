import { listSeparator } from '@dfs/contracts'
import { BusyButton } from '@dfs/ui/components/busy-button'
import { Button } from '@dfs/ui/components/ui/button'
import { useCopy } from '@dfs/ui/lib/language'
import { PackageOpen, Scissors } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { AreaEmpty } from '@/components/area-empty'
import { FailureDetail } from '@/components/failure-detail'
import { Detail, PageShell } from '@/components/page-shell'
import { startInstall, useEnginesState, useInstallStatus } from '@/lib/api'
import { type Failure, failureOf } from '@/lib/failure'
import type { FrameDependencies, HyperframesInfo, ProjectInfo } from '../../../shared/api'
import { installScreenCopy } from '../copy/screens/install-screen'
import { relativeDir } from './paths'

export function InstallScreen(
  props:
    | { project: ProjectInfo }
    | { project: HyperframesInfo; dependencies: FrameDependencies; onPreview: () => void },
) {
  const { project } = props
  const frame = 'dependencies' in props ? props.dependencies : null
  const action = frame?.action
  const names = frame?.missing.join(listSeparator()) ?? ''
  const engines = useEnginesState()
  const [sending, setSending] = useState(false)
  const copy = useCopy(installScreenCopy)

  const latest = useInstallStatus()
  const status = latest?.version === action?.version ? latest : null
  const [error, setError] = useState<Failure | null>(null)
  const logRef = useRef<HTMLDivElement>(null)
  const state = status?.state ?? 'idle'
  const where = 'dir' in project ? project.dir : relativeDir(project.repoDir, project.remotionDir)
  const target = where === '.' ? project.name : `${project.name}/${where}`
  const problem = frame?.problem
  const reason =
    problem === 'tool' || problem === 'manual' ? copy[problem](frame?.manager ?? '') : problem ? copy[problem] : null
  const details =
    'dependencies' in props
      ? [...props.dependencies.scripts, ...(action ? [copy.command(action.command)] : [])]
      : [
          copy.missing(props.project.dependencies.missing.join(listSeparator())),
          copy.cwd(where),
          copy.command(status?.command ?? `${props.project.packageManager} install`),
        ]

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
    if (frame && (!action || !engines)) return
    setSending(true)
    startInstall(action && engines ? { base: engines.base, version: action.version } : undefined)
      .catch((reason: Error) => setError(failureOf(reason)))
      .finally(() => setSending(false))
  }

  const running = sending || state === 'running'

  return (
    <PageShell icon={Scissors} view={copy.editor} project={project}>
      <AreaEmpty
        icon={<PackageOpen />}
        className="wrap-anywhere"
        title={frame ? (action ? copy.frameMissing(names) : copy.checkScript(names)) : copy.notInstalled}
        description={
          frame ? (
            <span className="text-foreground/80">
              {action ? copy.impact(target, action.manager) : `${target} · ${reason}`}
            </span>
          ) : (
            copy.installToPreview
          )
        }
        detail={details.join('\n')}
        detailTestId="install-details"
        data-testid="install-screen"
      >
        <div className="flex flex-col items-center gap-3" aria-live="polite">
          <div className="flex flex-wrap justify-center gap-2">
            {frame && !action ? null : (
              <BusyButton
                size="lg"
                onClick={install}
                loading={running}
                disabled={state === 'succeeded' || Boolean(frame && !engines)}
                data-testid="install-button"
              >
                {running ? copy.installing : state === 'failed' ? copy.reinstall : action ? copy.confirm : copy.install}
              </BusyButton>
            )}
            {'onPreview' in props && !running && state !== 'succeeded' ? (
              <>
                <Button size="lg" variant="outline" onClick={props.onPreview} data-testid="continue-preview">
                  {copy.preview}
                </Button>
                <Button size="lg" variant={action ? 'ghost' : 'default'} onClick={() => window.location.reload()}>
                  {copy.check}
                </Button>
              </>
            ) : null}
          </div>
          {state === 'succeeded' ? <p className="text-sm text-success-foreground">{copy.installed}</p> : null}
          {state === 'failed' && !error ? (
            <p className="text-destructive-foreground text-sm">{frame ? copy.retryHint : copy.installFailed}</p>
          ) : null}
          {error ? (
            <div className="text-destructive-foreground text-sm">
              <p>{error.text}</p>
              <FailureDetail detail={error.detail} />
            </div>
          ) : null}
        </div>
        {frame && status?.log ? (
          <FailureDetail className="w-full" label={copy.log} testId="install-log" detail={status.log} />
        ) : status?.log ? (
          <div ref={logRef} className="min-w-0 w-full text-left" data-testid="install-log">
            <Detail>{status.log}</Detail>
          </div>
        ) : null}
      </AreaEmpty>
    </PageShell>
  )
}
