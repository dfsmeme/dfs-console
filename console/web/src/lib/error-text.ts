import { copyOf } from '@dfs/contracts'
import { withDetail } from '../../../shared/error-detail'
import { errorTextCopy } from '../copy/lib/error-text'

export { errorParts } from '../../../shared/error-detail'

const CHINESE = /\p{Script=Han}/u

export const TURN_FAILED = (): string => copyOf(errorTextCopy).turnFailed

export function turnErrorText(error: string) {
  const [first = '', ...rest] = error.split('\n')
  if (CHINESE.test(first)) return [copyOf(errorTextCopy).failedWith(TURN_FAILED(), first), ...rest].join('\n')
  return withDetail(copyOf(errorTextCopy).failedResend(TURN_FAILED()), error)
}
