import { copyOf, withDetail } from '@dfs/contracts'
import type { AgentFailure } from '../../../shared/api'
import { errorTextCopy } from '../copy/lib/error-text'

const CHINESE = /\p{Script=Han}/u

export const TURN_FAILED = (): string => copyOf(errorTextCopy).turnFailed

export function turnErrorText(error: string) {
  const [first = '', ...rest] = error.split('\n')
  if (CHINESE.test(first)) return [copyOf(errorTextCopy).failedWith(TURN_FAILED(), first), ...rest].join('\n')
  return withDetail(TURN_FAILED(), error)
}

export function failureTitle(failure: AgentFailure) {
  if (failure.recoveryFailed) return copyOf(errorTextCopy).recoveryFailed
  if (failure.codexInputSession) return copyOf(errorTextCopy).pastInput
  if (failure.reason) return failure.reason
  const copy = copyOf(errorTextCopy)
  const title = copy.kinds[failure.kind](failure.service ?? copy.service)
  const statusShown = failure.status !== null && failure.kind !== 'contextWindow' && failure.kind !== 'exited'
  return statusShown ? `${title}${copy.status(failure.status)}` : title
}

export function failureDetail(error: string, failure: AgentFailure, retries = 0) {
  const copy = copyOf(errorTextCopy)
  const lines = error.split('\n')
  const raw =
    !failure.recoveryFailed && failure.reason && lines[0]?.trim() === failure.reason ? lines.slice(1).join('\n') : error
  return [
    raw.trim(),
    failure.detail ?? '',
    copy.kind(failure.kind, failure.retryable),
    retries ? copy.retried(retries) : '',
  ]
    .filter(Boolean)
    .join('\n')
}

export function failureText(error: string, failure: AgentFailure | undefined, retries = 0, recover = false) {
  if (recover && !failure?.recoveryFailed) {
    return withDetail(copyOf(errorTextCopy).rejectedInput, failure ? failureDetail(error, failure, retries) : error)
  }
  if (!failure) return turnErrorText(error)
  return withDetail(failureTitle(failure), failureDetail(error, failure, retries))
}
