import { useCopy } from '@dfs/ui/lib/language'
import { Detail } from '@/components/page-shell'
import type { TypecheckStatus, TypeDiagnostic } from '../../../shared/api'
import { typecheckCopy } from '../copy/editor/typecheck'

function position(diagnostic: TypeDiagnostic) {
  if (!diagnostic.file) return null
  return `${diagnostic.file}${diagnostic.line === null ? '' : `:${diagnostic.line}:${diagnostic.column}`}`
}

export function TypecheckDetails({ status }: { status: TypecheckStatus }) {
  const copy = useCopy(typecheckCopy)

  if (!status.available) return null
  const last = status.last
  if (!last) return <p className="text-muted-foreground">{copy.firstCheck}</p>
  const outcome = last.outcome
  if (outcome.kind === 'passed') return null
  if (outcome.kind === 'crashed') {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-muted-foreground">{copy.tscExited}</p>
        <Detail>{outcome.message}</Detail>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-1">
      <ul
        className="flex max-h-64 flex-col divide-y overflow-auto rounded-lg border bg-muted/50 px-2"
        data-testid="typecheck-errors"
      >
        {outcome.diagnostics.map((diagnostic) => (
          <li
            key={`${diagnostic.file}:${diagnostic.line}:${diagnostic.column}:${diagnostic.code}:${diagnostic.message}`}
            className="flex flex-col gap-0.5 py-1.5"
          >
            <p className="flex flex-wrap items-baseline gap-x-2 font-mono text-[11px]">
              {position(diagnostic) ? <span className="font-medium break-all">{position(diagnostic)}</span> : null}
              <span className="text-muted-foreground">{diagnostic.code}</span>
            </p>
            <p className="font-mono text-[11px] text-destructive-foreground leading-relaxed whitespace-pre-wrap break-words">
              {diagnostic.message}
            </p>
          </li>
        ))}
      </ul>
      {outcome.total > outcome.diagnostics.length ? (
        <p className="text-muted-foreground text-xs">{copy.firstOnly(outcome.diagnostics.length)}</p>
      ) : null}
    </div>
  )
}
