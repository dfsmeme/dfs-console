import { copyOf } from '@dfs/contracts'
import { Card, CardHeader, CardPanel, CardTitle } from '@dfs/ui/components/ui/card'
import { useCopy } from '@dfs/ui/lib/language'
import { FileWarning } from 'lucide-react'
import type { ReactNode } from 'react'
import type { ProjectInfo } from '../../../shared/api'
import { compileErrorCopy } from '../copy/editor/compile-error-overlay'
import { type CompileError, displayPath, readableMessage } from './compile-errors'
import type { HotFailure } from './hot-failures'
import { LocationView } from './located-error'

function location(error: CompileError, project: ProjectInfo) {
  if (!error.file) return null
  const position = error.line === null ? '' : `:${error.line}${error.column === null ? '' : `:${error.column}`}`
  return `${displayPath(error.file, project.repoDir)}${position}`
}

export function CompileErrorList({ errors, project }: { errors: CompileError[]; project: ProjectInfo }) {
  return (
    <ul className="flex flex-col gap-3">
      {errors.map((error) => (
        <li key={error.key} className="flex flex-col gap-1.5" data-testid="compile-error">
          {error.file ? (
            <p className="font-mono text-sm font-medium break-all" data-testid="compile-error-location">
              {location(error, project)}
            </p>
          ) : null}
          <p className="font-mono text-destructive-foreground text-xs leading-relaxed whitespace-pre-wrap break-words">
            {readableMessage(error.message, error.file, project.repoDir)}
          </p>
          {error.frame ? (
            <pre className="overflow-auto rounded-lg border bg-muted/50 p-3 font-mono text-xs leading-relaxed">
              {error.frame}
            </pre>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

function OverlaySection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="w-full shadow-lg/5">
      <CardHeader className="flex flex-row items-center gap-2 border-b px-3 py-2.5">
        <FileWarning className="size-4 shrink-0 text-destructive-foreground" />
        <CardTitle className="text-sm leading-5">{title}</CardTitle>
      </CardHeader>
      <CardPanel className="flex flex-col gap-3 p-3">{children}</CardPanel>
    </Card>
  )
}

function counted(title: string, count: number) {
  return count > 1 ? copyOf(compileErrorCopy).titleCount(title, count) : title
}

export function HotFailureList({ failures }: { failures: readonly HotFailure[] }) {
  return (
    <ul className="flex flex-col gap-3">
      {failures.map((failure) => (
        <li key={failure.path}>
          <LocationView location={failure.location} message={failure.message} testId="hot-failure" />
        </li>
      ))}
    </ul>
  )
}

export function CompileErrorOverlay({
  errors,
  failures = [],
  project,
}: {
  errors: CompileError[]
  failures?: readonly HotFailure[]
  project: ProjectInfo
}) {
  const copy = useCopy(compileErrorCopy)

  return (
    <div
      className="absolute inset-0 z-40 flex flex-col overflow-auto bg-background/80 p-6 backdrop-blur-sm"
      role="alert"
      data-testid="compile-error-overlay"
    >
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
        {errors.length ? (
          <OverlaySection title={counted(copy.compileFailed, errors.length)}>
            <CompileErrorList errors={errors} project={project} />
            <p className="text-muted-foreground text-xs">{copy.stayed}</p>
          </OverlaySection>
        ) : null}
        {failures.length ? (
          <OverlaySection title={counted(copy.loadFailed, failures.length)}>
            <HotFailureList failures={failures} />
            <p className="text-muted-foreground text-xs">{copy.stayed}</p>
          </OverlaySection>
        ) : null}
      </div>
    </div>
  )
}
