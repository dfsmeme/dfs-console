import { cn } from '@dfs/ui/lib/utils'
import { useEffect, useState } from 'react'
import { type ErrorLocation, locateError, locationText } from './error-location'

export function useErrorLocation(error: unknown, repoDir: string | null) {
  const [location, setLocation] = useState<{ error: unknown; at: ErrorLocation | null } | null>(null)
  useEffect(() => {
    if (!repoDir || error === null || error === undefined) return
    let active = true
    void locateError(error, repoDir)
      .catch(() => null)
      .then((at) => {
        if (active) setLocation({ error, at })
      })
    return () => {
      active = false
    }
  }, [error, repoDir])
  return location && location.error === error ? location.at : null
}

export function LocationView({
  location,
  message,
  tone = 'page',
  testId,
}: {
  location: ErrorLocation | null
  message: string
  tone?: 'page' | 'dark'
  testId?: string
}) {
  const dark = tone === 'dark'
  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-testid={testId}>
      {location ? (
        <p
          className={cn('break-all font-medium font-mono text-sm', dark && 'text-neutral-100')}
          data-testid="error-location"
        >
          {locationText(location)}
        </p>
      ) : null}
      <p
        className={cn(
          'whitespace-pre-wrap break-words font-mono text-xs leading-relaxed',
          dark ? 'text-red-300' : 'text-destructive-foreground',
        )}
      >
        {message}
      </p>
      {location?.frame ? (
        <pre
          className={cn(
            'overflow-auto rounded-lg border p-3 font-mono text-xs leading-relaxed',
            dark ? 'border-neutral-700 bg-neutral-900 text-neutral-200' : 'bg-muted/50',
          )}
        >
          {location.frame}
        </pre>
      ) : null}
    </div>
  )
}

export function LocatedError({
  error,
  repoDir,
  tone,
  testId,
}: {
  error: unknown
  repoDir: string | null
  tone?: 'page' | 'dark'
  testId?: string
}) {
  const location = useErrorLocation(error, repoDir)
  const message = error instanceof Error ? error.message || String(error) : String(error)
  return <LocationView location={location} message={message} tone={tone} testId={testId} />
}
