import { colon, copyOf } from '@dfs/contracts'
import type { UpdateFailure, UpdateFailureKind } from '@dfs/contracts/desktop'
import { updaterCopy } from './copy/updater.ts'

export class UpdateError extends Error {}

export class VerifyError extends UpdateError {
  readonly detail: string

  constructor(detail: string) {
    super(copyOf(updaterCopy).verifyFailed)
    this.detail = detail
  }
}

export class DownloadError extends UpdateError {
  readonly resumable: boolean

  constructor(message: string, resumable: boolean) {
    super(message)
    this.resumable = resumable
  }
}

export class CheckFailure extends UpdateError {
  readonly kind: UpdateFailureKind
  readonly status: number | null
  readonly host: string
  readonly reason: string | null
  readonly waitUntil: number | null

  constructor(
    kind: UpdateFailureKind,
    details: { status?: number | null; host: string; reason?: string | null; waitUntil?: number | null },
  ) {
    super(
      failureText({ kind, at: 0, status: details.status ?? null, host: details.host, reason: details.reason ?? null }),
    )
    this.kind = kind
    this.status = details.status ?? null
    this.host = details.host
    this.reason = details.reason ?? null
    this.waitUntil = details.waitUntil ?? null
  }

  failure(at: number): UpdateFailure {
    return { kind: this.kind, at, status: this.status, host: this.host, reason: this.reason }
  }
}

export function failureText(failure: UpdateFailure) {
  const copy = copyOf(updaterCopy)
  if (failure.kind === 'denied') return copy.failDenied(failure.host, failure.status)
  if (failure.kind === 'rate-limited') return copy.failRateLimited(failure.host, failure.status)
  if (failure.kind === 'not-found') return copy.failNotFound(failure.host)
  if (failure.kind === 'unreachable') return copy.failUnreachable(failure.host, failure.reason)
  if (failure.kind === 'bad-status') return copy.failStatus(failure.host, failure.status)
  if (failure.kind === 'bad-signature') return copy.failSignature(failure.reason)
  if (failure.kind === 'expired') return copy.failExpired(failure.reason)
  if (failure.kind === 'rollback') return copy.failRollback(failure.reason)
  return copy.failContent(failure.reason)
}

export function reasonOf(error: unknown) {
  const cause = (error as { cause?: { code?: string; message?: string } } | null)?.cause
  if (cause?.code) return `${cause.code}${cause.message ? `${colon()}${cause.message}` : ''}`
  return error instanceof Error ? error.message : String(error)
}
